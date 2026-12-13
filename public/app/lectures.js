/* Lectures tab: Level → Free/Premium → Subjects → Faculty → Batches → Chapters → lecture picker. */
(function () {
  'use strict';
  const { ic, esc, pl, hm } = U;
  const ICON = { accounts: 'book-2', 'adv. accounts': 'book-2', laws: 'scale', law: 'scale', 'corp. laws': 'scale', economics: 'trending-up', quant: 'calculator', costing: 'calculator', auditing: 'book', fm: 'trending-up', sm: 'calculator', 'income tax': 'receipt-tax', gst: 'receipt-tax', taxation: 'receipt-tax' };
  const COL = ['var(--p)', '#2f7cc4', '#3f9b5a', '#e09b2d', '#2f9e8f', '#c4466e', '#d0643a', '#8a5bd0'];
  const LVL = { foundation: ['CA Foundation', 'Accounts, Laws, Economics & Quant', '#2f7cc4', 'book'], intermediate: ['CA Intermediate', 'Group I & Group II subjects', '#4a8a1f', 'school'], final: ['CA Final', 'FR, AFM, Audit, Direct & Indirect Tax, SPOM', '#b23a5c', 'crown'] };
  const finalOn = () => !!(U.me && U.me.config && U.me.config.finalEnabled);
  /** The level is asked once: it lives on the server and is mirrored in this device's storage as a fallback. */
  const lsLevel = (v) => { try { if (v) { localStorage.setItem('sm_level', v); return v; } const k = localStorage.getItem('sm_level'); return k === 'foundation' || k === 'intermediate' || (k === 'final' && finalOn()) ? k : ''; } catch (e) { return v || ''; } };
  const st = { level: '', tab: 'free', view: 'home', subj: null, fac: null, bid: null, sid: null, type: 'regular', nch: null };
  let nsel = { multi: false, sel: {}, busy: false }; let tree = null, loading = null, host = null, hist = [], backFns = [], bview = null, sheet = null;
  const snap = () => ({ nch: st.nch, view: st.view, subj: st.subj, fac: st.fac, bid: st.bid, sid: st.sid, type: st.type, tab: st.tab });
  function go(next) { hist.push(snap()); Object.assign(st, next); const fn = () => back(); backFns.push(fn); Back.push(fn); draw(); host && host.parentElement && (host.parentElement.scrollTop = 0); }
  function back() { const prev = hist.pop(); const fn = backFns.pop(); if (fn) Back.pop(fn); if (prev) Object.assign(st, prev); draw(); }
  function reset() { hist = []; backFns.forEach((f) => Back.pop(f)); backFns = []; }
  const alwaysAtt = () => !!(tree && tree.config && tree.config.attemptStep === 'always');
  const subjEntry = () => tree && tree.subjects.find((s) => s.name === st.subj);
  const tabBatches = (f) => f.batches.filter((b) => (st.tab === 'premium' ? b.premium : !b.premium)).sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')));
  const facsT = (s, type) => s.faculties.map((f) => ({ ...f, batches: tabBatches(f).filter((b) => (b.type || 'regular') === type) })).filter((f) => f.batches.length);
  const visFacs = (s) => facsT(s, st.type);
  const nTeach = (s) => new Set([...facsT(s, 'regular'), ...facsT(s, 'fastrack')].map((f) => f.id)).size;
  const hasFx = () => !!(tree && tree.subjects.some((s) => s.faculties.some((f) => f.batches.some((b) => b.type === 'fastrack'))));
  /** Regular / Fastrack switch — shown INSIDE a subject (not on the subjects list), with the teacher count of each. */
  const typeSeg = (sj) => { const r = facsT(sj, 'regular').length, x = facsT(sj, 'fastrack').length; return x ? `<div class="seg soft"><button class="${st.type === 'regular' ? 'on' : ''}" data-l="type" data-v="regular">${ic('book')}Regular (${r})</button><button class="${st.type === 'fastrack' ? 'on' : ''}" data-l="type" data-v="fastrack">${ic('bolt')}Fastrack (${x})</button></div>` : ''; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** Attempt shown on a batch: the admin's label (e.g. “May 2027”), else the month of its start date. */
  const att = (b) => { if (b.label) return b.label; const d = b.startDate ? new Date(b.startDate) : null; return d && !isNaN(d) ? MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() : ''; };
  const pinned = (id) => tree && tree.pins.includes(id);
  const fav = (b) => `<button class="pin ${pinned(b.batchId) ? 'on' : ''}" data-l="pin" data-v="${esc(b.batchId)}" aria-label="Pin">${ic(pinned(b.batchId) ? 'heart-filled' : 'heart')}Pin</button>`;
  const avatar = (f) => `<div class="ci" style="${f.color && !f.pic ? `background:linear-gradient(145deg,${esc(f.color)},#4b3fa8)` : ''}">${f.pic ? `<img src="${esc(f.pic)}" alt="">` : U.ini(f.name)}</div>`;
  const titleRow = (t, sub) => `<div class="trow"><button class="sq" data-l="back" aria-label="Back">${ic('chevron-left')}</button><div><h2>${t}</h2><p>${sub}</p></div></div>`;

  let exam = null;
  function checkPlan() { U.A('GET', '/plan').then((r) => { const v = !!(r && r.plan); const pp = r && r.plan; exam = pp && pp.daysToExam != null ? { days: pp.daysToExam, month: pp.examMonth, pct: pp.pct } : null; if (v !== !!st.hasPlan || exam) { st.hasPlan = v; if (host && host.isConnected && st.view !== 'batch') { try { draw(); } catch (e) {} } } }).catch(() => {}); }
  /* Saved copy of the lecture list: reopening the app shows it instantly, the fresh list replaces it a moment later. */
  const tkey = () => 'sm_tree_' + st.level + '_' + ((U.me && U.me.id) || '');
  const tsave = (d) => { try { const j = JSON.stringify(d); if (j.length < 1.5e6) localStorage.setItem(tkey(), JSON.stringify({ at: Date.now(), j })); } catch (e) { /* storage full or blocked */ } };
  const tread = () => { try { const c = JSON.parse(localStorage.getItem(tkey()) || 'null'); if (c && c.j && Date.now() - c.at < 7 * 864e5) return { raw: c.j, d: JSON.parse(c.j) }; } catch (e) { /* ignore */ } return null; };
  async function load(force) { if (loading && !force) return loading; loading = U.A('GET', '/tree?level=' + st.level).then((d) => { tree = d; tsave(d); return d; }).catch((e) => { loading = null; throw e; }); return loading; }
  const tabs = () => `<div class="seg ${st.tab === 'premium' ? 'prem' : ''}"><button class="${st.tab === 'free' ? 'on' : ''}" data-l="tab" data-v="free">${ic('school')}Free Lectures</button><button class="${st.tab === 'premium' ? 'on' : ''}" data-l="tab" data-v="premium">${ic('crown')}Premium ${ic('lock')}</button></div>`;

  function nativeConfirm(msg) { return new Promise((res) => { const t = U.TG; if (t && t.showConfirm) { try { t.showConfirm(msg, (ok) => res(!!ok)); return; } catch (e) {} } U.confirm(msg, '', 'OK').then(res); }); }
  function vPick() { const mk = (k) => { const [n, d, c, i] = LVL[k]; return `<button class="lvc" data-l="level" data-v="${k}" style="border-color:${c}55;background:linear-gradient(135deg,${c}22,transparent)"><div class="ic" style="color:${c}">${ic(i)}</div><div class="m"><b style="color:${c}">${n}</b><span>${d}</span></div><div class="go" style="background:${c}">${ic('chevron-right')}</div></button>`; }; return `<div class="pickl fade"><div class="ic">${ic('school')}</div><h2>Choose your level</h2><p>Pick what you're studying. You can switch any time from the Lectures tab.</p>${mk('foundation')}${mk('intermediate')}${finalOn() ? mk('final') : ''}</div>`; }
  let ann = null; const annSeen = () => { try { return localStorage.getItem('sm_ann') || ''; } catch (e) { return ''; } };
  function loadAnn() { U.A('GET', '/announcements').then((d) => { ann = (d.items || [])[0] || null; if (ann && ann.id !== annSeen() && st.view === 'home') draw(); }).catch(() => {}); }
  const noticeBar = () => { const n = (U.me.config || {}).notice; if (!n || !n.text) return ''; const c = n.style === 'warn' ? '#e0a030' : n.style === 'good' ? '#2fb67f' : '#5b8def'; return `<div class="ntc fade" style="border:1px solid ${c}55;background:${c}1f;border-radius:16px;padding:10px 12px;margin-bottom:9px;display:flex;gap:9px;align-items:flex-start"><span style="color:${c}">${ic(n.style === 'warn' ? 'alert-triangle' : n.style === 'good' ? 'sparkles' : 'bulb')}</span><div style="flex:1;font-size:13.5px;line-height:1.4">${esc(n.text)}${n.link ? ` <button data-l="annb" data-u="${esc(n.link)}" style="background:none;border:0;padding:0;color:${c};font-weight:700;font:inherit">Open ›</button>` : ''}</div></div>`; };
  function loadExam() { if (U.guest) return; U.A('GET', '/plan').then((d) => { const p = d && d.plan; exam = p && p.daysToExam != null ? { days: p.daysToExam, month: p.examMonth, pct: p.pct } : null; if (exam && st.view === 'home') draw(); }).catch(() => {}); }
  const examCard = () => exam ? `<button class="big" data-l="planner" style="margin-bottom:9px"><div class="ic">${ic('calendar')}</div><div><b>${exam.days} days to ${esc(exam.month)} exam</b><span>Your study plan is ${exam.pct}% done</span></div></button>` : '';
  const quick = () => { const cf = U.me.config || {}; const b = []; if ((cf.faq || []).length) b.push(['help', 'headset', 'Help']); if (U.me.bot) b.push(['share', 'share', 'Share']); if (window.Extras) Extras.pills().forEach((x) => b.push(x)); if (cf.icaiLink) b.push(['icai', 'speakerphone', 'ICAI updates']); return b.length ? `<div class="qk fade">${b.map((x) => `<button class="qkb" data-l="${x[0]}">${ic(x[1])}${x[2]}</button>`).join('')}</div>` : ''; };
  const helpSheet = () => { const f = (U.me.config || {}).faq || []; U.sheet(`<h3>Help center</h3><div class="faq">${f.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('')}</div>`); };
  const shareBot = () => U.openLink('https://t.me/share/url?url=' + encodeURIComponent('https://t.me/' + U.me.bot) + '&text=' + encodeURIComponent((U.me.brand || 'This bot') + ' — free CA lectures, notes and a study planner, right inside Telegram.'));
  function annBanner() {
    if (!ann || ann.id === annSeen()) return ''; const cfg = (U.me && U.me.config) || {}; const url = ann.btnUrl === '@support' ? cfg.supportLink : ann.btnUrl;
    return `<div class="annc fade"><div class="annh"><span class="ico">${ic('sparkles')}</span><div class="annt"><b>${esc(ann.heading)}</b><p>${esc(ann.body)}</p></div><button class="annx" data-l="annx" aria-label="Dismiss">${ic('x')}</button></div>${ann.btnText && url ? `<button class="btn sm annb" data-l="annb" data-u="${esc(url)}">${ic(ann.btnUrl === '@support' ? 'headset' : 'external')}${esc(ann.btnText)}</button>` : ''}</div>`;
  }
  /** "N new faculty added" card: shows faculties/batches added in the last N days (Admin → Bot configuration → "New faculty card"), until the student dismisses it. */
  function newsList() {
    const days = Number((U.me.config || {}).newFacultyDays == null ? 7 : U.me.config.newFacultyDays); if (!days || !tree) return []; const cut = Date.now() - days * 864e5; let seen = 0; try { seen = +localStorage.getItem('sm_nf_' + st.level) || 0; } catch (e) {}
    const out = []; for (const s of tree.subjects) for (const f of s.faculties) { const nb = f.batches.filter((b) => b.addedAt > cut && b.addedAt > seen && (st.tab === 'premium') === !!b.premium); if (!nb.length) continue; const b = nb.sort((x, y) => y.addedAt - x.addedAt)[0]; out.push({ s, f, b, fresh: (f.createdAt || 0) > cut }); }
    return out.sort((x, y) => y.b.addedAt - x.b.addedAt).slice(0, 3);
  }
  function newsCard() {
    const l = newsList(); if (!l.length) return ''; const allFresh = l.every((x) => x.fresh);
    return `<div class="nfc fade"><div class="nfh"><div class="nfi">${ic('sparkles')}</div><div class="nft"><b>${l.length} new ${allFresh ? 'faculty' : l.length > 1 ? 'batches' : 'batch'} added</b><span>Fresh batches just landed — take a look</span></div><button class="nfx" data-l="nfx" aria-label="Dismiss">${ic('x')}</button></div>${l.map((x, i) => `<button class="nfr" data-l="nf" data-i="${i}"><span class="nfa" style="background:${esc(x.f.color || 'var(--p2)')}">${esc(x.f.initials || '?')}</span><span class="nfm"><b>${esc(x.f.name)}</b><span>${esc(x.s.name)}${x.b.type === 'fastrack' ? ' · Fastrack' : ''}${x.b.label ? ' · ' + esc(x.b.label) : ''}</span></span>${ic('chevron-right')}</button>`).join('')}</div>`;
  }
  function vHome() {
    const subs = tree.subjects; const premAny = subs.some((s) => s.faculties.some((f) => f.batches.some((b) => b.premium)));
    let h = noticeBar() + (window.Extras ? Extras.home() : '') + examCard() + quick() + annBanner() + newsCard() + tabs() + `<div class="seg blue lv"><button class="${st.level === 'foundation' ? 'on' : ''}" data-l="switch" data-v="foundation">${ic('book')}Foundation</button><button class="${st.level === 'intermediate' ? 'on' : ''}" data-l="switch" data-v="intermediate">${ic('school')}Inter</button>${finalOn() ? `<button class="${st.level === 'final' ? 'on' : ''}" data-l="switch" data-v="final">${ic('crown')}Final</button>` : ''}</div>`;
    if (st.tab === 'premium' && !premAny) return h + `<div class="card-prem fade"><div class="ic">${ic('crown')}</div><h2 style="margin-bottom:5.5px">Premium Lectures</h2><p style="color:var(--mu);margin-bottom:14.5px">Premium faculty batches unlock with a Premium subscription.</p><button class="btn amber block" data-l="benefits" style="padding:14px">${ic('crown')}Check Premium Benefits</button></div>`;
    h += `<div class="lab">${ic('books')}Subjects</div>`;
    h += subs.length ? `<div class="grid fade">${subs.map((s, i) => { const n = nTeach(s); const c = esc(s.color && /^#/.test(s.color) ? s.color : COL[i % COL.length]); return `<button class="sub" data-l="subject" data-v="${esc(s.name)}" style="--c:${c}"><div class="go">${ic('chevron-right')}</div><div class="ic">${ic(ICON[s.name.toLowerCase()] || 'book')}</div><div class="t">${esc(s.name)}</div><span class="chip p">${ic('user')}${pl(n, 'teacher')}</span><div class="bar"></div></button>`; }).join('')}</div>` : U.empty('books', 'No subjects available yet');
    h += `<button class="big" data-l="planner" style="border-color:rgba(212,87,126,.4);background:linear-gradient(135deg,rgba(168,56,92,.2),var(--card))"><div class="ic" style="color:var(--roseL)">${ic('calendar')}</div><div><b style="color:var(--roseL)">${st.hasPlan ? 'View My Plan' : 'Customised Planner'}</b><span>${st.hasPlan ? 'Continue where you left off' : 'Build your own schedule'}</span></div><div class="go" style="background:var(--gradR)">${ic('chevron-right')}</div></button>`;
    if ((U.me.config || {}).testSeriesEnabled !== false) { const lockT = !(window.Access && Access.state && (Access.state.active || Access.state.staff)); h += `<button class="big" data-l="tests" style="margin-top:9.5px;border-color:${lockT ? 'var(--line)' : 'rgba(47,182,127,.4)'};background:linear-gradient(135deg,rgba(47,182,127,.12),var(--card))"><div class="ic" style="color:var(--g)">${ic('file-text')}</div><div><b>Test Series</b><span>${lockT ? 'Activate free access in the Access tab' : 'Practice tests & mock papers'}</span></div><div class="go" style="background:${lockT ? 'var(--card2)' : 'var(--gradG)'}">${ic(lockT ? 'lock' : 'chevron-right')}</div></button>`; }
    return h;
  }
  function vSubject() {
    const s = subjEntry(); if (!s) return vHome(); if (!facsT(s, st.type).length && facsT(s, st.type === 'regular' ? 'fastrack' : 'regular').length) st.type = st.type === 'regular' ? 'fastrack' : 'regular';
    const list = visFacs(s); const total = nTeach(s);
    const h = tabs() + titleRow(esc(s.name), `${pl(total, 'teacher')} · choose one`) + typeSeg(s);
    if (!list.length) return h + U.empty('user-off', `No ${st.type} batches yet`);
    return h + `<div class="fade">` + list.map((f) => { const bs = f.batches, one = bs.length === 1 && !alwaysAtt(), b0 = bs[0];
      const meta = one ? `<div class="row">${att(b0) ? `<span class="chip g">${ic('calendar')}${esc(att(b0))}</span>` : ''}${b0.institute ? `<span class="chip d">${ic('building')}${esc(b0.institute)}</span>` : ''}${b0.premium ? `<span class="chip a">${ic('crown')}Premium</span>` : ''}</div><div class="meta"><span>${ic('book')}${pl(b0.chapters, 'chapter')}</span>${b0.seconds ? `<span>${ic('clock')}${hm(b0.seconds)}</span>` : `<span>${ic('player-play')}${pl(b0.lectures, 'lecture')}</span>`}</div>` : `<div class="row"><span class="chip g">${pl(bs.length, 'batch', 'batches')}</span></div><div class="meta" style="gap:5.5px">${att(bs[0]) ? `Latest: <b style="color:var(--tx)">${esc(att(bs[0]))}</b>` : ''}</div>`;
      return `<div class="fc" role="button" tabindex="0" data-l="${one ? 'batch' : 'faculty'}" data-c="${one ? esc(b0.color || f.color || '') : ''}" style="--ac:${one ? esc(b0.color || f.color || '') : esc(f.color || '')}" data-v="${esc(one ? b0.batchId : f.id)}" data-s="${esc(one ? b0.subjectId : '')}">${avatar(f).replace('class="ci"', one ? 'class="ci"' : 'class="ci multi"')}<div class="m"><div class="nm">${esc(f.name)}</div>${meta}</div><div class="chev">${ic('chevron-right')}</div>${one ? fav(b0) : ''}</div>`; }).join('') + '</div>';
  }
  function vFaculty() {
    const s = subjEntry(); const f = s && visFacs(s).find((x) => x.id === st.fac); if (!f) return vSubject(); const bs = f.batches.filter((b) => b.type === st.type);
    return tabs() + titleRow(esc(s.name) + ' › ' + esc(f.name), `Choose your attempt · ${bs.length}`) + '<div class="fade">' + bs.map((b) => `<div class="fc" role="button" tabindex="0" data-l="batch" data-c="${esc(b.color || f.color || '')}" style="--ac:${esc(b.color || f.color || '')}" data-v="${esc(b.batchId)}" data-s="${esc(b.subjectId)}">${avatar(f)}<div class="m"><div class="nm">${esc(f.name)}</div><div class="row">${att(b) ? `<span class="chip g">${ic('calendar')}${esc(att(b))}</span>` : ''}${b.institute ? `<span class="chip d">${ic('building')}${esc(b.institute)}</span>` : ''}${b.premium ? `<span class="chip a">${ic('crown')}Premium</span>` : ''}${window.Extras && Extras.isNew(b) ? '<span class="chip nw">NEW</span>' : ''}</div><div class="meta"><span>${ic('book')}${pl(b.chapters, 'chapter')}</span><span>${ic('clock')}${b.seconds ? hm(b.seconds) : pl(b.lectures, 'lecture')}</span></div></div><div class="chev">${ic('chevron-right')}</div>${fav(b)}</div>`).join('') + '</div>';
  }
  /** Accent colour of the open batch: the batch/faculty colour set in admin, else its subject's colour. Off with Bot config → "Colour each batch page…". */
  const hexRgb = (h) => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h || ''); if (!m) return ''; let x = m[1]; if (x.length === 3) x = x.split('').map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)).join(','); };
  function themeStyle() {
    if (((U.me || {}).config || {}).subjectThemes === false) return ''; let c = st.bcol; if (!hexRgb(c)) { const i = tree ? tree.subjects.findIndex((x) => x.name === st.subj) : -1; const sc = i >= 0 ? tree.subjects[i].color : ''; c = hexRgb(sc) ? sc : (COL[i % COL.length] && /^#/.test(COL[i % COL.length]) ? COL[i % COL.length] : ''); }
    const rgb = hexRgb(c); return rgb ? `--tp:${c};--tpr:${rgb};` : '';
  }
  function vBatch() { const x = vBatchIn(); const t = themeStyle(); return t ? `<div class="themed" style="${t}">${x}</div>` : x; }
  function vBatchIn() {
    const v = bview; if (!v) return `<div class="wrap">${U.sk}</div>`; const f = v.faculty || { name: v.batchName, initials: '', color: '' }; const locked = v.locked;
    let h = `<div class="trow" style="margin-bottom:9.5px"><button class="sq" data-l="back" aria-label="Back">${ic('chevron-left')}</button><div><h2 style="font-size:clamp(14px,5vw,17px)">${esc(st.subj || v.subject)} › ${esc(f.name)}</h2></div></div>`;
    h += `<div class="hero hx fade">${avatar(f)}<div style="min-width:0"><h3>${esc(f.name)}</h3><div class="row"><span class="chip">${ic('book')}${esc(st.subj || v.subject)}</span>${v.label ? `<span class="chip">${esc(v.label)}</span>` : ''}${v.institute ? `<span class="chip">${ic('building')}${esc(v.institute)}</span>` : ''}</div><div class="hxs"><span><b>${v.chapters.length}</b>chapters</span><span><b>${v.chapters.reduce((n, c) => n + c.lectures.length, 0)}</b>lectures</span><span><b>${hm(v.chapters.reduce((n, c) => n + (c.seconds || 0), 0)) || '0m'}</b>content</span></div></div></div>`;
    if (locked) h += v.reason === 'premium' ? `<div class="lock prem"><div class="b">${ic('crown')}</div><div>Premium batch — unlock it to open chapters</div></div><div class="acts"><button class="btn amber" data-l="benefits">${ic('crown')}Unlock${v.price ? ' · ₹' + esc(v.price) : ''}</button></div>` : `<div class="lock"><div class="b">${ic('lock')}</div><div>Activate your free access in the Access tab to open chapters</div></div><div class="acts"><button class="btn" data-l="access">${ic('shield-check')}Open Access tab</button></div>`;
    if (!v.chapters.length) return h + U.empty('book-off', 'No chapters yet — check back soon');
    return h + `<div class="fade" style="${st.bcol ? '--ac:' + esc(st.bcol) : ''}">` + v.chapters.slice().sort((a, b) => ((a.lectures.length || a.notes.length) ? 0 : 1) - ((b.lectures.length || b.notes.length) ? 0 : 1)) /* chapters with content first, “Coming soon” ones at the bottom */.map((c) => { const hasN = c.notes.length > 0; const hasL = c.lectures.length > 0; const num = String(c.number).padStart(2, '0');
      return `<div class="ch ${locked ? 'lk' : ''}"${locked ? ` data-l="${v.reason === 'premium' ? 'benefits' : 'access'}" role="button"` : ''}><div class="num">${num}</div><div style="flex:1;min-width:0"><div class="nm">${esc(c.name)}</div>${hasL ? `<span class="chip">${ic('player-play-filled')}${pl(c.lectures.length, 'lecture')}${c.seconds ? ' · ' + hm(c.seconds) : ''}</span>` : ''}${!locked ? `<div class="btns">${hasL ? `<button class="b1" data-l="lectures" data-v="${esc(c.id)}">${ic('player-play')}Lectures</button>` : ''}${hasN ? `<button class="b2" data-l="notes" data-v="${esc(c.id)}">${ic('file-text')}${hasL ? 'Notes' : 'Get Notes'}</button>` : ''}</div>` : ''}${!hasL && !hasN ? '<span class="chip">Coming soon</span>' : ''}</div>${locked ? ic('lock', 'pl') : ''}</div>`; }).join('') + '</div>';
  }
  /** Notes page: header card, Select Multiple / Select All, one card per file. Tap a file to send it to the bot. */
  const ext = (n) => { const m = /\.([A-Za-z0-9]{2,5})$/.exec(n || ''); return m ? m[1].toUpperCase() : 'PDF'; };
  function vNotes() {
    const v = bview; if (!v) return `<div class="wrap">${U.sk}</div>`; const c = v.chapters.find((x) => x.id === st.nch); if (!c) return vBatch(); const f = v.faculty || { name: v.batchName }; const N = nsel; const n = Object.keys(N.sel).length; const notes = c.notes || [];
    return `${titleRow(esc(v.subject), esc(f.name))}<div class="nt-hero fade"><div class="nt-ic">${ic('file-text')}</div><div><h3>${esc(c.name)}</h3><div class="row"><span class="chip">${esc(f.name)}</span><span class="chip">${pl(notes.length, 'file')}</span></div></div></div>
      <div class="nt-bar"><button class="${N.multi ? 'on' : ''}" data-l="ntmulti">${ic(N.multi ? 'checkbox' : 'square')}${N.multi ? 'Cancel' : 'Select Multiple'}</button><button class="fill" data-l="ntall">${ic('checkbox')}Select All</button></div>
      <div class="fade" style="padding-bottom:${N.multi ? 82 : 0}px">${notes.map((x, i) => `<button class="nt-c ${N.sel[x.id] ? 'sel' : ''}" data-l="nt" data-v="${esc(x.id)}"><span class="nt-i">${N.multi ? ic(N.sel[x.id] ? 'checkbox' : 'square') : ic('file-text')}</span><span class="nt-m"><b>${esc(x.name)}</b><span class="row"><span class="chip g">${ext(x.name)}</span><span class="chip d">#${String(i + 1).padStart(2, '0')}</span></span></span>${N.multi ? '' : `<span class="nt-go">${ic('chevron-right')}</span>`}</button>`).join('') || U.empty('file-text', 'No notes yet')}</div>
      ${N.multi ? `<div class="nt-send"><button class="btn block" data-l="ntsend" ${n && !N.busy ? '' : 'disabled'}>${ic('send')} ${N.busy ? 'Sending…' : n ? `Send ${n} Note${n === 1 ? '' : 's'} to Bot` : 'Select notes to send'}</button></div>` : ''}`;
  }
  async function sendNotes(ids, force) {
    if (nsel.busy) return; nsel.busy = true; if (nsel.multi) draw();
    try { const r = await U.A('POST', '/notes/send', { chapterId: st.nch, ids, force: !!force }); nsel = { multi: false, sel: {}, busy: false }; if (r.already && r.already.length) { draw(); return showAlready(r, true, r.via, () => sendNotes(r.already.map((x) => x.id), true)); } if (r.sent) sentToast(r.sent, true, r.via, false); if (r.failed && r.failed.length) showSent(r.sent, r.failed, true, r.via); draw(); }
    catch (e) { nsel.busy = false; draw(); if (e.status === 402) { U.toast(e.message, 'err'); go2('access'); } else if (e.status === 403 && /delivery bot|Start the bot/i.test(e.message)) showSent(0, [{ error: e.message }], true); else U.fail(e); }
  }
  const tsItems = () => (((U.me.config || {}).testSeriesItems) || []).filter((x) => x.level === 'both' || x.level === st.level);
  function vTests() {
    const items = tsItems(); const subs = tree.subjects;
    const h = tabs() + titleRow('Test Series', 'Choose a subject');
    if (!items.length) return h + U.empty('file-text', 'Tests are coming soon');
    return h + '<div class="grid fade">' + items.map((x, i) => { const si = subs.findIndex((s) => s.name.toLowerCase() === x.subject.toLowerCase()); const s = subs[si]; const c = esc(s && s.color && /^#/.test(s.color) ? s.color : COL[(si < 0 ? i : si) % COL.length]);
      return `<button class="sub" data-l="ttest" data-u="${esc(x.url)}" style="--c:${c}"><div class="go">${ic('external')}</div><div class="ic">${ic(ICON[x.subject.toLowerCase()] || 'file-text')}</div><div class="t">${esc(x.subject)}</div>${x.title ? `<span class="chip p">${esc(x.title)}</span>` : ''}<div class="bar"></div></button>`; }).join('') + '</div>';
  }
  function body() { if (!st.level) return vPick(); if (!tree) return U.sk; return ({ home: vHome, subject: vSubject, faculty: vFaculty, batch: vBatch, tests: vTests, notes: vNotes }[st.view] || vHome)(); }
  function draw() { if (!host) return; host.innerHTML = `<div class="wrap">${body()}</div>`; if (window.Main) Main.afterDraw(host); }

  /* ── lecture picker ── */
  const usable = (x, notes) => !!x;
  function openPicker(chId, mode) {
    const c = bview.chapters.find((x) => x.id === chId); if (!c) return; const notes = mode === 'notes';
    const items = notes ? c.notes.map((n, i) => ({ id: n.id, n: i + 1, label: n.name, sub: '' })) : (() => { const un = c.units || []; const nm = (x) => (un.find((u) => u.id === x.unitId) || {}).name || ''; const rank = (x) => { const i = un.findIndex((u) => u.id === x.unitId); return i < 0 ? 9999 : i; }; return c.lectures.slice().sort((a, b) => rank(a) - rank(b) || a.number - b.number).map((l) => ({ id: l.id, n: l.label || l.number, u: nm(l), label: l.name, sub: l.duration ? hm(l.duration) : '', at: (bview.requested || {})[l.id] || 0, sec: l.duration || 0 })); })();
    sheet = { chId, mode, multi: false, sel: {}, items, name: c.name, busy: false, missing: notes ? [] : (c.missing || []) }; drawSheet();
  }
  /* Tiles, grouped under unit headings when the chapter has units (Chapter → Unit → Lectures). */
  function tilesHtml(S, notes) {
    const tile = (x) => `<button class="tile ${S.sel[x.id] ? 'sel' : ''}" data-z="tile" data-v="${esc(x.id)}" title="${esc(x.label)}">${x.at && !notes ? '<i class="rdot"></i>' : ''}${S.sel[x.id] ? ic('check') : x.n}<small>${S.sel[x.id] ? '' : esc(notes ? 'PDF' : x.sub || '')}</small></button>`;
    if (notes || !S.items.some((x) => x.u)) return `<div class="tiles">${S.items.map(tile).join('')}</div>`;
    const order = [], m = {}; S.items.forEach((x) => { const k = x.u || ''; if (!(k in m)) { m[k] = []; order.push(k); } m[k].push(x); });
    return order.map((k) => `<div class="ut">${ic(k ? 'folder' : 'list')}<b>${esc(k || 'Other lectures')}</b><span>${pl(m[k].length, 'lecture')}</span></div><div class="tiles">${m[k].map(tile).join('')}</div>`).join('');
  }
  function drawSheet() {
    const S = sheet; if (!S) return; let o = document.getElementById('pk'); const selN = Object.keys(S.sel).length; const notes = S.mode === 'notes'; const q = bview.quota;
    if (!o) { o = U.sheet(''); o.id = 'pk'; const tv = themeStyle(); if (tv) { const sh = o.querySelector('.sheet'); if (sh) { sh.classList.add('themed'); sh.style.cssText += tv; } } const oc = o.close; o.close = () => { sheet = null; oc(); }; o.addEventListener('click', onSheet); }
    const rpt = !notes && (U.me.config || {}).lectureReport && !U.guest ? `<button class="rpt" data-z="report" title="Report a problem" aria-label="Report a problem">${ic('dots')}</button>` : '';
    const inner = `<div class="pk-h">${rpt}<div class="pl">${ic(notes ? 'file-text' : 'player-play-filled')}</div><div style="min-width:0"><h3>${esc(S.name)}</h3><div class="row pk-chips"><span class="chip d">${esc((bview.faculty || {}).name || bview.batchName)}</span><span class="chip p">${pl(S.items.length, notes ? 'note' : 'lecture')}</span>${!notes && bview.chapters.find((x) => x.id === S.chId).seconds ? `<span class="chip p">${ic('clock')}${hm(bview.chapters.find((x) => x.id === S.chId).seconds)}</span>` : ''}</div></div><button class="x" data-z="close" aria-label="Close">${ic('x')}</button></div>
      ${S.missing && S.missing.length ? `<div class="tip" style="color:var(--warn,#e0a030)">⚠️ Not uploaded yet: Lecture ${S.missing.slice(0, 12).join(', ')}${S.missing.length > 12 ? '…' : ''}</div>` : ''}
      ${(() => { if (notes || S.multi) return ''; const r = S.items.filter((x) => x.at); if (!r.length) return ''; const last = r.slice().sort((a, b) => b.at - a.at)[0]; return `<div class="reqbox"><div>${ic('history')}<span>You last requested <b>Lecture ${esc(String(last.n))}</b>${last.sec ? ` (${hm(last.sec)})` : ''}</span></div>${r.length === S.items.length ? `<div class="alld">${ic('sparkles')}<span>You've requested all lectures for this chapter!</span></div>` : ''}</div>`; })()}
      <div class="tip">${S.multi ? `Tap ${notes ? 'notes' : 'lectures'} to select, then send them all at once.` : `Tap a ${notes ? 'note' : 'lecture'} number to receive it instantly.`}</div>
      ${tilesHtml(S, notes)}
      ${!notes && q ? `<div class="ft"><span class="pillb" style="color:var(--mu)">${ic('chart-bar')}${q.left} available quota</span>${q.downloadsLeft > 0 ? `<button class="pillb ${S.save ? 'on' : ''}" data-z="save">${ic('download')}${S.save ? 'Saving allowed' : 'Allow saving'} · ${q.downloadsLeft} left</button>` : ''}</div>` : ''}
      ${S.multi ? `<div class="ft"><span class="pillb"><i style="width:7.5px;height:7.5px;border-radius:50%;background:var(--p)"></i>${selN} selected · ${S.items.length - selN} remaining</span></div><div class="row2"><button class="wide" data-z="cancel">Cancel</button><button class="wide send" data-z="send" ${selN && !S.busy ? '' : 'disabled'}>${ic('send')} ${S.busy ? 'Sending…' : `Send ${selN} ${notes ? 'Note' : 'Lecture'}${selN === 1 ? '' : 's'} to Bot`}</button></div>` : `<div class="ft"><button class="pillb" data-z="multi">${ic('square')}Select Multiple</button><button class="pillb on" data-z="all">${ic('checkbox')}Select All</button></div><button class="wide" data-z="close">Close</button>`}`;
    o.querySelector('.sheet').innerHTML = `<div class="grab"></div>${inner}`;
  }
  async function deliver(ids, force) {
    const S = sheet; const notes = S.mode === 'notes'; S.busy = true; drawSheet();
    if (!notes && window.Ads) setTimeout(() => { try { Ads.lectureTap(); } catch (e) { /* ads never block */ } }, 1500); /* ad no longer holds back the bot opening */
    /* Open the bot chat right away (lectures keep arriving there one by one); if the server answers very quickly we simply skip this. */
    const dv = (U.me && U.me.delivery) || {}; const firstTime = !!(dv.separate && dv.username && !dv.started); /* first time: the server queues the tap, we send the student to /start and the lecture follows by itself */
    let early = false; const tm = !notes && openBot() && !firstTime ? setTimeout(() => { early = true; botChat('delivery'); }, 350) : null;
    try { const r = notes ? await U.A('POST', '/notes/send', { chapterId: S.chId, ids, force: !!force }) : await U.A('POST', '/lectures/send', { ids, save: !!S.save, force: !!force, bg: !!tm }); clearTimeout(tm); const o = document.getElementById('pk'); if (r.quota) bview.quota = r.quota; (ids || []).forEach((id) => { if (!(r.failed || []).some((f) => f.id === id)) { bview.requested = bview.requested || {}; bview.requested[id] = Date.now(); } }); if (r.needStart) { if (o) o.close(); sheet = null; return startDelivery(); }
      const n = r.sent; const failed = r.failed || []; if (n && r.via !== 'main' && U.me && U.me.delivery) U.me.delivery.started = true;
      if (o) o.close(); if (r.already && r.already.length) { if (r.quota) bview.quota = r.quota; return showAlready(r, notes, r.via, () => { sheet = S; S.busy = false; deliver(r.already.map((x) => x.id), true); }, early); } if (n && !failed.length) sentToast(n, notes, r.via, !notes && openBot() && !early); else showSent(n, failed, notes, r.via);
    } catch (e) { clearTimeout(tm); S.busy = false; if (document.getElementById('pk')) drawSheet(); if (e.status === 402) { U.toast(e.message, 'err'); const o = document.getElementById('pk'); if (o) o.close(); go2('access'); } else if (e.status === 429) { U.toast(e.message, 'err'); } else U.fail(e); }
  }
  /** Opens the chat with the bot that delivered the files (delivery bot unless the main bot had to step in). */
  const botChat = (via) => { const d = (U.me && U.me.delivery) || {}; const sep = !!(d.separate && d.username && via !== 'main'); const u = sep ? d.username : (U.me && U.me.bot); if (u) U.openLink('https://t.me/' + u + (sep && !d.started ? '?start=dl' : '')); };
  /* First time only: opens the delivery bot with a deep link. After the student presses START the server sends the tapped lecture automatically. */
  const startDelivery = () => { const d = (U.me && U.me.delivery) || {}; if (!d.username) return U.toast('Delivery bot is not set up. Please tell support.', 'err'); U.toast('Press START in the bot — your lecture will arrive automatically', 'ok', { label: 'Open bot', fn: () => U.openLink('https://t.me/' + d.username + '?start=dl') }); U.openLink('https://t.me/' + d.username + '?start=dl'); };
  const openBot = () => !(tree && tree.config && tree.config.openBotOnSend === false);
  const sentToast = (n, notes, via, auto) => { U.toast(`${n} ${notes ? 'note' : 'lecture'}${n === 1 ? '' : 's'} sent to bot!`, 'ok', { label: 'See bot', fn: () => botChat(via) }); if (auto) botChat(via); };
  /* Big "already delivered" card: nothing was re-sent and nothing counted against the daily limit. */
  function showAlready(r, notes, via, again, early) {
    const l = r.already, w = notes ? 'note' : 'lecture'; const ov = U.modal(`<div style="text-align:center"><div class="em" style="font-size:46px">✅</div><h3>Already delivered</h3><p>${l.length === 1 ? 'This ' + w + ' is' : l.length + ' ' + w + 's are'} already in your bot chat — scroll up in the bot to find ${l.length === 1 ? 'it' : 'them'}.${notes ? '' : '\n<b>Not counted</b> in your daily limit.'}</p><div class="card" style="text-align:left;margin:8px 0">${l.slice(0, 5).map((x) => `<div class="kv"><span>${esc(x.name)}</span></div>`).join('')}${l.length > 5 ? `<div class="kv"><span>+${l.length - 5} more</span></div>` : ''}</div>${r.sent ? `<p>${r.sent} other ${w}${r.sent === 1 ? '' : 's'} sent now.</p>` : ''}<button class="btn block" data-m="chat" style="margin-bottom:8.5px">${ic('send')}Open bot chat</button><button class="btn ghost block" data-m="again" style="margin-bottom:8.5px">Send again anyway${notes ? '' : ' (uses limit)'}</button><button class="btn ghost block" data-m="ok">Close</button></div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; ov.close(); if (b.dataset.m === 'chat') botChat(via); else if (b.dataset.m === 'again') again(); });
    if (openBot() && !early && !notes) setTimeout(() => botChat(via), 1200);
  }
  function showSent(n, failed, notes, via) {
    const bad = failed.length; const ov = U.modal(`<div style="text-align:center"><div class="em">${bad && !n ? '⚠️' : '✅'}</div><h3>${n ? `${n} ${notes ? 'note' : 'lecture'}${n === 1 ? '' : 's'} sent` : 'Nothing was sent'}</h3><p>${n ? 'Check your chat with the bot — the files are there now.' : ''}${bad ? '\n' + esc(failed[0].error) : ''}</p><button class="btn block" data-m="chat" style="margin-bottom:8.5px">${ic('send')}Open bot chat</button><button class="btn ghost block" data-m="ok">Stay here</button></div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; ov.close(); if (b.dataset.m === 'chat') botChat(via); });
  }
  const go2 = (tab) => { if (window.Main) Main.go(tab); };
  function onSheet(e) {
    const S = sheet; if (!S) return; const z = e.target.closest('[data-z]'); if (!z) return; const k = z.dataset.z; const o = document.getElementById('pk');
    if (k === 'close') return o.close(); if (k === 'multi') { S.multi = true; S.sel = {}; return drawSheet(); } if (k === 'cancel') { S.multi = false; S.sel = {}; return drawSheet(); }
    if (k === 'all') { S.multi = true; S.sel = {}; S.items.forEach((x) => { S.sel[x.id] = 1; }); return drawSheet(); }
    if (k === 'save') { S.save = !S.save; return drawSheet(); }
    if (k === 'report') { const items = S.items.slice(0, 200); return void U.ask('Report a problem', 'Tell us what is wrong — the team gets it instantly and replies here in the bot.', [{ k: 'l', label: 'Which lecture?', type: 'select', value: items[0] && items[0].id, options: items.map((x) => [x.id, 'Lecture ' + x.n]) }, { k: 'kind', label: 'What is the problem?', type: 'select', value: 'video', options: [['video', 'Video not playing'], ['audio', 'Audio problem'], ['wrong', 'Wrong lecture / name'], ['other', 'Something else']] }, { k: 'note', label: 'Details (optional)', max: 300 }], 'Send report', (f) => { const it = items.find((x) => String(x.id) === String(f.l)); return U.A('POST', '/report', { lectureId: f.l, title: `${S.name} · Lecture ${it ? it.n : ''}`, kind: f.kind, note: f.note }).then(() => U.toast('Report sent — thank you!', 'ok')); }); }
    if (k === 'tile') { U.tap(); const id = z.dataset.v; if (S.multi) { if (S.sel[id]) delete S.sel[id]; else S.sel[id] = 1; return drawSheet(); } return deliver([id]); }
    if (k === 'send') { const ids = S.items.filter((x) => S.sel[x.id]).map((x) => x.id); if (ids.length) deliver(ids); }
  }
  function benefits() {
    const cfg = (U.me && U.me.config) || {}; const txt = cfg.premiumInfo && cfg.premiumInfo.trim(); const price = bview && bview.price;
    const ov = U.sheet(`<h3>${ic('crown')} Premium benefits</h3><div class="sub2">${txt ? '' : 'Premium batches are unlocked by the admin after enrolment.'}</div>${txt ? `<div class="card" style="white-space:pre-line;line-height:1.55">${esc(txt)}</div>` : ''}${price ? `<div class="kv"><span>Price</span><b>₹${esc(price)}</b></div>` : ''}<div class="foot">${cfg.supportLink ? `<button class="btn amber" data-m="support">${ic('headset')}Contact support</button>` : ''}<button class="btn ghost" data-m="x">Close</button></div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; if (b.dataset.m === 'support') U.openLink(cfg.supportLink); ov.close(); });
  }

  async function openBatch(bid, sid) { st.bid = bid; st.sid = sid; try { if (window.Extras && tree) { let lab = ''; tree.subjects.forEach((s) => s.faculties.forEach((f) => f.batches.forEach((b) => { if (b.batchId === bid) lab = s.name + ' · ' + f.name; }))); Extras.noteBatch(bid, sid, lab); } } catch (e) { /* label is optional */ } bview = null; go({ view: 'batch', bid, sid }); try { bview = await U.A('GET', `/batch/${bid}/${sid}`); } catch (e) { U.fail(e); back(); return; } if (st.view === 'batch') draw(); }
  async function onClick(e) {
    const t = e.target.closest('[data-l]'); if (!t) return; const k = t.dataset.l, v = t.dataset.v; U.tap();
    switch (k) {
      case 'level': st.level = lsLevel(v); try { await U.A('POST', '/level', { level: v }); } catch (x) {} U.me.level = v; if (window.Main) Main.setLevel(v); tree = null; loading = null; draw(); await load(); draw(); break;
      case 'annx': try { localStorage.setItem('sm_ann', ann.id); } catch (x) {} draw(); break;
      case 'annb': U.openLink(t.dataset.u); break;
      case 'help': helpSheet(); break;
      case 'share': shareBot(); break;
      case 'xwclaim': case 'doubt': case 'a2hs': case 'cont': if (window.Extras) Extras.act(k, v, t); break;
      case 'icai': U.openLink((U.me.config || {}).icaiLink); break;
      case 'switch': if (v !== st.level && await nativeConfirm(`Switch to ${LVL[v][0]}? The app will reload.`)) { st.level = lsLevel(v); try { await U.A('POST', '/level', { level: v }); } catch (x) {} U.me.level = v; if (window.Main) Main.setLevel(v); tree = null; loading = null; reset(); st.view = 'home'; draw(); await load(); draw(); } break;
      case 'tab': st.tab = v; if (st.view === 'batch') { reset(); st.view = 'home'; } draw(); break;
      case 'type': st.type = v; draw(); break;
      case 'subject': st.type = 'regular'; go({ view: 'subject', subj: v }); break;
      case 'faculty': go({ view: 'faculty', fac: v }); break;
      case 'nfx': { let m = 0; newsList().forEach((x) => { m = Math.max(m, x.b.addedAt); }); tree.subjects.forEach((s) => s.faculties.forEach((f) => f.batches.forEach((b) => { if (b.addedAt > m) m = b.addedAt; }))); try { localStorage.setItem('sm_nf_' + st.level, String(m)); } catch (e) {} draw(); break; }
      case 'nf': { const x = newsList()[+t.dataset.i]; if (x) { st.type = x.b.type === 'fastrack' ? 'fastrack' : 'regular'; st.subj = x.s.name; go({ view: 'faculty', fac: x.f.id }); } break; }
      case 'batch': st.bcol = t.dataset.c || ''; openBatch(v, t.dataset.s || (() => { const s = subjEntry(); let sid = ''; s && s.faculties.forEach((f) => f.batches.forEach((b) => { if (b.batchId === v) sid = b.subjectId; })); return sid; })()); break;
      case 'back': if (hist.length) back(); break;
      case 'pin': e.stopPropagation(); try { const r = await U.A('POST', '/pins', { batchId: v }); tree.pins = r.pinned ? tree.pins.concat([v]) : tree.pins.filter((x) => x !== v); U.toast(r.pinned ? 'Pinned to favourites' : 'Removed from favourites', 'ok'); draw(); } catch (x) { U.fail(x); } break;
      case 'lectures': openPicker(v, 'lectures'); break;
      case 'notes': nsel = { multi: false, sel: {}, busy: false }; go({ view: 'notes', nch: v }); break;
      case 'ntmulti': nsel = { multi: !nsel.multi, sel: {}, busy: false }; draw(); break;
      case 'ntall': { const c = bview.chapters.find((x) => x.id === st.nch); nsel = { multi: true, sel: {}, busy: false }; (c.notes || []).forEach((x) => { nsel.sel[x.id] = 1; }); draw(); break; }
      case 'nt': if (nsel.multi) { if (nsel.sel[v]) delete nsel.sel[v]; else nsel.sel[v] = 1; draw(); } else sendNotes([v]); break;
      case 'ntsend': { const ids = Object.keys(nsel.sel); if (ids.length) sendNotes(ids); break; }
      case 'tests': { const on = window.Access && Access.state && (Access.state.active || Access.state.staff); const u = (U.me.config || {}).testSeriesUrl; if (!on) { U.toast('Activate your free access in the Access tab first', 'err'); go2('access'); } else if (tsItems().length) go({ view: 'tests' }); else if (u) U.openLink(u); else U.toast('Test Series is coming soon', 'ok'); break; }
      case 'ttest': U.openLink(t.dataset.u); break;
      case 'benefits': benefits(); break; case 'access': go2('access'); break; case 'planner': if (window.Planner) go2('planner'); break;
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && host && host.isConnected && st.level && st.view !== 'batch') { load(true).then(() => { if (host.isConnected && !sheet) draw(); }).catch(() => {}); } });
  window.addEventListener('extras:update', () => { if (host && host.isConnected && st.view === 'home' && !sheet) draw(); });
  window.Lectures = {
    async render(el) { host = el; reset(); st.view = 'home'; st.level = st.level || (U.me && U.me.level) || lsLevel(); if (st.level === 'final' && !finalOn()) { st.level = 'intermediate'; if (U.me) U.me.level = 'intermediate'; } if (st.level) { lsLevel(st.level); if (U.me && !U.me.level) { U.me.level = st.level; U.A('POST', '/level', { level: st.level }).catch(() => {}); } } if (!host.dataset.b) { host.dataset.b = 1; host.addEventListener('click', onClick); host.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.fc')) { e.preventDefault(); onClick(e); } }); }
      const hit = st.level && !U.guest ? tread() : null; if (hit) tree = hit.d; draw(); loadAnn(); checkPlan(); if (window.Extras) { Extras.load(); Extras.tour(); } if (st.level) { if (hit) { load(true).then((d) => { if (host.isConnected && !sheet && JSON.stringify(d) !== hit.raw) draw(); }).catch(() => {}); return; } try { await load(true); } catch (e) { host.innerHTML = `<div class="wrap">${U.empty('wifi-off', esc(e.message), '<br><br><button class="btn" data-l="retry">Retry</button>')}</div>`; host.querySelector('[data-l=retry]').onclick = () => { loading = null; Lectures.render(host); }; return; } draw(); } },
    refresh: () => { tree = null; loading = null; },
    open: (b, s) => openBatch(b, s),
    async getTree() { if (!st.level) st.level = (U.me && U.me.level) || 'intermediate'; await load(); return tree; },
    st, level: () => st.level,
  };
})();
