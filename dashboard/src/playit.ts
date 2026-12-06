// playit.gg API, taken from playit-cloud/playit-agent packages/api_client/src/api.rs.
// It is not an official public API: every call here can fail, the UI falls back to a manual address.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DATA, save, type World } from './store.ts';
import { docker, inspect, ensureImage, NETWORK, cname } from './docker.ts';

const API = 'https://api.playit.gg';
const SECRET_FILE = `${DATA}/playit.secret`;
const AGENT = 'mcserver-playit';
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
  const i = await inspect(AGENT);
  if (i?.State.Running) return;
  if (!i) {
    await ensureImage(IMAGE);
    await docker.createContainer({
      name: AGENT, Image: IMAGE, Env: [`SECRET_KEY=${key}`],
      HostConfig: { NetworkMode: NETWORK, RestartPolicy: { Name: 'unless-stopped' } },
    });
  }
  await docker.getContainer(AGENT).start();
}

export async function createTunnel(w: World) {
  const run = await call('/v1/agents/rundata', {});
  const { id } = await call('/v1/tunnels/create', {
    ports: { type: 'tunnel-type', details: 'minecraft-java' },
    origin: { type: 'agent', data: { agent_id: run.agent_id, config: { fields: [
      { name: 'local_ip', value: cname(w.id) },  // Docker DNS name on the mcnet network
      { name: 'local_port', value: '25565' },
    ] } } },
    enabled: true, alloc: null, name: cname(w.id), firewall_id: null,
  });
  w.tunnelId = id;
  save();
}

let cache: { at: number; tunnels: any[] } = { at: 0, tunnels: [] };
/** Fills w.address from playit for worlds with an automatic tunnel. */
export async function refreshAddresses(worlds: World[]) {
  if (!secret() || !worlds.some(w => w.tunnelId)) return;
  if (Date.now() - cache.at > 30_000) {
    try { cache = { at: Date.now(), tunnels: (await call('/v1/agents/rundata', {})).tunnels }; } catch { return; }
  }
  let changed = false;
  for (const w of worlds) {
    const t = cache.tunnels.find(t => t.id === w.tunnelId);
    if (t?.display_address && t.display_address !== w.address) { w.address = t.display_address; changed = true; }
  }
  if (changed) save();
}

export async function deleteTunnel(w: World) {
  if (!w.tunnelId) return;
  try { await call('/tunnels/delete', { tunnel_id: w.tunnelId }); } catch { /* user can delete it on playit.gg */ }
}
