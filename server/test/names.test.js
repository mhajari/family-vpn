'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { appOf, matcher, bare } = require('../names.js');

test('finds the app from a name or an address', () => {
  assert.equal(appOf('web.whatsapp.com'), 'WhatsApp');
  assert.equal(appOf('149.154.167.50'), 'Telegram');
  assert.equal(appOf('[2a03:2880::1]'), 'WhatsApp / Facebook');
  assert.equal(appOf('notwhatsapp.com'), '');
  assert.equal(bare('[::1]'), '::1');
});

const person = 'from 203.0.113.5:5000 accepted tcp:192.0.2.10:443 [vless -> direct] email: u1';
const asked = '[7] proxy/vless/inbound: received request for tcp:192.0.2.10:443';
const named = '[7] app/dispatcher: taking detour [direct] for [tcp:example.com:443]';

test('joins the person and the site name in either order', () => {
  for (const lines of [[asked, named, person], [person, asked, named]]) {
    const seen = [];
    const read = matcher((x) => seen.push(x));
    lines.forEach(read);
    assert.deepEqual(seen, [{ id: 'u1', site: 'example.com', result: 'direct' }]);
  }
});

test('reports the address when no name comes', async () => {
  const seen = [];
  matcher((x) => seen.push(x), 10)(person);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(seen, [{ id: 'u1', site: '192.0.2.10', result: 'direct' }]);
});
