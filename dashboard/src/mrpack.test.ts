import { test } from 'node:test';
import assert from 'node:assert';
import { crc32 } from 'node:zlib';
import { buildIndex, zipOne } from './mrpack.ts';

const file = (name: string) => ({ primary: true, filename: name, url: `https://cdn.modrinth.com/${name}`, size: 1, hashes: { sha1: 'a', sha512: 'b' } });
const versions: Record<string, any> = {
  create: { project_id: 'P1', version_type: 'release', files: [file('create.jar')], dependencies: [{ dependency_type: 'required', project_id: 'FAPI' }] },
  FAPI: { project_id: 'FAPI', version_type: 'release', files: [file('fabric-api.jar')], dependencies: [] },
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
