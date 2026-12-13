'use strict';
/**
 * Student engagement + admin reporting. Everything here is switched on/off and configured from Admin → Bot config:
 *  • Premium-expiry reminder (3 days and 1 day before) with a Renew button
 *  • Daily-goal reached message and a Sunday weekly report
 *  • "Report a problem" on a lecture → goes to the log group with Fixed / Reply buttons; the admin's reply is forwarded to the student
 *  • Daily admin report to a log channel + an analytics page (last N days)
 * Nothing is sent twice: each message leaves a marker in db.kv.
 */
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TZ = 330 * 60000, DAY = 864e5;
const hm = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateTxt = (day) => { const [y, m, d] = day.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
const mins = (s, def) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : def; };

function createEngage({ db, store, study, pay = null, sendMessage, tg = null, cfg, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), webBtn = () => null, isStaff = () => false, ownerId = '', searchBatches = () => [], botUsername = () => '' }) {
  const dayOf = (ts) => new Date(ts + TZ).toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
  const minutesNow = () => { const t = new Date(now() + TZ); return t.getUTCHours() * 60 + t.getUTCMinutes(); };
  const dayCapSec = () => { const h = cfg().studyDayCapHours; const n = h == null ? 16 : Number(h) || 0; return n > 0 ? n * 3600 : Infinity; };
  const kv = db.kv; const once = (key) => { if (kv.get(key)) return false; kv.set(key, '1'); return true; };
  const blocked = (u) => db.ban.isBanned(u.userId) || kv.get('rfblk:' + u.userId);
  const safeSend = async (uid, html, extra) => { try { await sendMessage(uid, html, extra); return true; } catch (e) { if (/blocked|deactivated|Forbidden|chat not found/i.test((e && e.message) || '')) kv.set('rfblk:' + uid, '1'); return false; } };
  const btn = (text) => { const w = webBtn(text); return w ? { reply_markup: { inline_keyboard: [[w]] } } : {}; };

  /* ── premium expiry reminder ─────────────────────────────────────────────── */
  async function premiumTick() {
    const c = cfg(); if (c.premRemindEnabled === false || !pay) return 0; let n = 0;
    for (const r of pay.adFreeList()) {
      if (r.source === 'champion' || r.source === 'examweek') continue; const until = Date.parse(r.until); const left = until - now(); if (left <= 0 || left > 3 * DAY) continue;
      const stage = left <= DAY ? 1 : 3; if (stage === 1) kv.set(`prem:${r.userId}:${until}:3`, '1'); if (!once(`prem:${r.userId}:${until}:${stage}`)) continue;
      const days = Math.max(1, Math.ceil(left / DAY)); const when = stage === 1 ? 'in less than <b>24 hours</b>' : `in <b>${days} days</b>`;
      if (await safeSend(r.userId, `⏳ <b>Your Premium ends ${when}</b>\n\nRenew now to keep no-ads, full-access studying without a break.`, btn('💎 Renew Premium'))) n++; await sleep(45);
    }
    return n;
  }

  /* ── daily goal reached ──────────────────────────────────────────────────── */
  async function goalTick() {
    const c = cfg(); if (c.goalMsgEnabled === false) return 0; const day = dayOf(now()); let n = 0; let rows = []; try { rows = study.dayBoard(day); } catch (e) { return 0; }
    for (const r of rows) {
      const p = store.get('study_profile', r.userId); const goal = (p && p.goalMin) || 240; if (r.seconds < goal * 60) continue; if (!once(`goal:${day}:${r.userId}`)) continue;
      if (await safeSend(r.userId, `🎯 <b>Daily goal reached!</b>\n\nYou studied <b>${hm(r.seconds)}</b> today — your goal was ${hm(goal * 60)}. Great discipline! 👏\n\nKeep the streak alive tomorrow.`, btn('📚 Open WebApp'))) n++; await sleep(45);
    }
    return n;
  }

  /* ── weekly report (Sunday evening) ──────────────────────────────────────── */
  function weekRows(from, to) {
    const cap = dayCapSec(); const by = {};
    db.sqlite.prepare('SELECT userId, day, SUM(seconds) s FROM study_day WHERE day>=? AND day<=? GROUP BY userId, day').all(from, to).forEach((r) => { (by[r.userId] = by[r.userId] || []).push({ day: r.day, s: Math.min(r.s, cap) }); });
    return by;
  }
  async function weeklyTick() {
    const c = cfg(); if (c.weeklyReportEnabled === false) return 0; const t = new Date(now() + TZ); if (t.getUTCDay() !== 0) return 0; const at = mins(c.weeklyReportAt, 20 * 60); const m = minutesNow(); if (m < at || m > at + 180) return 0;
    const today = dayOf(now()); return weekly(today);
  }
  async function weekly(sunday) {
    if (!once('weekly:' + sunday)) return 0; const from = addDays(sunday, -6); const by = weekRows(from, sunday); const tot = Object.entries(by).map(([u, d]) => [u, d.reduce((x, y) => x + y.s, 0)]).sort((a, b) => b[1] - a[1]); const rank = {}; tot.forEach(([u], i) => { rank[u] = i + 1; });
    let n = 0; for (const [uid, total] of tot) {
      const u = db.user.findOne(uid); if (!u || blocked(u) || total < 60) continue; const d = by[uid]; const best = d.slice().sort((a, b) => b.s - a.s)[0]; const p = store.get('study_profile', uid); const goal = ((p && p.goalMin) || 240) * 60; const hit = d.filter((x) => x.s >= goal).length;
      const txt = `📊 <b>Your week in study</b>\n🗓 ${dateTxt(from)} – ${dateTxt(sunday)}\n\n⏱ Total: <b>${hm(total)}</b>\n📆 Days studied: <b>${d.length}/7</b>\n🎯 Goal days: <b>${hit}</b>\n🌟 Best day: <b>${dateTxt(best.day)}</b> · ${hm(best.s)}\n🏅 Rank this week: <b>#${rank[uid]}</b> of ${tot.length}\n\nA new week starts tomorrow — beat this one! 💪`;
      if (await safeSend(uid, txt, btn('📚 Open WebApp'))) n++; await sleep(45);
    }
    return n;
  }

  /* ── lecture problem report → log group ──────────────────────────────────── */
  const KIND = 'lreport';
  function report(uid, b = {}) {
    const c = cfg(); const isDoubt = b.kind === 'doubt'; if (isDoubt ? c.doubtEnabled === false : c.lectureReportEnabled === false) throw Object.assign(new Error(isDoubt ? 'The doubt box is switched off' : 'Reports are switched off'), { status: 400 }); const chat = String((isDoubt ? (c.doubtChatId || c.reportChatId) : c.reportChatId) || '').trim();
    if (!chat) throw Object.assign(new Error('Reports are not set up yet'), { status: 503 });
    const lid = String(b.lectureId || '').slice(0, 60); const note = String(b.note || '').trim().slice(0, 300); const what = String(b.kind || 'other').slice(0, 20); const title = String(b.title || '').slice(0, 160);
    if (isDoubt ? note.length < 5 : (!lid && !title)) throw Object.assign(new Error(isDoubt ? 'Please describe your doubt (at least a few words)' : 'Choose a lecture'), { status: 400 });
    const day = dayOf(now()); const mine = store.list(KIND).filter((r) => r.userId === uid && r.day === day).length; if (mine >= 5) throw Object.assign(new Error('You have sent enough reports for today. We are looking into them.'), { status: 429 });
    const id = String(now()) + Math.floor(Math.random() * 90 + 10); const u = db.user.findOne(uid) || {}; const name = [u.firstName, u.lastName].filter(Boolean).join(' ') || ('User ' + uid);
    const rec = { id, userId: uid, lectureId: lid, title, kind: what, note, status: 'open', day, createdAt: now(), chat, name, username: u.username || '' }; store.put(KIND, id, rec); sendReport(rec).catch(() => {}); return { sent: true, id };
  }
  const KINDS = { doubt: '❓ Doubt', video: '🎬 Video not playing', audio: '🔊 Audio problem', wrong: '❓ Wrong lecture / name', missing: '📄 Notes missing', other: '⚠️ Other' };
  const reportText = (r) => `${r.kind === 'doubt' ? '❓ <b>Student doubt</b>' : '🚨 <b>Lecture problem</b>'} #${r.id.slice(-5)}\n\n📚 <b>${esc(r.title || r.lectureId || 'General')}</b>\n🔖 ${esc(KINDS[r.kind] || KINDS.other)}${r.note ? `\n💬 ${esc(r.note)}` : ''}\n👤 ${esc(r.name)}${r.username ? ' @' + esc(r.username) : ''} · <code>${esc(r.userId)}</code>\n🕒 ${new Date(r.createdAt + TZ).toISOString().replace('T', ' ').slice(0, 16)} IST` + (r.status === 'fixed' ? `\n\n✅ <b>${r.kind === 'doubt' ? 'Resolved' : 'Fixed'}</b>${r.by ? ' by ' + esc(r.by) : ''}` : `\n\n<i>Reply to this message to answer the student.</i>`);
  async function sendReport(rec) {
    const m = await sendMessage(rec.chat, reportText(rec), { reply_markup: { inline_keyboard: [[{ text: '✅ Fixed', callback_data: 'lr:fix:' + rec.id }, { text: '✉️ Reply', callback_data: 'lr:rep:' + rec.id }]] } });
    if (m && m.message_id) { kv.set(`lrmsg:${rec.chat}:${m.message_id}`, rec.id); store.put(KIND, rec.id, { ...rec, messageId: m.message_id }); }
  }
  /** Handles the Fixed / Reply buttons and a staff reply inside the log group. Returns true when the update was ours. */
  function onUpdate(u) {
    try {
      if (u.inline_query) { inline(u.inline_query); return true; }
      const chat = String(cfg().reportChatId || '').trim(); if (!chat) return false;
      if (u.callback_query && /^lr:(fix|rep):/.test(String(u.callback_query.data || ''))) {
        const q = u.callback_query; const [, act, id] = q.data.split(':'); if (!q.message || String(q.message.chat.id) !== chat) return false; const ans = (t, alert) => tg && tg.answerCallbackQuery(q.id, t, !!alert).catch(() => {});
        if (!isStaff(String(q.from.id)) && String(q.from.id) !== String(ownerId)) { ans('Only admins can do this', true); return true; }
        const r = store.get(KIND, id); if (!r) { ans('Report not found', true); return true; }
        if (act === 'rep') { ans('Reply to the report message in this group — your answer goes to the student.', true); return true; }
        if (r.status !== 'fixed') { const by = [q.from.first_name, q.from.last_name].filter(Boolean).join(' '); const nr = { ...r, status: 'fixed', fixedAt: now(), by }; store.put(KIND, id, nr); safeSend(r.userId, r.kind === 'doubt' ? `✅ <b>Doubt resolved</b>\n\nYour doubt${r.title ? ' about <b>' + esc(r.title) + '</b>' : ''} has been marked as resolved. Keep asking — that is how you learn! 🙏` : `✅ <b>Fixed!</b>\n\nThe problem you reported${r.title ? ' in <b>' + esc(r.title) + '</b>' : ''} has been fixed. Thank you for helping us improve. 🙏`); if (tg) tg.editMessageText(chat, q.message.message_id, reportText(nr), { reply_markup: { inline_keyboard: [] } }).catch(() => {}); }
        ans('Marked as fixed ✅'); return true;
      }
      const m = u.message; if (m && m.reply_to_message && String(m.chat.id) === chat && m.text && !m.from.is_bot) {
        const id = kv.get(`lrmsg:${chat}:${m.reply_to_message.message_id}`); if (!id) return false; if (!isStaff(String(m.from.id)) && String(m.from.id) !== String(ownerId)) return true; const r = store.get(KIND, id); if (!r) return true;
        safeSend(r.userId, `💬 <b>Reply about your report</b>${r.title ? ' (' + esc(r.title) + ')' : ''}\n\n${esc(m.text.slice(0, 1500))}`).then((ok) => { if (tg) tg.call('setMessageReaction', { chat_id: chat, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: ok ? '👍' : '👎' }] }).catch(() => {}); }); return true;
      }
    } catch (e) { /* never break the bot */ }
    return false;
  }
  /** Inline search (@bot physics): only titles + an "Open in bot" button. Lectures are never delivered inside other chats — the bot checks access, ads and quota when the student opens it. */
  function inline(q) {
    const c = cfg(); const bot = String(botUsername() || '').replace(/^@/, ''); const text = String(q.query || '').trim().toLowerCase();
    let results = []; if (c.inlineSearch !== false && bot) {
      const rows = searchBatches(text).slice(0, 20); results = rows.map((b) => ({ type: 'article', id: String(b.id).slice(0, 60), title: b.name, description: [b.faculty, b.label, b.level].filter(Boolean).join(' · ').slice(0, 120), input_message_content: { message_text: `📚 <b>${esc(b.name)}</b>\n${esc([b.faculty, b.label].filter(Boolean).join(' · '))}\n\nOpen it in the bot to start learning.`, parse_mode: 'HTML' }, reply_markup: { inline_keyboard: [[{ text: '🎓 Open in bot', url: `https://t.me/${bot}?start=inline` }]] } }));
    }
    if (tg) tg.call('answerInlineQuery', { inline_query_id: q.id, results, cache_time: 30, is_personal: false, button: bot ? { text: 'Open the bot', start_parameter: 'inline' } : undefined }).catch(() => {});
  }
  const reports = (n = 100) => store.list(KIND).sort((a, b) => b.createdAt - a.createdAt).slice(0, n);

  /* ── analytics + daily admin report ──────────────────────────────────────── */
  function analytics(days = 14) {
    days = Math.max(1, Math.min(60, days)); const today = dayOf(now()); const from = addDays(today, -(days - 1)); const sq = db.sqlite; const cap = dayCapSec();
    const newBy = Object.fromEntries(sq.prepare("SELECT substr(datetime(CAST(strftime('%s', firstSeen) AS INTEGER) + 19800, 'unixepoch'), 1, 10) d, COUNT(*) n FROM users WHERE firstSeen IS NOT NULL GROUP BY d").all().map((r) => [r.d, r.n]));
    const st = {}; sq.prepare('SELECT day, userId, SUM(seconds) s FROM study_day WHERE day>=? GROUP BY day, userId').all(from).forEach((r) => { const o = (st[r.day] = st[r.day] || { users: 0, sec: 0 }); o.users++; o.sec += Math.min(r.s, cap); });
    const out = []; for (let d = from; d <= today; d = addDays(d, 1)) out.push({ day: d, newUsers: newBy[d] || 0, studyUsers: (st[d] || {}).users || 0, studySeconds: Math.round((st[d] || {}).sec || 0) });
    const totalUsers = Number(sq.prepare('SELECT COUNT(*) n FROM users').get().n); const since = new Date(now() - DAY).toISOString(); const active24 = Number(sq.prepare('SELECT COUNT(*) n FROM users WHERE lastSeen >= ?').get(since).n);
    const prem = pay ? pay.adFreeList().length : 0; const open = store.list(KIND).filter((r) => r.status === 'open').length; const byLevel = Object.fromEntries(sq.prepare("SELECT COALESCE(NULLIF(level,''),'unset') l, COUNT(*) n FROM users GROUP BY l").all().map((r) => [r.l, r.n]));
    return { days: out, totalUsers, active24, premium: prem, openReports: open, byLevel };
  }
  async function dailyAdminTick() {
    const c = cfg(); const chat = String(c.adminReportChatId || '').trim(); if (c.adminReportEnabled === false || !chat) return null;
    const at = mins(c.adminReportAt, 10); const m = minutesNow(); if (m < at || m > at + 180) return null; const day = addDays(dayOf(now()), -1); if (!once('admrep:' + day)) return null; return dailyAdmin(day, chat);
  }
  async function dailyAdmin(day, chat) {
    const a = analytics(3); const row = a.days.find((x) => x.day === day) || { newUsers: 0, studyUsers: 0, studySeconds: 0 }; let champ = null; try { const rec = store.get('champion', day); champ = rec && rec.boards && rec.boards.filter((b) => b.winnerId).map((b) => `${b.label}: ${esc(b.rows[0].name)}`).join(', '); } catch (e) { /* none */ }
    const txt = `📈 <b>Daily report — ${dateTxt(day)}</b>\n\n👥 Total students: <b>${a.totalUsers}</b>\n🆕 New today: <b>${row.newUsers}</b>\n🟢 Active last 24h: <b>${a.active24}</b>\n📚 Studied: <b>${row.studyUsers}</b> students · <b>${hm(row.studySeconds)}</b>\n💎 Premium active: <b>${a.premium}</b>\n🚨 Open lecture reports: <b>${a.openReports}</b>${champ ? `\n🏆 Champions: ${champ}` : ''}`;
    return safeSend(chat, txt);
  }

  let last = 0; let busy = false;
  /** Called every 30 s from the server; the heavier jobs are throttled to once a minute. */
  async function tick() {
    if (busy || now() - last < 60000) return; busy = true; last = now();
    try { await dailyAdminTick(); await weeklyTick(); await premiumTick(); await goalTick(); } finally { busy = false; }
  }
  return { tick, premiumTick, goalTick, weekly, weeklyTick, report, reports, onUpdate, analytics, dailyAdmin, dailyAdminTick, KINDS };
}
module.exports = { createEngage };
