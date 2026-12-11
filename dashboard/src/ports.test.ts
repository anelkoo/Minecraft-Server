import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
process.env.DATA_DIR = './.test-data/ports';
fs.mkdirSync('./.test-data/ports', { recursive: true });
// A servers.json from before servers had their own address.
fs.writeFileSync('./.test-data/ports/servers.json', JSON.stringify({ servers: [{ id: 'aaaaaa', name: 'Alt', port: 25565 }, { id: 'bbbbbb', name: 'Zwei', port: 25567 }] }));
const { state, freeIp, freePort, checkPort, portRange } = await import('./store.ts');

test('old servers keep their address, new ones get a free one', () => {
  assert.deepStrictEqual(state.servers.map(w => w.ip), [10, 12]);
  assert.equal(JSON.parse(fs.readFileSync('./.test-data/ports/servers.json', 'utf8')).servers[1].ip, 12);
  assert.equal(freeIp(), 11);
  fs.rmSync('./.test-data/ports', { recursive: true, force: true });
});

test('ports: automatic from the range, typed ones are checked', () => {
  assert.equal(freePort(), 25566);
  assert.deepStrictEqual(portRange('30000-30001'), [30000, 30001]);
  assert.deepStrictEqual(portRange('80-90'), [25565, 25800]);
  assert.deepStrictEqual(portRange('quatsch'), [25565, 25800]);
  assert.equal(checkPort('25570', 'aaaaaa'), 25570);
  assert.equal(checkPort(25565, 'aaaaaa'), 25565); // its own
  for (const p of [25567, 80, 70000, 8080, 'x', 25570.5]) assert.throws(() => checkPort(p, 'aaaaaa'), String(p));
});
