'use strict';
/**
 * Vault: a second, separate copy of every lecture/note video.
 *  - Every upload is mirrored (storage channel -> backup channel) by a SEPARATE vault bot, so a leaked main-bot token cannot touch the copies.
 *  - "Restore" re-posts each file from the backup channel into the storage channel and points the lecture to the fresh message.
 * Everything runs in the background, one file at a time (Telegram rate limit), with progress for the admin panel.
 */
function createVault({ content, vtg, storage, backup, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), gapMs = 1100, log = () => {} }) {
  const enabled = !!(vtg && storage && backup);
  const job = { running: false, kind: '', total: 0, done: 0, failed: 0, skipped: 0, startedAt: 0, endedAt: 0, error: '', stop: false };
  async function copy(from, to, id) {
    for (let a = 0; ; a++) {
      try { const r = await vtg.call('copyMessage', { chat_id: to, from_chat_id: from, message_id: Number(id) }); return String(r.message_id); }
      catch (e) { if (e.code !== 429 || a >= 6) throw e; await sleep(Math.min(120, (Number(e.retryAfter) || 20) + 1) * 1000); }
    }
  }
  /** Mirror one freshly uploaded storage message into the backup channel. Never throws: an upload must not fail because the vault is down. */
  async function mirror(storageMsgId) { if (!enabled || !storageMsgId) return ''; try { return await copy(storage, backup, storageMsgId); } catch (e) { log('[vault] mirror failed: ' + e.message); return ''; } }
  function stats() { const m = content.listMedia(); const withBk = m.filter((x) => x.bk).length; return { enabled, total: m.length, withBackup: withBk, missing: m.length - withBk, job: { ...job } }; }
  async function run(kind, items, fn) {
    if (job.running) throw Object.assign(new Error('Another vault job is running'), { status: 409 });
    Object.assign(job, { running: true, kind, total: items.length, done: 0, failed: 0, skipped: 0, startedAt: now(), endedAt: 0, error: '', stop: false });
    (async () => { for (const it of items) { if (job.stop) break; try { const ok = await fn(it); if (ok === false) job.skipped++; else job.done++; } catch (e) { job.failed++; job.error = String(e.message || e).slice(0, 200); log('[vault] ' + kind + ' failed for ' + it.id + ': ' + job.error); } if (gapMs) await sleep(gapMs); } job.running = false; job.endedAt = now(); })();
  }
  /** Copy every file that has no vault copy yet into the backup channel (only run while the storage videos are still good). */
  function backfill() { if (!enabled) throw Object.assign(new Error('Vault is not set up (BACKUP_CHANNEL_ID)'), { status: 503 }); const todo = content.listMedia().filter((x) => !x.bk && x.msg); return run('backup', todo, async (x) => { const bk = await copy(storage, backup, x.msg); content.setMediaIds(x.batchId, x.id, { bk }); }); }
  /** Re-post every file that has a vault copy back into the storage channel and point lectures/notes to the new message. */
  function restore() { if (!enabled) throw Object.assign(new Error('Vault is not set up (BACKUP_CHANNEL_ID)'), { status: 503 }); const todo = content.listMedia().filter((x) => x.bk); return run('restore', todo, async (x) => { const msg = await copy(backup, storage, x.bk); content.setMediaIds(x.batchId, x.id, { msg }); }); }
  function stop() { job.stop = true; return { stopping: job.running }; }
  return { enabled, mirror, stats, backfill, restore, stop };
}
module.exports = { createVault };
