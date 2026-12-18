'use strict';
const path = require('path');
const env = process.env;
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
module.exports = function loadConfig(over = {}) {
  const c = {
    botToken: env.BOT_TOKEN || '',
    deliveryBotToken: env.DELIVERY_BOT_TOKEN || '',
    razorpayKeyId: env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || '',
    razorpayWebhookSecret: (env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    ownerId: env.OWNER_ID || '',
    port: int(env.PORT, 3000),
    publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
    dataDir: env.DATA_DIR || path.join(process.cwd(), 'data'),
    storageChannelId: env.STORAGE_CHANNEL_ID || '',
    backupChannelId: env.BACKUP_CHANNEL_ID || '', // second private channel: a separate copy of every upload
    vaultBotToken: env.VAULT_BOT_TOKEN || '',      // separate bot that only writes the backup copies
    mode: env.BOT_MODE || (env.PUBLIC_URL ? 'webhook' : 'polling'), // webhook | polling | off
    webhookSecret: env.WEBHOOK_SECRET || '',
    brand: env.BRAND_NAME || 'StuBot',
    tgApi: env.TG_API_BASE || 'https://api.telegram.org',
    fullscreen: env.FULLSCREEN === '1',
    ...over,
  };
  return c;
};
