#!/usr/bin/env node
/* Akari Designer Series 2.0.0 — dependency-free online/plaza server.
 * Node 18+ (global fetch). Data is persisted as atomically replaced JSON.
 * Run: node online_server/server.mjs
 * Production: put it behind HTTPS, set a strong data directory and read README.
 */
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.AKARI_SERVER_DATA || path.join(HERE, "data");
const PORT = Number(process.env.PORT || 8765);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_BODY = 256 * 1024;
const SESSION_DAYS = 30;
const ALLOWED = (process.env.AKARI_ALLOWED_ORIGINS || "*").split(",").map(s => s.trim());
const GOOGLE_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, "akari-online.json");
const EMPTY = { version: 1, users: {}, sessions: {}, puzzles: {} };
let db = EMPTY;
try {
  const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  db = { ...EMPTY, ...parsed };
} catch (e) { /* first run */ }

const now = () => Date.now();
const id = (n = 16) => crypto.randomBytes(n).toString("base64url");
const hash = value => crypto.createHash("sha256").update(String(value)).digest("hex");
const cleanName = value => String(value || "").trim().slice(0, 32);
const publicUser = user => user && ({ id: user.id, channel: user.channel, name: user.name, avatar: user.avatar || "" });
function save() {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1), "utf8");
  fs.renameSync(tmp, DB_FILE);
}
function userFromRequest(req) {
  const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const key = hash(match[1]);
  const session = db.sessions[key];
  if (!session || session.expires < now()) {
    if (session) { delete db.sessions[key]; save(); }
    return null;
  }
  return db.users[session.userId] || null;
}
function createSession(user) {
  const token = id(32);
  db.sessions[hash(token)] = { userId: user.id, expires: now() + SESSION_DAYS * 86400000 };
  save();
  return { token, expires: now() + SESSION_DAYS * 86400000, user: publicUser(user) };
}
function createUser(channel, name, extra = {}) {
  const uid = id(12);
  const user = { id: uid, channel, name: cleanName(name) || "Guest", avatar: "", created: now(), ...extra };
  db.users[uid] = user;
  return user;
}
function cors(req, res) {
  const origin = String(req.headers.origin || "");
  const allow = ALLOWED.includes("*") ? "*" : (ALLOWED.includes(origin) ? origin : "null");
  res.setHeader("Access-Control-Allow-Origin", allow);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
}
function send(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}
function fail(res, status, message) { send(res, status, { ok: false, error: message }); }
async function bodyJSON(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("The request is too large (256 KiB maximum).");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function validPuzzle(data, kind) {
  if (!data || typeof data !== "object") return "Puzzle data is missing.";
  const expected = kind === "triangle" ? "akari_tri" : "akari";
  if (data.format !== expected) return `This puzzle belongs to ${data.format || "another format"}, not ${expected}.`;
  const rows = Number(data.rows), cols = Number(data.cols);
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows > 100 || cols > 100)
    return "The board dimensions are invalid.";
  if (JSON.stringify(data).length > 220000) return "The puzzle is too large.";
  for (const field of ["walls", "outside", "lights"]) {
    if (data[field] !== undefined && !Array.isArray(data[field])) return `${field} must be an array.`;
  }
  if (!data.clues || typeof data.clues !== "object" || Array.isArray(data.clues)) return "Clues are invalid.";
  return "";
}
async function googleProfile(idToken) {
  if (!GOOGLE_ID) throw new Error("Set GOOGLE_CLIENT_ID on the server before Google sign-in.");
  const resp = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken));
  const profile = await resp.json();
  if (!resp.ok || !profile.sub || profile.aud !== GOOGLE_ID || Number(profile.exp) * 1000 < now())
    throw new Error("Google did not provide a valid, unexpired ID token for this application.");
  return { subject: profile.sub, name: profile.name || profile.email || "Google user", avatar: profile.picture || "" };
}
async function discordProfile(accessToken) {
  const resp = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: "Bearer " + accessToken } });
  const profile = await resp.json();
  if (!resp.ok || !profile.id) throw new Error("Discord refused this access token.");
  const avatar = profile.avatar ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png` : "";
  return { subject: profile.id, name: profile.username || "Discord user", avatar };
}
async function externalUser(channel, profile) {
  const key = channel + ":" + profile.subject;
  let user = Object.values(db.users).find(u => u.externalKey === key);
  if (!user) user = createUser(channel, profile.name, { externalKey: key, avatar: profile.avatar || "" });
  user.name = cleanName(profile.name) || user.name;
  user.avatar = profile.avatar || user.avatar;
  return user;
}

const rate = new Map();
function rateOK(req) {
  const ip = String(req.socket.remoteAddress || "local");
  const t = now();
  const recent = (rate.get(ip) || []).filter(x => t - x < 60000);
  recent.push(t); rate.set(ip, recent);
  return recent.length <= 90;
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  if (!rateOK(req)) { fail(res, 429, "Too many requests; try again in a minute."); return; }
  const url = new URL(req.url, "http://local");
  try {
    if (url.pathname === "/api/health" && req.method === "GET") {
      send(res, 200, { ok: true, service: "Akari Plaza", version: "2.0.0", puzzles: Object.keys(db.puzzles).length }); return;
    }
    if (url.pathname === "/api/auth/guest" && req.method === "POST") {
      const user = createUser("guest", "Guest");
      send(res, 200, { ok: true, session: createSession(user) }); return;
    }
    if (url.pathname === "/api/auth/register" && req.method === "POST") {
      const b = await bodyJSON(req);
      const name = cleanName(b.name), password = String(b.password || "");
      if (name.length < 2 || password.length < 6) { fail(res, 400, "Use a name of 2–32 characters and a password of at least 6 characters."); return; }
      if (Object.values(db.users).some(u => u.channel === "internal" && u.name.toLowerCase() === name.toLowerCase())) {
        fail(res, 409, "That online account name is already taken."); return;
      }
      const salt = id(16);
      const digest = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
      const user = createUser("internal", name, { salt, digest });
      send(res, 200, { ok: true, session: createSession(user) }); return;
    }
    if (url.pathname === "/api/auth/login" && req.method === "POST") {
      const b = await bodyJSON(req);
      const name = cleanName(b.name), password = String(b.password || "");
      const user = Object.values(db.users).find(u => u.channel === "internal" && u.name.toLowerCase() === name.toLowerCase());
      if (!user) { fail(res, 401, "No online account has that name."); return; }
      const digest = crypto.pbkdf2Sync(password, user.salt, 120000, 32, "sha256");
      const expected = Buffer.from(user.digest, "hex");
      if (digest.length !== expected.length || !crypto.timingSafeEqual(digest, expected)) {
        fail(res, 401, "Wrong password."); return;
      }
      send(res, 200, { ok: true, session: createSession(user) }); return;
    }
    if (url.pathname === "/api/auth/external" && req.method === "POST") {
      const b = await bodyJSON(req);
      let profile;
      if (b.channel === "google") profile = await googleProfile(String(b.id_token || ""));
      else if (b.channel === "discord") profile = await discordProfile(String(b.access_token || ""));
      else { fail(res, 501, "This external channel needs its provider-specific server adapter."); return; }
      const user = await externalUser(b.channel, profile);
      send(res, 200, { ok: true, session: createSession(user) }); return;
    }
    if (url.pathname === "/api/auth/google/code" && req.method === "POST") {
      if (!GOOGLE_ID || !GOOGLE_SECRET) { fail(res, 503, "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server; never put the secret in JavaScript."); return; }
      const b = await bodyJSON(req);
      const form = new URLSearchParams({ grant_type: "authorization_code", code: String(b.code || ""), client_id: GOOGLE_ID,
        client_secret: GOOGLE_SECRET, redirect_uri: String(b.redirect_uri || ""), code_verifier: String(b.verifier || "") });
      const resp = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
      const token = await resp.json();
      if (!resp.ok || !token.id_token) { fail(res, 401, token.error_description || token.error || "Google refused the code exchange."); return; }
      const profile = await googleProfile(token.id_token);
      const user = await externalUser("google", profile);
      send(res, 200, { ok: true, session: createSession(user), profile }); return;
    }
    if (url.pathname === "/api/plaza" && req.method === "GET") {
      const kind = url.searchParams.get("kind") === "triangle" ? "triangle" : "square";
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const list = Object.values(db.puzzles).filter(p => p.kind === kind)
        .filter(p => !q || p.title.toLowerCase().includes(q) || p.author.toLowerCase().includes(q))
        .sort((a, b) => b.created - a.created).slice(0, 80)
        .map(({ data, ...meta }) => meta);
      send(res, 200, { ok: true, puzzles: list }); return;
    }
    if (url.pathname === "/api/plaza" && req.method === "POST") {
      const user = userFromRequest(req);
      if (!user) { fail(res, 401, "Sign in online (a Guest session is enough) before uploading."); return; }
      const b = await bodyJSON(req);
      const kind = b.kind === "triangle" ? "triangle" : "square";
      const problem = validPuzzle(b.data, kind);
      if (problem) { fail(res, 400, problem); return; }
      const puzzleUrl = String(b.puzzle_url || "");
      if (!puzzleUrl.startsWith("#") || puzzleUrl.length > 20000) { fail(res, 400, "A valid puzzle fragment is required."); return; }
      const webBase = String(b.web_base || "");
      if (!/^https:\/\//i.test(webBase) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(webBase)) {
        fail(res, 400, "The web return address must use HTTPS (or localhost)."); return;
      }
      const pid = id(9);
      const record = { id: pid, kind, title: cleanName(b.title) || "Untitled puzzle", author: user.name,
        author_id: user.id, rows: Number(b.data.rows), cols: Number(b.data.cols), created: now(),
        puzzle_url: puzzleUrl, web_base: webBase, data: b.data };
      db.puzzles[pid] = record; save();
      const publicBase = process.env.AKARI_PUBLIC_BASE || `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host || `127.0.0.1:${PORT}`}`;
      const short = `${publicBase.replace(/\/$/, "")}/p/${pid}`;
      send(res, 201, { ok: true, puzzle: (({ data, ...meta }) => meta)(record), short_url: short }); return;
    }
    const apiMatch = url.pathname.match(/^\/api\/plaza\/([A-Za-z0-9_-]+)$/);
    if (apiMatch && req.method === "GET") {
      const puzzle = db.puzzles[apiMatch[1]];
      if (!puzzle) { fail(res, 404, "That public puzzle no longer exists."); return; }
      send(res, 200, { ok: true, puzzle }); return;
    }
    if (apiMatch && req.method === "DELETE") {
      const user = userFromRequest(req), puzzle = db.puzzles[apiMatch[1]];
      if (!puzzle) { fail(res, 404, "That public puzzle no longer exists."); return; }
      if (!user || user.id !== puzzle.author_id) { fail(res, 403, "Only the uploader can delete this public copy."); return; }
      delete db.puzzles[apiMatch[1]]; save(); send(res, 200, { ok: true }); return;
    }
    const shortMatch = url.pathname.match(/^\/p\/([A-Za-z0-9_-]+)$/);
    if (shortMatch && req.method === "GET") {
      const puzzle = db.puzzles[shortMatch[1]];
      if (!puzzle) { fail(res, 404, "That public puzzle no longer exists."); return; }
      res.writeHead(302, { Location: puzzle.web_base.replace(/[?#].*$/, "") + puzzle.puzzle_url }); res.end(); return;
    }
    fail(res, 404, "Unknown endpoint.");
  } catch (error) {
    fail(res, 400, String(error && error.message || error));
  }
});
server.listen(PORT, HOST, () => {
  console.log(`Akari Plaza 2.0.0 listening on http://${HOST}:${PORT}`);
  console.log(`Data: ${DB_FILE}`);
  console.log("Offline clients remain fully usable; public uploads require an online session.");
});
