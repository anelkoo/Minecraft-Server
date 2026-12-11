// Access from outside through a Cloudflare tunnel: HTTPS without a port forward. Off until an admin
// switches it on. Without TUNNEL_TOKEN it is a quick tunnel: no account, but a new address every time.
import fs from 'node:fs';
import os from 'node:os';
import { DATA } from './store.ts';
import { docker, inspect, ensureImage } from './docker.ts';

export const TUNNEL = 'mcserver-cloudflared';
const IMAGE = 'cloudflare/cloudflared:latest';
const FILE = `${DATA}/remote.json`;
const METRICS = 'localhost:20241';

export type Remote = { status: 'off' | 'starting' | 'on' | 'error'; url?: string; error?: string; permanent: boolean };
const token = () => process.env.TUNNEL_TOKEN?.trim() ?? '';
let remote: Remote = { status: 'off', permanent: false };
export const status = (): Remote => ({ ...remote, permanent: !!token() });

/** The public host name while the tunnel runs; guard.ts lets only this one in beside localhost. */
export const publicHost = () => (remote.url ? new URL(remote.url).host : undefined);

export const wanted = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).on === true; } catch { return false; } };
const remember = (on: boolean) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ on })); };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const removeContainer = () => docker.getContainer(TUNNEL).remove({ force: true }).catch(() => {});

let round = 0; // a switch-off during a start makes that start give up
export function start() {
  if (remote.status === 'starting') return;
  remember(true);
  remote = { status: 'starting', permanent: false };
  const mine = ++round;
  run(mine).catch(async e => {
    if (mine !== round) return;
    remote = { status: 'error', error: String(e.message ?? e), permanent: false };
    await removeContainer();
  });
}

async function run(mine: number) {
  const fixed = token() ? process.env.PUBLIC_URL?.trim() ?? '' : '';
  if (token() && !/^https:\/\/[^/]+\/?$/.test(fixed)) throw new Error('PUBLIC_URL fehlt: die https-Adresse deines Tunnels');
  // The tunnel lives in the dashboard's own network, so it can only ever reach this dashboard.
  const self = await inspect(os.hostname());
  if (!self) throw new Error('Das Dashboard läuft nicht in Docker');
  await ensureImage(IMAGE);
  await removeContainer();
  if (mine !== round) return;
  const args = ['tunnel', '--no-autoupdate', '--metrics', METRICS];
  await docker.createContainer({
    name: TUNNEL, Image: IMAGE,
    Cmd: token() ? [...args, 'run'] : [...args, '--url', 'http://localhost:8080'],
    Env: token() ? [`TUNNEL_TOKEN=${token()}`] : [],
    HostConfig: { NetworkMode: `container:${self.Id}` },
  });
  await docker.getContainer(TUNNEL).start();
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (mine !== round) return void (await removeContainer());
    const url = await address(fixed).catch(() => undefined);
    if (url) { remote = { status: 'on', url, permanent: false }; return; }
  }
  throw new Error('Der Tunnel kam nicht zustande. Dieses Netzwerk sperrt vermutlich den ausgehenden Port 7844.');
}

async function address(fixed: string) {
  // An address is handed out before the connection exists; /ready is only fine once it does.
  if (!(await fetch(`http://${METRICS}/ready`)).ok) return;
  if (fixed) return new URL(fixed).origin;
  const { hostname } = await (await fetch(`http://${METRICS}/quicktunnel`)).json() as { hostname?: string };
  return hostname ? `https://${hostname}` : undefined;
}

export async function stop(forget = true) {
  round++;
  if (forget) remember(false);
  remote = { status: 'off', permanent: false };
  await removeContainer();
}

/** Brings the tunnel back if it died; the quick one then has a new address. */
export async function watch() {
  if (remote.status !== 'on' || (await inspect(TUNNEL))?.State.Running) return;
  remote = { status: 'off', permanent: false };
  start();
}
