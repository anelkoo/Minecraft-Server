import { test } from 'node:test';
import assert from 'node:assert';
const { findConfig } = await import('../web/src/lib/config.ts');

const e = (name: string, dir = false) => ({ name, dir });

test('config: a plugin opens its own folder', () => {
  const list = [e('LuckPerms', true), e('EssentialsChat', true), e('Essentials', true), e('LuckPerms.jar')];
  assert.deepStrictEqual(findConfig(list, { slug: 'luckperms', title: 'LuckPerms' }, true), { dir: 'plugins/LuckPerms', filter: '', found: true });
  assert.equal(findConfig(list, { slug: 'essentials', title: 'Essentials' }, true).dir, 'plugins/Essentials');
  assert.deepStrictEqual(findConfig(list, { slug: 'chunky', title: 'Chunky' }, true), { dir: 'plugins', filter: '', found: false });
});

test('config: a mod opens config/ filtered to what starts with its name', () => {
  const list = [e('ferritecore-mixin.toml'), e('lithium.properties'), e('yosbr', true)];
  assert.deepStrictEqual(findConfig(list, { slug: 'ferrite-core', title: 'FerriteCore' }, false), { dir: 'config', filter: 'ferritecore', found: true });
  assert.equal(findConfig(list, { slug: 'fabric-api', title: 'Fabric API' }, false).found, false);
});
