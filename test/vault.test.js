'use strict';
const { test } = require('node:test'); const assert = require('node:assert/strict');
const { createVault } = require('../src/vault');
function fake() {
  const items = [{ kind: 'lecture', batchId: 'b', id: 'l1', msg: '10', bk: '' }, { kind: 'lecture', batchId: 'b', id: 'l2', msg: '11', bk: '' }, { kind: 'note', batchId: 'b', id: 'n1', msg: '12', bk: '' }];
  const content = { listMedia: () => items.map((x) => ({ ...x })), setMediaIds: (b, id, p) => { const x = items.find((i) => i.id === id); if (p.msg) x.msg = p.msg; if (p.bk) x.bk = p.bk; return true; } };
  let n = 100; const calls = []; let fail429 = 1;
  const vtg = { call: async (m, body) => { calls.push(body); if (fail429-- > 0) { const e = new Error('429'); e.code = 429; e.retryAfter = 1; throw e; } return { message_id: ++n }; } };
  return { items, content, vtg, calls };
}
const wait = async (v) => { for (let i = 0; i < 200 && v.stats().job.running; i++) await new Promise((r) => setTimeout(r, 5)); };
test('vault: mirror on upload, backfill, then restore into storage', async () => {
  const f = fake(); const v = createVault({ content: f.content, vtg: f.vtg, storage: '-1001', backup: '-1002', sleep: async () => {}, gapMs: 0 });
  assert.equal(v.enabled, true);
  const bk = await v.mirror('10'); assert.ok(bk); assert.equal(f.calls[0].chat_id, '-1002'); assert.equal(f.calls[0].from_chat_id, '-1001', 'copies storage -> backup (retried after 429)');
  v.backfill(); await wait(v); let s = v.stats(); assert.equal(s.withBackup, 3); assert.equal(s.missing, 0); assert.equal(s.job.done, 3);
  const before = f.items.map((i) => i.msg); const bks = f.items.map((i) => i.bk);
  v.restore(); await wait(v); s = v.stats(); assert.equal(s.job.done, 3); assert.equal(s.job.failed, 0);
  assert.notDeepEqual(f.items.map((i) => i.msg), before, 'lectures now point to fresh storage messages'); assert.deepEqual(f.items.map((i) => i.bk), bks, 'vault copies are kept');
  assert.equal(f.calls.at(-1).chat_id, '-1001'); assert.equal(f.calls.at(-1).from_chat_id, '-1002');
});
test('vault: disabled without a backup channel; mirror never throws', async () => {
  const f = fake(); const v = createVault({ content: f.content, vtg: f.vtg, storage: '-1001', backup: '' });
  assert.equal(v.enabled, false); assert.equal(await v.mirror('10'), ''); assert.throws(() => v.restore(), /not set up/);
  const bad = createVault({ content: f.content, vtg: { call: async () => { throw new Error('boom'); } }, storage: 's', backup: 'b', log: () => {} }); assert.equal(await bad.mirror('1'), '');
});
