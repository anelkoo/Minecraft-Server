import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as files from './files.ts';
import { unzip } from './mrpack.ts';
import * as packs from './packfiles.ts';

async function zip(entries: Record<string, string>) {
  const out: Buffer[] = [];
  for await (const c of files.zipChunks(Object.entries(entries).map(([name, text]) => ({ name, data: Buffer.from(text) })))) out.push(c);
  return Buffer.concat(out);
}

test('own packs: stored where they work, handed to friends, removed for real', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
  fs.writeFileSync(`${dir}/server.properties`, 'level-name=insel\n');
  const w: any = {};
  packs.add(w, dir, 'My Data.zip', await zip({ 'pack.mcmeta': '{}', 'data/a/b.json': '{}' }));
  packs.add(w, dir, 'res.zip', await zip({ 'pack.mcmeta': '{}', 'assets/a/b.png': 'x' }));
  packs.add(w, dir, 'sh.zip', await zip({ 'shaders/a.fsh': 'x' }), 'shader');
  assert.deepStrictEqual(w.ownPacks.map((p: any) => p.type), ['datapack', 'resourcepack', 'shader']);
  assert.ok(fs.existsSync(`${dir}/insel/datapacks/My Data.zip`));

  const friends = packs.overrides(w, dir);
  assert.deepStrictEqual(friends.map(f => f.name), ['overrides/resourcepacks/res.zip', 'overrides/shaderpacks/sh.zip']);
  const out: Buffer[] = [];
  for await (const c of files.zipChunks(friends)) out.push(c);
  assert.deepStrictEqual([...unzip(Buffer.concat(out)).keys()], friends.map(f => f.name));

  packs.remove(w, dir, 'datapack', 'My Data.zip');
  assert.ok(!fs.existsSync(`${dir}/insel/datapacks/My Data.zip`));
  const rejected = async (name: string, data: Buffer, type?: string) => assert.throws(() => packs.add(w, dir, name, data, type), { status: 400 });
  await rejected('../x.zip', await zip({ 'shaders/a': 'x' }));
  await rejected('x.zip', Buffer.from('nope'));
  await rejected('x.zip', await zip({ 'folder/pack.mcmeta': '{}' }));
  await rejected('x.zip', await zip({ 'shaders/a': 'x' }), 'datapack');
});
