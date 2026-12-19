// Upstream exits on a bad login or encryption key, so a typo in the deploy form
// became a crash loop. Repair the values, say so in the log, start the server.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const env = process.env;
const log = (m) => console.log(`[railway] ${m}`);
const dbPath = env.FREEAPI_DB_PATH?.trim() || '/app/server/data/freeapi.db';

function hasAccount() {
  try {
    const Database = createRequire('/app/server/dist/index.js')('better-sqlite3');
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try { return db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0; } finally { db.close(); }
  } catch { return false; } // no database yet
}

function fixKey() {
  const key = (env.ENCRYPTION_KEY ?? '').trim();
  if (/^[0-9a-f]{64}$/i.test(key)) { env.ENCRYPTION_KEY = key; return; }
  // Once an account exists the app has run with a good key, and its saved keys
  // need that one: let upstream stop with its own message, not swap the key.
  const file = path.join(path.dirname(dbPath), '.encryption-key');
  if (!fs.existsSync(file)) {
    if (hasAccount()) return;
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  env.ENCRYPTION_KEY = fs.readFileSync(file, 'utf8').trim();
  log(`ENCRYPTION_KEY isn't 64 hex characters, so a generated key on the volume is used instead (${file})`);
}

function fixLogin() {
  const raw = env.FREEAPI_CONFIG_JSON?.trim();
  if (!raw) return;
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = env;
  let config;
  try { config = JSON.parse(raw); } catch {
    // Usually a quote or backslash in the password, pasted into the JSON as is.
    if (email === undefined || password === undefined) return;
    config = { admin: { email, password } };
    log("FREEAPI_CONFIG_JSON isn't valid JSON, so only the login was taken, from ADMIN_EMAIL and ADMIN_PASSWORD");
  }
  const admin = config?.admin;
  if (!admin || typeof admin !== 'object') return;
  // "\t" typed in a password parses as a tab: use what was typed.
  if (password && raw.includes(password)) admin.password = password;
  if (hasAccount()) {
    delete config.admin; // it only creates the first account
  } else {
    if (!/^[A-Za-z0-9_'+-]+(\.[A-Za-z0-9_'+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(admin.email ?? '')) {
      admin.email = 'admin@example.com';
      log(`ADMIN_EMAIL isn't an email address. Sign in with ${admin.email}`);
    }
    if (typeof admin.password !== 'string' || admin.password.length < 8) {
      admin.password = crypto.randomBytes(12).toString('hex');
      log(`ADMIN_PASSWORD is shorter than 8 characters. Sign in with ${admin.password} and change it in the dashboard`);
    }
  }
  env.FREEAPI_CONFIG_JSON = JSON.stringify(config);
}

fixKey();
fixLogin();
await import('/app/server/dist/index.js');
