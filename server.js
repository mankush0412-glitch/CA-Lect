'use strict';
const zlib = require('node:zlib');
const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const persistLib = require('./src/persist'); const loadConfig = require('./src/config'); const { openDb } = require('./src/db'); const { Tg } = require('./src/tg');
const { EntityStore } = require('./src/entity-store'); const { createService } = require('./src/service'); const { createStudy } = require('./src/study');
const { createStudyHandler } = require('./src/study-router'); const { createAdminHandler, createCatalogHandler } = require('./src/router');
const { createPayments } = require('./src/payments'); const { createContent } = require('./src/content'); const { createAccess } = require('./src/access'); const { createPlanner } = require('./src/planner');
const { createBot } = require('./src/bot'); const { createVault } = require('./src/vault'); const { createApi } = require('./src/api'); const adminExt = require('./src/admin-ext'); const { createChampion } = require('./src/champion'); const { createEngage } = require('./src/engage'); const { createExtras } = require('./src/extras'); const { createDevices } = require('./src/devices');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
// The student app loads ad SDKs (Monetag / Adsgram) that pull scripts, frames and images from many ad domains, so it gets a wider policy; the admin panel keeps the strict one.
const APP_CSP = "default-src 'self' https:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; frame-src https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; frame-ancestors https://web.telegram.org https://*.telegram.org https://telegram.org; base-uri 'none'";
const CSP = "default-src 'self'; script-src 'self' https://telegram.org https://checkout.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; frame-ancestors https://web.telegram.org https://*.telegram.org https://telegram.org; base-uri 'none'; form-action 'self'";

function createApp(over = {}) {
  const config = loadConfig(over.config); if (config.botToken && !config.webhookSecret) config.webhookSecret = require('node:crypto').createHmac('sha256', 'tg-webhook').update(config.botToken).digest('hex'); /* fixed secret derived from the token: nobody can post fake updates to /tg/webhook even if WEBHOOK_SECRET was never set */
  const now = over.now || (() => Date.now());
  const db = openDb(over.dbFile || path.join(config.dataDir, 'studymate.db'));
  const tg = over.tg || new Tg(config.botToken || 'x', config.tgApi); let username = over.botUsername || '';
  const store = new EntityStore(db.sqlite, {}); // single-node SQLite: durability comes from the DB file + nightly backups
  const ownerId = String(config.ownerId || '0');
  let bot = null; const sendHtml = (id, html, extra) => tg.sendMessage(parseInt(id, 10), html, extra || {});
  let payList = async () => [];
  async function afterBan(id, why) { try { await access.purgePending(id); } catch (e) { /* best effort */ } try { await tg.sendMessage(id, '🚫 <b>Your account has been banned.</b>' + (why ? '\n\nReason: ' + String(why).replace(/&/g, '&amp;').replace(/</g, '&lt;') : '')); } catch (e) { /* blocked the bot */ } }
  async function afterUnban(id) { try { if (typeof devices !== 'undefined' && devices) devices.liftIps(id); } catch (e) { /* best effort */ } try { await tg.sendMessage(id, '✅ <b>Your account has been restored.</b>\n\nSend /start to continue.'); } catch (e) { /* blocked the bot */ } }
  const service = createService({ store, batchDb: db.batch, userDb: db.user, banDb: db.ban, accessDb: db.access, announcementDb: db.announcement, ownerId, now, sendMessage: sendHtml, onBan: (id, why) => afterBan(id, why), onUnban: (id) => afterUnban(id), mirrorBatch: null, getPayments: () => payList(), listAdsFree: () => [] });
  const content = createContent({ db });
  const dtg = over.dtg || (config.deliveryBotToken ? new Tg(config.deliveryBotToken, config.tgApi) : tg); let dUsername = over.deliveryUsername || ''; let dTry = 0;
  const pay = createPayments({ store, service, db, keyId: config.razorpayKeyId, keySecret: config.razorpayKeySecret, webhookSecret: config.razorpayWebhookSecret, notify: (to, html) => sendHtml(to === 'owner' ? ownerId : to, html), now, fetchImpl: over.fetchImpl });
  payList = () => pay.list();
  const vtg = over.vtg || (config.vaultBotToken ? new Tg(config.vaultBotToken, config.tgApi) : tg); const vault = createVault({ content, vtg, storage: config.storageChannelId, backup: config.backupChannelId, log: (m) => console.error(m), ...(over.vault || {}) });
  const access = createAccess({ db, store, service, content, tg, dtg, pay, appUrl: config.publicUrl ? config.publicUrl + '/app/' : '', deliveryInfo: () => { if (!dUsername && dtg !== tg && Date.now() - dTry > 30000) { dTry = Date.now(); dtg.getMe().then((m) => { dUsername = m.username || ''; }).catch(() => {}); } return { username: dUsername }; }, ownerId, onBan: (id, why) => afterBan(id, why), now, botUsername: () => username, storageChannelId: config.storageChannelId, sleep: over.sleep });
  const planner = createPlanner({ db, content, now });
  const study = createStudy({ champIds: () => (typeof champion === 'undefined' || !champion ? new Set() : champion.crownIds()), keepRunning: () => service.config.get().studyKeepRunning !== false, maxHours: () => Math.max(1, Math.min(24, service.config.get().studyMaxHours || 24)), idleHours: () => { const v = service.config.get().studyIdlePauseHours; return v == null ? 6 : Math.max(0, Math.min(24, Number(v) || 0)); }, dayCapHours: () => { const v = service.config.get().studyDayCapHours; return v == null ? 16 : Math.max(0, Math.min(24, Number(v) || 0)); }, sqlite: db.sqlite, store, userDb: db.user, banDb: db.ban, isStaff: (id) => access.isStaff(id), now, subjectCatalog: (lv) => store.list('subject').filter((x) => x.level === lv && x.status !== 'archived').sort((a, b) => (a.order || 0) - (b.order || 0)).map((x) => x.name) });
  bot = createBot({ vault, tg, db, store, service, content, access, planner, config, pay, now, botUsername: () => username, onBan: afterBan, onUnban: afterUnban });
  const champion = createChampion({ db, store, study, pay, sendMessage: sendHtml, cfg: () => service.config.get(), now, sleep: over.sleep || undefined, webBtn: (text) => (config.publicUrl ? { text, web_app: { url: config.publicUrl + '/app/' } } : null) });
  const engage = createEngage({ db, store, study, pay, sendMessage: sendHtml, tg, cfg: () => service.config.get(), now, sleep: over.sleep || undefined, webBtn: (text) => (config.publicUrl ? { text, web_app: { url: config.publicUrl + '/app/' } } : null), isStaff: (id) => access.isStaff(id), ownerId, botUsername: () => username, searchBatches: (q) => db.batch.getAll().filter((b) => service.isBatchVisible(String(b._id), null)).map((b) => { const f = b.facultyId ? (store.get('faculty', String(b.facultyId)) || {}) : {}; return { id: String(b._id), name: String(b.name || ''), faculty: f.name || '', label: b.label || '', level: b.level ? String(b.level).replace(/^./, (x) => x.toUpperCase()) : '' }; }).filter((b) => !q || (b.name + ' ' + b.faculty + ' ' + b.label).toLowerCase().includes(q)) });
  const extras = createExtras({ db, store, study, pay, planner, cfg: () => service.config.get(), now, sendMessage: sendHtml, webBtn: (text) => (config.publicUrl ? { text, web_app: { url: config.publicUrl + '/app/' } } : null) });
  { const orig = bot.handleUpdate; bot.handleUpdate = (u) => (engage.onUpdate(u) ? undefined : orig(u)); }
  const devices = createDevices({ db, tg, cfg: () => service.config.get(), ownerId, isStaff: (id) => access.isStaff(id), now: () => now() });
  access.setDevices(devices);
  const admin = createAdminHandler({ service, study, store, botToken: config.botToken, ownerId, ext: adminExt({ vault, content, access, db, devices, pay, champion, engage, botUsername: () => username }) });
  const studyApi = createStudyHandler({ study, botToken: config.botToken, banDb: db.ban, sendMessage: sendHtml, sendPhoto: (id, buf, caption) => tg.sendPhotoBuffer(parseInt(id, 10), buf, caption), brand: config.brand });
  const appApi = createApi({ extras, engage, champion, botToken: config.botToken, db, store, service, content, access, planner, tg, devices, pay, onPlan: (uid) => bot.sendPlanSummary(uid).catch(() => {}), brand: config.brand, botUsername: () => username });
  const catalog = createCatalogHandler({ service, botToken: config.botToken });

  const zipCache = new Map(); const pub = path.join(__dirname, 'public');
  const BUILD = 'v97';
  /* The page itself is never cached and points at version-stamped scripts, so a deploy can never be hidden by an old cached app.js */
  function serveHtml(req, res, f) {
    let h; try { h = fs.readFileSync(f, 'utf8'); } catch (e) { res.statusCode = 404; return res.end('Not found'); }
    h = h.replace(/__BUILD__/g, BUILD).replace(/(src|href)="(?!https?:|\/\/)([^"?#]+\.(?:js|css))"/g, `$1="$2?v=${BUILD}"`);
    res.statusCode = 200; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(h);
  }
  /* Telegram's own web-app script, served from OUR domain: some mobile networks (e.g. Vi) hang on telegram.org, which froze the whole app on the loading screen. The server downloads it (cached 6 h, stale copy kept if Telegram is unreachable). */
  const twa = { body: null, at: 0, busy: null };
  function twaRefresh() { if (twa.busy) return twa.busy; twa.busy = (async () => { try { const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000); const r = await (over.fetchImpl || fetch)('https://telegram.org/js/telegram-web-app.js', { signal: ctl.signal }); clearTimeout(to); if (r.ok) { const t = await r.text(); if (t.length > 2000 && /Telegram/.test(t)) { twa.body = t; twa.at = Date.now(); } } } catch (e) { /* keep the old copy */ } finally { twa.busy = null; } })(); return twa.busy; }
  async function serveTwa(req, res) {
    if (!twa.body || Date.now() - twa.at > 6 * 3600e3) { if (twa.body) twaRefresh(); else await twaRefresh(); }
    if (!twa.body) { res.statusCode = 200; res.setHeader('Content-Type', 'application/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return res.end('/* telegram script unavailable right now — the app starts without it */'); }
    res.statusCode = 200; res.setHeader('Content-Type', 'application/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=3600'); res.end(req.method === 'HEAD' ? undefined : twa.body);
  }
  function serveStatic(req, res, urlPath) {
    let rel = decodeURIComponent(urlPath); if (rel.endsWith('/')) rel += 'index.html'; const f = path.normalize(path.join(pub, rel)); if (!f.startsWith(pub + path.sep)) { res.statusCode = 403; return res.end('Forbidden'); }
    if (/(^|[\\/])index\.html$/.test(f) && /[\\/](app|admin)[\\/]index\.html$/.test(f)) return serveHtml(req, res, f);
    fs.stat(f, (err, st) => { if (err || !st.isFile()) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain'); return res.end('Not found'); }
      const etag = `"${st.size}-${Math.round(st.mtimeMs)}"`; if (req.headers['if-none-match'] === etag) { res.statusCode = 304; return res.end(); }
      res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); res.setHeader('ETag', etag); res.setHeader('Vary', 'Accept-Encoding');
      /* app/admin files are revalidated on every open (cheap 304 via ETag) so a deploy is visible immediately — the old 'serve stale for a day' rule kept showing the previous version */
      res.setHeader('Cache-Control', /\/shared\//.test(f) ? 'public, max-age=86400, stale-while-revalidate=604800' : 'no-cache');
      if (/\.(js|css|html|json|svg)$/.test(f)) { const ae = String(req.headers['accept-encoding'] || ''); const enc = /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : ''; if (enc) { const ck = enc + etag + f; let buf = zipCache.get(ck); if (!buf) { const raw = fs.readFileSync(f); buf = enc === 'br' ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(raw, { level: 6 }); if (zipCache.size > 200) zipCache.clear(); zipCache.set(ck, buf); } res.setHeader('Content-Encoding', enc); res.setHeader('Content-Length', buf.length); return res.end(buf); } }
      fs.createReadStream(f).pipe(res); });
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', /^\/app(\/|$)/.test(req.url || '') ? APP_CSP : CSP); res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const p = req.url.split('?')[0];
    const rh = req.headers['x-forwarded-host'] || req.headers.host; if (!config.publicUrl && rh && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(rh) && !/^(localhost|127\.)/.test(rh)) { config.publicUrl = `${/^https?$/.test(String(req.headers['x-forwarded-proto'] || '')) ? req.headers['x-forwarded-proto'] : 'https'}://${rh}`; console.warn('[config] PUBLIC_URL was not set - using ' + config.publicUrl + ' (set PUBLIC_URL in your env to make this permanent)'); }
    try {
      if (p === '/healthz') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ok: true, build: BUILD, features: ['final-level', 'ads-free', 'study-timer-keeps-running', 'no-stale-cache'] })); }
      if (p === '/tg/webhook' && req.method === 'POST') {
        if (config.webhookSecret && req.headers['x-telegram-bot-api-secret-token'] !== config.webhookSecret) { res.statusCode = 401; return res.end(); }
        const chunks = []; let n = 0; req.on('data', (d) => { n += d.length; if (n < 1e6) chunks.push(d); }); req.on('end', () => { res.statusCode = 200; res.end('ok'); try { bot.handleUpdate(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { /* ignore malformed */ } }); return;
      }
      if (p === '/tg/delivery-webhook' && req.method === 'POST') {
        if (config.webhookSecret && req.headers['x-telegram-bot-api-secret-token'] !== config.webhookSecret) { res.statusCode = 401; return res.end(); }
        const chunks = []; let n = 0; req.on('data', (d) => { n += d.length; if (n < 1e6) chunks.push(d); }); req.on('end', () => { res.statusCode = 200; res.end('ok'); try { deliveryUpdate(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { /* ignore */ } }); return;
      }
      if (p === '/api/adsgram/reward' && req.method === 'GET') { const u = new URL(req.url, 'http://x'); const sec = process.env.ADSGRAM_SECRET; res.setHeader('Content-Type', 'application/json'); const uid = String(u.searchParams.get('userid') || u.searchParams.get('userId') || ''); if (!sec || u.searchParams.get('secret') !== sec || !/^\d{3,15}$/.test(uid)) { res.statusCode = 401; return res.end('{"ok":false}'); } return res.end(JSON.stringify(access.adsgramReward(uid))); }
      if (p === '/api/razorpay/webhook' && req.method === 'POST') { const chunks = []; let n = 0; req.on('data', (d) => { n += d.length; if (n < 1e6) chunks.push(d); }); req.on('end', () => { let r; try { r = pay.webhook(Buffer.concat(chunks), req.headers['x-razorpay-signature']); } catch (e) { r = { status: 500, body: 'retry' }; } res.statusCode = r.status; res.end(r.body); }); return; }
      if (p === '/api/postback' && req.method === 'GET') { const u = new URL(req.url, 'http://x'); const sec = process.env.POSTBACK_SECRET; res.setHeader('Content-Type', 'application/json'); if (!sec || u.searchParams.get('secret') !== sec) { res.statusCode = 401; return res.end('{"ok":false}'); } try { return res.end(JSON.stringify(access.postback(u.searchParams.get('token')))); } catch (e) { res.statusCode = e.status || 400; return res.end(JSON.stringify({ ok: false, error: e.message })); } }
      if (p.startsWith('/api/admin')) return admin(req, res); if (p.startsWith('/api/study')) return studyApi(req, res); if (p.startsWith('/api/app')) return appApi(req, res); if (p.startsWith('/api/catalog')) return catalog(req, res);
      if (p === '/shared/twa.js' && (req.method === 'GET' || req.method === 'HEAD')) return serveTwa(req, res);
      if (p === '/') { res.statusCode = 302; res.setHeader('Location', '/app/'); return res.end(); }
      if (p === '/app' || p === '/admin') { res.statusCode = 302; res.setHeader('Location', p + '/'); return res.end(); }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
      return serveStatic(req, res, p);
    } catch (e) { console.error('[server]', e); if (!res.headersSent) { res.statusCode = 500; res.end('Internal error'); } }
  });

  const timers = [];
  const persist = persistLib.createSnapshotter({ sqlite: db.sqlite, env: { ...process.env, STORAGE_CHANNEL_ID: process.env.STORAGE_CHANNEL_ID || config.storageChannelId }, tg: config.botToken && config.mode !== 'off' ? tg : null, deps: over.persistDeps || {} });
  async function backup(sendToOwner = true) {
    const dir = path.join(config.dataDir, 'backups'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `studymate-${new Date(now()).toISOString().slice(0, 10)}.db`); if (fs.existsSync(f)) fs.rmSync(f);
    db.sqlite.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); fs.readdirSync(dir).filter((x) => x.endsWith('.db')).sort().slice(0, -7).forEach((x) => fs.rmSync(path.join(dir, x)));
    if (sendToOwner && config.botToken && ownerId !== '0' && fs.statSync(f).size < 45e6) { try { await tg.sendDocumentBuffer(ownerId, fs.readFileSync(f), path.basename(f), '🗄 <b>Nightly database backup</b>', 'application/octet-stream'); } catch (e) { console.error('[backup] could not send to owner:', e.message); } }
    return f;
  }
  /** The optional delivery bot only needs /start (so Telegram lets it message the student); lectures & notes go out through it. */
  async function deliveryUpdate(u) {
    const m = u.message; if (!m || !m.from || m.chat.type !== 'private') return; const uid = String(m.from.id); db.user.touch(m.from, now());
    if (/^\/start/.test(m.text || '')) {
      const again = db.kv.get('dstart:' + uid) === '1'; const auto = /^\/start(?:@\w+)?\s+(go|dl)\s*$/i.test((m.text || '').trim()); db.kv.set('dstart:' + uid, '1');
      if (!username) { try { username = (await tg.getMe()).username || ''; } catch (e) { console.error('[telegram] getMe failed:', e.message); } }
      const need = access.accessNeeded(uid); if (need) { await dtg.sendMessage(m.chat.id, need.text, { reply_markup: { inline_keyboard: need.rows } }).catch(() => {}); return; }
      /* the student tapped a lecture/note before pressing Start: send it NOW, automatically (no second tap needed) */
      const pend = await access.runPending(uid).catch(() => null);
      if (pend) { if (!pend.ok) await dtg.sendMessage(m.chat.id, '⚠️ ' + String(pend.error || (pend.r && pend.r.failed && pend.r.failed[0] && pend.r.failed[0].error) || 'Could not send. Open the app and tap the lecture again.').replace(/&/g, '&amp;').replace(/</g, '&lt;')).catch(() => {}); return; }
      if (again && auto) return; /* WebApp deep-link re-open: already started, so no "ready" card again */
      const rows = username ? [[{ text: '🎓 Open the main bot', url: 'https://t.me/' + username }]] : [];
      await dtg.sendMessage(m.chat.id, '✅ <b>Delivery bot is ready!</b>\n\nYour lectures and notes will arrive in this chat.\n\nGo back to the main bot, open the WebApp and tap a lecture to receive it here.', rows.length ? { reply_markup: { inline_keyboard: rows } } : {}).catch(() => {});
    }
  }
  async function startDelivery() {
    if (dtg === tg || !config.deliveryBotToken || config.mode === 'off') return;
    try { dUsername = (await dtg.getMe()).username; } catch (e) { console.error('[delivery] getMe failed:', e.message); }
    try { await dtg.setMyCommands([{ command: 'start', description: 'Activate lecture delivery' }]); } catch (e) {}
    if (config.mode === 'webhook') { try { await dtg.setWebhook(config.publicUrl + '/tg/delivery-webhook', config.webhookSecret); } catch (e) { console.error('[delivery] setWebhook failed:', e.message); } }
    else { try { await dtg.deleteWebhook(); } catch (e) {} let offset = 0; let stop = false; timers.push({ stop: () => { stop = true; } }); (async function loop() { while (!stop) { try { const ups = await dtg.getUpdates(offset, 25); for (const u of ups) { offset = u.update_id + 1; deliveryUpdate(u); } } catch (e) { await new Promise((r) => setTimeout(r, 3000)); } } })(); }
  }
  async function start() {
    if (config.botToken && config.mode !== 'off') {
      tg.keepWarm(); if (dtg !== tg) dtg.keepWarm();
      try { const me = await tg.getMe(); username = me.username; } catch (e) { console.error('[telegram] getMe failed:', e.message); }
      const app = config.publicUrl ? config.publicUrl + '/app/' : '';
      if (app) { try { await tg.setChatMenuButton(app, '🚀 Open'); console.log('[telegram] menu button set:', app); } catch (e) { console.error('[telegram] setChatMenuButton failed:', e.message, '(url ' + app + ')'); } }
      { const c = service.config.get(); try { if (c.botAbout) await tg.call('setMyShortDescription', { short_description: String(c.botAbout).slice(0, 120) }); if (c.botDescription) await tg.call('setMyDescription', { description: String(c.botDescription).slice(0, 512) }); } catch (e) { /* optional */ } }
      /* default description only when none exists yet — never overwrite one set in BotFather or in the admin panel */
      try { if (!service.config.get().botDescription) { const cur = await tg.call('getMyDescription', {}); if (!cur || !cur.description) await tg.call('setMyDescription', { description: `${config.brand}: free lectures, notes, study planner and a live study tracker for CA students.\n\nPress Start to choose your level.` }); } } catch (e) {}
      try { await tg.setMyCommands([{ command: 'start', description: 'Start the bot' }, { command: 'help', description: 'How it works' }]); } catch (e) {}
      if (config.mode === 'webhook') { try { await tg.setWebhook(config.publicUrl + '/tg/webhook', config.webhookSecret); } catch (e) { console.error('[telegram] setWebhook failed:', e.message); } }
      else { try { await tg.deleteWebhook(); } catch (e) {} let offset = 0; let stop = false; timers.push({ stop: () => { stop = true; } }); (async function loop() { while (!stop) { try { const ups = await tg.getUpdates(offset, 25); for (const u of ups) { offset = u.update_id + 1; bot.handleUpdate(u); } } catch (e) { await new Promise((r) => setTimeout(r, 3000)); } } })(); }
    }
    try { access.ensureDefaults(); } catch (e) { console.error('[ads] defaults:', e.message); }
    startDelivery().catch(() => {});
    { const pend = new Map(); content.onChange((bid) => { if (pend.has(bid)) clearTimeout(pend.get(bid)); const t = setTimeout(() => { pend.delete(bid); bot.planSync(bid).catch(() => {}); }, 30000); if (t.unref) t.unref(); pend.set(bid, t); }); }
    timers.push(setInterval(() => access.sweepDeletes().catch(() => {}), 60000), setInterval(() => access.tickLeave().catch(() => {}), 5 * 60000));
    timers.push(setInterval(() => bot.tick().catch(() => {}), 30000), setInterval(() => bot.tickRefer().catch(() => {}), 30000), setInterval(() => engage.tick().catch((e) => console.error('[engage]', e.message)), 30000), setInterval(() => champion.tick().catch((e) => console.error('[champion]', e.message)), 30000), setInterval(() => service.notification.runScheduled().catch(() => {}), 60000));
    let lastBackupDay = ''; timers.push(setInterval(() => { const t = new Date(now() + 330 * 60000); const d = t.toISOString().slice(0, 10); if (t.getUTCHours() === 3 && lastBackupDay !== d && (process.env.NIGHTLY_BACKUP === '1' || service.config.get().nightlyBackup === true)) { lastBackupDay = d; backup().catch(() => {}); } }, 60000));
    await new Promise((r) => server.listen(config.port, r)); return server.address().port;
  }
  async function stop() { timers.forEach((t) => (t.stop ? t.stop() : clearInterval(t))); server.closeAllConnections && server.closeAllConnections(); await new Promise((r) => server.close(r)); db.close(); }
  return { vault, config, db, store, service, content, access, planner, study, champion, engage, extras, pay, bot, tg, server, start, stop, backup, persist, setUsername: (u) => { username = u; } };
}
module.exports = { createApp };
if (require.main === module) {
  (async () => {
    const cfg = loadConfig(); // a replaced server starts with an empty disk: pull the newest snapshot (MongoDB / pinned Telegram backup) back before opening the database
    try { await persistLib.restore({ file: path.join(cfg.dataDir, 'studymate.db'), env: { ...process.env, STORAGE_CHANNEL_ID: process.env.STORAGE_CHANNEL_ID || cfg.storageChannelId }, tg: cfg.botToken && cfg.mode !== 'off' ? new Tg(cfg.botToken, cfg.tgApi) : null }); } catch (e) { console.error('[persist] restore skipped:', e.message); }
    const app = createApp(); if (!app.config.botToken) console.warn('BOT_TOKEN is not set: the web app runs, but the bot is disabled.'); if (!app.config.ownerId) console.warn('OWNER_ID is not set: nobody can open the admin panel.');
    app.start().then((port) => { console.log(`${app.config.brand} listening on :${port}`); app.persist.start(); if (app.config.botToken) { app.service.config.resolveJoin(app.tg).catch(() => {}); setInterval(() => app.service.config.resolveJoin(app.tg).catch(() => {}), 6 * 3600 * 1000).unref(); } }); const bye = () => app.persist.stop().catch(() => {}).then(() => app.stop()).then(() => process.exit(0)); process.on('SIGTERM', bye); process.on('SIGINT', bye);
  })();
}
