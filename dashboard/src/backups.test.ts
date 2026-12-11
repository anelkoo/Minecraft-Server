import { test } from 'node:test';
import assert from 'node:assert';
process.env.DATA_DIR = './.test-data';
process.env.BACKUP_DIR = './.test-data/backups';
const { toDelete, checkFile, orphans } = await import('./backups.ts');
const { state } = await import('./store.ts');
const fs = await import('node:fs');
const { envFor } = await import('./docker.ts');

test('rotation: custom limits, 0 keeps everything', () => {
  const files = ['e', 'd', 'c', 'b', 'a'];
  assert.deepStrictEqual(toDelete(files, 3), ['b', 'a']);
  assert.deepStrictEqual(toDelete(files, 0), []);
  assert.deepStrictEqual(toDelete(files, 9), []);
});

test('rotation keeps the newest 10', () => {
  const files = Array.from({ length: 12 }, (_, i) => `b${12 - i}.tar.gz`);
  assert.deepStrictEqual(toDelete(files), ['b2.tar.gz', 'b1.tar.gz']);
  assert.deepStrictEqual(toDelete(files.slice(0, 3)), []);
});

test('backup file names cannot escape the folder', () => {
  assert.throws(() => checkFile('../x.tar.gz'));
  assert.equal(checkFile('2026-01-01T00-00-00-000Z.tar.gz'), '2026-01-01T00-00-00-000Z.tar.gz');
});

test('env: fabric server vs modpack server', () => {
  const w: any = { id: 'a', version: '1.21.4', memory: '3G', mods: [{ slug: 'lithium' }], clientMods: [], jars: ['x.jar'],
    settings: { difficulty: 'normal', mode: 'survival', seed: '', motd: 'Hi', maxPlayers: 10, pvp: true, whitelist: true, onlineMode: true } };
  const env = envFor(w);
  assert.ok(env.includes('TYPE=FABRIC') && env.includes('VERSION=1.21.4') && env.includes('MODRINTH_PROJECTS=lithium') && env.includes('MODS=/data/uploads/x.jar'));
  assert.ok(!env.some(e => e.startsWith('SEED=') || e.startsWith('CUSTOM_SERVER_PROPERTIES=')));
  assert.ok(envFor({ ...w, settings: { ...w.settings, properties: 'view-distance=16\nspawn-protection=0' } }).includes('CUSTOM_SERVER_PROPERTIES=view-distance=16\nspawn-protection=0'));
  const pack = envFor({ ...w, modpack: 'fabulously-optimized' });
  assert.ok(pack.includes('TYPE=MODRINTH') && pack.includes('MODRINTH_MODPACK=fabulously-optimized') && !pack.some(e => e.startsWith('VERSION=')));
});

test('orphans: backups of deleted servers only', () => {
  fs.rmSync('./.test-data/backups', { recursive: true, force: true });
  for (const id of ['aaaaaa', 'bbbbbb', 'cccccc']) fs.mkdirSync(`./.test-data/backups/${id}`, { recursive: true });
  fs.writeFileSync('./.test-data/backups/aaaaaa/x.tar.gz', '');
  fs.writeFileSync('./.test-data/backups/bbbbbb/x.tar.gz', ''); // still a server
  state.servers.push({ id: 'bbbbbb' } as any);                 // cccccc has no backups
  assert.deepStrictEqual(orphans().map(o => [o.id, o.count]), [['aaaaaa', 1]]);
  state.servers.pop();
  fs.rmSync('./.test-data/backups', { recursive: true, force: true });
});
