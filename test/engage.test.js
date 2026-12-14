'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const { boot, closeAll } = require('./helpers');
test.afterEach(closeAll);
const owner = { id: 1000, first_name: 'Owner' };
async function setCfg(t, o) { const cur = (await t.call(owner, 'GET', '/api/admin/config')).json.data; const r = await t.call(owner, 'PATCH', '/api/admin/config', { ...cur, ...o }); return r; }
test('premium reminder 3d + 1d once; goal message once; weekly report; analytics', async () => {
  const t = await boot({ start: Date.parse('2026-11-28T10:00:00Z') }); const u = t.user(1); await t.reg(u); const id = String(u.id);
  t.app.pay.grantAdFree(id, 3, 'razorpay'); t.tg.clear(); await t.app.engage.premiumTick(); await t.app.engage.premiumTick();
  let m = t.tg.of('sendMessage').filter((x) => String(x.chat_id) === id); assert.equal(m.length, 1); assert.match(m[0].text, /3 days|less than/);
  t.clock.t += 2.2 * 864e5; t.tg.clear(); await t.app.engage.premiumTick(); m = t.tg.of('sendMessage').filter((x) => String(x.chat_id) === id); assert.equal(m.length, 1); assert.match(m[0].text, /24 hours/);
  t.app.pay.grantAdFree(String(t.user(2).id), 3, 'champion'); await t.reg(t.user(2)); t.tg.clear(); await t.app.engage.premiumTick(); assert.equal(t.tg.of('sendMessage').filter((x) => String(x.chat_id) === String(t.user(2).id)).length, 0, 'champion prize is not a renewal');
  const day = new Date(t.clock.t + 19800000).toISOString().slice(0, 10); t.app.db.sqlite.prepare('INSERT INTO study_day(userId,day,subject,seconds) VALUES(?,?,?,?)').run(id, day, 'FR', 5 * 3600);
  t.tg.clear(); await t.app.engage.goalTick(); await t.app.engage.goalTick(); m = t.tg.of('sendMessage').filter((x) => String(x.chat_id) === id); assert.equal(m.length, 1); assert.match(m[0].text, /Daily goal reached/);
  t.tg.clear(); const n = await t.app.engage.weekly(day); assert.ok(n >= 1); assert.match(t.tg.of('sendMessage')[0].text, /Your week in study/); assert.equal(await t.app.engage.weekly(day), 0);
  const ar = await t.call(owner, 'GET', '/api/admin/engage/analytics?days=7'); assert.equal(ar.status, 200, JSON.stringify(ar.json)); const a = ar.json.data; assert.equal(a.days.length, 7); assert.ok(a.totalUsers >= 2);
});
test('lecture problem report → log group, Fixed button, staff reply forwarded', async () => {
  const t = await boot({ start: Date.parse('2026-11-28T10:00:00Z') }); const u = t.user(3); await t.reg(u); const id = String(u.id);
  let r = await t.call(u, 'POST', '/api/app/report', { lectureId: 'x', title: 'FR Ch1 L1', kind: 'video' }); assert.equal(r.status, 503, 'not set up');
  const cfg = t.app.service.config;
  const cur = cfg.get(); if (cur.reportChatId !== '-1001') { const rr = await setCfg(t, { reportChatId: '-1001' }); assert.equal(rr.status, 200); }
  t.tg.clear(); r = await t.call(u, 'POST', '/api/app/report', { lectureId: 'x', title: 'FR Ch1 L1', kind: 'video', note: 'black screen' }); assert.equal(r.status, 200);
  await new Promise((s) => setTimeout(s, 20)); const g = t.tg.of('sendMessage').find((x) => String(x.chat_id) === '-1001'); assert.ok(g, 'sent to group'); assert.match(g.text, /black screen/); assert.match(JSON.stringify(g.reply_markup), /lr:fix:/);
  const rid = JSON.parse(JSON.stringify(g.reply_markup)).inline_keyboard[0][0].callback_data.split(':')[2];
  t.tg.clear(); const used = t.app.engage.onUpdate({ callback_query: { id: 'q1', data: 'lr:fix:' + rid, from: { id: 1000, first_name: 'Owner' }, message: { chat: { id: -1001 }, message_id: 5 } } }); assert.equal(used, true);
  await new Promise((s) => setTimeout(s, 20)); assert.match(t.tg.of('sendMessage').find((x) => String(x.chat_id) === id).text, /Fixed/);
  const x = t.app.engage.onUpdate({ callback_query: { id: 'q2', data: 'lr:fix:' + rid, from: { id: 5, first_name: 'Stu' }, message: { chat: { id: -1001 }, message_id: 5 } } }); assert.equal(x, true);
});
test('Telegram web-app script is served from our own domain (cached) and the app page starts without waiting for telegram.org', async () => {
  const { createApp } = require('../server'); let calls = 0; const body = '/* Telegram */' + 'x'.repeat(2500) + 'Telegram.WebApp';
  const app = createApp({ dbFile: ':memory:', sleep: async () => {}, fetchImpl: async () => { calls++; return { ok: true, text: async () => body }; }, config: { botToken: '1:x', ownerId: '1', mode: 'off', port: 0, publicUrl: 'https://app.example.com' } });
  const port = await app.start(); try {
    const r = await fetch(`http://127.0.0.1:${port}/shared/twa.js`); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /javascript/); assert.equal(await r.text(), body);
    await fetch(`http://127.0.0.1:${port}/shared/twa.js`); assert.equal(calls, 1, 'cached');
    const h = await (await fetch(`http://127.0.0.1:${port}/app/`)).text(); assert.ok(!/src="https:\/\/telegram\.org/.test(h), 'no blocking third-party script'); assert.match(h, /var V = 'v92'/); assert.match(h, /shared\/twa\.js/);
  } finally { await app.stop(); }
});
test('app extras reach the app: maintenance, ICAI link, FAQ', async () => {
  const t = await boot({ start: Date.parse('2026-11-28T10:00:00Z') }); const u = t.user(9); await t.reg(u);
  let me = (await t.call(u, 'GET', '/api/app/me')).json.data; assert.equal(me.config.maintenance, null); assert.deepEqual(me.config.faq, []);
  const r = await setCfg(t, { maintenanceOn: true, maintenanceText: 'Back soon', icaiLink: 'https://t.me/icai_news', faqText: 'How do I get access? | Open Access tab\nbad line without bar' }); assert.equal(r.status, 200);
  me = (await t.call(u, 'GET', '/api/app/me')).json.data; assert.equal(me.config.maintenance, 'Back soon'); assert.equal(me.config.icaiLink, 'https://t.me/icai_news'); assert.deepEqual(me.config.faq, [{ q: 'How do I get access?', a: 'Open Access tab' }]);
});
test('exam week: only students with their OWN exam near can claim, once a day', async () => {
  const t = await boot({ start: Date.parse('2026-11-28T10:00:00Z') }); const { createExtras } = require('../src/extras'); const u = String(t.user(20).id); await t.reg(t.user(20));
  let days = 30; const granted = []; const ex = createExtras({ db: t.app.db, store: t.app.store, study: t.app.study, pay: { grantAdFree: (id, d, s) => granted.push([id, d, s]) }, planner: { view: () => ({ daysToExam: days }) }, cfg: () => t.app.service.config.get(), now: () => t.clock.t });
  assert.equal(ex.examWeek(u).active, false); assert.throws(() => ex.claimExamWeek(u), /opens 10 days/); days = 6; assert.equal(ex.examWeek(u).active, true);
  ex.claimExamWeek(u); assert.deepEqual(granted[0], [u, 1, 'examweek']); assert.throws(() => ex.claimExamWeek(u), /already claimed/); t.clock.t += 864e5; ex.claimExamWeek(u); assert.equal(granted.length, 2);
  const noPlan = createExtras({ db: t.app.db, store: t.app.store, study: t.app.study, pay: { grantAdFree() {} }, planner: { view: () => null }, cfg: () => ({}), now: () => t.clock.t }); assert.equal(noPlan.examWeek(u).active, false);
});
test('study buddy + group battle + doubt box + festival/tour/tiers config', async () => {
  const t = await boot({ start: Date.parse('2026-12-10T10:00:00Z') }); const a = t.user(30), b = t.user(31); await t.reg(a); await t.reg(b);
  assert.equal((await t.call(b, 'GET', '/api/app/buddies?level=intermediate')).json.data.items.length, 0);
  assert.equal((await t.call(a, 'POST', '/api/app/buddies/seek', { on: true, level: 'intermediate', note: 'FR evenings' })).status, 200);
  const l = (await t.call(b, 'GET', '/api/app/buddies?level=intermediate')).json.data; assert.equal(l.items.length, 1); assert.equal(l.items[0].note, 'FR evenings');
  t.tg.clear(); const inv = await t.call(b, 'POST', '/api/app/buddies/invite', { id: String(a.id) }); assert.equal(inv.status, 200, JSON.stringify(inv.json)); assert.ok(inv.json.data.code);
  await new Promise((s) => setTimeout(s, 20)); assert.ok(t.tg.of('sendMessage').some((x) => String(x.chat_id) === String(a.id) && x.text.includes(inv.json.data.code)), 'DM with the code');
  assert.equal((await t.call(b, 'POST', '/api/app/buddies/invite', { id: String(a.id) })).json.data.groupId, inv.json.data.groupId, 'same group, not a new one');
  assert.equal((await t.call(a, 'POST', '/api/app/buddies/seek', { on: false })).status, 200); assert.equal((await t.call(b, 'GET', '/api/app/buddies?level=intermediate')).json.data.items.length, 0);
  const bt = (await t.call(a, 'GET', '/api/app/battle')).json.data; assert.equal(bt.enabled, true); assert.ok(Array.isArray(bt.items));
  assert.equal((await t.call(a, 'POST', '/api/app/doubt', { note: 'a long enough doubt' })).status, 503, 'not set up yet');
  await setCfg(t, { reportChatId: '-1002', festivalText: '12-01..12-31 | 🎄 | Happy holidays | #2fb67f', tourText: 'One | First slide\nTwo | Second slide', refTierText: '2:Silver,10:Gold', buddyEnabled: true });
  assert.equal((await t.call(a, 'POST', '/api/app/doubt', { note: 'x' })).status, 400, 'too short');
  t.tg.clear(); const dr = await t.call(a, 'POST', '/api/app/doubt', { title: 'FR Ind AS 16', note: 'Why is depreciation componentised?' }); assert.equal(dr.status, 200, JSON.stringify(dr.json)); await new Promise((s) => setTimeout(s, 20)); assert.match(t.tg.of('sendMessage').find((x) => String(x.chat_id) === '-1002').text, /Student doubt/);
  const me = (await t.call(a, 'GET', '/api/app/me')).json.data.config; assert.equal(me.festival.text, 'Happy holidays'); assert.equal(me.tour.length, 2); assert.deepEqual(me.refTiers.map((x) => x.name), ['Silver', 'Gold']); assert.equal(me.doubtEnabled, true);
  assert.ok(typeof (await t.call(a, 'GET', '/api/app/hall')).json.data.items.length === 'number');
});
test('/adsoff: staff only; repeating ads only (access untouched); no number = permanent; N = N hours', async () => {
  const t = await boot({ start: Date.parse('2026-12-01T10:00:00Z') }); const stu = t.user(5); await t.reg(stu); const sid = String(stu.id);
  await t.say(stu, '/adsoff 2'); assert.equal(t.app.pay.noAds(sid), null, 'students cannot use it');
  const acc0 = t.app.db.access.findOne(sid);
  await t.say(owner, '/adsoff 3 ' + sid); let r = t.app.pay.noAds(sid); assert.ok(Math.abs(r.until - (t.clock.t + 3 * 3600e3)) < 1000);
  assert.equal(t.app.pay.adFree(sid), null, 'not Ads-Free plan'); assert.deepEqual(t.app.db.access.findOne(sid), acc0, 'access time unchanged');
  assert.equal((await t.call(stu, 'GET', '/api/app/me')).json.data.noAds, true);
  await t.say(owner, '/adsoff'); r = t.app.pay.noAds('1000'); assert.ok(r.until - t.clock.t > 3000 * 864e5, 'permanent');
});
