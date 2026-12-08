import { test } from 'node:test';
import assert from 'node:assert';
import { crc32 } from 'node:zlib';
import { buildIndex, zipOne, unzip, sortPack, incompatible } from './mrpack.ts';

const file = (name: string) => ({ primary: true, filename: name, url: `https://cdn.modrinth.com/${name}`, size: 1, hashes: { sha1: 'a', sha512: 'b' } });
const versions: Record<string, any> = {
  create: { project_id: 'P1', version_type: 'release', files: [file('create.jar')], dependencies: [{ dependency_type: 'required', project_id: 'FAPI' }] },
  FAPI: { project_id: 'FAPI', version_type: 'release', files: [file('fabric-api.jar')], dependencies: [] },
  iris: { project_id: 'IRIS', version_type: 'release', files: [file('iris.jar')], dependencies: [{ dependency_type: 'required', project_id: 'sodium' }] },
  bsl: { project_id: 'BSL', version_type: 'release', files: [file('bsl.zip')], dependencies: [] },
  fresh: { project_id: 'FRESH', version_type: 'release', files: [file('fresh.zip')], dependencies: [] },
  terralith: { project_id: 'TERRA', version_type: 'release', files: [file('terralith.zip')], dependencies: [] },
  sodium: { project_id: 'P2', version_type: 'release', files: [file('sodium.jar')], dependencies: [{ dependency_type: 'required', project_id: 'FAPI' }] },
};
const get = async (url: string) => url.includes('fabricmc')
  ? [{ version: '0.17.0', stable: true }]
  : [versions[decodeURIComponent(url.split('/project/')[1].split('/')[0])]];

test('pack holds required and optional mods plus dependencies once', async () => {
  const w: any = { name: 'Test', version: '1.21.4', mods: [{ slug: 'create', clientToo: true }, { slug: 'lithium' }], clientMods: [{ slug: 'sodium' }] };
  const idx = await buildIndex(w, get);
  assert.deepStrictEqual(idx.files.map(f => [f.path, f.env.client]),
    [['mods/create.jar', 'required'], ['mods/sodium.jar', 'optional'], ['mods/fabric-api.jar', 'required']]);
  assert.deepStrictEqual(idx.dependencies, { minecraft: '1.21.4', 'fabric-loader': '0.17.0' });
});

test('shaders bring iris, packs land in their folders, datapacks stay on the server', async () => {
  const w: any = { name: 'T', version: '1.21.1', mods: [], clientMods: [],
    extras: [{ slug: 'bsl', type: 'shader' }, { slug: 'fresh', type: 'resourcepack' }, { slug: 'terralith', type: 'datapack' }] };
  const idx = await buildIndex(w, get);
  assert.deepStrictEqual(idx.files.map(f => f.path),
    ['mods/iris.jar', 'shaderpacks/bsl.zip', 'resourcepacks/fresh.zip', 'mods/sodium.jar', 'mods/fabric-api.jar']);
});

test('mods-only export leaves out shaders, resource packs and iris', async () => {
  const w: any = { name: 'T', version: '1.21.1', mods: [{ slug: 'create', clientToo: true }], clientMods: [],
    extras: [{ slug: 'bsl', type: 'shader' }, { slug: 'fresh', type: 'resourcepack' }] };
  const idx = await buildIndex(w, get, true);
  assert.deepStrictEqual(idx.files.map(f => f.path), ['mods/create.jar', 'mods/fabric-api.jar']);
});

test('no friend mods is an error', async () => {
  await assert.rejects(buildIndex({ mods: [{ slug: 'lithium' }], clientMods: [] } as any, get));
});

test('zip entry is readable', () => {
  const data = Buffer.from('{"a":1}');
  const z = zipOne('modrinth.index.json', data);
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  assert.equal(z.readUInt32LE(14), crc32(data));
  assert.equal(z.subarray(30, 49).toString(), 'modrinth.index.json');
  assert.equal(z.subarray(49, 56).toString(), '{"a":1}');
  assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50);
});

test('unzip reads stored and deflated entries', () => {
  assert.equal(unzip(zipOne('a.json', Buffer.from('{"x":1}'))).get('a.json')!().toString(), '{"x":1}');
  // made with Python zipfile, ZIP_DEFLATED
  const z = unzip(Buffer.from('UEsDBBQAAAAIAEsGh12FdVioHwAAAE4AAAATAAAAbW9kcmludGguaW5kZXguanNvbqtWykvMTVWyUgpJLS5R0lFKy8xJLVayio6trSZDBgBQSwMEFAAAAAgASwaHXeBx4kEJAAAABwAAABgAAABvdmVycmlkZXMvbW9kcy9leHRyYS5qYXLzcgxycQxxBABQSwECFAAUAAAACABLBoddhXVYqB8AAABOAAAAEwAAAAAAAAAAAAAAgAEAAAAAbW9kcmludGguaW5kZXguanNvblBLAQIUABQAAAAIAEsGh13gceJBCQAAAAcAAAAYAAAAAAAAAAAAAACAAVAAAABvdmVycmlkZXMvbW9kcy9leHRyYS5qYXJQSwUGAAAAAAIAAgCHAAAAjwAAAAAA', 'base64'));
  assert.deepStrictEqual([...z.keys()], ['modrinth.index.json', 'overrides/mods/extra.jar']);
  assert.equal(z.get('overrides/mods/extra.jar')!().toString(), 'JARDATA');
  assert.equal(JSON.parse(z.get('modrinth.index.json')!().toString().slice(0, 26)).name, 'Test');
});

test('pack files land in the right lists', async () => {
  const f = (path: string, sha1: string, env?: any) => ({ path, hashes: { sha1 }, env, downloads: [`https://x/${path}`] });
  const index = { files: [
    f('mods/bop.jar', 'h1'), f('mods/sodium.jar', 'h2', { client: 'required', server: 'unsupported' }),
    f('mods/lithium.jar', 'h3', { client: 'optional', server: 'required' }), f('shaderpacks/bsl.zip', 'h4'),
    f('resourcepacks/fresh.zip', 'h5'), f('mods/iris.jar', 'h6'), f('mods/private.jar', 'none'), f('resourcepacks/own.zip', 'none'),
  ] };
  const api = async (url: string) => url.includes('version_files')
    ? Object.fromEntries(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h, i) => [h, { project_id: `P${i}` }]))
    : ['bop', 'sodium', 'lithium', 'bsl', 'fresh', 'iris'].map((s, i) => ({ id: `P${i}`, slug: s, title: s.toUpperCase(),
      client_side: 'required', server_side: s === 'iris' ? 'unsupported' : 'required' }));
  const r = await sortPack(index, api);
  assert.deepStrictEqual(r.mods.map(m => [m.slug, m.clientToo]), [['bop', true], ['lithium', false]]);
  assert.deepStrictEqual(r.clientMods.map(m => m.slug), ['sodium', 'iris']); // iris: no env in the pack, Modrinth says client-only
  assert.deepStrictEqual(r.extras.map(e => [e.slug, e.type]), [['bsl', 'shader'], ['fresh', 'resourcepack']]);
  assert.deepStrictEqual(r.jars, [{ name: 'private.jar', url: 'https://x/mods/private.jar' }]);
  assert.deepStrictEqual(r.skipped, ['resourcepacks/own.zip']);
});

test('incompatible: no file for the version, or a required dependency without one', async () => {
  const v = (deps: string[] = []) => [{ version_type: 'release', dependencies: deps.map(project_id => ({ dependency_type: 'required', project_id })) }];
  // multi: a Fabric+NeoForge file whose NeoForge-only dependency (KLF) doesn't count on Fabric.
  const has: Record<string, any[]> = { ok: v(['FAPI']), FAPI: v(), parent: v(['vR1sZl']), vR1sZl: [], old: [], fresh: v(), multi: v(['KLF']), KLF: [] };
  const urls: string[] = [];
  const get = async (url: string) => {
    urls.push(url);
    const id = decodeURIComponent(url.split('/project/')[1].split('/')[0].split('?')[0]);
    return url.includes('/version?') ? has[id] : { title: id === 'vR1sZl' ? 'Kleine Lib' : id, loaders: id === 'KLF' ? ['neoforge'] : ['fabric'] };
  };
  const r = await incompatible([{ slug: 'ok' }, { slug: 'multi' }, { slug: 'parent' }, { slug: 'old' }, { slug: 'fresh', type: 'resourcepack' }], '26.3', get);
  assert.deepStrictEqual(r, [{ slug: 'parent', missing: 'Kleine Lib' }, { slug: 'old', missing: undefined }]);
  assert.ok(urls.some(u => u.includes('/project/fresh/version?loaders=%5B%22minecraft%22%5D')));
  // On the server itzg fails on the NeoForge-only dependency, so there it counts.
  assert.deepStrictEqual(await incompatible([{ slug: 'multi' }], '26.3', get, true), [{ slug: 'multi', missing: 'KLF' }]);
});

test('export skips a dependency that only exists for another loader', async () => {
  const rel = (id: string, deps: string[] = []) => [{ project_id: id, version_type: 'release', files: [file(`${id}.jar`)], dependencies: deps.map(project_id => ({ dependency_type: 'required', project_id })) }];
  const has: Record<string, any[]> = { zoomify: rel('Z', ['1vrSzlao', 'FLK']), '1vrSzlao': [], FLK: rel('FLK') };
  const get = async (url: string) => url.includes('fabricmc') ? [{ version: '0.17.0', stable: true }]
    : url.includes('/version?') ? has[decodeURIComponent(url.split('/project/')[1].split('/')[0])]
    : { title: 'KotlinLangForge', loaders: ['forge', 'neoforge'] };
  const idx = await buildIndex({ name: 'T', version: '26.3', mods: [], clientMods: [{ slug: 'zoomify' }] } as any, get);
  assert.deepStrictEqual(idx.files.map(f => f.path), ['mods/Z.jar', 'mods/FLK.jar']);
});

test('incompatible: pack files are looked up in bulk by hash, dependencies in the pack too', async () => {
  const urls: string[] = [];
  const get = async (url: string, body?: any) => {
    urls.push(url);
    if (url.endsWith('/version_files/update')) return { h1: { project_id: 'A', dependencies: [{ dependency_type: 'required', project_id: 'B' }] } };
    return url.includes('/version?') ? [] : { title: 'Bee', loaders: ['fabric'] };
  };
  const refs = new Map([['a', { id: 'A', sha1: 'h1' }], ['b', { id: 'B', sha1: 'h2' }]]);
  const r = await incompatible([{ slug: 'a' }, { slug: 'b' }], '26.3', get, true, refs);
  assert.deepStrictEqual(r, [{ slug: 'a', missing: 'Bee' }, { slug: 'b', missing: undefined }]);
  assert.ok(!urls.some(u => u.includes('/version?')), 'no per-project requests');
});
