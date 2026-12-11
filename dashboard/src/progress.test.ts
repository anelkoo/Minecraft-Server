import { test } from 'node:test';
import assert from 'node:assert';
import { phaseOf, pullTracker, further } from './progress.ts';

// Lines as a Fabric server printed them.
const log = [
  '[init] Resolving type given FABRIC',
  '[mc-image-helper] 08:45:35.292 INFO  : Downloaded ./fabric-server-mc.1.21.4-loader.0.20.1-launcher.1.1.2.jar',
  '[08:48:36] [main/INFO]: Loading 43 mods:',
  '[13:53:08] [Server thread/INFO]: Preparing level "world"',
  '[13:53:09] [Worker-Main-3/INFO]: Preparing spawn area: 0%',
  '[13:53:09] [Worker-Main-3/INFO]: Preparing spawn area: 83%',
];

test('phase follows the log', () => {
  assert.equal(phaseOf(''), undefined);
  // A repeat start has the same setup lines but downloads nothing.
  assert.equal(phaseOf('[init] Resolving type given FABRIC\n[mc-image-helper] 11:00 INFO  : Created/updated 4 properties\n[init] Starting the Minecraft server...'), undefined);
  assert.deepStrictEqual(phaseOf(log.slice(0, 2).join('\n')), { phase: 'download' });
  assert.deepStrictEqual(phaseOf(log.slice(0, 3).join('\n')), { phase: 'mods' });
  assert.deepStrictEqual(phaseOf(log.slice(0, 4).join('\n')), { phase: 'world' });
  assert.deepStrictEqual(phaseOf(log.join('\n')), { phase: 'world', percent: 83 });
});

test('a scrolled-away line does not take the phase back', () => {
  assert.deepStrictEqual(further({ phase: 'mods' }, { phase: 'download' }), { phase: 'mods' });
  assert.deepStrictEqual(further({ phase: 'mods' }, undefined), { phase: 'mods' });
  assert.deepStrictEqual(further({ phase: 'mods' }, { phase: 'world' }), { phase: 'world' });
});

test('pull percentage sums the layers and never drops', () => {
  const t = pullTracker();
  const down = (id: string, current: number, total: number) => t({ id, status: 'Downloading', progressDetail: { current, total } });
  assert.equal(down('a', 50, 100), 50);
  assert.equal(down('b', 0, 300), 50); // a second layer appears
  assert.equal(t({ id: 'a', status: 'Extracting', progressDetail: { current: 100, total: 100 } }), 50);
  down('a', 100, 100);
  assert.equal(down('b', 300, 300), 100);
});
