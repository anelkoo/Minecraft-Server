import { test } from 'node:test';
import assert from 'node:assert';
import { quiet, quietStream } from './console.ts';

test('only the RCON thread lines disappear', () => {
  const text = '[11:28:26 INFO]: Thread RCON Client /0:0:0:0:0:0:0:1 shutting down\r\n[11:28:27 INFO]: Steve joined\r\n[11:28:36] [Server thread/INFO]: Thread RCON Client /127.0.0.1 started\r\n';
  assert.equal(quiet(text), '[11:28:27 INFO]: Steve joined\r\n');
});

test('a line split between two chunks is still caught', () => {
  let out = '';
  const push = quietStream(t => (out += t));
  for (const c of ['a\n[11:28:26 INFO]: Thread RCON Cli', 'ent /1 started\nb\n', '> ']) push(c);
  assert.equal(out, 'a\nb\n> ');
});
