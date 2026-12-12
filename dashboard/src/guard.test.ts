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

test('names from ALLOWED_HOSTS get in, on any port, but other pages on them do not', () => {
  const listed = ['192.168.1.5', 'mc.example.com', '[fd00::5]'];
  for (const host of ['192.168.1.5:8080', 'mc.example.com', '[fd00::5]:8080']) assert.ok(allowed({ host }, undefined, listed), host);
  assert.ok(allowed({ host: '192.168.1.5:8080', origin: 'http://192.168.1.5:8080' }, undefined, listed));
  assert.ok(allowed({ host: 'mc.example.com', origin: 'https://mc.example.com' }, undefined, listed));
  assert.ok(allowed({ host: 'localhost:8080', origin: 'https://mc.example.com' }, undefined, listed));
  for (const origin of ['http://192.168.1.5:3000', 'https://evil.example', 'null']) assert.ok(!allowed({ host: '192.168.1.5:8080', origin }, undefined, listed), origin);
  assert.ok(!allowed({ host: '192.168.1.6:8080' }, undefined, listed));
  assert.ok(!allowed({ host: '192.168.1.5:8080' }, undefined, []));
});
