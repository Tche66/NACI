#!/usr/bin/env node
/**
 * Migration SaaS JSON -> Neon (PostgreSQL), mode hybride :
 * - Neon reçoit : utilisateurs, paris, budgets, abonnements.
 * - Le moteur de prédiction reste en fichiers JSON (lonaci_db.json, etc.).
 *
 * Usage (depuis le dossier du projet, là où se trouvent users.json et data/users/) :
 *   DATABASE_URL="postgresql://..." npm run db:migrate:dry   # compte sans rien écrire
 *   DATABASE_URL="postgresql://..." npm run db:migrate       # migration réelle
 *
 * Sur Windows PowerShell :
 *   $env:DATABASE_URL="postgresql://..."; npm run db:migrate
 */
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const ROOT = path.join(__dirname, "..");

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  phone text UNIQUE,
  email text UNIQUE,
  password_hash text NOT NULL,
  plan text NOT NULL DEFAULT 'free',
  role text NOT NULL DEFAULT 'user',
  plan_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'none',
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bets (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date text,
  tirage text,
  source text,
  mode text,
  payload jsonb NOT NULL,
  stake_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS budgets (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  daily integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bets_user_created_idx ON bets(user_id, created_at);
CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON subscriptions(user_id);
`;

function normalizePhone(value) {
  let p = String(value || "").trim().replace(/[\s()./-]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (/^0\d{9}$/.test(p)) p = "+225" + p;
  else if (/^225\d{10}$/.test(p)) p = "+" + p;
  return p;
}
function isValidPhone(value) {
  return /^\+?\d{8,15}$/.test(normalizePhone(value));
}
function storedPhone(u) {
  if (!u) return null;
  if (u.phone) return normalizePhone(u.phone);
  if (u.email && isValidPhone(u.email)) return normalizePhone(u.email);
  return null;
}
function readJsonSafe(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.warn(`[migrate] Fichier illisible ignore: ${file} (${e.message})`);
  }
  return fallback;
}
function loadLocalData() {
  const usersData = readJsonSafe(path.join(ROOT, "users.json"), { users: [] });
  const users = (Array.isArray(usersData.users) ? usersData.users : []).filter(u => u && u.id && u.passwordHash);
  const betsByUser = new Map();
  const usersDir = path.join(ROOT, "data", "users");
  if (fs.existsSync(usersDir)) {
    for (const entry of fs.readdirSync(usersDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const data = readJsonSafe(path.join(usersDir, entry.name, "mes_paris.json"), null);
      if (data) betsByUser.set(entry.name, data);
    }
  }
  return { users, betsByUser };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const { users, betsByUser } = loadLocalData();
  let totalBets = 0;
  for (const data of betsByUser.values()) totalBets += (data.bets || []).length;

  if (dryRun) {
    console.log(`[dry-run] ${users.length} utilisateur(s), ${totalBets} pari(s) dans ${betsByUser.size} dossier(s) data/users.`);
    for (const u of users) console.log(`  - ${storedPhone(u) || u.email || u.id} | plan=${u.plan || "free"} role=${u.role || "user"}`);
    return;
  }

  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL manquant. Exemple (bash) : DATABASE_URL=\"postgresql://...\" npm run db:migrate");
    console.error("Sur Windows PowerShell : $env:DATABASE_URL=\"postgresql://...\"; npm run db:migrate");
    process.exit(1);
  }

  const needsSsl = /sslmode=require|neon\.tech|supabase\.co/i.test(process.env.DATABASE_URL);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: needsSsl ? { rejectUnauthorized: false } : false, max: 3 });
  const client = await pool.connect();
  try {
    await pool.query(SCHEMA_SQL);
    await client.query("BEGIN");
    const userIds = new Set();
    for (const u of users) {
      const phone = storedPhone(u);
      await client.query(
        "INSERT INTO users(id, phone, email, password_hash, plan, role, plan_expires_at, created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET phone=EXCLUDED.phone, email=EXCLUDED.email, password_hash=EXCLUDED.password_hash, plan=EXCLUDED.plan, role=EXCLUDED.role, plan_expires_at=EXCLUDED.plan_expires_at",
        [u.id, phone, u.email || null, u.passwordHash, u.plan || "free", u.role || "user", u.planExpiresAt || null, u.createdAt || new Date().toISOString()]
      );
      await client.query(
        "INSERT INTO subscriptions(id, user_id, status, provider, current_period_end, updated_at) VALUES($1,$2,$3,'manual',$4,now()) ON CONFLICT(id) DO UPDATE SET user_id=EXCLUDED.user_id, status=EXCLUDED.status, current_period_end=EXCLUDED.current_period_end, updated_at=now()",
        [`sub_manual_${u.id}`, u.id, u.plan === "premium" ? "active" : "inactive", u.planExpiresAt || null]
      );
      userIds.add(u.id);
    }

    let insertedBets = 0;
    let skippedUsers = 0;
    for (const [userId, data] of betsByUser) {
      if (!userIds.has(userId)) {
        skippedUsers++;
        console.warn(`[migrate] Paris ignores pour userId inconnu: ${userId}`);
        continue;
      }
      await client.query("DELETE FROM bets WHERE user_id = $1", [userId]);
      for (const bet of data.bets || []) {
        if (!bet || !bet.id) continue;
        await client.query(
          "INSERT INTO bets(id, user_id, date, tirage, source, mode, payload, stake_total, created_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT(id) DO UPDATE SET user_id=EXCLUDED.user_id, payload=EXCLUDED.payload, stake_total=EXCLUDED.stake_total, created_at=EXCLUDED.created_at",
          [bet.id, userId, bet.date || null, bet.tirage || null, bet.source || null, bet.mode || null, JSON.stringify(bet), bet.stakeTotal || bet.mise || 0, bet.createdAt || new Date().toISOString()]
        );
        insertedBets++;
      }
      await client.query(
        "INSERT INTO budgets(user_id, daily, total) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET daily=EXCLUDED.daily, total=EXCLUDED.total, updated_at=now()",
        [userId, (data.budget && data.budget.daily) || 0, (data.budget && data.budget.total) || 0]
      );
    }
    await client.query("COMMIT");
    console.log(`[migrate] OK: ${users.length} utilisateur(s), ${insertedBets} pari(s) importes, ${skippedUsers} dossier(s) ignore(s).`);
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(e => {
  console.error("[migrate] Echec:", e.message);
  process.exit(1);
});
