import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
process.env.DATA_DIR = './.test-data';
const { parse, neoforgeMc, switchLoader, moveFiles, toVanillaLayout } = await import('./loaders.ts');
const { envFor } = await import('./docker.ts');

const server = (extra: object = {}): any => ({
  id: 'a', version: '1.21.4', memory: '3G', mods: [{ slug: 'lithium', title: 'Lithium' }], clientMods: [{ slug: 'sodium', title: 'Sodium' }], jars: ['x.jar'],
  settings: { difficulty: 'normal', mode: 'survival', seed: '', motd: 'Hi', maxPlayers: 10, pvp: true, whitelist: true, onlineMode: true }, ...extra,
});

test('env per software', () => {
  const env = (loader: string) => envFor(server({ loader }));
  assert.ok(env('forge').includes('TYPE=FORGE') && env('forge').includes('MODS=/data/uploads/x.jar'));
  assert.ok(env('neoforge').includes('TYPE=NEOFORGE'));
  const paper = env('paper');
  assert.ok(paper.includes('TYPE=PAPER') && paper.includes('PLUGINS=/data/uploads/x.jar') && !paper.some(e => e.startsWith('MODS=')));
  assert.ok(env('spigot').includes('BUILD_FROM_SOURCE=true') && !env('paper').some(e => e.startsWith('BUILD_FROM_SOURCE')));
  assert.ok(env('magma').includes('TYPE=KETTING') && env('magma').includes('PLUGINS=/data/uploads/x.jar'));
  assert.ok(envFor(server()).includes('TYPE=FABRIC')); // old servers without loader
});

test('version lists from each API', () => {
  assert.deepStrictEqual(parse.paper({ versions: { '26.1': ['26.1.2', '26.1.1'], '1.21': ['1.21.11', '1.21.11-rc3', '1.21.4'] } }), ['26.1.2', '26.1.1', '1.21.11', '1.21.4']);
  assert.deepStrictEqual(parse.purpur({ versions: ['1.20.4', '1.21', '1.21.4'] }), ['1.21.4', '1.21', '1.20.4']);
  assert.deepStrictEqual(parse.forge({ promos: { '1.20.1-latest': 'a', '1.20.1-recommended': 'b', '1.21.4-latest': 'c' } }), ['1.21.4', '1.20.1']);
  assert.deepStrictEqual(parse.mojang({ versions: [{ id: '1.21.4', type: 'release' }, { id: '25w01a', type: 'snapshot' }] }), ['1.21.4']);
  assert.deepStrictEqual(parse.neoforge('<version>21.1.268</version><version>21.0.5</version><version>26.3.0.118</version><version>26.1.2.4</version><version>26.4.0.1-beta</version>'),
    ['26.3', '26.1.2', '1.21.1', '1.21']);
  assert.equal(neoforgeMc('20.4.80'), '1.20.4');
});

test('switching parks what does not fit and brings it back', () => {
  const w = server({ packs: [{ name: 'P' }] });
  const r = switchLoader(w, 'paper', '1.21.4', new Set());
  assert.deepStrictEqual(r.parked, ['Lithium', 'x.jar']); // friends still use Fabric client mods on Paper
  assert.ok(w.loader === 'paper' && !w.mods.length && w.clientMods.length === 1 && !w.jars.length && !w.packs.length);
  w.mods.push({ slug: 'luckperms', title: 'LuckPerms' });
  // Paper -> Purpur: plugins that run there stay.
  switchLoader(w, 'purpur', '1.21.4', new Set(['luckperms']));
  assert.deepStrictEqual(w.mods.map((m: any) => m.slug), ['luckperms']);
  const back = switchLoader(w, 'fabric', '1.21.4', new Set());
  assert.deepStrictEqual(back.restored, ['Lithium', 'x.jar']);
  assert.deepStrictEqual([w.mods, w.clientMods, w.jars, w.packs], [[{ slug: 'lithium', title: 'Lithium' }], [{ slug: 'sodium', title: 'Sodium' }], ['x.jar'], [{ name: 'P' }]]);
  assert.ok(w.stash.purpur && !w.stash.fabric);
  // Fabric -> Forge: client mods need Forge versions, so they park too.
  assert.deepStrictEqual(switchLoader(w, 'forge', '1.21.4', new Set()).parked, ['Lithium', 'Sodium', 'x.jar']);
});

test('files: mods parked, nether and end back into world/', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/mc-`);
  for (const d of ['mods', 'plugins/LuckPerms', 'world_nether/DIM-1/region', 'world_the_end/DIM1', 'world/DIM1']) fs.mkdirSync(`${dir}/${d}`, { recursive: true });
  fs.writeFileSync(`${dir}/mods/a.jar`, '');
  fs.writeFileSync(`${dir}/plugins/lp.jar`, '');
  fs.writeFileSync(`${dir}/.modrinth-manifest.json`, '{}');
  moveFiles(dir, 'magma', 'forge');
  assert.ok(fs.existsSync(`${dir}/mods.magma/a.jar`) && fs.existsSync(`${dir}/plugins.magma/lp.jar`) && !fs.existsSync(`${dir}/.modrinth-manifest.json`));
  assert.ok(fs.existsSync(`${dir}/plugins/LuckPerms`)); // plugin data stays for the way back
  assert.ok(fs.existsSync(`${dir}/world/DIM-1/region`) && fs.existsSync(`${dir}/world/DIM1`));
  assert.ok(fs.readdirSync(`${dir}/world`).some(f => f.startsWith('DIM1.alt-'))); // existing end kept, not deleted
  toVanillaLayout(dir); // nothing left to move: no error
  fs.rmSync(dir, { recursive: true });
});
