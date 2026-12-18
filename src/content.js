'use strict';
/** Batch → subject → chapter → lecture/notes structure. Used by the upload flow, the admin panel and the Mini App. */
const crypto = require('crypto');
const { HttpError } = require('./service');
const bad = (m) => new HttpError(400, m); const nf = (m) => new HttpError(404, m);
const nid = () => crypto.randomBytes(8).toString('hex');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
/** Tidy file names: drop @channel tags, [1080p] style tags and separators. */
const tidy = (n) => String(n || '').replace(/@\w+/g, ' ').replace(/[\[(]\s*(?:\d{3,4}p|hd|fhd|uhd|x264|hevc)\s*[\])]/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s._-]+|[\s._-]+$/g, '').trim();
/** Lecture number written at the start of a name: "L05 - X", "Lecture 5 X", "05. X", "Class 12". */
const numFromName = (n) => {
  const t = String(n || ''); let m = /^\s*(?:lecture|lec|class|session|day|part|l)?[\s._#-]*0*(\d{1,3})(?![\d])(?=[\s._:)-]|$)/i.exec(t);
  /* number written later in the name: "CA Ankit Sir - Audit Lecture 5", "Audit Report Lec-07 (2h)" */
  if (!m) m = /(?:^|[\s._|(\[-])(?:lecture|lect|lec|class|session|lesson)[\s._#:-]*0*(\d{1,3})(?![\d])/i.exec(t);
  return m ? parseInt(m[1], 10) : 0;
};
/** Removes admin-chosen words / watermarks (e.g. channel names) from a name, case-insensitively, and tidies leftover separators. */
/** Display numbers for a chapter's lectures. When the names carry their own numbers ("Lecture 6"), those are shown so a missing lecture leaves a visible gap (1,2,3,4,6…); otherwise plain positions. */
const labelsFor = (ls, skip = []) => {
  const nums = ls.map((l) => numFromName(l.name)), named = nums.filter(Boolean);
  const use = ls.length > 0 && named.length >= Math.ceil(ls.length / 2) && new Set(named).size === named.length;
  const labels = ls.map((l, i) => (use && nums[i]) || i + 1); let missing = [];
  if (use) { const have = new Set(named); const mx = Math.min(Math.max(...named), 400); const sk = new Set(skip); for (let n = 1; n <= mx; n++) if (!have.has(n) && !sk.has(n)) missing.push(n); }
  return { labels, missing };
};
const stripWords = (name, words) => { let n = String(name == null ? '' : name); for (const w of words || []) { const t = String(w).trim(); if (t) n = n.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' '); } return n.replace(/\s+/g, ' ').replace(/^[\s._|:-]+|[\s._|:-]+$/g, '').replace(/\s+([|:-])\s+\1/g, ' $1 ').trim(); };
const stripExt = (n) => String(n || '').replace(/\.(mp4|mkv|mov|avi|webm|pdf|docx?|pptx?|xlsx?|jpe?g|png)$/i, '').replace(/[_]+/g, ' ').trim();

function createContent({ db, mirrorBatch }) {
  let idx = null, idxV = -1;
  function index() {
    if (idx && idxV === db.batch.version) return idx; const lec = new Map(), ch = new Map();
    for (const b of db.batch.getAll()) for (const s of b.subjects || []) for (const c of s.chapters || []) { ch.set(c._id, { batch: b, subject: s, chapter: c }); for (const l of c.lectures || []) lec.set(l._id, { batch: b, subject: s, chapter: c, lecture: l }); }
    idx = { lec, ch }; idxV = db.batch.version; return idx;
  }
  const listeners = [];
  const save = (b) => { db.batch.upsert(b); if (mirrorBatch) mirrorBatch(String(b._id)); for (const f of listeners) { try { f(String(b._id)); } catch (e) { /* listener errors never block saving */ } } return b; };
  function loc(batchId, subjectId, chapterId) {
    const b = db.batch.getOne(batchId); if (!b) throw nf('Batch not found'); const s = (b.subjects || []).find((x) => x._id === subjectId); if (!s) throw nf('Subject not found');
    const c = chapterId ? (s.chapters || []).find((x) => x._id === chapterId) : null; if (chapterId && !c) throw nf('Chapter not found'); return { b, s, c };
  }
  const api = {
    index,
    addSubject(batchId, { name, icon, color }) { const b = db.batch.getOne(batchId); if (!b) throw nf('Batch not found'); name = clean(name, 40); if (!name) throw bad('Subject name is required'); b.subjects = b.subjects || []; if (b.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw bad('This batch already has that subject'); const s = { _id: nid(), name, icon: clean(icon, 4) || '', color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#7c7be6', chapters: [] }; b.subjects.push(s); save(b); return s; },
    renameSubject(batchId, subjectId, name) { const { b, s } = loc(batchId, subjectId); s.name = clean(name, 40) || s.name; save(b); return s; },
    deleteSubject(batchId, subjectId) { const { b } = loc(batchId, subjectId); b.subjects = b.subjects.filter((x) => x._id !== subjectId); save(b); return { deleted: true }; },
    addChapter(batchId, subjectId, name) { const { b, s } = loc(batchId, subjectId); name = clean(name, 80); if (!name) throw bad('Chapter name is required'); const c = { _id: nid(), name, lectures: [], notes: [], units: [] }; s.chapters.push(c); save(b); return c; },
    renameChapter(batchId, subjectId, chapterId, name) { const { b, c } = loc(batchId, subjectId, chapterId); c.name = clean(name, 80) || c.name; save(b); return c; },
    deleteChapter(batchId, subjectId, chapterId) { const { b, s } = loc(batchId, subjectId, chapterId); s.chapters = s.chapters.filter((x) => x._id !== chapterId); save(b); return { deleted: true }; },
    moveChapter(batchId, subjectId, chapterId, dir) { const { b, s } = loc(batchId, subjectId, chapterId); const i = s.chapters.findIndex((x) => x._id === chapterId), j = i + (dir === 'up' ? -1 : 1); if (j < 0 || j >= s.chapters.length) return { moved: false }; [s.chapters[i], s.chapters[j]] = [s.chapters[j], s.chapters[i]]; save(b); return { moved: true }; },
    addLecture(batchId, subjectId, chapterId, m) {
      const { b, c } = loc(batchId, subjectId, chapterId); if (!m.channelMsgId) throw bad('Missing storage message id'); c.lectures = c.lectures || [];
      const n = c.lectures.length + 1; const l = { _id: nid(), name: clean(m.name, 80) || `Lecture ${String(n).padStart(2, '0')}`, duration: Math.max(0, Math.round(m.duration || 0)), fileType: m.fileType || 'video', size: m.size || 0, channelMsgId: m.channelMsgId, addedAt: Date.now() }; if (m.bk) l.bk = String(m.bk); if (m.fid) l.fid = String(m.fid); if (m.unitId) l.unitId = String(m.unitId);
      const pos = Math.floor(Number(m.position)); if (pos >= 1 && pos <= c.lectures.length) c.lectures.splice(pos - 1, 0, l); else c.lectures.push(l); save(b); return l;
    },
    /** Every stored file (lectures + notes) with its storage message id and its vault copy id (bk). */
    listMedia() { const out = []; for (const b of db.batch.getAll()) for (const s of b.subjects || []) for (const c of s.chapters || []) { for (const l of c.lectures || []) out.push({ kind: 'lecture', batchId: b._id, id: l._id, name: l.name, msg: l.channelMsgId, bk: l.bk || '' }); for (const n of c.notes || []) out.push({ kind: 'note', batchId: b._id, id: n._id, name: n.name, msg: n.channelMsgId, bk: n.bk || '' }); } return out; },
    /** Update storage/vault message ids of one file by its id (used by the vault backup/restore only). */
    setMediaIds(batchId, id, patch) { const b = db.batch.getOne(batchId); if (!b) return false; let hit = false; for (const s of b.subjects || []) for (const c of s.chapters || []) for (const x of [...(c.lectures || []), ...(c.notes || [])]) if (x._id === id) { if (patch.msg) x.channelMsgId = patch.msg; if (patch.bk) x.bk = String(patch.bk); hit = true; } if (hit) save(b); return hit; },
    renameLecture(lectureId, name) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); const b = db.batch.getOne(e.batch._id); const l = b.subjects.find((s) => s._id === e.subject._id).chapters.find((c) => c._id === e.chapter._id).lectures.find((x) => x._id === lectureId); l.name = clean(name, 80) || l.name; save(b); return l; },
    deleteLecture(lectureId) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === e.chapter._id); c.lectures = c.lectures.filter((l) => l._id !== lectureId); save(b); return { deleted: true }; },
    addNote(batchId, subjectId, chapterId, m) { const { b, c } = loc(batchId, subjectId, chapterId); if (!m.channelMsgId) throw bad('Missing storage message id'); if (m.bk) m = { ...m, bk: String(m.bk) }; c.notes = c.notes || []; const n = { _id: nid(), name: clean(stripExt(m.name), 80) || `Notes ${c.notes.length + 1}`, fileType: m.fileType || 'document', channelMsgId: m.channelMsgId }; if (m.fid) n.fid = String(m.fid); if (m.bk) n.bk = String(m.bk); c.notes.push(n); save(b); return n; },
    /* Units: optional groups of lectures inside a chapter (Chapter → Unit → Lectures). Lectures keep one chapter-wide number. */
    addUnit(batchId, subjectId, chapterId, name) { const { b, c } = loc(batchId, subjectId, chapterId); name = clean(name, 80); if (!name) throw bad('Unit name is required'); c.units = c.units || []; const ex = c.units.find((u) => u.name.toLowerCase() === name.toLowerCase()); if (ex) return ex; const u = { _id: nid(), name }; c.units.push(u); save(b); return u; },
    renameUnit(chapterId, unitId, name) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((x) => x._id === e.subject._id).chapters.find((x) => x._id === chapterId); const u = (c.units || []).find((x) => x._id === unitId); if (!u) throw nf('Unit not found'); u.name = clean(name, 80) || u.name; save(b); return u; },
    deleteUnit(chapterId, unitId) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((x) => x._id === e.subject._id).chapters.find((x) => x._id === chapterId); c.units = (c.units || []).filter((x) => x._id !== unitId); for (const l of c.lectures || []) if (l.unitId === unitId) l.unitId = ''; save(b); return { deleted: true }; },
    moveUnit(chapterId, unitId, dir) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((x) => x._id === e.subject._id).chapters.find((x) => x._id === chapterId); const a = c.units || []; const i = a.findIndex((x) => x._id === unitId), j = i + (dir === 'up' ? -1 : 1); if (i < 0 || j < 0 || j >= a.length) return { moved: false }; [a[i], a[j]] = [a[j], a[i]]; save(b); return { moved: true }; },
    setLectureUnit(lectureId, unitId) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((x) => x._id === e.subject._id).chapters.find((x) => x._id === e.chapter._id); if (unitId && !(c.units || []).some((u) => u._id === unitId)) throw bad('Unit not found'); const l = c.lectures.find((x) => x._id === lectureId); l.unitId = unitId || ''; save(b); return { unitId: l.unitId }; },
    /** Find a unit by name inside a chapter, creating it when missing. */
    ensureUnit(batchId, subjectId, chapterId, name) { return this.addUnit(batchId, subjectId, chapterId, name); },
    /** Copy chapters (+ their units, no lectures) from one batch's subject into another's. Existing chapter/unit names are kept, not duplicated. */
    copyStructure(fromBatchId, fromSubjectId, toBatchId, toSubjectId, opts = {}) {
      if (String(fromBatchId) === String(toBatchId) && String(fromSubjectId) === String(toSubjectId)) throw bad('Source and target are the same');
      const fb = db.batch.getOne(fromBatchId); const fs = fb && (fb.subjects || []).find((x) => x._id === fromSubjectId); if (!fs) throw nf('Source subject not found');
      const { b, s } = loc(toBatchId, toSubjectId); s.chapters = s.chapters || []; const low = (x) => String(x || '').trim().toLowerCase(); let chapters = 0, units = 0, kept = 0;
      /* opts.chapterIds / opts.unitKeys ('chapterId:unitId') pick parts of the source; with neither, everything is copied. opts.units === false skips units of picked chapters; opts.files copies the lectures + notes too (same stored videos). */
      const pickC = Array.isArray(opts.chapterIds) ? new Set(opts.chapterIds.map(String)) : null; const pickU = Array.isArray(opts.unitKeys) ? new Set(opts.unitKeys.map(String)) : null; const all = !pickC && !pickU; let lectures = 0, notes = 0;
      for (const ch of fs.chapters || []) {
        const wantCh = all || (pickC && pickC.has(String(ch._id))); const wantUnits = (ch.units || []).filter((u) => (wantCh && opts.units !== false) || (pickU && pickU.has(ch._id + ':' + u._id))); if (!wantCh && !wantUnits.length) continue;
        let t = s.chapters.find((x) => low(x.name) === low(ch.name)); if (!t) { t = { _id: nid(), name: ch.name, lectures: [], notes: [], units: [] }; s.chapters.push(t); chapters++; } else kept++;
        t.units = t.units || []; const umap = new Map();
        for (const u of wantUnits) { let tu = t.units.find((x) => low(x.name) === low(u.name)); if (!tu) { tu = { _id: nid(), name: u.name }; t.units.push(tu); units++; } umap.set(u._id, tu._id); }
        if (opts.files && wantCh) {
          t.lectures = t.lectures || []; t.notes = t.notes || [];
          for (const l of ch.lectures || []) { const c2 = JSON.parse(JSON.stringify(l)); c2._id = nid(); if (l.unitId) { const m = umap.get(l.unitId); if (m) c2.unitId = m; else delete c2.unitId; } t.lectures.push(c2); lectures++; }
          for (const n of ch.notes || []) { const c2 = JSON.parse(JSON.stringify(n)); c2._id = nid(); t.notes.push(c2); notes++; }
        }
      }
      save(b); return { chapters, units, kept, lectures, notes };
    },
    /** Position helpers: lecture / note numbers are 1-based positions inside a chapter. */
    lectureAt(chapterId, n) { const e = index().ch.get(chapterId); return e ? (e.chapter.lectures || [])[Math.floor(n) - 1] || null : null; },
    noteAt(chapterId, n) { const e = index().ch.get(chapterId); return e ? (e.chapter.notes || [])[Math.floor(n) - 1] || null : null; },
    countsOf(chapterId) { const e = index().ch.get(chapterId); return { lectures: e ? (e.chapter.lectures || []).length : 0, notes: e ? (e.chapter.notes || []).length : 0 }; },
    /** Called with the batch id after any library change (used to refresh students' study plans). */
    onChange(fn) { listeners.push(fn); },
    missingOf(chapterId) { const e = index().ch.get(chapterId); return e ? labelsFor(e.chapter.lectures || [], e.chapter.skip || []).missing : []; },
    skippedOf(chapterId) { const e = index().ch.get(chapterId); return e ? (e.chapter.skip || []).slice() : []; },
    /** Lecture numbers the admin says do not exist (never recorded / removed). They are not reported as missing. */
    setSkipped(chapterId, nums) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const list = [...new Set((Array.isArray(nums) ? nums : String(nums || '').split(/[^\d]+/)).map((x) => Math.floor(Number(x))).filter((x) => x >= 1 && x <= 400))].sort((a, b) => a - b); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === chapterId); c.skip = list; save(b); return { skip: list }; },
    /** Next free lecture number that is neither used nor declared non-existent. */
    nextLabel(chapterId) { const e = index().ch.get(chapterId); if (!e) return 1; const ls = e.chapter.lectures || []; const used = new Set(labelsFor(ls, []).labels); const sk = new Set(e.chapter.skip || []); let n = 1; while (used.has(n) || sk.has(n)) n++; return n; },
    /** Highest lecture number in a chapter (as students see it). */
    lastLabel(chapterId) { const e = index().ch.get(chapterId); if (!e) return 0; const lb = labelsFor(e.chapter.lectures || [], e.chapter.skip || []).labels; return lb.length ? Math.max(...lb) : 0; },
    /** 1-based insert position that puts a lecture numbered n in its right place (0 = at the end). */
    positionForLabel(chapterId, n) { const e = index().ch.get(chapterId); if (!e) return 0; const lb = labelsFor(e.chapter.lectures || [], e.chapter.skip || []).labels; const i = lb.findIndex((x) => x > n); return i >= 0 ? i + 1 : 0; },
    labelOf(lectureId) { const e = index().lec.get(lectureId); if (!e) return 0; const ls = e.chapter.lectures || []; return labelsFor(ls).labels[ls.findIndex((l) => l._id === lectureId)] || 0; },
    numberOf(lectureId) { const e = index().lec.get(lectureId); return e ? (e.chapter.lectures || []).findIndex((l) => l._id === lectureId) + 1 : 0; },
    hasFile(chapterId, fid) { const e = index().ch.get(chapterId); if (!e || !fid) return null; const L = (e.chapter.lectures || []).findIndex((l) => l.fid === fid); if (L >= 0) return { kind: 'lecture', number: L + 1, name: e.chapter.lectures[L].name }; const N = (e.chapter.notes || []).findIndex((l) => l.fid === fid); return N >= 0 ? { kind: 'note', number: N + 1, name: e.chapter.notes[N].name } : null; },
    /** Move a lecture to number n inside its chapter (others shift). */
    setLectureNumber(lectureId, n) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === e.chapter._id); const i = c.lectures.findIndex((l) => l._id === lectureId); const j = Math.max(0, Math.min(c.lectures.length - 1, Math.floor(Number(n)) - 1 || 0)); const [l] = c.lectures.splice(i, 1); c.lectures.splice(j, 0, l); save(b); return { number: j + 1 }; },
    setNoteNumber(chapterId, noteId, n) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === chapterId); const i = (c.notes || []).findIndex((x) => x._id === noteId); if (i < 0) throw nf('Note not found'); const j = Math.max(0, Math.min(c.notes.length - 1, Math.floor(Number(n)) - 1 || 0)); const [x] = c.notes.splice(i, 1); c.notes.splice(j, 0, x); save(b); return { number: j + 1 }; },
    /** Swap the stored file of a lecture (same id, name, position — plans and progress survive). */
    replaceLecture(lectureId, m) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); if (!m.channelMsgId) throw bad('Missing storage message id'); const b = db.batch.getOne(e.batch._id); const l = b.subjects.find((s) => s._id === e.subject._id).chapters.find((c) => c._id === e.chapter._id).lectures.find((x) => x._id === lectureId); Object.assign(l, { channelMsgId: m.channelMsgId, duration: Math.max(0, Math.round(m.duration || 0)), size: m.size || 0, fileType: m.fileType || l.fileType, replacedAt: Date.now(), ...(m.fid ? { fid: String(m.fid) } : {}), ...(m.bk ? { bk: String(m.bk) } : { bk: undefined }) }); save(b); return l; },
    moveLecture(lectureId, dir) { const e = index().lec.get(lectureId); if (!e) throw nf('Lecture not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === e.chapter._id); const i = c.lectures.findIndex((l) => l._id === lectureId), j = i + (dir === 'up' ? -1 : 1); if (j < 0 || j >= c.lectures.length) return { moved: false }; [c.lectures[i], c.lectures[j]] = [c.lectures[j], c.lectures[i]]; save(b); return { moved: true }; },
    replaceNote(chapterId, noteId, m) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); if (!m.channelMsgId) throw bad('Missing storage message id'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === chapterId); const n = (c.notes || []).find((x) => x._id === noteId); if (!n) throw nf('Note not found'); Object.assign(n, { channelMsgId: m.channelMsgId, fileType: m.fileType || n.fileType, ...(m.fid ? { fid: String(m.fid) } : {}), ...(m.bk ? { bk: String(m.bk) } : { bk: undefined }) }); save(b); return n; },
    renameNote(chapterId, noteId, name) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === chapterId); const n = (c.notes || []).find((x) => x._id === noteId); if (!n) throw nf('Note not found'); n.name = clean(name, 80) || n.name; save(b); return n; },
    deleteNote(chapterId, noteId) { const e = index().ch.get(chapterId); if (!e) throw nf('Chapter not found'); const b = db.batch.getOne(e.batch._id); const c = b.subjects.find((s) => s._id === e.subject._id).chapters.find((x) => x._id === chapterId); c.notes = (c.notes || []).filter((n) => n._id !== noteId); save(b); return { deleted: true }; },
    /** Student-safe view of one batch subject: no storage ids, lecture numbers and totals. */
    view(batchId, subjectId) {
      const { b, s } = loc(batchId, subjectId);
      return { batchId: b._id, subjectId: s._id, subject: s.name, chapters: s.chapters.map((c, i) => { const ls = c.lectures || []; const lb = labelsFor(ls, c.skip || []); return { id: c._id, number: i + 1, name: c.name, missing: lb.missing, skip: c.skip || [], units: (c.units || []).map((u) => ({ id: u._id, name: u.name })), lectures: ls.map((l, k) => ({ id: l._id, number: k + 1, label: lb.labels[k], unitId: l.unitId || '', name: l.name, duration: l.duration || 0, fileType: l.fileType })), notes: (c.notes || []).map((n) => ({ id: n._id, name: n.name })), seconds: ls.reduce((x, l) => x + (l.duration || 0), 0) }; }) };
    },
    suggestName: (fileName, caption, opt = {}) => { const words = opt.words || []; const cap = clean(stripWords(caption, words), 80), fn = clean(stripWords(tidy(stripExt(fileName)), words), 80); return opt.prefer === 'filename' ? (fn || cap) : (cap || fn); },
    stripWords,
    /** Applies the remove-words list to every stored lecture / note name; returns how many were changed. */
    cleanAllNames(words) {
      let renamed = 0; if (!words || !words.length) return { renamed };
      for (const b of db.batch.getAll()) { let dirty = false; for (const s of b.subjects || []) for (const c of s.chapters || []) for (const x of [...(c.lectures || []), ...(c.notes || [])]) { const nn = clean(stripWords(x.name, words), 80); if (nn && nn !== x.name) { x.name = nn; renamed++; dirty = true; } } if (dirty) save(b); }
      return { renamed };
    },
    numFromName,
    /** Where a lecture named like "Lecture 5 ..." belongs: before the first lecture with a bigger number (0 = end). */
    autoPosition(chapterId, name, unitId) { const N = numFromName(name); const e = index().ch.get(chapterId); if (!N || !e) return 0; const ls = e.chapter.lectures || []; const i = ls.findIndex((l) => (l.unitId || '') === (unitId || '') && (() => { const k = numFromName(l.name); return k && k > N; })()); return i >= 0 ? i + 1 : 0; },
  };
  return api;
}
module.exports = { createContent, labelsFor };
