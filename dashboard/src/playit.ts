// playit.gg API, taken from playit-cloud/playit-agent packages/api_client/src/api.rs.
// It is not an official public API: every call here can fail, the UI falls back to a manual address.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DATA, save, type Server } from './store.ts';
import { docker, inspect, ensureImage, NETWORK, cname, serverIp } from './docker.ts';

const API = 'https://api.playit.gg';
const SECRET_FILE = `${DATA}/playit.secret`;
export const AGENT = 'mcserver-playit';
const IMAGE = 'ghcr.io/playit-cloud/playit-agent:latest';

export const claim: { url?: string; status: 'idle' | 'waiting' | 'done' | 'error'; error?: string } = { status: 'idle' };

export const secret = () => { try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { return ''; } };

async function call(path: string, body: object, auth = true) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth) headers.authorization = `Agent-Key ${secret()}`;
  const r = await fetch(API + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const j: any = await r.json().catch(() => ({ status: 'error', data: `HTTP ${r.status}` }));
  if (j.status !== 'success') throw new Error(`playit ${path}: ${JSON.stringify(j.data)}`);
  return j.data;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export function startClaim() {
  if (claim.status === 'waiting') return claim;
  const code = randomBytes(5).toString('hex');
  Object.assign(claim, { url: `https://playit.gg/claim/${code}`, status: 'waiting', error: undefined });
  pollClaim(code).catch(e => Object.assign(claim, { status: 'error', error: String(e.message ?? e) }));
  return claim;
}

async function pollClaim(code: string) {
  const until = Date.now() + 15 * 60_000;
  for (;;) {
    if (Date.now() > until) throw new Error('Zeit abgelaufen, bitte erneut verbinden');
    const s = await call('/claim/setup', { code, agent_type: 'self-managed', version: 'mcserver-dashboard 1.0' }, false);
    if (s === 'UserAccepted') break;
    if (s === 'UserRejected') throw new Error('Im Browser abgelehnt');
    await sleep(2000);
  }
  for (;;) {
    try {
      const { secret_key } = await call('/claim/exchange', { code }, false);
      fs.writeFileSync(SECRET_FILE, secret_key, { mode: 0o600 });
      break;
    } catch (e) {
      if (Date.now() > until) throw e;
      await sleep(2000);
    }
  }
  await ensureAgent();
  claim.status = 'done';
}

/** Starts the playit agent container once a secret exists. */
export async function ensureAgent() {
  const key = secret();
  if (!key) return;
  // On Linux playit recommends host networking: behind Docker's NAT its UDP control channel
  // registers unreliably and joins never reach the agent. The host still routes to the server IPs.
  // Docker Desktop's "host" is its VM, so there the agent stays on our network.
  const desktop = String((await docker.info()).OperatingSystem).includes('Docker Desktop');
  const net = desktop ? NETWORK : 'host';
  let i = await inspect(AGENT);
  const onNet = !!i?.NetworkSettings.Networks[net];
  if (i?.State.Running && onNet) return;
  if (i && !onNet) { await docker.getContainer(AGENT).remove({ force: true }); i = null; } // created with an older network setup
  if (!i) {
    await ensureImage(IMAGE);
    await docker.createContainer({
      name: AGENT, Image: IMAGE, Env: [`SECRET_KEY=${key}`],
      HostConfig: { NetworkMode: net, RestartPolicy: { Name: 'unless-stopped' } },
    });
  }
  await docker.getContainer(AGENT).start();
}

export async function createTunnel(w: Server) {
  const run = await call('/v1/agents/rundata', {});
  // The v1 create endpoint rejects the body its own client generates ("failed to parse body"),
  // the older /tunnels/create works but needs a plain IP, hence fixed IPs on mcnet.
  const { id } = await call('/tunnels/create', {
    name: cname(w.id), tunnel_type: 'minecraft-java', port_type: 'tcp', port_count: 1,
    origin: { type: 'agent', data: { agent_id: run.agent_id, local_ip: serverIp(w), local_port: 25565 } },
    enabled: true, alloc: null, firewall_id: null, proxy_protocol: null,
  });
  w.tunnelId = id;
  save();
  // A running agent does not always register a tunnel created after it started; a restart makes it load it.
  if ((await inspect(AGENT))?.State.Running) await docker.getContainer(AGENT).restart().catch(() => {});
}

let cache: { at: number; display: any[]; list: any[] } = { at: 0, display: [], list: [] };
/** Fills w.address from playit for servers with an automatic tunnel. */
export async function refreshAddresses(servers: Server[]) {
  if (!secret() || !servers.some(w => w.tunnelId)) return;
  if (Date.now() - cache.at > 30_000) {
    try {
      const [run, list] = await Promise.all([call('/v1/agents/rundata', {}), call('/v1/tunnels/list', {})]);
      cache = { at: Date.now(), display: run.tunnels, list: list.tunnels };
    } catch { return; }
  }
  let changed = false;
  for (const w of servers) {
    // Minecraft tunnels check the name the client connects with (hostname_verify_level NoRawIp),
    // so friends must use the joinmc.link name playit shows, not the ip.gl.ply.gg:port fallback.
    const fallback = (cache.list.find(t => t.id === w.tunnelId)?.connect_addresses ?? [])
      .filter((a: any) => a.type === 'auto').map((a: any) => a.value.address)[0];
    const address = cache.display.find(t => t.id === w.tunnelId)?.display_address ?? fallback;
    if (address && address !== w.address) { w.address = address; changed = true; }
  }
  if (changed) save();
}

export async function deleteTunnel(w: Server) {
  if (!w.tunnelId) return;
  try { await call('/tunnels/delete', { tunnel_id: w.tunnelId }); } catch { /* user can delete it on playit.gg */ }
}
