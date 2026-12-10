// Every German text in the web UI and every message of this server needs an English version in web/src/lib/en.ts.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
const { default: EN } = await import('../web/src/lib/en.ts');
const { setLang, t, tr } = await import('../web/src/lib/i18n.ts');

const files = (dir: string, re: RegExp): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? files(path.join(dir, e.name), re) : re.test(e.name) ? [path.join(dir, e.name)] : []);
const unescape = (s: string) => s.replace(/\\n/g, '\n').replace(/\\'/g, "'");

test('i18n: every t() text in the web UI has an English version', () => {
  const missing = files('web/src', /\.tsx?$/).flatMap(f => {
    const src = fs.readFileSync(f, 'utf8');
    return [...src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g), ...src.matchAll(/experimental: '((?:[^'\\]|\\.)*)'/g)]
      .map(m => unescape(m[1])).filter(k => !(k in EN)).map(k => `${f}: ${k}`);
  });
  assert.deepStrictEqual(missing, []);
});

test('i18n: every error message of the server is translated, values included', () => {
  setLang('en');
  const internal = /^(\$\{url\}|playit )/; // technical, not meant for players
  const missing = files('src', /^(?!.*\.test\.ts$).*\.ts$/).flatMap(f =>
    [...fs.readFileSync(f, 'utf8').matchAll(/(?:bad|Error)\((['`])((?:(?!\1)[^\\]|\\.)*)\1/g)]
      .map(m => m[2]).filter(m => !internal.test(m))
      .map(m => m.replace(/\$\{[^}]*\}/g, 'X'))
      .filter(m => tr(m) === m).map(m => `${f}: ${m}`));
  assert.deepStrictEqual(missing, []);
  assert.equal(tr('Server ist gerade beschäftigt (starting)'), 'Server is busy (starting)');
  assert.equal(t('{n} Spieler', { n: 3 }), '3 players');
  setLang('de');
  assert.equal(tr('Server läuft nicht'), 'Server läuft nicht');
});
