'use strict';
/** Extra admin routes: batch content structure (subjects/chapters/lectures/notes) and ad servers. */
module.exports = function adminExt({ vault = null, content, access, db, devices = null, pay = null, champion = null, engage = null, botUsername = () => '' }) {
  const crypto = require('crypto'); const { HttpError } = require('./service');
  /** Short-lived link that opens the bot in an upload/replace session for staff. */
  const link = (job) => { const t = crypto.randomBytes(8).toString('hex'); db.kv.set('up:' + t, JSON.stringify({ ...job, exp: Date.now() + 6 * 3600000 })); const u = botUsername(); return { token: t, url: u ? `https://t.me/${u}?start=u_${t}` : '' , botConfigured: !!u }; };
  return ({ G, P, U, D, S }) => {
    const log = (c, a, t, d) => S.log(c.actor, a, t, d);
    G('/batches/:id/content', 'batch.read', (c) => { const b = db.batch.getOne(c.p.id); if (!b) return { subjects: [] }; return { id: b._id, name: b.name, subjects: (b.subjects || []).map((s) => ({ id: s._id, name: s.name, chapters: (s.chapters || []).map((ch, i) => ({ id: ch._id, number: i + 1, name: ch.name, units: (ch.units || []).map((u) => ({ id: u._id, name: u.name, count: (ch.lectures || []).filter((l) => l.unitId === u._id).length })), lectures: (ch.lectures || []).map((l, k) => ({ id: l._id, number: k + 1, unitId: l.unitId || '', name: l.name, duration: l.duration || 0, fileType: l.fileType })), notes: (ch.notes || []).map((n) => ({ id: n._id, name: n.name, fileType: n.fileType })) })) })) }; });
    P('/batches/:id/subjects', 'batch.write', (c) => { const r = content.addSubject(c.p.id, c.b); log(c, 'content.addSubject', c.p.id, r.name); return r; });
    U('/batches/:id/subjects/:sid', 'batch.write', (c) => { const r = content.renameSubject(c.p.id, c.p.sid, c.b.name); log(c, 'content.renameSubject', c.p.id, r.name); return r; });
    D('/batches/:id/subjects/:sid', 'batch.write', (c) => { const r = content.deleteSubject(c.p.id, c.p.sid); log(c, 'content.deleteSubject', c.p.id, c.p.sid); return r; });
    P('/batches/:id/subjects/:sid/chapters', 'batch.write', (c) => { const r = content.addChapter(c.p.id, c.p.sid, c.b.name); log(c, 'content.addChapter', c.p.id, r.name); return r; });
    U('/batches/:id/subjects/:sid/chapters/:cid', 'batch.write', (c) => content.renameChapter(c.p.id, c.p.sid, c.p.cid, c.b.name));
    D('/batches/:id/subjects/:sid/chapters/:cid', 'batch.write', (c) => { const r = content.deleteChapter(c.p.id, c.p.sid, c.p.cid); log(c, 'content.deleteChapter', c.p.id, c.p.cid); return r; });
    P('/batches/:id/subjects/:sid/chapters/:cid/move', 'batch.write', (c) => content.moveChapter(c.p.id, c.p.sid, c.p.cid, c.b.dir));
    U('/lectures/:lid', 'batch.write', (c) => content.renameLecture(c.p.lid, c.b.name));
    D('/lectures/:lid', 'batch.write', (c) => { const r = content.deleteLecture(c.p.lid); log(c, 'content.deleteLecture', c.p.lid); return r; });
    P('/chapters/:cid/upload-link', 'batch.write', (c) => { const e = content.index().ch.get(c.p.cid); if (!e) throw new HttpError(404, 'Chapter not found'); return link({ k: 'add', cid: c.p.cid }); });
    P('/lectures/:lid/replace-link', 'batch.write', (c) => { if (!content.index().lec.get(c.p.lid)) throw new HttpError(404, 'Lecture not found'); return link({ k: 'rl', lid: c.p.lid }); });
    P('/chapters/:cid/notes/:nid/replace-link', 'batch.write', (c) => link({ k: 'rn', cid: c.p.cid, nid: c.p.nid }));
    P('/chapters/:cid/units', 'batch.write', (c) => { const e = content.index().ch.get(c.p.cid); if (!e) throw new HttpError(404, 'Chapter not found'); return content.addUnit(e.batch._id, e.subject._id, c.p.cid, c.b.name); });
    U('/chapters/:cid/units/:uid', 'batch.write', (c) => content.renameUnit(c.p.cid, c.p.uid, c.b.name));
    D('/chapters/:cid/units/:uid', 'batch.write', (c) => content.deleteUnit(c.p.cid, c.p.uid));
    P('/chapters/:cid/units/:uid/move', 'batch.write', (c) => content.moveUnit(c.p.cid, c.p.uid, c.b.dir));
    G('/lectures/:lid/unit-options', 'batch.read', (c) => { const e = content.index().lec.get(c.p.lid); if (!e) throw new HttpError(404, 'Lecture not found'); return (e.chapter.units || []).map((u) => ({ id: u._id, name: u.name })); });
    P('/lectures/:lid/unit', 'batch.write', (c) => content.setLectureUnit(c.p.lid, c.b.unitId || ''));
    /* Copy chapters + units from another teacher/attempt that has the same subject. */
    G('/batches/:id/subjects/:sid/copy-sources', 'batch.read', (c) => { const me = db.batch.getOne(c.p.id); const sj = me && (me.subjects || []).find((x) => x._id === c.p.sid); if (!sj) throw new HttpError(404, 'Subject not found'); const nm = (x) => String(x || '').trim().toLowerCase();
      return S.uploadBatches().flatMap((b) => b.subjects.filter((x) => nm(x.name) === nm(sj.name) && x.chapters > 0 && !(b.id === c.p.id && x.id === c.p.sid)).map((x) => ({ batchId: b.id, subjectId: x.id, label: (b.faculty || 'No teacher') + (b.label ? ' · ' + b.label : '') + (b.type === 'fastrack' ? ' · Fastrack' : ''), chapters: x.chapters, units: x.units }))); });
    P('/batches/:id/subjects/:sid/copy-structure', 'batch.write', (c) => { const r = content.copyStructure(String(c.b.fromBatchId), String(c.b.fromSubjectId), c.p.id, c.p.sid, { chapterIds: Array.isArray(c.b.chapterIds) ? c.b.chapterIds : undefined, unitKeys: Array.isArray(c.b.unitKeys) ? c.b.unitKeys : undefined, units: c.b.units !== false, files: c.b.files === true }); log(c, 'subject.copyStructure', c.p.sid, JSON.stringify(r)); return r; });
    G('/devices/flags', 'student.read', () => (devices ? devices.flags() : []));
    P('/content/clean-names', 'batch.write', (c) => { const r = content.cleanAllNames(S.config.get().removeWords || []); log(c, 'content.cleanNames', String(r.renamed), (S.config.get().removeWords || []).join(', ')); return r; });
    P('/chapters/:cid/skip', 'batch.write', (c) => content.setSkipped(c.p.cid, c.b.numbers));
    P('/lectures/:lid/number', 'batch.write', (c) => content.setLectureNumber(c.p.lid, c.b.n));
    P('/chapters/:cid/notes/:nid/number', 'batch.write', (c) => content.setNoteNumber(c.p.cid, c.p.nid, c.b.n));
    P('/lectures/:lid/move', 'batch.write', (c) => content.moveLecture(c.p.lid, c.b.dir));
    U('/chapters/:cid/notes/:nid', 'batch.write', (c) => content.renameNote(c.p.cid, c.p.nid, c.b.name));
    D('/chapters/:cid/notes/:nid', 'batch.write', (c) => content.deleteNote(c.p.cid, c.p.nid));
    /** ▲▼ ordering for faculties, subjects and batches: neighbours swap places (what students see follows the same order). */
    const swap = (items, id, dir, set) => { const i = items.findIndex((r) => String(r.id) === String(id)); if (i < 0) throw new HttpError(404, 'Not found'); const j = i + (dir === 'up' ? -1 : 1); if (j < 0 || j >= items.length) return { moved: false }; const a = items.slice(); [a[i], a[j]] = [a[j], a[i]]; a.forEach((r, k) => { if ((r.order == null ? 5000 : r.order) !== k * 10) set(r.id, k * 10); }); return { moved: true }; };
    const ord = (r) => (r.order == null ? 5000 : r.order);
    const sorted = (rows) => rows.slice().sort((a, b) => (ord(a) - ord(b)) || String(a.name).localeCompare(String(b.name)));
    /* Quick "add teacher to subject": makes the batch + subject entry in one go (attempt label optional). */
    P('/subjects/:id/teachers', 'batch.write', (c) => {
      const sub = S.subject.list(c.actor, { size: 1000 }).items.find((x) => String(x.id) === c.p.id); if (!sub) throw new HttpError(404, 'Subject not found');
      const fac = S.faculty.list(c.actor, { size: 1000 }).items.find((x) => String(x.id) === String(c.b.facultyId)); if (!fac) throw new HttpError(400, 'Choose a teacher');
      const label = String(c.b.label || '').trim(); const type = c.b.type === 'fastrack' ? 'fastrack' : 'regular';
      const b = S.batch.create(c.actor, { name: `${sub.name} – ${fac.name}${label ? ' – ' + label : ''}${type === 'fastrack' ? ' (Fastrack)' : ''}`, level: sub.level, type, institute: fac.institute || '', facultyId: String(fac.id), label, isPublic: c.b.isPublic !== false, status: 'active' });
      const ns = content.addSubject(b.id, { name: sub.name, icon: sub.icon, color: sub.color }); log(c, 'subject.addTeacher', sub.name, fac.name); return { batchId: b.id, subjectId: ns._id };
    });
    /* "New attempt": optionally relabel the current batch as the old attempt, then clone its subjects + chapter names (no lectures) into a new batch. */
    P('/batches/:id/new-attempt', 'batch.write', (c) => {
      const src = S.batch.get(c.actor, c.p.id); const doc = db.batch.getOne(c.p.id); const nl = String(c.b.newLabel || '').trim(); const ol = String(c.b.oldLabel || '').trim();
      if (!nl) throw new HttpError(400, 'New attempt label is required'); if (ol) S.batch.update(c.actor, c.p.id, { label: ol }); S.batch.update(c.actor, c.p.id, { featured: false });
      const base = src.label && src.name.includes(src.label) ? src.name.replace(src.label, nl) : `${src.name} – ${nl}`;
      const nb = S.batch.create(c.actor, { name: base === src.name ? `${src.name} – ${nl}` : base, level: src.level, type: src.type, institute: src.institute, facultyId: src.facultyId || '', label: nl, isPublic: true, status: 'active', featured: true, isPremium: src.isPremium, price: src.price, description: src.description });
      for (const sj of (doc && doc.subjects) || []) { const ns = content.addSubject(nb.id, { name: sj.name, icon: sj.icon, color: sj.color }); if (c.b.copyChapters !== false) content.copyStructure(c.p.id, sj._id, nb.id, ns._id); }
      log(c, 'batch.newAttempt', src.name, nl); return { batchId: nb.id };
    });
    /* All teacher/attempt batches of one subject (for the subject screen: set latest, delete). */
    G('/subjects/:id/attempts', 'batch.read', (c) => {
      const sub = S.subject.list(c.actor, { size: 1000 }).items.find((x) => String(x.id) === c.p.id); if (!sub) throw new HttpError(404, 'Subject not found'); const nm = (x) => String(x || '').trim().toLowerCase();
      return db.batch.getAll().filter((b) => (b.subjects || []).some((x) => nm(x.name) === nm(sub.name))).map((b) => S.batch.get(c.actor, String(b._id))).filter((x) => x.level === sub.level)
        .map((x) => ({ id: x.id, name: x.name, label: x.label, type: x.type, faculty: x.facultyName || '', facultyId: String(x.facultyId || ''), isPublic: !!x.isPublic, featured: !!x.featured, chapters: x.chapters, lectures: x.lectures, students: x.students }));
    });
    /* Private / Public for one attempt or one teacher: private ones are hidden from students, everything stays saved. */
    P('/batches/:id/visibility', 'batch.write', (c) => { const r = S.batch.update(c.actor, c.p.id, { isPublic: c.b.public !== false }); log(c, c.b.public === false ? 'batch.private' : 'batch.public', r.name); return { isPublic: !!r.isPublic }; });
    P('/faculties/:id/visibility', 'faculty.write', (c) => { const r = S.faculty.update(c.actor, c.p.id, { isPublic: c.b.public !== false }); log(c, c.b.public === false ? 'faculty.private' : 'faculty.public', r.name); return { isPublic: r.isPublic !== false }; });
    /* Choose which attempt is the "Latest" shown on the teacher card (one per teacher + type). */
    P('/batches/:id/feature', 'batch.write', (c) => {
      const me = S.batch.get(c.actor, c.p.id); const on = c.b.on !== false;
      if (on) for (const o of S.batch.list(c.actor, { size: 1000 }).items) if (String(o.id) !== c.p.id && o.featured && o.level === me.level && o.type === me.type && String(o.facultyId || '') === String(me.facultyId || '')) S.batch.update(c.actor, String(o.id), { featured: false });
      S.batch.update(c.actor, c.p.id, { featured: on }); log(c, 'batch.feature', me.name, on ? 'on' : 'off'); return { featured: on };
    });
    P('/faculties/:id/move', 'faculty.write', (c) => { const all = S.faculty.list(c.actor, { size: 1000 }).items; const me = all.find((f) => String(f.id) === c.p.id); if (!me) throw new HttpError(404, 'Faculty not found'); return swap(sorted(all.filter((f) => f.status === me.status)), c.p.id, c.b.dir, (id, order) => S.faculty.update(c.actor, id, { order })); });
    P('/subjects/:id/move', 'subject.write', (c) => { const all = S.subject.list(c.actor, { size: 1000 }).items; const me = all.find((s) => String(s.id) === c.p.id); if (!me) throw new HttpError(404, 'Subject not found'); return swap(sorted(all.filter((s) => s.level === me.level)), c.p.id, c.b.dir, (id, order) => S.subject.update(c.actor, id, { order })); });
    P('/batches/:id/move', 'batch.write', (c) => { const all = S.batch.list(c.actor, { size: 1000 }).items; const me = all.find((b) => String(b.id) === c.p.id); if (!me) throw new HttpError(404, 'Batch not found'); return swap(sorted(all.filter((b) => b.level === me.level && (b.type || 'regular') === (me.type || 'regular'))), c.p.id, c.b.dir, (id, order) => S.batch.update(c.actor, id, { order })); });
    /* Ads-Free plan: who has it, give days for free, take it back */
    /* Vault: a separate copy of every video. Only the owner/super admin can start or restore. */
    G('/vault', 'backup.run', () => (vault ? vault.stats() : { enabled: false, total: 0, withBackup: 0, missing: 0, job: {} }));
    P('/vault/backfill', 'admins.manage', (c) => { if (!vault) throw new HttpError(503, 'Vault is not available'); try { vault.backfill(); } catch (e) { throw new HttpError(e.status || 500, e.message); } log(c, 'vault.backfill', '', ''); return vault.stats(); });
    P('/vault/restore', 'admins.manage', (c) => { if (!vault) throw new HttpError(503, 'Vault is not available'); try { vault.restore(); } catch (e) { throw new HttpError(e.status || 500, e.message); } log(c, 'vault.restore', '', ''); return vault.stats(); });
    P('/vault/stop', 'admins.manage', () => (vault ? vault.stop() : { stopping: false }));
    G('/engage/analytics', 'study.read', (c) => { if (!engage) throw new HttpError(503, 'Not available'); return engage.analytics(Math.max(1, Math.min(60, parseInt(c.q && c.q.days, 10) || 14))); });
    G('/lreports', 'study.read', () => ({ items: engage ? engage.reports(100) : [] }));
    P('/engage/test-report', 'config.write', async (c) => { if (!engage) throw new HttpError(503, 'Not available'); const day = new Date(Date.now() + 19800000 - 864e5).toISOString().slice(0, 10); const ok = await engage.dailyAdmin(day, String(S.config.get().adminReportChatId || '').trim()); log(c, 'engage.testReport', day, String(ok)); return { sent: !!ok }; });
    G('/champions', 'study.read', () => ({ enabled: S.config.get().championEnabled !== false, items: champion ? champion.history(30) : [] }));
    P('/champions/run', 'config.write', async (c) => { if (!champion) throw new HttpError(503, 'Not available'); const day = /^\d{4}-\d{2}-\d{2}$/.test(String(c.b.day || '')) ? c.b.day : undefined; const r = await champion.run(day, { force: !!c.b.force, notify: c.b.notify !== false }); log(c, 'champion.run', r.record ? r.record.day : String(day || ''), r.skipped || ('sent ' + r.sent)); return { skipped: r.skipped || null, sent: r.sent || 0, record: r.record || null }; });
    G('/adfree', 'payment.read', () => ({ configured: !!(pay && pay.configured()), items: pay ? pay.adFreeList() : [], plans: pay ? pay.adFreeInfo('0').plans : [] }));
    P('/adfree/grant', 'access.write', (c) => { if (!pay) throw new HttpError(503, 'Payments are not available'); const uid = String((c.b || {}).userId || '').trim().replace(/^@/, ''); if (!/^\d{5,15}$/.test(uid)) throw new HttpError(400, 'Send the student\'s numeric Telegram ID'); if (!db.user.findOne(uid)) throw new HttpError(404, 'This student has not started the bot yet'); const r = pay.grantAdFree(uid, (c.b || {}).days, 'admin'); log(c, 'adfree.grant', uid, String((c.b || {}).days)); return { userId: uid, until: new Date(r.until).toISOString() }; });
    P('/adfree/revoke', 'access.write', (c) => { if (!pay) throw new HttpError(503, 'Payments are not available'); const uid = String((c.b || {}).userId || '').trim(); const r = pay.revokeAdFree(uid); log(c, 'adfree.revoke', uid, ''); return r; });
    G('/suspended', 'student.block', () => access.suspendedList());
    P('/suspended/:id/lift', 'student.block', (c) => { const had = access.unsuspend(c.p.id); log(c, 'student.unsuspend', c.p.id); return { lifted: had }; });
    G('/adservers', 'config.read', () => access.adminServers.list());
    P('/adservers', 'config.write', (c) => { const r = access.adminServers.save(c.b); log(c, 'adserver.create', r.name); return r; });
    U('/adservers/:id', 'config.write', (c) => { const r = access.adminServers.save(c.b, c.p.id); log(c, 'adserver.update', r.name); return r; });
    D('/adservers/:id', 'config.write', (c) => { const r = access.adminServers.remove(c.p.id); log(c, 'adserver.delete', c.p.id); return r; });
  };
};
