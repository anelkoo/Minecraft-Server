import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as files from './files.ts';

const setup = () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'files-'));
  const root = path.join(tmp, 'server'), outside = path.join(tmp, 'outside');
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  // A junction needs no admin rights on Windows; elsewhere the type is ignored.
  fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
  return { root, outside };
};
const rejected = (fn: () => unknown) => assert.throws(fn, { status: 400 });

test('files: paths cannot leave the server folder', () => {
  const { root, outside } = setup();
  for (const p of ['../../etc/passwd', '..', 'a/../../x', path.join(outside, 'secret.txt'), 'link/secret.txt', 'link/new.txt', 'x\0']) {
    rejected(() => files.safe(root, p));
  }
  rejected(() => files.readText(root, '../outside/secret.txt'));
  rejected(() => files.write(root, '../outside/new.txt', Buffer.from('x')));
  rejected(() => files.create(root, '', '../x', false));
  rejected(() => files.remove(root, ['']));
  rejected(() => files.remove(root, ['../outside']));
  rejected(() => files.zip(root, ['link/secret.txt']));
  // Deleting the link removes the link, not what it points to.
  files.remove(root, ['link']);
  assert.ok(fs.existsSync(path.join(outside, 'secret.txt')));
});

test('files: create, edit, rename, zip, unzip, delete', async () => {
  const { root } = setup();
  files.create(root, '', 'config', true);
  files.write(root, 'config/a.toml', Buffer.from('x = 1\n'.repeat(100)));
  files.create(root, 'config', '.hidden', false);
  assert.equal(files.readText(root, 'config/a.toml').slice(0, 5), 'x = 1');
  files.rename(root, 'config/a.toml', 'b.toml');
  rejected(() => files.rename(root, 'config/b.toml', '.hidden'));
  assert.deepStrictEqual(files.list(root, 'config').map(e => e.name).sort(), ['.hidden', 'b.toml']);

  const chunks: Buffer[] = [];
  for await (const c of files.zip(root, ['config'])) chunks.push(c);
  files.create(root, '', 'out', true);
  files.write(root, 'out/c.zip', Buffer.concat(chunks));
  files.extract(root, 'out/c.zip');
  assert.equal(files.readText(root, 'out/config/b.toml'), 'x = 1\n'.repeat(100));

  files.remove(root, ['config', 'out']);
  assert.deepStrictEqual(files.list(root, '').map(e => e.name), ['link']);
});

test('files: a zip with ../ entries writes nothing', async () => {
  const { root, outside } = setup();
  const { zipOne } = await import('./mrpack.ts');
  fs.writeFileSync(path.join(root, 'evil.zip'), zipOne('../outside/evil.txt', Buffer.from('x')));
  rejected(() => files.extract(root, 'evil.zip'));
  fs.writeFileSync(path.join(root, 'link.zip'), zipOne('link/evil.txt', Buffer.from('x')));
  rejected(() => files.extract(root, 'link.zip'));
  assert.ok(!fs.existsSync(path.join(outside, 'evil.txt')));
});
