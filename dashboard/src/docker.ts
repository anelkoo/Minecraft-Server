import Docker from 'dockerode';
import fs from 'node:fs';
import { serverDir, type Server } from './store.ts';
import { LOADERS, loaderOf } from './loaders.ts';
import { phaseOf, further, pullTracker, type Progress } from './progress.ts';

export const docker = new Docker({ socketPath: '/var/run/docker.sock' });
export const MC_IMAGE = 'itzg/minecraft-server:latest';
export const VOLUME = 'mcserver-data';
export const NETWORK = 'mcserver-net';
export const cname = (id: string) => `mc-${id}`;
/** Fixed IP per server on mcserver-net, so playit tunnels keep their target whatever the port is. */
export const serverIp = (w: Server) => `10.77.1.${w.ip}`;

export async function inspect(name: string) {
  try { return await docker.getContainer(name).inspect(); } catch { return null; }
}

export async function ensureImage(image: string, onPercent?: (percent: number) => void) {
  try { await docker.getImage(image).inspect(); return; } catch { /* pull below */ }
  const stream = await docker.pull(image);
  const track = pullTracker();
  await new Promise((res, rej) => docker.modem.followProgress(stream, (e: unknown) => e ? rej(e) : res(null), (e: object) => onPercent?.(track(e))));
}

const pulling = new Map<string, number>(); // percent per server that is waiting for the image
const reached = new Map<string, Progress>();
/** For a server shown as starting. `busy`: still inside a start/restart, the container may be the old one. */
export async function startProgress(id: string, busy: boolean): Promise<Progress | undefined> {
  const percent = pulling.get(id);
  if (percent !== undefined) return { phase: 'image', percent };
  if (busy) return;
  const log = await docker.getContainer(cname(id)).logs({ stdout: true, stderr: true, tail: 400 }).catch(() => '');
  const now = further(reached.get(id), phaseOf(String(log)));
  if (now) reached.set(id, now);
  return now;
}

export type Status = 'stopped' | 'starting' | 'running';
export async function status(id: string): Promise<Status> {
  const i = await inspect(cname(id));
  if (!i?.State.Running) return 'stopped';
  return i.State.Health?.Status === 'healthy' ? 'running' : 'starting';
}

export function envFor(w: Server): string[] {
  const s = w.settings;
  const l = LOADERS[loaderOf(w)];
  const jars = w.jars.map(j => `/data/uploads/${j}`).join(',');
  const env: Record<string, string> = {
    EULA: 'TRUE',
    TYPE: w.modpack ? 'MODRINTH' : l.type,
    ...(w.modpack ? {} : l.env),
    MEMORY: w.memory,
    DIFFICULTY: s.difficulty,
    MODE: s.mode,
    MOTD: s.motd,
    MAX_PLAYERS: String(s.maxPlayers),
    PVP: String(s.pvp),
    ENABLE_WHITELIST: String(s.whitelist),
    ENFORCE_WHITELIST: String(s.whitelist),
    ONLINE_MODE: String(s.onlineMode),
    STOP_DURATION: '60',
    MODRINTH_DOWNLOAD_DEPENDENCIES: 'required',
    MODRINTH_PROJECTS: [...w.mods.map(m => m.slug), ...(w.extras ?? []).filter(e => e.type === 'datapack').map(e => `datapack:${e.slug}`)].join(','),
    // Plugin servers (and the Forge+plugin hybrid, whose mods come from Modrinth) take uploads as plugins.
    [l.kind === 'mods' || w.modpack ? 'MODS' : 'PLUGINS']: jars,
  };
  if (w.modpack) env.MODRINTH_MODPACK = w.modpack;
  else env.VERSION = w.version;
  if (s.seed) env.SEED = s.seed;
  if (s.properties) env.CUSTOM_SERVER_PROPERTIES = s.properties;
  return Object.entries(env).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${v}`);
}

export async function startServer(w: Server) {
  if (process.env.EULA?.toUpperCase() !== 'TRUE') throw new Error('Minecraft-EULA nicht akzeptiert. Führe das install-Skript erneut aus.');
  reached.delete(w.id);
  await ensureImage(MC_IMAGE, p => pulling.set(w.id, p)).finally(() => pulling.delete(w.id));
  fs.mkdirSync(serverDir(w.id), { recursive: true });
  // Recreate every start so changed settings/mods land in the env.
  try { await docker.getContainer(cname(w.id)).remove({ force: true }); } catch { /* not there */ }
  const c = await docker.createContainer({
    name: cname(w.id),
    Image: MC_IMAGE,
    Tty: true,
    OpenStdin: true,
    Env: envFor(w),
    Labels: { 'mcserver.world': w.id },
    StopTimeout: 60,
    ExposedPorts: { '25565/tcp': {} },
    HostConfig: {
      Mounts: [{ Type: 'volume', Source: VOLUME, Target: '/data', VolumeOptions: { Subpath: `servers/${w.id}` } } as any],
      PortBindings: { '25565/tcp': [{ HostPort: String(w.port) }] },
      NetworkMode: NETWORK,
      RestartPolicy: { Name: 'no' },
    },
    NetworkingConfig: { EndpointsConfig: { [NETWORK]: { IPAMConfig: { IPv4Address: serverIp(w) } } } },
  });
  await c.start().catch((e: Error) => {
    if (/port is already allocated|address already in use|ports are not available/i.test(e.message)) throw new Error(`Port ${w.port} ist auf diesem PC schon belegt`);
    throw e;
  });
}

/** A server started before an update may sit on an older network; attach it so its playit tunnel reaches it. */
export async function ensureServerNetwork(w: Server) {
  const i = await inspect(cname(w.id));
  if (!i?.State.Running || i.NetworkSettings.Networks[NETWORK]) return;
  await docker.getNetwork(NETWORK).connect({ Container: cname(w.id), EndpointConfig: { IPAMConfig: { IPv4Address: serverIp(w) } } });
}

export async function stopServer(id: string) {
  const i = await inspect(cname(id));
  if (i?.State.Running) await docker.getContainer(cname(id)).stop({ t: 60 });
}

export async function removeServerContainer(id: string) {
  try { await docker.getContainer(cname(id)).remove({ force: true }); } catch { /* not there */ }
}

/** Runs a program in the server's container and returns its output. */
async function exec(id: string, cmd: string[]): Promise<string> {
  const ex = await docker.getContainer(cname(id)).exec({ Cmd: cmd, AttachStdout: true, AttachStderr: true, Tty: true });
  const stream = await ex.start({ hijack: true, stdin: false, Tty: true });
  let out = '';
  stream.on('data', (d: Buffer) => { out += d.toString(); });
  // Hijacked streams don't always emit 'end'; never let a stuck exec block backups.
  await new Promise(res => { stream.on('end', res); stream.on('close', res); setTimeout(() => { stream.destroy(); res(null); }, 15_000); });
  return out.replace(/\x1b\[[0-9;]*m/g, '').trim();
}

/** A console command, through itzg's rcon-cli. */
export const rcon = (id: string, command: string) => exec(id, ['rcon-cli', command]);

/** Players online, asked like a client's server list does: no RCON, so nothing lands in the log. */
export const onlineCount = async (id: string) => Number(await exec(id, ['mc-monitor', 'status', '-show-player-count'])) || 0;
