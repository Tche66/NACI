#!/usr/bin/env node
/**
 * Secours proprietaire : redefinir le mot de passe d'un compte par telephone.
 *
 * Usage :
 *   node scripts/reset-password.js +2250700000000               # genere un mot de passe temporaire affiche une seule fois
 *   node scripts/reset-password.js +2250700000000 nouveauMotDePasse
 *
 * - Avec DATABASE_URL defini : met a jour l'utilisateur dans Neon (PostgreSQL).
 * - Sans DATABASE_URL : met a jour users.json local (developpement).
 * Ne jamais committer une sortie contenant un mot de passe genere.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const ROOT = path.join(__dirname, "..");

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
function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + ":" + crypto.scryptSync(String(pw), salt, 64).toString("hex");
}

async function main() {
  const ident = String(process.argv[2] || "").trim();
  if (!ident) {
    console.error("Usage: node scripts/reset-password.js <telephone|id> [nouveauMotDePasse]");
    process.exit(1);
  }
  let password = String(process.argv[3] || "");
  const generated = !password;
  if (generated) password = crypto.randomBytes(8).toString("hex"); // 16 caracteres
  if (password.length < 8) {
    console.error("Mot de passe trop court (8 caracteres minimum).");
    process.exit(1);
  }
  const phone = normalizePhone(ident);
  const hash = hashPw(password);

  if (process.env.DATABASE_URL) {
    const needsSsl = /sslmode=require|neon\.tech|supabase\.co/i.test(process.env.DATABASE_URL);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: needsSsl ? { rejectUnauthorized: false } : false, max: 1 });
    try {
      const res = await pool.query(
        "UPDATE users SET password_hash = $1 WHERE phone = $2 OR email = $3 OR id = $3",
        [hash, phone, ident.toLowerCase()]
      );
      if (!res.rowCount) {
        console.error("Utilisateur introuvable dans Neon pour cet identifiant.");
        process.exit(1);
      }
      console.log(`Mot de passe defini dans Neon pour ${ident}.`);
    } finally {
      await pool.end();
    }
  } else {
    const usersPath = path.join(ROOT, "users.json");
    let data = { users: [] };
    try {
      if (fs.existsSync(usersPath)) data = JSON.parse(fs.readFileSync(usersPath, "utf8"));
    } catch (e) {}
    if (!data || !Array.isArray(data.users)) data = { users: [] };
    const user = data.users.find(u => storedPhone(u) === phone || u.id === ident || (u.email && u.email === ident.toLowerCase()));
    if (!user) {
      console.error("Utilisateur introuvable dans users.json local pour cet identifiant.");
      process.exit(1);
    }
    user.passwordHash = hash;
    fs.writeFileSync(usersPath, JSON.stringify(data, null, 2), "utf8");
    console.log(`Mot de passe defini dans users.json local pour ${ident}.`);
  }

  if (generated) console.log(`Mot de passe temporaire a transmettre en securite: ${password}`);
  else console.log("Mot de passe fourni applique (non affiche).");
}

main().catch(e => {
  console.error("Echec:", e.message);
  process.exit(1);
});
