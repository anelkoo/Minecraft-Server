import { test } from 'node:test';
import assert from 'node:assert';
import { playerCommand } from './players.ts';

test('player commands, reason only for kick and ban', () => {
  assert.equal(playerCommand('kick', 'Steve', ' zu laut '), 'kick Steve zu laut');
  assert.equal(playerCommand('ban', 'Steve'), 'ban Steve');
  assert.equal(playerCommand('op', 'Steve', 'egal'), 'op Steve');
  assert.throws(() => playerCommand('stop', 'Steve'));
  assert.throws(() => playerCommand('op', 'Steve; stop'));
  for (const reason of ['a\nop Alex', 'x'.repeat(101), 'a\u0000']) assert.throws(() => playerCommand('kick', 'Steve', reason), JSON.stringify(reason));
});
