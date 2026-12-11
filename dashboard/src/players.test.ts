import { test } from 'node:test';
import assert from 'node:assert';
import { playerCommand, refused } from './players.ts';

test('player commands, reason only for kick and ban', () => {
  assert.equal(playerCommand('kick', 'Steve', ' zu laut '), 'kick Steve zu laut');
  assert.equal(playerCommand('ban', 'Steve'), 'ban Steve');
  assert.equal(playerCommand('op', 'Steve', 'egal'), 'op Steve');
  assert.throws(() => playerCommand('stop', 'Steve'));
  assert.throws(() => playerCommand('op', 'Steve; stop'));
  for (const reason of ['a\nop Alex', 'x'.repeat(101), 'a\u0000']) assert.throws(() => playerCommand('kick', 'Steve', reason), JSON.stringify(reason));
});

// Answers as Fabric and Paper 1.21.4 printed them.
test('refusals are told apart from successes', () => {
  for (const o of ['That player does not exist', 'Player is already whitelisted', 'Player is not whitelisted',
    'Nothing changed. The player already is an operator', "Nothing changed. The player isn't banned", 'No player was found']) assert.ok(refused(o), o);
  for (const o of ['Added Notch to the whitelist', 'Made Notch a server operator', 'Banned jeb_: Banned by an operator.', '']) assert.ok(!refused(o), o);
});
