/* Student extras: welcome tour, festival banner, exam-week claim, continue card, doubt box, study buddy, group battle,
   level/XP card, accent colour, share cards (champion + stats), confetti. Every piece is switched from Admin → Bot config. */
(function () {
  'use strict';
  const { ic, esc, hm } = U;
  const cfg = () => (U.me && U.me.config) || {};
  const TG = window.Telegram && window.Telegram.WebApp;
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* blocked */ } } };
  const ping = () => window.dispatchEvent(new Event('extras:update'));
  let xw = null, bd = null, bt = null, loaded = false;

  /* ── confetti + haptics ── */
  function confetti() {
    try { if (TG && TG.HapticFeedback) TG.HapticFeedback.notificationOccurred('success'); } catch (e) { /* ignore */ }
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas'); c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:99998'; c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
    const g = c.getContext('2d'); const cols = ['#6a5cff', '#a855f7', '#ffd166', '#2fb67f', '#ff6b8b', '#4cc9f0'];
    const ps = Array.from({ length: 90 }, () => ({ x: c.width / 2, y: c.height * 0.35, vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 11 - 3, s: 4 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[(Math.random() * cols.length) | 0] }));
    let t = 0; (function f() { t++; g.clearRect(0, 0, c.width, c.height); ps.forEach((p) => { p.vy += 0.28; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - t / 110); g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); }); if (t < 110) requestAnimationFrame(f); else c.remove(); })();
  }
  U.confetti = confetti;

  /* ── share cards (drawn in the app) ── */
  const botName = () => U.me && U.me.bot;
  function drawCard(o) {
    const W = 1080, H = 1350; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#5b4dff'); bg.addColorStop(1, '#a855f7'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.arc(W - 120, 160, 260, 0, 7); g.fill(); g.beginPath(); g.arc(80, H - 200, 320, 0, 7); g.fill();
    g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '700 46px system-ui,sans-serif'; g.fillText(o.top, W / 2, 150);
    g.font = '240px system-ui,"Apple Color Emoji","Noto Color Emoji",sans-serif'; g.fillText(o.emoji, W / 2, 470);
    g.font = '700 84px system-ui,sans-serif'; let nm = o.name; while (g.measureText(nm).width > W - 140 && nm.length > 3) nm = nm.slice(0, -2); g.fillText(nm === o.name ? nm : nm + '…', W / 2, 640);
    g.fillStyle = '#ffd166'; g.font = '800 150px system-ui,sans-serif'; g.fillText(o.big, W / 2, 830);
    g.fillStyle = 'rgba(255,255,255,.92)'; g.font = '500 44px system-ui,sans-serif'; g.fillText(o.sub, W / 2, 910);
    (o.lines || []).slice(0, 3).forEach((l, i) => { g.fillStyle = 'rgba(255,255,255,.16)'; const y = 990 + i * 84; g.beginPath(); g.roundRect ? g.roundRect(150, y, W - 300, 66, 33) : g.rect(150, y, W - 300, 66); g.fill(); g.fillStyle = '#fff'; g.font = '600 36px system-ui,sans-serif'; g.fillText(l, W / 2, y + 45); });
    g.fillStyle = 'rgba(255,255,255,.95)'; g.font = '700 44px system-ui,sans-serif'; g.fillText(o.brand || 'Study with us', W / 2, H - 120);
    g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '500 36px system-ui,sans-serif'; if (botName()) g.fillText('t.me/' + botName(), W / 2, H - 66);
    return c;
  }
  function shareSheet(o, text) {
    const cv = drawCard(o); const url = cv.toDataURL('image/png'); const ov = U.sheet(`<h3>${esc(o.sheet || 'Share')}</h3><img src="${url}" alt="" style="width:100%;border-radius:16px;display:block;margin:6px 0 12px"><div class="foot"><button class="btn ghost" data-x="save">${ic('download')}Save image</button><button class="btn" data-x="share">${ic('share')}Share</button></div><div class="sub2" style="margin-top:8px">Tip: save the image and add it to your WhatsApp or Instagram story.</div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'save') { const a = document.createElement('a'); a.href = url; a.download = 'study-card.png'; document.body.appendChild(a); a.click(); a.remove(); return; }
      cv.toBlob(async (bl) => { try { const f = new File([bl], 'study-card.png', { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], text }); return; } } catch (er) { /* fall back */ } if (botName()) U.openLink('https://t.me/share/url?url=' + encodeURIComponent('https://t.me/' + botName()) + '&text=' + encodeURIComponent(text)); }, 'image/png'); });
  }
  const brand = () => (U.me && U.me.brand) || 'CA Lecture Bot';
  function championCard(w) { const nm = (window.Study && Study.st && Study.st.pf && Study.st.pf.displayName) || (U.me && (U.me.displayName || U.me.name)) || 'Champion'; shareSheet({ sheet: 'Share your crown', top: 'DAILY STUDY CHAMPION', emoji: '👑', name: nm, big: hm(w.seconds), sub: `#1 in ${w.course} · ${w.day}`, lines: ['Studied the most in the whole course', 'Won free Premium 🎁'], brand: brand() }, `👑 I was #1 in ${w.course} on ${w.day} with ${hm(w.seconds)} of study! Join me:`); }

  /* ── level / XP ── */
  const LV = [[0, 'Beginner'], [5, 'Learner'], [25, 'Scholar'], [75, 'Achiever'], [150, 'Expert'], [300, 'Master'], [600, 'Grandmaster'], [1000, 'Legend']];
  function level(p) { const h = (p.totalSeconds || 0) / 3600; let i = 0; LV.forEach((x, k) => { if (h >= x[0]) i = k; }); const nx = LV[i + 1]; const pct = nx ? Math.round((h - LV[i][0]) / (nx[0] - LV[i][0]) * 100) : 100; return { n: i + 1, name: LV[i][1], h, xp: Math.floor(h * 10 + (p.daysStudied || 0) * 5), next: nx, pct }; }
  function tgUser() { try { return (window.Telegram && Telegram.WebApp && Telegram.WebApp.initDataUnsafe && Telegram.WebApp.initDataUnsafe.user) || {}; } catch (e) { return {}; } }
  function profileHero(p, b) {
    const L = level(p), u = tgUser(), nm = p.displayName || u.first_name || 'Student', init = esc((nm.trim().charAt(0) || '?').toUpperCase());
    const av = u.photo_url ? `<img src="${esc(u.photo_url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    const st = [['clock', hm(p.totalSeconds || 0), 'Total study'], ['flame', p.streak + 'd', 'Streak'], ['calendar', String(p.daysStudied || 0), 'Days studied'], ['star', hm(p.bestDaySeconds || 0), 'Best day']];
    return `<div class="phero fade"><div class="ph-top"><div class="ph-av"><span>${init}</span>${av}</div><div class="ph-id"><b>${esc(nm)}${p.champ ? ' 👑' : ''}</b><small>${u.username ? '@' + esc(u.username) : 'Telegram student'}</small><span class="ph-lv">Level ${L.n} · ${esc(L.name)}</span></div></div><div class="ph-xp"><div class="ph-xr"><span>${L.xp} XP</span><span>${L.next ? Math.max(0, Math.ceil(L.next[0] - L.h)) + 'h to ' + esc(L.next[1]) : 'Top level'}</span></div><div class="pb" style="height:8px"><i style="width:${L.pct}%"></i></div></div><div class="ph-g">${st.map((x) => `<div><i>${ic(x[0])}</i><b>${x[1]}</b><small>${x[2]}</small></div>`).join('')}</div>${b ? `<div class="ph-bd">${ic('award')}<span>${b.earned} of ${b.total} badges earned</span></div>` : ''}<button class="btn ghost sm" data-s="xshare" style="margin-top:10px;width:100%">${ic('share')}Share my stats card</button></div>`;
  }
  function profileCards(p) {
    let h = '';
    if (cfg().skinPicker !== false) { const cur = document.documentElement.dataset.skin || 'blue'; h += `<div class="pf"><div class="pf-t"><div class="ic" style="color:var(--p)">${ic('palette')}</div>App colour</div><div class="skins">${[['blue', '#3b82f6'], ['green', '#2fb67f'], ['indigo', '#6a5cff'], ['orange', '#f08a24']].map((s) => `<button class="sk ${cur === s[0] ? 'on' : ''}" data-s="skin" data-v="${s[0]}" style="background:${s[1]}" aria-label="${s[0]}"></button>`).join('')}</div></div>`; }
    return h;
  }

  /* ── home cards ── */
  function festival() { const f = cfg().festival; return f ? `<div class="fest fade" style="--fc:${esc(f.color)}"><span>${esc(f.emoji)}</span><b>${esc(f.text)}</b></div>` : ''; }
  function examWeek() { if (!xw || !xw.enabled || !xw.active) return ''; return `<div class="xw fade"><div><b>Exam week · ${xw.daysLeft} day${xw.daysLeft === 1 ? '' : 's'} to go</b><span>${xw.claimedToday ? "Today's ad-free time is on — all the best!" : `Claim ${xw.days} day${xw.days > 1 ? 's' : ''} of ad-free study — once a day.`}</span></div>${xw.claimedToday ? `<i>${ic('check')}</i>` : '<button class="btn sm" data-l="xwclaim">Claim</button>'}</div>`; }
  function cont() { let c = null; try { c = JSON.parse(ls.get('sm_cont') || 'null'); } catch (e) { c = null; } if (!c || !c.bid || U.guest) return ''; return `<button class="big fade" data-l="cont" data-v="${esc(c.bid)}" data-s="${esc(c.sid)}" style="margin-bottom:9px"><div class="ic">${ic('player-play')}</div><div><b>Continue where you left</b><span>${esc(c.label || 'Last batch')}</span></div></button>`; }
  const home = () => festival() + examWeek() + cont();
  function pills() { const p = []; if (TG && TG.addToHomeScreen && !ls.get('sm_a2hs')) p.push(['a2hs', 'download', 'Add to home']); return p; }
  function noteBatch(bid, sid, label) { ls.set('sm_cont', JSON.stringify({ bid, sid, label: label || '' })); }
  const isNew = (b) => { const d = cfg().newBatchDays; return !!(d > 0 && b && b.addedAt && Date.now() - b.addedAt < d * 864e5); };

  /* ── data ── */
  function load() { if (U.guest) return; if (cfg().examWeekEnabled !== false) U.A('GET', '/examweek').then((d) => { xw = d; ping(); }).catch(() => {}); }
  function loadGroups() { const lv = (U.me && U.me.level) || 'intermediate'; return Promise.all([cfg().buddyEnabled !== false ? U.A('GET', '/buddies?level=' + lv).then((d) => { bd = d; }).catch(() => {}) : null, cfg().battleEnabled !== false ? U.A('GET', '/battle').then((d) => { bt = d; }).catch(() => {}) : null]); }
  function groupsTop() {
    let h = ''; if (bd && bd.enabled) h += `<div class="xcard"><div class="xt">${ic('users')}<b>Study buddy</b></div><div class="sub2">${bd.me ? 'You are visible to other students looking for a partner.' : 'Find someone preparing for the same exam and study together.'}</div><button class="btn ghost sm" data-s="buddy">${bd.me ? 'Manage' : 'Find a buddy'}${(bd.items.length + (bd.suggested || []).length) ? ` · ${bd.items.length + (bd.suggested || []).length} students` : ''}</button></div>`;
    if (bt && bt.enabled && bt.items.length) h += `<div class="xcard"><div class="xt">${ic('target')}<b>Weekly group battle</b><em>avg study time per member</em></div>${bt.items.slice(0, 3).map((g) => `<div class="bt ${g.mine ? 'me' : ''}"><span>${g.rank === 1 ? '👑' : '#' + g.rank}</span><b>${esc(g.name)}</b><i>${hm(g.avg)}</i></div>`).join('')}${bt.items.length > 3 ? '<button class="btn ghost sm" data-s="battle">See all</button>' : ''}</div>`;
    return h;
  }

  /* ── actions ── */
  function buddySheet() {
    const items = (bd && bd.items) || []; const sug = (bd && bd.suggested) || []; const me = bd && bd.me;
    const row = (x) => `<div class="gr"><div class="a" style="background:linear-gradient(145deg,#6a5cff,#4b3fa8);width:38px;height:38px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700;flex:none">${esc((x.name || '?').trim().charAt(0).toUpperCase())}</div><div class="m"><b><span>${esc(x.name)}</span></b><div class="s"><span>${esc(x.note || 'Open to study together')}</span></div></div><button class="jn" data-x="inv" data-v="${esc(x.id)}">Invite</button></div>`;
    const ov = U.sheet(`<h3>Find a study buddy</h3><div class="sub2">Pick a student from your level and invite them. A private group of two is created for you.</div>${items.length ? `<div class="lab" style="margin-top:12px">Looking for a buddy</div>${items.map(row).join('')}` : ''}${sug.length ? `<div class="lab" style="margin-top:12px">Active students at your level</div>${sug.map(row).join('')}` : ''}${!items.length && !sug.length ? U.empty('users', 'No students to suggest yet. Turn on "I want a buddy" so others can find you.') : ''}<div class="lab" style="margin-top:14px">Let others find you</div><div class="fld"><label>Your note (optional, e.g. "FR · evenings")</label><input class="inp" id="bn" maxlength="80" value="${esc((me && me.note) || '')}"></div><div class="foot"><button class="btn ${me ? 'ghost' : ''}" data-x="${me ? 'off' : 'on'}">${me ? 'Stop looking' : 'I want a buddy'}</button>${me ? '<button class="btn" data-x="on">Update note</button>' : ''}</div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; const lv = (U.me && U.me.level) || 'intermediate';
      if (b.dataset.x === 'on' || b.dataset.x === 'off') { b.disabled = true; U.A('POST', '/buddies/seek', { on: b.dataset.x === 'on', level: lv, note: ov.querySelector('#bn').value }).then(() => { ov.close(); U.toast(b.dataset.x === 'on' ? 'You are now visible to other students' : 'You are hidden', 'ok'); return loadGroups(); }).then(() => ping()).catch((er) => { U.fail(er); b.disabled = false; }); }
      if (b.dataset.x === 'inv') { b.disabled = true; U.A('POST', '/buddies/invite', { id: b.dataset.v }).then((r) => { ov.close(); U.toast('Invite sent — group created. Code ' + r.code, 'ok'); ping(); }).catch((er) => { U.fail(er); b.disabled = false; }); } });
  }
  function battleSheet() { U.sheet(`<h3>Weekly group battle</h3><div class="sub2">Ranked by average study time per member this week (Mon–Sun). Groups need 3+ members.</div>${bt.items.map((g) => `<div class="bt ${g.mine ? 'me' : ''}"><span>${g.rank === 1 ? '👑' : '#' + g.rank}</span><b>${esc(g.name)}</b><small>${g.members} members</small><i>${hm(g.avg)}</i></div>`).join('')}`); }
  function doubtSheet() {
    const ov = U.sheet(`<h3>Ask a doubt</h3><div class="sub2">Your question goes to our team. The answer comes to you in the bot.</div><div class="fld"><label>Topic (subject / chapter)</label><input class="inp" id="dt" maxlength="120" placeholder="e.g. FR · Ind AS 16"></div><div class="fld"><label>Your doubt</label><textarea class="ta" id="dn" maxlength="300" placeholder="Write it in a few lines"></textarea></div><div class="foot"><button class="btn ghost" data-x="c">Cancel</button><button class="btn" data-x="s">Send</button></div>`);
    ov.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'c') return ov.close(); b.disabled = true; U.A('POST', '/doubt', { title: ov.querySelector('#dt').value, note: ov.querySelector('#dn').value }).then(() => { ov.close(); U.toast('Doubt sent — we will reply in the bot', 'ok'); }).catch((er) => { U.fail(er); b.disabled = false; }); });
  }
  function act(k, v, t) {
    switch (k) {
      case 'xwclaim': U.A('POST', '/examweek/claim').then((d) => { xw = d; ping(); confetti(); U.toast('Ad-free time added. All the best!', 'ok'); if (U.refreshMe) U.refreshMe(); }).catch(U.fail); return true;
      case 'doubt': doubtSheet(); return true;
      case 'a2hs': try { TG.addToHomeScreen(); ls.set('sm_a2hs', '1'); } catch (e) { /* ignore */ } return true;
      case 'cont': if (window.Lectures && Lectures.open) Lectures.open(t.dataset.v, t.dataset.s); return true;
      case 'buddy': buddySheet(); return true;
      case 'battle': battleSheet(); return true;
      case 'skin': if (['blue', 'green', 'indigo', 'orange'].includes(v)) { ls.set('sm_skin', v); document.documentElement.dataset.skin = v; try { U.theme.set(U.theme.get()); } catch (e) { /* ignore */ } document.querySelectorAll('.sk').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); } return true;
      case 'xshare': { const p = window.Study && Study.st && Study.st.pf; if (!p) return true; const L = level(p); shareSheet({ sheet: 'Share my stats', top: 'MY STUDY STATS', emoji: '🎓', name: p.displayName, big: hm(p.totalSeconds || 0), sub: `Level ${L.n} · ${L.name}`, lines: [`🔥 ${p.streak}-day streak`, `📅 ${p.daysStudied || 0} days studied`, `⭐ Best day ${hm(p.bestDaySeconds || 0)}`], brand: brand() }, `📚 ${hm(p.totalSeconds || 0)} of study so far — Level ${L.n} ${L.name}! Join me:`); return true; }
      default: return false;
    }
  }

  /* ── welcome tour (first open only) ── */
  function tour() {
    const slides = cfg().tour; if (!slides || !slides.length || U.guest || ls.get('sm_tour') || document.querySelector('.modal')) return; ls.set('sm_tour', '1'); let i = 0;
    const ov = U.modal('<div id="tr"></div>'); const box = ov.querySelector('#tr'); const ICO = ['book-2', 'stopwatch', 'calendar', 'users', 'trophy', 'sparkles'];
    const draw = () => { const s = slides[i]; box.innerHTML = `<div style="text-align:center;padding:6px 4px 2px"><div class="tic">${ic(ICO[i % ICO.length])}</div><h3 style="margin:12px 0 6px">${esc(s.t)}</h3><p style="color:var(--mu);line-height:1.5;margin:0 0 14px">${esc(s.d)}</p><div class="dots">${slides.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div><div class="foot" style="margin-top:14px"><button class="btn ghost" data-x="skip">Skip</button><button class="btn" data-x="next">${i === slides.length - 1 ? 'Get started' : 'Next'}</button></div></div>`; };
    draw(); ov.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'skip' || i >= slides.length - 1) return ov.close(); i++; draw(); });
  }

  window.Extras = { home, pills, noteBatch, isNew, load, loadGroups, groupsTop, profileCards, profileHero, act, tour, championCard };
})();
