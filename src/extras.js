'use strict';
/**
 * Student extras, all switched on/off and tuned from Admin → Bot config:
 *  • Exam-week mode  – only students whose OWN exam date (from their study plan) is within N days may claim a free ad-free period once a day
 *  • Study buddy     – opt in, see other students looking for a buddy, invite → a private 2-person group (admins/owner can still see it)
 *  • Group battle    – weekly ranking of public groups (average study time per member)
 */
const TZ = 330 * 60000, DAY = 864e5;
const bad = (m, s = 400) => Object.assign(new Error(m), { status: s });

function createExtras({ db, store, study, pay = null, planner = null, cfg, now = () => Date.now(), sendMessage = async () => {}, webBtn = () => null }) {
  const dayOf = (ts) => new Date(ts + TZ).toISOString().slice(0, 10);
  const kv = db.kv; const num = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

  /* ── exam week ─────────────────────────────────────────────────────────── */
  function examWeek(uid) {
    const c = cfg(); const win = Math.max(1, Math.min(60, num(c.examWeekDays, 10))); const free = Math.max(1, Math.min(7, Math.round(num(c.examWeekBonusDays, 1))));
    let days = null; try { const p = planner && planner.view(uid); days = p && p.daysToExam != null ? p.daysToExam : null; } catch (e) { days = null; }
    const on = c.examWeekEnabled !== false && !!pay; const active = on && days != null && days >= 0 && days <= win;
    return { enabled: on, active, daysLeft: days, window: win, days: free, claimedToday: !!kv.get(`xw:${uid}:${dayOf(now())}`) };
  }
  function claimExamWeek(uid) {
    const s = examWeek(uid); if (!s.enabled) throw bad('Exam-week mode is off'); if (!s.active) throw bad(`Exam-week mode opens ${s.window} days before your exam. Create a study plan with your exam attempt first.`);
    if (s.claimedToday) throw bad('You have already claimed today. Come back tomorrow.', 409);
    pay.grantAdFree(uid, s.days, 'examweek'); kv.set(`xw:${uid}:${dayOf(now())}`, '1'); return { ...s, claimedToday: true };
  }

  /* ── study buddy ───────────────────────────────────────────────────────── */
  const WEEK = 7 * DAY; const nameOf = (uid) => { const p = store.get('study_profile', uid); const u = db.user.findOne(uid) || {}; return (p && p.displayName) || u.firstName || 'Student'; };
  function buddyState(uid) { try { const r = JSON.parse(kv.get('buddy:' + uid) || 'null'); return r && now() - r.at < WEEK ? r : null; } catch (e) { return null; } }
  function buddies(uid, level) {
    const c = cfg(); if (c.buddyEnabled === false) return { enabled: false, me: null, items: [] };
    const rows = db.sqlite.prepare("SELECT k, v FROM kv WHERE k LIKE 'buddy:%'").all(); const items = [];
    for (const r of rows) { const id = r.k.slice(6); if (id === uid) continue; let j; try { j = JSON.parse(r.v); } catch (e) { continue; } if (!j || now() - j.at > WEEK || (level && j.level !== level)) continue; if (db.ban.isBanned(id)) continue; items.push({ id, name: nameOf(id), note: j.note || '', level: j.level }); if (items.length >= 40) break; }
    const seen = new Set(items.map((x) => x.id)); const suggested = [];
    try { const lb = study.leaderboard(uid, 'week', null, level); for (const r of (lb && lb.rows) || []) { if (r.me || seen.has(String(r.userId)) || db.ban.isBanned(r.userId)) continue; suggested.push({ id: String(r.userId), name: r.name, note: r.seconds ? 'Studied this week' : '', level }); if (suggested.length >= 15) break; } } catch (e) { /* ignore */ }
    return { enabled: true, me: buddyState(uid), items, suggested };
  }
  function seek(uid, level, on, note) {
    if (cfg().buddyEnabled === false) throw bad('Study buddy is off');
    if (!on) { kv.set('buddy:' + uid, ''); return { me: null }; }
    const rec = { at: now(), level: String(level || 'intermediate'), note: String(note || '').replace(/[<>]/g, '').trim().slice(0, 80) }; kv.set('buddy:' + uid, JSON.stringify(rec)); return { me: rec };
  }
  async function invite(uid, target) {
    if (cfg().buddyEnabled === false) throw bad('Study buddy is off'); target = String(target); if (target === uid) throw bad('Choose another student');
    if (!buddyState(target) && !db.user.findOne(target)) throw bad('Student not found', 404); if (db.ban.isBanned(target)) throw bad('Student not available'); const ik = `bdi:${target}:${dayOf(now())}`; if (num(kv.get(ik), 0) >= 3) throw bad('This student has many invites today. Try someone else.', 429); const day = dayOf(now()); const ck = `bdn:${uid}:${day}`; const n = num(kv.get(ck), 0); if (n >= 5) throw bad('You can invite up to 5 students a day', 429);
    const pair = [uid, target].sort().join(':'); let gid = kv.get('buddyg:' + pair); let g = gid && store.get('study_group', gid);
    if (!g) { const made = study.groups.create(uid, { name: `Buddies · ${nameOf(uid)} & ${nameOf(target)}`.slice(0, 30), isPublic: false }); gid = made.id; kv.set('buddyg:' + pair, gid); g = store.get('study_group', gid); }
    kv.set(ck, String(n + 1)); kv.set(ik, String(num(kv.get(ik), 0) + 1)); const w = webBtn('📚 Open WebApp');
    sendMessage(target, `🤝 <b>${nameOf(uid).replace(/[<>&]/g, '')}</b> would like to study with you!\n\nOpen the app → Study → Groups → Join, and enter this code:\n\n<code>${g.code}</code>`, w ? { reply_markup: { inline_keyboard: [[w]] } } : {}).catch(() => {});
    return { groupId: gid, code: g.code };
  }

  /* ── group battle (this week, Mon–Sun IST) ─────────────────────────────── */
  function battle(uid) {
    const c = cfg(); if (c.battleEnabled === false) return { enabled: false, items: [] };
    const t = new Date(now() + TZ); const dow = (t.getUTCDay() + 6) % 7; const from = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - dow)).toISOString().slice(0, 10); const capH = num(c.studyDayCapHours, 16); const cap = capH > 0 ? capH * 3600 : Infinity;
    const by = {}; db.sqlite.prepare('SELECT userId, day, SUM(seconds) s FROM study_day WHERE day>=? GROUP BY userId, day').all(from).forEach((r) => { by[r.userId] = (by[r.userId] || 0) + Math.min(r.s, cap); });
    const items = []; for (const g of store.list('study_group')) {
      if (g.official) continue; const ids = db.sqlite.prepare('SELECT userId FROM study_member WHERE groupId=?').all(g.id).map((r) => r.userId); const mine = ids.includes(uid);
      if (!g.isPublic && !mine) continue; if (ids.length < 3) continue; const total = ids.reduce((x, id) => x + (by[id] || 0), 0); items.push({ id: g.id, name: g.name, members: ids.length, total, avg: Math.round(total / ids.length), mine, isPublic: !!g.isPublic });
    }
    items.sort((a, b) => b.avg - a.avg); items.forEach((x, i) => { x.rank = i + 1; }); return { enabled: true, from, items: items.filter((x, i) => i < 10 || x.mine).slice(0, 12) };
  }
  return { examWeek, claimExamWeek, buddies, seek, invite, battle };
}
module.exports = { createExtras };
