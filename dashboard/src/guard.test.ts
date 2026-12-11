import { test } from 'node:test';
import assert from 'node:assert';
import { allowed } from './guard.ts';

test('own page and scripts get in', () => {
  assert.ok(allowed({ host: 'localhost:8080' }));
  assert.ok(allowed({ host: '127.0.0.1:8080', origin: 'http://127.0.0.1:8080' }));
  assert.ok(allowed({ host: '[::1]:8080', origin: 'http://[::1]:8080' }));
});

test('foreign pages and rebound names stay out', () => {
  for (const origin of ['https://evil.example', 'null', 'http://localhost:3000']) assert.ok(!allowed({ host: 'localhost:8080', origin }), origin);
  for (const host of ['evil.example:8080', 'localhost.evil.example', undefined]) assert.ok(!allowed({ host }), String(host));
});

test('the tunnel address only while it is on, and only over https', () => {
  const host = 'abc.trycloudflare.com';
  assert.ok(allowed({ host, origin: `https://${host}` }, host));
  assert.ok(allowed({ host }, host));
  assert.ok(!allowed({ host }));
  assert.ok(!allowed({ host, origin: `http://${host}` }, host));
  assert.ok(!allowed({ host: 'evil.example', origin: 'https://evil.example' }, host));
  assert.ok(!allowed({ host: 'localhost:8080', origin: `https://${host}` }, host));
});
