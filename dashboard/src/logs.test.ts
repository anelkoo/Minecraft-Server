import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import { checkName, list, read } from './logs.ts';

test('logs: only Minecraft log names, nothing outside the folder', () => {
  assert.throws(() => checkName('../servers.json'));
  assert.throws(() => checkName('latest.log/../x'));
  assert.equal(checkName('2026-12-10-3.log.gz'), '2026-12-10-3.log.gz');
});

test('logs: list, read .gz, and only new bytes of latest.log', () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/mc-logs-`);
  fs.writeFileSync(`${dir}/2026-12-09-1.log.gz`, gzipSync('old line\n'));
  fs.writeFileSync(`${dir}/latest.log`, 'a\n');
  fs.writeFileSync(`${dir}/other.txt`, 'x');
  assert.deepStrictEqual(list(dir).map(f => f.file), ['latest.log', '2026-12-09-1.log.gz']);
  assert.equal(read(dir, '2026-12-09-1.log.gz').text, 'old line\n');
  const first = read(dir, 'latest.log');
  fs.appendFileSync(`${dir}/latest.log`, 'b\n');
  assert.deepStrictEqual(read(dir, 'latest.log', first.size), { text: 'b\n', from: 2, size: 4, cut: false });
  fs.writeFileSync(`${dir}/latest.log`, 'n\n'); // new start: shorter file, read from the beginning
  assert.deepStrictEqual(read(dir, 'latest.log', 4), { text: 'n\n', from: 0, size: 2, cut: false });
  fs.rmSync(dir, { recursive: true });
});
