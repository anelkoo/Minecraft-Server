import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
const dir = fs.mkdtempSync(`${os.tmpdir()}/mc-store-`);
process.env.DATA_DIR = dir;
const { migrate } = await import('./store.ts');

test('migrate: worlds.json and worlds/ become servers.json and servers/', () => {
  fs.mkdirSync(`${dir}/worlds/abc123`, { recursive: true });
  fs.writeFileSync(`${dir}/worlds/abc123/level.dat`, 'x');
  fs.writeFileSync(`${dir}/worlds.json`, JSON.stringify({ worlds: [{ id: 'abc123' }] }));
  migrate();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(`${dir}/servers.json`, 'utf8')), { servers: [{ id: 'abc123' }] });
  assert.ok(fs.existsSync(`${dir}/servers/abc123/level.dat`));
  assert.ok(!fs.existsSync(`${dir}/worlds.json`) && !fs.existsSync(`${dir}/worlds`));
  assert.ok(fs.existsSync(`${dir}/worlds.json.bak`));
  migrate(); // second run changes nothing
  assert.ok(fs.existsSync(`${dir}/servers/abc123/level.dat`));
  fs.rmSync(dir, { recursive: true });
});
