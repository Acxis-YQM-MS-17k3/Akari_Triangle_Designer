/* accounts.js —— Akari Designer Series · Account & Profile Layer (Web port of akari_accounts.py)
 * ============================================================================
 * One single account vault, shared by 「Akari Designer」 and
 * 「Akari_Triangle Designer」, so the 「Internal Channel」 account created in
 * one of them can be used in the other one directly.
 *
 * THE SHARING IS AUTOMATIC IN THE BROWSER: both WEB programmes are deployed
 * under the same origin (the same GitHub Pages site, or the same localhost
 * port), and the vault lives in that origin's `localStorage` under one fixed
 * key (「akari.vault.v1」). Whatever is created in one of them is therefore
 * visible in the other one immediately — no import, no copy, no account
 * server. A different origin (a different site, a different port, a private
 * window) is a different vault, exactly like a different computer is.
 *
 * Layout (the browser counterpart of the desktop folder):
 *
 *     localStorage 「akari.vault.v1」    accounts, the current session, the prefs
 *     localStorage 「akari.anchor.v1」   the identity anchor of this origin
 *
 * Design notes (the technical answers to the questions raised in the quest):
 *
 * 1. Passwords are NEVER kept in clear text. Each internal account keeps only
 *    PBKDF2-HMAC-SHA256 (120 000 rounds, a random 16-byte salt, hex) plus the
 *    parameters needed to re-run it. Losing the vault loses the account;
 *    reading the vault does not reveal the password.
 *    The browser's own implementation (`crypto.subtle`, available on HTTPS and
 *    on localhost) is used when it exists; on a plain-http page, where the
 *    browser hides `crypto.subtle`, a clearly-marked pure-JavaScript
 *    PBKDF2-HMAC-SHA256 with the same rounds and salt takes over, and
 *    「cryptoWarning()」 is a sentence the interface should show honestly.
 *
 * 2. 「Being moved out and moved back makes the account unrecognizable」 cannot
 *    be detected by a client-side program alone: a copy does not change a
 *    single byte. What CAN be done without a server, and what is implemented
 *    here, is an *identity anchor*:
 *      · every internal account is stamped with the id of the anchor that
 *        existed when it was created;
 *      · the anchor lives in a SEPARATE storage key, which records the
 *        creation time of the vault it belongs to;
 *      · a vault that is copied away and brought back (or replaced by an old
 *        backup) no longer matches the anchor ⇒ the account is reported as
 *        「unrecognized (the local account data was damaged)」, which is the
 *        same effect as being automatically deregistered.
 *    A true 「server notices it」 behaviour needs a server; the place where it
 *    would be plugged in is marked with 「SERVER HOOK」 below.
 *
 * 3. External channels (E-mail / WeChat / QQ / X / Google / Discord) follow the
 *    standard OAuth 2.0 + PKCE flow. The flow needs an application id
 *    registered at each provider, so they live in `js/channel_providers.js`
 *    (window.AKARI_PROVIDERS): fill in the ids the programme hands over and
 *    every channel starts working; until then the programme says so honestly
 *    instead of pretending to log in.
 *    No password is ever seen by this software: the provider only returns an
 *    access token and the public profile (name / avatar / id).
 *
 * 4. Guests are a first-class state: no vault entry, a dedicated default
 *    avatar, and the attribution prefix 「Guest」 in the exported file names.
 *
 * This file is a plain browser script (no modules, no bundler): it attaches
 * `AkariAccounts` and the documented bare function names to the global scope.
 */
(function (_g) {
    "use strict";

    // ============================================================
    // Block 1: Where everything lives
    // ============================================================

    const VAULT_KEY = "akari.vault.v1";        // the vault itself
    const ANCHOR_KEY = "akari.anchor.v1";      // the identity anchor (a separate key, like .anchor)
    const PENDING_KEY = "akari.oauth.pending"; // the PKCE verifier/state of the sign-in in progress
    const VAULT_VERSION = 1;

    const PBKDF2_ROUNDS = 120000;
    const PBKDF2_SALT_BYTES = 16;

    // A private in-memory stand-in used when localStorage is blocked (private
    // windows, file:// pages, a test shim): the programme keeps working for
    // the session instead of crashing, and nothing is persisted.
    const _memory = new Map();
    const _memoryStorage = {
        getItem: (k) => (_memory.has(k) ? _memory.get(k) : null),
        setItem: (k, v) => { _memory.set(k, String(v)); },
        removeItem: (k) => { _memory.delete(k); },
    };
    function _store(kind) {
        try {
            const s = (kind === "session") ? _g.sessionStorage : _g.localStorage;
            if (s && typeof s.getItem === "function") return s;
        } catch (e) { /* blocked */ }
        return _memoryStorage;
    }
    const _storage = () => _store("local");
    const _session = () => _store("session");

    // ============================================================
    // Block 2: Channels
    // ============================================================
    //
    // kind:  "internal" — the username and the password belong to this software;
    //        "external" — the identity comes from an outside account;
    //        "guest"    — not signed in at all.

    const CHANNELS = {
        "internal": { kind: "internal", label: "Akari Account",
                      short: "AK", badge: "AK", colour: "#1E88E5" },
        "google":   { kind: "external", label: "Google",
                      short: "G", badge: "G", colour: "#DB4437",
                      auth: "https://accounts.google.com/o/oauth2/v2/auth",
                      token: "https://oauth2.googleapis.com/token",
                      userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
                      scope: "openid email profile",
                      id_field: "sub", name_field: "name", avatar_field: "picture" },
        "discord":  { kind: "external", label: "Discord",
                      short: "D", badge: "D", colour: "#5865F2",
                      auth: "https://discord.com/api/oauth2/authorize",
                      token: "https://discord.com/api/oauth2/token",
                      userinfo: "https://discord.com/api/users/@me",
                      scope: "identify",
                      id_field: "id", name_field: "username",
                      avatar_field: "avatar" },
        "x":        { kind: "external", label: "X (Twitter)",
                      short: "X", badge: "X", colour: "#111111",
                      auth: "https://twitter.com/i/oauth2/authorize",
                      token: "https://api.twitter.com/2/oauth2/token",
                      userinfo: "https://api.twitter.com/2/users/me?user.fields=profile_image_url",
                      scope: "tweet.read users.read",
                      id_field: "data.id", name_field: "data.name",
                      avatar_field: "data.profile_image_url" },
        "qq":       { kind: "external", label: "QQ",
                      short: "QQ", badge: "Q", colour: "#12B7F5",
                      auth: "https://graph.qq.com/oauth2.0/authorize",
                      token: "https://graph.qq.com/oauth2.0/token",
                      userinfo: "https://graph.qq.com/user/get_user_info",
                      scope: "get_user_info",
                      id_field: "openid", name_field: "nickname",
                      avatar_field: "figureurl_qq_2" },
        "wechat":   { kind: "external", label: "WeChat",
                      short: "WX", badge: "W", colour: "#07C160",
                      auth: "https://open.weixin.qq.com/connect/qrconnect",
                      token: "https://api.weixin.qq.com/sns/oauth2/access_token",
                      userinfo: "https://api.weixin.qq.com/sns/userinfo",
                      scope: "snsapi_login",
                      id_field: "openid", name_field: "nickname",
                      avatar_field: "headimgurl" },
        "email":    { kind: "external", label: "E-mail",
                      short: "EM", badge: "✉", colour: "#6D4C41",
                      auth: "", token: "", userinfo: "", scope: "",
                      id_field: "email", name_field: "email", avatar_field: "" },
        "guest":    { kind: "guest", label: "Guest",
                      short: "Guest", badge: "👤", colour: "#78909C" },
    };

    // Channels that the quest asks for, in the order they are offered.
    const OFFERED_CHANNELS = ["internal", "google", "discord", "x", "qq", "wechat", "email"];

    // The default avatars: there is no image asset to ship, so they are drawn
    // from these palettes. The guest one is deliberately different from all the
    // account ones, as the quest asks.
    const AVATAR_COLOURS = ["#1E88E5", "#43A047", "#F4511E", "#8E24AA", "#00897B",
                            "#D81B60", "#5E35B1", "#FB8C00", "#3949AB", "#00ACC1"];
    const GUEST_AVATAR_COLOUR = "#78909C";

    const GENDERS = ["Not specified", "Female", "Male", "Other"];

    function channelOf(account) {
        return (account && account.channel) ? account.channel : "guest";
    }
    function channelLabel(channel) {
        return (CHANNELS[channel] || CHANNELS.guest).label;
    }
    function isExternal(account) {
        return (CHANNELS[channelOf(account)] || {}).kind === "external";
    }
    function canRename(account) {
        /* Only an internal account may rename itself: an external one always
           shows the name of the outside account (quest item 1.(1).(ii)). */
        return channelOf(account) === "internal" || account === null || account === undefined;
    }

    // ============================================================
    // Block 3: Hashing (SHA-256 / HMAC / PBKDF2) & the identity anchor
    // ============================================================

    class AccountError extends Error {
        /* A refused account operation (The message is shown to the user). */
        constructor(message) { super(message); this.name = "AccountError"; }
    }
    class ChannelNotConfigured extends AccountError {
        /* The external channel is wired up but its application id is missing. */
        constructor(message) { super(message); this.name = "ChannelNotConfigured"; }
    }

    function textBytes(text) {
        if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(String(text));
        const s = String(text);
        const out = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xFF;
        return out;
    }
    function utf8Decode(bytes) {
        if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(bytes);
        let s = "";
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
    }
    const HEX = "0123456789abcdef";
    function hex(bytes) {
        let out = "";
        for (let i = 0; i < bytes.length; i++) {
            out += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
        }
        return out;
    }
    function unhex(s) {
        const str = String(s || "");
        const out = new Uint8Array(str.length >> 1);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(str.slice(i * 2, i * 2 + 2), 16) || 0;
        return out;
    }
    function timingSafeEqual(a, b) {
        const x = String(a), y = String(b);
        let diff = x.length ^ y.length;
        const n = Math.max(x.length, y.length);
        for (let i = 0; i < n; i++)
            diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
        return diff === 0;
    }

    // ---- SHA-256 (synchronous; the fallback of PBKDF2 and the profile token) ----
    const K256 = new Int32Array([
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
        0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
        0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
        0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
        0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
        0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
        0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    function sha256(bytes) {
        const ml = bytes.length;
        const total = (((ml + 9) + 63) >> 6) << 6;
        const buf = new Uint8Array(total);
        buf.set(bytes);
        buf[ml] = 0x80;
        const dv = new DataView(buf.buffer);
        const bitLen = ml * 8;
        dv.setUint32(total - 8, Math.floor(bitLen / 4294967296));
        dv.setUint32(total - 4, bitLen >>> 0);
        const H = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                                  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
        const w = new Int32Array(64);
        for (let off = 0; off < total; off += 64) {
            for (let i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4);
            for (let i = 16; i < 64; i++) {
                const a15 = w[i - 15], a2 = w[i - 2];
                const s0 = rotr(a15, 7) ^ rotr(a15, 18) ^ (a15 >>> 3);
                const s1 = rotr(a2, 17) ^ rotr(a2, 19) ^ (a2 >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            let a = H[0], b = H[1], c = H[2], d = H[3],
                e = H[4], f = H[5], g = H[6], h = H[7];
            for (let i = 0; i < 64; i++) {
                const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
                const ch = (e & f) ^ (~e & g);
                const t1 = (h + S1 + ch + K256[i] + w[i]) | 0;
                const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const t2 = (S0 + maj) | 0;
                h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
            }
            H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0;
            H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0;
            H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
        }
        const out = new Uint8Array(32);
        const odv = new DataView(out.buffer);
        for (let i = 0; i < 8; i++) odv.setInt32(i * 4, H[i]);
        return out;
    }

    function hmacSha256(key, msg) {
        let k = key;
        if (k.length > 64) k = sha256(k);
        const ipad = new Uint8Array(64 + msg.length);
        const opad = new Uint8Array(64 + 32);
        for (let i = 0; i < 64; i++) {
            const b = i < k.length ? k[i] : 0;
            ipad[i] = b ^ 0x36;
            opad[i] = b ^ 0x5C;
        }
        ipad.set(msg, 64);
        const inner = sha256(ipad);
        opad.set(inner, 64);
        return sha256(opad);
    }

    function pbkdf2Sha256Js(password, salt, rounds, dkLen) {
        /* The clearly-marked weaker fallback: the same algorithm and the same
         * parameters as crypto.subtle, written in plain JavaScript because a
         * plain-http page is not allowed to use the browser's one. */
        const pw = textBytes(password);
        const block = new Uint8Array(salt.length + 4);
        block.set(salt);
        block[salt.length + 3] = 1;
        let u = hmacSha256(pw, block);
        const t = u.slice();
        for (let i = 1; i < rounds; i++) {
            u = hmacSha256(pw, u);
            for (let j = 0; j < t.length; j++) t[j] ^= u[j];
        }
        const out = new Uint8Array(dkLen || 32);
        out.set(t.subarray(0, out.length));
        return out;
    }

    let _usedWeak = false;                  // set once the JS fallback has actually run
    function subtleAvailable() {
        try {
            return !!(typeof crypto !== "undefined" && crypto && crypto.subtle
                      && typeof crypto.subtle.importKey === "function"
                      && typeof crypto.subtle.deriveBits === "function");
        } catch (e) { return false; }
    }
    function cryptoBackend() {
        return subtleAvailable() ? "subtle" : "js";
    }
    function cryptoWarning() {
        /* An honest sentence for the interface; an empty string when the
         * browser's own PBKDF2 is in use. */
        if (subtleAvailable() && !_usedWeak) return "";
        return "CAUTION: this page is not served over HTTPS, so the browser's own " +
               "PBKDF2 (crypto.subtle) is unavailable. Passwords are protected with " +
               "a pure-JavaScript PBKDF2-HMAC-SHA256 (120000 rounds, the same " +
               "algorithm and parameters) instead — it is slower and weaker against " +
               "an attacker who copies this browser's storage. Serve the page over " +
               "HTTPS (Or from localhost) to use the browser's own one.";
    }

    async function pbkdf2(password, salt, rounds, dkLen) {
        const n = dkLen || 32;
        if (subtleAvailable()) {
            try {
                const key = await crypto.subtle.importKey(
                    "raw", textBytes(password), { name: "PBKDF2" }, false, ["deriveBits"]);
                const bits = await crypto.subtle.deriveBits(
                    { name: "PBKDF2", salt: salt, iterations: rounds, hash: "SHA-256" },
                    key, n * 8);
                return new Uint8Array(bits);
            } catch (e) { /* fall through to the JavaScript one */ }
        }
        _usedWeak = true;
        return pbkdf2Sha256Js(password, salt, rounds, n);
    }

    async function hashPassword(password, saltHex, rounds) {
        const salt = saltHex ? unhex(saltHex) : _randomBytes(PBKDF2_SALT_BYTES);
        const r = rounds || PBKDF2_ROUNDS;
        const digest = await pbkdf2(password, salt, r, 32);
        return { salt: hex(salt), rounds: r, digest: hex(digest) };
    }
    async function verifyPassword(password, record) {
        if (!record) return false;
        try {
            const salt = unhex(record.salt);
            const rounds = parseInt(record.rounds, 10);
            if (!(rounds > 0) || !salt.length) return false;
            const digest = await pbkdf2(password, salt, rounds, 32);
            return timingSafeEqual(hex(digest), String(record.digest || ""));
        } catch (e) {
            return false;
        }
    }

    // ---- Randomness ----
    function _randomBytes(n) {
        const out = new Uint8Array(n);
        try {
            if (typeof crypto !== "undefined" && crypto && crypto.getRandomValues)
                crypto.getRandomValues(out);
            else throw new Error("no crypto");
        } catch (e) {
            for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
        }
        return out;
    }
    function _randomHex(n) { return hex(_randomBytes(n)); }
    function _uuid() {
        try {
            if (typeof crypto !== "undefined" && crypto && crypto.randomUUID)
                return crypto.randomUUID().replace(/-/g, "");
        } catch (e) { /* fall through */ }
        return _randomHex(16);
    }

    // ---- Base64url (PKCE and the profile token) ----
    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    function b64url(bytes) {
        let out = "";
        for (let i = 0; i < bytes.length; i += 3) {
            const b0 = bytes[i];
            const b1 = (i + 1 < bytes.length) ? bytes[i + 1] : undefined;
            const b2 = (i + 2 < bytes.length) ? bytes[i + 2] : undefined;
            out += B64[b0 >> 2];
            out += B64[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
            if (b1 === undefined) break;
            out += B64[((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
            if (b2 === undefined) break;
            out += B64[b2 & 63];
        }
        // The URL-safe alphabet (RFC 4648 §5): this is what an OAuth verifier,
        // a PKCE challenge and a state token must use.
        return out.replace(/\+/g, "-").replace(/\//g, "_");
    }
    function b64urlDecode(str) {
        const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
        const out = [];
        let buffer = 0, bits = 0;
        for (let i = 0; i < s.length; i++) {
            const v = B64.indexOf(s[i]);
            if (v < 0) continue;
            buffer = (buffer << 6) | v;
            bits += 6;
            if (bits >= 8) { bits -= 8; out.push((buffer >> bits) & 0xFF); }
        }
        return new Uint8Array(out);
    }

    // ---- The identity anchor ----
    function _machineId() {
        /* A stable, non-identifying id of this browser (no hardware serial is
         * read: the user agent, the language and the time zone are enough). */
        let tz = "";
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { tz = ""; }
        const raw = (typeof navigator !== "undefined" ? (navigator.userAgent || "") : "") + "|" +
                    (typeof navigator !== "undefined" ? (navigator.language || "") : "") + "|" +
                    (typeof location !== "undefined" ? (location.host || "") : "") + "|" + tz;
        return hex(sha256(textBytes(raw))).slice(0, 32);
    }
    function _readAnchor() {
        try {
            const raw = _storage().getItem(ANCHOR_KEY);
            if (!raw) return null;
            const d = JSON.parse(raw);
            if (d && typeof d === "object" && d.anchor_id) return d;
        } catch (e) { /* unreadable: treat as absent */ }
        return null;
    }
    function anchorId(create) {
        /* The id of this origin's anchor, creating it on first use. The anchor
         * is what a copied vault cannot carry along (it lives in a different
         * key), so it is the client-side stand-in for server-side registration. */
        if (create === undefined || create === null) create = true;
        const d = _readAnchor();
        if (d !== null) return d.anchor_id;
        if (!create) return null;
        const rec = { anchor_id: _uuid(), machine: _machineId(),
                      created: Math.floor(Date.now() / 1000) };
        try { _storage().setItem(ANCHOR_KEY, JSON.stringify(rec)); } catch (e) { /* quota */ }
        return rec.anchor_id;
    }
    function anchorMatches(account) {
        /* An internal account is valid only while the anchor that created it is
         * still the anchor of this origin. */
        const a = account && account.anchor;
        if (!a) return true;                 // Accounts imported from a newer build
        return a === anchorId(false);
    }

    // ============================================================
    // Block 4: The vault
    // ============================================================
    //
    // vault = {
    //   "version": 1,
    //   "anchor": "<anchor id>",
    //   "session": "<account id or empty>",
    //   "accounts": { "<id>": account },
    //   "prefs": { ... account-level preferences ... }
    // }
    //
    // account = {
    //   "id": "…", "channel": "internal" | "<provider>" | "guest",
    //   "name": "…",              # the displayed name
    //   "name_locked": true,      # external channels cannot rename themselves
    //   "avatar": {"colour": "#…", "initial": "A", "image": "", "remote": ""},
    //   "gender": "Not specified", "birthday": "",
    //   "secret": {…},            # internal channel only
    //   "anchor": "…",            # internal channel only
    //   "created": 1700000000, "seen": 1700000000,
    //   "subject": "…",           # the id of the outside account (external only)
    //   "orphan": false
    // }

    function _emptyVault() {
        return { version: VAULT_VERSION, anchor: anchorId(),
                 session: "", accounts: {}, prefs: {} };
    }

    function loadVault() {
        /* Read the vault, repairing a missing or half-written one instead of
         * crashing. Never raises. */
        let d = null;
        try {
            const raw = _storage().getItem(VAULT_KEY);
            if (raw) d = JSON.parse(raw);
        } catch (e) { d = null; }
        if (!d || typeof d !== "object" || !d.accounts
            || typeof d.accounts !== "object" || Array.isArray(d.accounts)) {
            d = _emptyVault();
            saveVault(d);
            return d;
        }
        if (d.version === undefined || d.version === null) d.version = VAULT_VERSION;
        if (d.session === undefined || d.session === null) d.session = "";
        if (!d.prefs || typeof d.prefs !== "object") d.prefs = {};
        if (!d.anchor) d.anchor = anchorId();
        for (const acc of Object.values(d.accounts)) {
            if (acc && typeof acc === "object" && channelOf(acc) === "internal"
                && !anchorMatches(acc)) acc.orphan = true;
        }
        return d;
    }

    function saveVault(d) {
        /* localStorage.setItem() is atomic per key, so a half-written vault
         * cannot be produced the way a half-written file could. */
        try { _storage().setItem(VAULT_KEY, JSON.stringify(d)); }
        catch (e) { /* quota exceeded or storage blocked: keep the session alive */ }
    }

    // ============================================================
    // Block 5: Accounts
    // ============================================================

    function _cpLen(s) {
        /* Python's len() counts code points; a JavaScript string counts UTF-16
         * units, so count the same way to keep the limits identical. */
        return [...String(s)].length;
    }

    function findByName(d, name, channel) {
        if (channel === undefined) channel = "internal";
        name = String(name == null ? "" : name).trim();
        if (!name) return null;
        const low = name.toLowerCase();
        for (const acc of Object.values(d.accounts)) {
            if (channelOf(acc) === channel
                && String(acc.name == null ? "" : acc.name).toLowerCase() === low)
                return acc;
        }
        return null;
    }

    function _avatarFor(name, channel, keep) {
        if (keep) return keep;
        if (channel === "guest")
            return { colour: GUEST_AVATAR_COLOUR, initial: "👤", image: "" };
        const seed = sha256(textBytes(channel + ":" + name));
        const colour = AVATAR_COLOURS[seed[0] % AVATAR_COLOURS.length];
        const initial = (String(name).trim().slice(0, 1) || "?").toUpperCase();
        return { colour: colour, initial: initial, image: "" };
    }

    async function createInternal(d, name, password) {
        /* Create an account of the 「Internal Channel」. */
        name = String(name == null ? "" : name).trim();
        if (_cpLen(name) < 2)
            throw new AccountError("The username needs at least 2 characters!");
        if (_cpLen(name) > 24)
            throw new AccountError("The username cannot be longer than 24 characters!");
        if (!password || _cpLen(password) < 6)
            throw new AccountError("The password needs at least 6 characters!");
        if (findByName(d, name))
            throw new AccountError(`The username 「${name}」 is already taken by another user!`);
        const now = Math.floor(Date.now() / 1000);
        const acc = { id: _uuid(), channel: "internal", name: name, name_locked: false,
                      avatar: _avatarFor(name, "internal"),
                      gender: "Not specified", birthday: "",
                      secret: await hashPassword(password),
                      anchor: anchorId(), created: now, seen: now,
                      subject: "", orphan: false };
        d.accounts[acc.id] = acc;
        d.session = acc.id;
        saveVault(d);
        return acc;
    }

    async function signInInternal(d, name, password) {
        const acc = findByName(d, name);
        if (acc === null)
            throw new AccountError("No account of this software has that username yet.");
        if (acc.orphan)
            throw new AccountError("This account is no longer recognized: its local " +
                                   "account data was damaged or replaced.\n" +
                                   "The account is therefore deregistered, as if it " +
                                   "had been deleted. Create a new one instead.");
        if (!(await verifyPassword(password, acc.secret)))
            throw new AccountError("Wrong password!");
        acc.seen = Math.floor(Date.now() / 1000);
        d.session = acc.id;
        saveVault(d);
        return acc;
    }

    function signInGuest(d) {
        /* A guest is not stored in the vault: it is the absence of a session. */
        d.session = "";
        saveVault(d);
        return null;
    }
    function signOut(d) { return signInGuest(d); }

    function linkExternal(d, channel, subject, name, avatarUrl) {
        /* Sign in through an outside channel. `subject` is the stable id of that
         * outside account; two accounts of different channels may share a name
         * (quest item 1.(1).(ii)), so the pair (channel, subject) is the key. */
        const info = CHANNELS[channel];
        if (!info || info.kind !== "external")
            throw new AccountError(`「${channel}」 is not an external channel!`);
        subject = String(subject == null ? "" : subject).trim();
        if (!subject)
            throw new AccountError("The outside channel returned no account id.");
        for (const acc of Object.values(d.accounts)) {
            if (channelOf(acc) === channel && String(acc.subject == null ? "" : acc.subject) === subject) {
                acc.name = name || acc.name;
                acc.seen = Math.floor(Date.now() / 1000);
                acc.orphan = false;
                if (!acc.avatar || typeof acc.avatar !== "object")
                    acc.avatar = _avatarFor(acc.name || "", channel);
                if (avatarUrl) acc.avatar.remote = avatarUrl;
                d.session = acc.id;
                saveVault(d);
                return acc;
            }
        }
        // A different channel may hold the same name: keep both, but the second
        // one gets the channel suffix so that the two are still told apart.
        if (findByName(d, name)) name = `${name}@${info.short}`;
        const now = Math.floor(Date.now() / 1000);
        const acc = { id: _uuid(), channel: channel, name: name, name_locked: true,
                      avatar: _avatarFor(name, channel),
                      gender: "Not specified", birthday: "", secret: null,
                      anchor: "", created: now, seen: now, subject: subject, orphan: false };
        if (avatarUrl) acc.avatar.remote = avatarUrl;
        d.accounts[acc.id] = acc;
        d.session = acc.id;
        saveVault(d);
        return acc;
    }

    function currentAccount(d) {
        const sid = d.session || "";
        const acc = d.accounts[sid];
        return acc === undefined ? null : acc;      // null = Guest
    }

    function usableAccounts(d) {
        /* Every account the user may switch to (Orphans excluded). */
        const cmp = (a, b) => {
            const na = String(a.name == null ? "" : a.name);
            const nb = String(b.name == null ? "" : b.name);
            return na < nb ? -1 : (na > nb ? 1 : 0);
        };
        return Object.values(d.accounts)
            .filter(a => !a.orphan)
            .sort((a, b) => ((Number(b.seen) || 0) - (Number(a.seen) || 0)) || cmp(a, b));
    }

    function orphanAccounts(d) {
        return Object.values(d.accounts).filter(a => a && a.orphan);
    }

    function updateProfile(d, acc, opts, genderArg, birthdayArg, avatarArg, imageArg) {
        /* Change the profile fields that are allowed to change.
         * Called either as updateProfile(vault, acc, {name, gender, birthday,
         * avatar, image}) or positionally, like the desktop reference. */
        let o;
        if (opts === null || opts === undefined || typeof opts !== "object" || Array.isArray(opts)) {
            o = { name: opts, gender: genderArg, birthday: birthdayArg,
                  avatar: avatarArg, image: imageArg };
        } else {
            o = opts;
        }
        if (acc === null || acc === undefined)
            throw new AccountError("Guests have no profile to store: sign in first!");
        if (o.name !== undefined && String(o.name).trim() !== String(acc.name)) {
            if (acc.name_locked)
                throw new AccountError(
                    `The username of a 「${channelLabel(channelOf(acc))}」 ` +
                    "account is always the name of that outside account, so it " +
                    "cannot be changed here. (The avatar can be changed.)");
            const newName = String(o.name).trim();
            if (_cpLen(newName) < 2 || _cpLen(newName) > 24)
                throw new AccountError("The username needs 2 to 24 characters!");
            if (findByName(d, newName) !== null)
                throw new AccountError(`The username 「${newName}」 is already taken by another user!`);
            acc.name = newName;
        }
        if (o.gender !== undefined)
            acc.gender = GENDERS.indexOf(o.gender) >= 0 ? o.gender : "Not specified";
        if (o.birthday !== undefined)
            acc.birthday = String(o.birthday == null ? "" : o.birthday).trim().slice(0, 10);
        if (o.avatar !== undefined) {
            if (!acc.avatar || typeof acc.avatar !== "object") acc.avatar = {};
            Object.assign(acc.avatar, o.avatar || {});
        }
        if (o.image !== undefined) {
            if (!acc.avatar || typeof acc.avatar !== "object") acc.avatar = {};
            acc.avatar.image = o.image || "";
        }
        acc.seen = Math.floor(Date.now() / 1000);
        saveVault(d);
        return acc;
    }

    function deleteAccount(d, acc) {
        /* Deleting an account is allowed for the 「Internal Channel」 only: an
         * outside account is owned by its channel, so it can only be signed out. */
        if (acc === null || acc === undefined)
            throw new AccountError("Guests have nothing to delete.");
        if (isExternal(acc))
            throw new AccountError(
                `A 「${channelLabel(channelOf(acc))}」 account belongs to that ` +
                "outside channel, so it cannot be deregistered here: sign out " +
                "instead. It disappears by itself once the outside account is " +
                "gone.");
        delete d.accounts[acc.id];
        if (d.session === acc.id) d.session = "";
        saveVault(d);
        return true;
    }

    function forgetOrphan(d, acc) {
        /* Remove an account whose local data no longer matches the anchor. */
        if (!acc) return;
        delete d.accounts[acc.id];
        if (d.session === acc.id) d.session = "";
        saveVault(d);
    }

    // ============================================================
    // Block 6: The attribute shown in exported file names
    // ============================================================

    function displayName(acc) {
        return (acc && acc.name) || "Guest";
    }

    function attribution(acc, maxLen) {
        /* The short prefix put in front of exported file names:
         *     · the channel is reduced to its badge (G / D / X / QQ / WX / EM / AK),
         *     · the name is clipped to `maxLen` characters,
         *     · the serial and the difficulty are kept, because they are what
         *       the user actually searches by,
         *     · a 6-character puzzle code derives from the shareable link, so a
         *       file can always be traced back to its link.
         * Examples:  G-Alice_000123_Hard(Sparse_9_16)_【晶】_20261208_1900
         *            Guest_000124_... */
        if (maxLen === undefined || maxLen === null) maxLen = 12;
        if (acc === null || acc === undefined) return "Guest";
        const ch = channelOf(acc);
        const short = (CHANNELS[ch] || CHANNELS.guest).short;
        const forbidden = '\\/:*?"<>|';
        let name = [...String(displayName(acc))].filter(c => forbidden.indexOf(c) < 0).join("").trim();
        if (_cpLen(name) > maxLen) name = [...name].slice(0, maxLen).join("") + "…";
        return name ? `${short}-${name}` : short;
    }

    // ============================================================
    // Block 7: External channels (OAuth 2.0 + PKCE)
    // ============================================================
    //
    // SERVER HOOK: this is where a small backend would go if the user wants the
    // 「the server no longer recognizes the account」 behaviour for real. With a
    // backend, createInternal() would also post the account's public key to it,
    // and loadVault() would ask the server whether the account is still known.

    function providerConfig() {
        /* The registered application ids, if the owner of the software has
         * filled them in (js/channel_providers.js). */
        const p = _g.AKARI_PROVIDERS;
        return (p && typeof p === "object") ? p : {};
    }
    function providerReady(channel) {
        const cfg = providerConfig()[channel] || {};
        return !!cfg.client_id;
    }
    function ssoAvailable() {
        return OFFERED_CHANNELS.some(c => (CHANNELS[c] || {}).kind === "external"
                                        && providerReady(c));
    }
    function _channelNotConfigured(channel) {
        return new ChannelNotConfigured(
            `The 「${channelLabel(channel)}」 channel is ready in the code, ` +
            "but its application id has not been registered yet.\n\n" +
            "Ask the owner of this copy to fill in " +
            "「channel_providers.js」 (client_id / client_secret of that " +
            "provider), and it will start working immediately.\n\n" +
            "Until then you can sign in with an Akari Account (Internal " +
            "Channel) or continue as a Guest.");
    }

    function _currentPageUrl() {
        try {
            const loc = _g.location;
            if (loc && loc.origin && loc.pathname !== undefined)
                return String(loc.origin) + String(loc.pathname);
        } catch (e) { /* no location (a worker or a test) */ }
        return "http://localhost/";
    }

    function pendingLogin() {
        /* The sign-in that is waiting for the provider to redirect back. */
        try {
            const raw = _session().getItem(PENDING_KEY);
            if (!raw) return null;
            const d = JSON.parse(raw);
            return (d && typeof d === "object" && d.state) ? d : null;
        } catch (e) { return null; }
    }
    function forgetPendingLogin() {
        try { _session().removeItem(PENDING_KEY); } catch (e) { /* ignore */ }
    }

    async function beginExternalLogin(channel) {
        /* Start the OAuth 2.0 + PKCE dance in the browser: build the provider
         * URL, keep the verifier and the state in sessionStorage, and send the
         * page there. The provider comes back to this same page with
         * 「?code=…&state=…」, which completeExternalLogin() finishes.
         * Returns {authUrl, state, verifier, redirect_uri} (also useful in a
         * test, where no navigation happens). */
        if (!providerReady(channel)) throw _channelNotConfigured(channel);
        const info = CHANNELS[channel];
        if (!info || info.kind !== "external" || !info.auth)
            throw new AccountError(`The 「${channelLabel(channel)}」 channel has no ` +
                                   "sign-in address to open.");
        const redirect_uri = _currentPageUrl();
        const state = b64url(_randomBytes(16));
        // Google Web-application clients require a client_secret at the code
        // exchange even when PKCE is present. A static site must never embed
        // that secret, so this local-profile sign-in uses OpenID Connect's
        // ID-token flow instead. The online server verifies the token again
        // before issuing a server session.
        const idTokenFlow = channel === "google";
        const verifier = idTokenFlow ? "" : b64url(_randomBytes(64));
        const challenge = idTokenFlow ? "" : b64url(sha256(textBytes(verifier)));
        const nonce = idTokenFlow ? b64url(_randomBytes(16)) : "";
        const pending = { channel: channel, verifier: verifier, state: state, nonce: nonce,
                          flow: idTokenFlow ? "id_token" : "code",
                          redirect_uri: redirect_uri, created: Date.now() };
        try { _session().setItem(PENDING_KEY, JSON.stringify(pending)); } catch (e) { /* ignore */ }
        const fields = idTokenFlow ? {
                response_type: "id_token", response_mode: "fragment",
                client_id: providerConfig()[channel].client_id,
                redirect_uri: redirect_uri, scope: info.scope || "",
                state: state, nonce: nonce,
            } : {
                response_type: "code",
                client_id: providerConfig()[channel].client_id,
                redirect_uri: redirect_uri,
                scope: info.scope || "",
                state: state,
                code_challenge: challenge,
                code_challenge_method: "S256",
            };
        const params = new URLSearchParams(fields).toString();
        const authUrl = info.auth + "?" + params;
        // Send the page to the provider. (Nothing after this line runs in the page.)
        try {
            const loc = _g.location;
            if (loc && typeof loc.assign === "function") loc.assign(authUrl);
        } catch (e) { /* a test or a sandbox: just return the URL */ }
        return { authUrl: authUrl, state: state, verifier: verifier,
                 redirect_uri: redirect_uri };
    }

    function _dig(obj, dotted) {
        let d = obj;
        for (const part of String(dotted || "").split(".")) {
            if (!d || typeof d !== "object") return "";
            d = d[part];
        }
        return typeof d === "string" ? d : "";
    }

    async function completeExternalLogin(d, opts) {
        /* Finish the sign-in after the provider redirected back to this page.
         * Reads ?code=…&state=… itself, exchanges the code for a token and then
         * hands the public profile to linkExternal(). */
        opts = opts || {};
        const loc = opts.location || _g.location;
        const pending = opts.pending || pendingLogin();
        let query;
        if (opts.query !== undefined) query = opts.query;
        else if (loc && typeof URLSearchParams !== "undefined")
            query = new URLSearchParams(String(loc.search || ""));
        else query = { get: () => "" };
        if (!pending)
            throw new AccountError("There is no sign-in waiting in this page. " +
                                   "Press the channel button again.");
        if (pending.flow !== "id_token" && String(query.get("state") || "") !== String(pending.state))
            throw new AccountError("The answer of the channel did not match this " +
                                   "sign-in; the request was refused.");
        if (pending.flow === "id_token") {
            // Google returns ID tokens in the URL fragment, which never travels
            // to the static host. Validate the locally visible claims here and
            // verify the signature/tokeninfo again on the online server when a
            // real server-side identity is requested.
            const fragment = new URLSearchParams(String(loc && loc.hash || "").replace(/^#/, ""));
            if (String(fragment.get("state") || "") !== String(pending.state))
                throw new AccountError("The answer of Google did not match this sign-in.");
            const idToken = String(fragment.get("id_token") || "");
            if (!idToken)
                throw new AccountError("Google returned no ID token:\n" +
                    String(fragment.get("error_description") || fragment.get("error") || ""));
            let prof;
            try {
                const parts = idToken.split(".");
                prof = JSON.parse(utf8Decode(b64urlDecode(parts[1])));
            } catch (e) {
                throw new AccountError("Google's ID token could not be read.");
            }
            const cfg = providerConfig()[pending.channel];
            const issuerOK = prof.iss === "accounts.google.com" || prof.iss === "https://accounts.google.com";
            if (!issuerOK || prof.aud !== cfg.client_id || prof.nonce !== pending.nonce
                || !(Number(prof.exp) * 1000 > Date.now()))
                throw new AccountError("Google's ID token failed the audience, nonce or expiry check.");
            forgetPendingLogin();
            window.AkariExternalTokens = window.AkariExternalTokens || {};
            window.AkariExternalTokens.google = { id_token: idToken };
            try { history.replaceState(null, "", loc.pathname + loc.search); } catch (e) { /* optional */ }
            return linkExternal(d, pending.channel, String(prof.sub || ""),
                                String(prof.name || prof.email || "Google user"),
                                String(prof.picture || ""));
        }
        const code = String(query.get("code") || "");
        if (!code)
            throw new AccountError("The channel returned no authorization code:\n" +
                                   String(query.get("error_description") || ""));
        const cfg = providerConfig()[pending.channel];
        if (!cfg || !cfg.client_id) throw _channelNotConfigured(pending.channel);
        const info = CHANNELS[pending.channel];
        if (typeof fetch !== "function")
            throw new AccountError("This browser cannot contact the channel " +
                                   "(Fetch is unavailable).");
        const body = new URLSearchParams({
            grant_type: "authorization_code",
            code: code,
            client_id: cfg.client_id,
            redirect_uri: pending.redirect_uri,
            code_verifier: pending.verifier,
        }).toString();
        const resp = await fetch(info.token, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body,
        });
        if (!resp || !resp.ok) {
            // The provider's own words help far more than the HTTP code: a
            // wrong client id, a redirect address that is not registered, or
            // an application that is not allowed to skip the secret all say
            // so in 「error_description」.
            let detail = "";
            try {
                const bad = await resp.json();
                detail = [bad && bad.error, bad && bad.error_description]
                    .filter(Boolean).join(": ");
            } catch (e) { /* not JSON */ }
            throw new AccountError("The channel refused the sign-in (HTTP " +
                                   (resp ? resp.status : "?") + ")" +
                                   (detail ? ":\n" + detail : ".") +
                                   "\n\nCheck that the application id in " +
                                   "「channel_providers.js」 belongs to this " +
                                   "site, and that this exact page address is " +
                                   "registered as a redirect address there: " +
                                   String(pending.redirect_uri || ""));
        }
        const token = await resp.json();
        const access = token && token.access_token;
        if (!access)
            throw new AccountError("The channel did not return an access token.");
        window.AkariExternalTokens = window.AkariExternalTokens || {};
        window.AkariExternalTokens[pending.channel] = {
            access_token: access,
            id_token: String(token.id_token || ""),
        };
        const uresp = await fetch(info.userinfo, {
            headers: { Authorization: "Bearer " + access } });
        const prof = await uresp.json();
        const subject = _dig(prof, info.id_field);
        const name = _dig(prof, info.name_field) || channelLabel(pending.channel);
        let avatar = info.avatar_field ? _dig(prof, info.avatar_field) : "";
        if (pending.channel === "discord" && avatar && !/^https?:/i.test(avatar))
            avatar = `https://cdn.discordapp.com/avatars/${subject}/${avatar}.png`;
        forgetPendingLogin();
        return linkExternal(d, pending.channel, subject, name, avatar);
    }

    function sessionSummary(d) {
        const acc = currentAccount(d);
        if (acc === null) return { channel: "guest", name: "Guest", ok: true };
        return { channel: channelOf(acc), name: acc.name || "", ok: !acc.orphan };
    }

    // ============================================================
    // Block 8: The profile picture, as the browser can store it
    // ============================================================
    //
    // The desktop vault stores a FILE PATH in avatar.image; a browser cannot read
    // an arbitrary path, so a path (or any non-URL string) is treated as 「no
    // picture」 and the colour + initial is shown instead. A picture the user
    // picks is downscaled to 96 × 96 through a canvas and kept as a data-URL, so
    // it travels with the vault and needs no file system permission.

    const AVATAR_SIZE = 96;

    function avatarImage(acc) {
        /* The usable picture of an account, or "" when there is none. */
        const img = acc && acc.avatar && acc.avatar.image;
        return (typeof img === "string" && /^(data:|blob:|https?:)/i.test(img)) ? img : "";
    }

    function avatarFromFile(file, size) {
        /* Read a picked picture, crop it to a square and downscale it to
         * `size` × `size`; resolve with a PNG data-URL. */
        size = size || AVATAR_SIZE;
        return new Promise((resolve, reject) => {
            try {
                if (typeof FileReader === "undefined" || typeof Image === "undefined")
                    throw new AccountError("This browser cannot read a local picture.");
                const reader = new FileReader();
                reader.onerror = () => reject(new AccountError("This picture cannot be read."));
                reader.onload = () => {
                    const im = new Image();
                    im.onerror = () => reject(new AccountError("This picture cannot be read."));
                    im.onload = () => {
                        try {
                            const w = im.naturalWidth || im.width;
                            const h = im.naturalHeight || im.height;
                            const canvas = _g.document.createElement("canvas");
                            canvas.width = size; canvas.height = size;
                            const ctx = canvas.getContext("2d");
                            // Cover-fit: crop to the square the badge needs.
                            const scale = Math.max(size / w, size / h);
                            const dw = Math.round(w * scale), dh = Math.round(h * scale);
                            ctx.drawImage(im, Math.round((size - dw) / 2),
                                          Math.round((size - dh) / 2), dw, dh);
                            resolve(canvas.toDataURL("image/png"));
                        } catch (e) {
                            reject(new AccountError("This picture cannot be resized."));
                        }
                    };
                    im.src = String(reader.result);
                };
                reader.readAsDataURL(file);
            } catch (e) {
                reject(e instanceof AccountError ? e : new AccountError("This picture cannot be read."));
            }
        });
    }

    // ============================================================
    // Block 9: Convenience used by the two programmes
    // ============================================================

    function describe(acc) {
        /* One line for the status bar: who is using the software right now. */
        if (acc === null || acc === undefined) return "Guest (Not signed in)";
        const ch = channelLabel(channelOf(acc));
        if (acc.orphan) return `${acc.name} — unrecognized (local data damaged)`;
        return `${acc.name} [${ch}]`;
    }

    function exportSnapshot(acc) {
        /* A tiny signed token that carries one account to another device (or to
         * another deployment, which cannot share this browser's vault). Only the
         * public profile travels; the password never leaves the machine. */
        if (acc === null || acc === undefined) return "";
        const payload = { channel: channelOf(acc), name: acc.name,
                          avatar: acc.avatar, gender: acc.gender,
                          birthday: acc.birthday, subject: acc.subject,
                          issued: Math.floor(Date.now() / 1000) };
        // The keys are written in the same sorted order as the desktop one.
        const ordered = {};
        for (const k of Object.keys(payload).sort()) ordered[k] = payload[k];
        const token = b64url(textBytes(JSON.stringify(ordered)));
        const sig = hex(hmacSha256(textBytes("akari-designer-profile"),
                                   textBytes(token))).slice(0, 16);
        return `${token}.${sig}`;
    }

    function importSnapshot(d, text) {
        /* Read a token made by exportSnapshot() into this vault. */
        let token = "", sig = "", payload = null;
        try {
            const t = String(text == null ? "" : text).trim();
            const dot = t.indexOf(".");
            if (dot < 0) throw new Error("no dot");
            token = t.slice(0, dot);
            sig = t.slice(dot + 1);
            const want = hex(hmacSha256(textBytes("akari-designer-profile"),
                                        textBytes(token))).slice(0, 16);
            if (!timingSafeEqual(sig, want)) throw new Error("bad signature");
            payload = JSON.parse(utf8Decode(b64urlDecode(token)));
        } catch (e) {
            throw new AccountError("This is not a valid Akari profile code.");
        }
        const ch = payload.channel;
        if (ch === "internal")
            throw new AccountError("An Akari Account (Internal Channel) keeps its " +
                                   "password on its own device; it cannot be carried " +
                                   "over like this. Sign in with the password instead.");
        if (!CHANNELS[ch] || CHANNELS[ch].kind !== "external")
            throw new AccountError("The profile code names an unknown channel.");
        return linkExternal(d, ch, payload.subject || payload.name,
                            payload.name || channelLabel(ch));
    }

    // ============================================================
    // Block 10: Export (bare globals + one namespace)
    // ============================================================

    const PUBLIC = {
        VAULT_KEY: VAULT_KEY, ANCHOR_KEY: ANCHOR_KEY, VAULT_VERSION: VAULT_VERSION,
        PBKDF2_ROUNDS: PBKDF2_ROUNDS, PBKDF2_SALT_BYTES: PBKDF2_SALT_BYTES,
        CHANNELS: CHANNELS, OFFERED_CHANNELS: OFFERED_CHANNELS, GENDERS: GENDERS,
        AVATAR_COLOURS: AVATAR_COLOURS, GUEST_AVATAR_COLOUR: GUEST_AVATAR_COLOUR,
        AccountError: AccountError, ChannelNotConfigured: ChannelNotConfigured,
        // vault
        loadVault: loadVault, saveVault: saveVault, anchorId: anchorId,
        // accounts
        createInternal: createInternal, signInInternal: signInInternal,
        signInGuest: signInGuest, signOut: signOut,
        linkExternal: linkExternal, currentAccount: currentAccount,
        usableAccounts: usableAccounts, orphanAccounts: orphanAccounts,
        updateProfile: updateProfile, deleteAccount: deleteAccount,
        forgetOrphan: forgetOrphan, findByName: findByName,
        // presentation
        displayName: displayName, attribution: attribution, describe: describe,
        channelOf: channelOf, channelLabel: channelLabel,
        isExternal: isExternal, canRename: canRename,
        sessionSummary: sessionSummary,
        // passwords
        hashPassword: hashPassword, verifyPassword: verifyPassword,
        cryptoBackend: cryptoBackend, cryptoWarning: cryptoWarning,
        // tokens
        exportSnapshot: exportSnapshot, importSnapshot: importSnapshot,
        // external channels
        providerConfig: providerConfig, providerReady: providerReady,
        ssoAvailable: ssoAvailable, beginExternalLogin: beginExternalLogin,
        completeExternalLogin: completeExternalLogin,
        pendingLogin: pendingLogin, forgetPendingLogin: forgetPendingLogin,
        // avatar
        avatarImage: avatarImage, avatarFromFile: avatarFromFile,
        AVATAR_SIZE: AVATAR_SIZE,
    };
    // The namespace also carries the small primitives, so a test (or a curious
    // user) can check the pure-JavaScript PBKDF2 without a password record.
    const AkariAccounts = Object.assign({}, PUBLIC, {
        sha256: sha256, hmacSha256: hmacSha256, pbkdf2Sha256Js: pbkdf2Sha256Js,
        b64url: b64url, b64urlDecode: b64urlDecode, hex: hex, unhex: unhex,
    });
    Object.assign(_g, PUBLIC);
    _g.AkariAccounts = AkariAccounts;
    if (typeof window !== "undefined" && window !== _g) window.AkariAccounts = AkariAccounts;
})(typeof self !== "undefined" ? self : window);
