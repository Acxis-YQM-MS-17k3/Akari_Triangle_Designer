/* Akari Designer Series 2.0.0 — online mode and public puzzle plazas. */
"use strict";

const AkariOnline = {
    base() { return String(S.online_api_base || "http://127.0.0.1:8765").replace(/\/+$/, ""); },
    user() { return S.online_user || null; },
    token() { return S.online_session || ""; },
    async request(path, options = {}, auth = false) {
        const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
        if (auth && this.token()) headers.Authorization = "Bearer " + this.token();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const resp = await fetch(this.base() + path, { ...options, headers, signal: controller.signal });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || data.ok === false) throw new Error(data.error || `Server HTTP ${resp.status}`);
            return data;
        } finally { clearTimeout(timer); }
    },
    async health() { return this.request("/api/health"); },
    accept(session) {
        if (!session || !session.token) throw new Error("The server returned no session.");
        S.online_session = session.token;
        S.online_user = session.user || null;
        S.online_mode = true;
        save_settings();
        return session.user;
    },
    async guest() { return this.accept((await this.request("/api/auth/guest", { method: "POST", body: "{}" })).session); },
    async internal(mode, name, password) {
        const data = await this.request(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify({ name, password }) });
        return this.accept(data.session);
    },
    async external(channel) {
        const tokens = window.AkariExternalTokens || {};
        const credential = tokens[channel];
        if (!credential) throw new Error(`Sign in with ${channel} in the ordinary Account window first; its credential will then be handed to the online service.`);
        const payload = { channel };
        if (channel === "google") payload.id_token = credential.id_token;
        if (channel === "discord") payload.access_token = credential.access_token;
        const data = await this.request("/api/auth/external", { method: "POST", body: JSON.stringify(payload) });
        return this.accept(data.session);
    },
    signOut() {
        S.online_session = ""; S.online_user = null; save_settings();
    },
    shortURL(pid) {
        const match = this.base().match(/^(https?:\/\/[^/]+)/i);
        return (match ? match[1] : this.base()) + "/p/" + pid;
    },
};

class PlazaDialog {
    constructor(app, kind = "square") {
        this.app = app;
        this.kind = kind;
        this.busy = false;
        const ov = document.createElement("div");
        ov.className = "dlg-overlay plaza-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-settings plaza-box";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        this.box = box;
        const title = document.createElement("div");
        title.className = "dlg-title";
        title.textContent = kind === "triangle" ? "Akari_Triangle Plaza" : "Akari Plaza";
        box.appendChild(title);
        this.modeLine = document.createElement("div");
        this.modeLine.className = "plaza-mode";
        box.appendChild(this.modeLine);
        this.account = document.createElement("div");
        this.account.className = "plaza-account";
        box.appendChild(this.account);
        this.actions = document.createElement("div");
        this.actions.className = "plaza-actions";
        box.appendChild(this.actions);
        this.search = document.createElement("input");
        this.search.className = "plaza-search";
        this.search.placeholder = "Search title or author";
        this.search.setAttribute("aria-label", "Search public puzzles");
        this.search.addEventListener("input", () => this.refresh());
        box.appendChild(this.search);
        this.list = document.createElement("div");
        this.list.className = "plaza-list";
        box.appendChild(this.list);
        const foot = document.createElement("div");
        foot.className = "dlg-btns";
        const close = document.createElement("button");
        close.className = "dlg-btn"; close.type = "button"; close.textContent = "Close";
        close.addEventListener("click", () => ov.remove());
        foot.appendChild(close); box.appendChild(foot);
        ov.addEventListener("mousedown", e => { if (e.target === ov) ov.remove(); });
        box.addEventListener("keydown", e => { if (e.key === "Escape") ov.remove(); });
        dlgFinalize(box);
        this.renderAccount();
        this.refresh();
    }

    say(text, error = false) {
        this.modeLine.textContent = text;
        this.modeLine.classList.toggle("plaza-error", error);
        this.app.status(text);
    }

    button(parent, text, fn, primary = false) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "dlg-btn" + (primary ? " plaza-primary" : "");
        b.textContent = text; b.addEventListener("click", fn); parent.appendChild(b); return b;
    }

    renderAccount() {
        this.account.innerHTML = ""; this.actions.innerHTML = "";
        const user = AkariOnline.user();
        const line = document.createElement("div");
        line.className = "lib-sub";
        line.textContent = user ? `Online identity: ${user.name} [${user.channel}]` : "No online session. Local accounts and local banks are unchanged.";
        this.account.appendChild(line);
        this.button(this.actions, "Continue as online Guest", () => this.run(async () => {
            await AkariOnline.guest(); this.renderAccount(); await this.refresh();
        }), true);
        this.button(this.actions, "Internal account…", () => this.showInternal());
        this.button(this.actions, "Google online", () => this.run(async () => {
            await AkariOnline.external("google"); this.renderAccount(); await this.refresh();
        }));
        this.button(this.actions, "Discord online", () => this.run(async () => {
            await AkariOnline.external("discord"); this.renderAccount(); await this.refresh();
        }));
        if (user) this.button(this.actions, "Forget online session", () => {
            AkariOnline.signOut(); this.renderAccount(); this.say("Online session forgotten; Offline Mode remains available.");
        });
        this.button(this.actions, "Upload current puzzle publicly…", () => this.upload());
        this.button(this.actions, "Refresh", () => this.refresh());
    }

    showInternal() {
        this.account.innerHTML = "";
        const form = document.createElement("div"); form.className = "plaza-login";
        const name = document.createElement("input"); name.placeholder = "Online name (2–32 characters)";
        const pass = document.createElement("input"); pass.type = "password"; pass.placeholder = "Password (6+ characters)";
        name.setAttribute("aria-label", "Online account name"); pass.setAttribute("aria-label", "Online account password");
        form.append(name, pass); this.account.appendChild(form);
        const row = document.createElement("div"); row.className = "plaza-actions"; this.account.appendChild(row);
        this.button(row, "Register and sign in", () => this.run(async () => {
            await AkariOnline.internal("register", name.value, pass.value); this.renderAccount(); await this.refresh();
        }), true);
        this.button(row, "Sign in", () => this.run(async () => {
            await AkariOnline.internal("login", name.value, pass.value); this.renderAccount(); await this.refresh();
        }));
        this.button(row, "Back", () => this.renderAccount());
    }

    async run(fn) {
        if (this.busy) return;
        this.busy = true;
        try { await fn(); }
        catch (e) { this.say(String(e && e.message || e), true); }
        finally { this.busy = false; }
    }

    async refresh() {
        if (this.busy) return this._refreshDirect();
        return this.run(() => this._refreshDirect());
    }

    async _refreshDirect() {
        this.say("Connecting to Akari Plaza…");
        await AkariOnline.health();
        S.online_mode = true; save_settings();
        const data = await AkariOnline.request(`/api/plaza?kind=${this.kind}&q=${encodeURIComponent(this.search.value.trim())}`);
        this.say(`${S.online_mode ? "Online Mode" : "Offline Mode"} · ${data.puzzles.length} public puzzle(s). Uploads are public copies; local files stay on this device.`);
        this.renderList(data.puzzles || []);
    }

    renderList(items) {
        this.list.innerHTML = "";
        if (!items.length) {
            const empty = document.createElement("div"); empty.className = "plaza-empty";
            empty.textContent = "No public puzzles match this view yet."; this.list.appendChild(empty); return;
        }
        for (const item of items) {
            const row = document.createElement("article"); row.className = "plaza-item";
            const text = document.createElement("div"); text.className = "plaza-item-text";
            const title = document.createElement("strong"); title.textContent = item.title;
            const meta = document.createElement("span");
            meta.textContent = `${item.rows} × ${item.cols} · ${item.author} · ${new Date(item.created).toLocaleDateString()}`;
            text.append(title, meta); row.appendChild(text);
            const buttons = document.createElement("div"); buttons.className = "plaza-item-buttons";
            this.button(buttons, "Open", () => this.open(item.id));
            this.button(buttons, "Copy short link", () => this.run(async () => {
                const url = AkariOnline.shortURL(item.id);
                const ok = await copyText(url);
                this.say(ok ? `Short link copied: ${url}` : `Short link: ${url}`);
                if (!ok) await dlgAlert("Short link", url);
            }));
            if (AkariOnline.user() && AkariOnline.user().id === item.author_id)
                this.button(buttons, "Delete", () => this.remove(item.id));
            row.appendChild(buttons); this.list.appendChild(row);
        }
    }

    async upload() {
        return this.run(async () => {
            if (!AkariOnline.user()) await AkariOnline.guest();
            const title = document.getElementById("inpName").value.trim() || "Untitled puzzle";
            const yes = await dlgConfirm("Public upload", `Publish “${title}” as a PUBLIC copy in ${this.kind === "triangle" ? "Akari_Triangle Plaza" : "Akari Plaza"}?\n\nYour local puzzle and bank stay private; anyone with the plaza link can open this copy.`);
            if (!yes) return;
            const data = JSON.parse(this.app._save_text());
            const full = _urls().puzzleUrl(this.app.puzzle);
            const puzzleUrl = full.slice(full.indexOf("#"));
            const webBase = location.origin + location.pathname;
            const body = { kind: this.kind, title, data, puzzle_url: puzzleUrl, web_base: webBase };
            const result = await AkariOnline.request("/api/plaza", { method: "POST", body: JSON.stringify(body) }, true);
            this.say(`Published publicly: ${result.short_url}`);
            await copyText(result.short_url);
            this.renderAccount(); await this.refresh();
        });
    }

    async open(pid) {
        return this.run(async () => {
            const data = await AkariOnline.request(`/api/plaza/${pid}`);
            const item = data.puzzle;
            const puzzle = Puzzle.from_dict(item.data);
            this.app._adopt_puzzle(puzzle, item.data.ui && item.data.ui.paradigm || null,
                item.title, `Akari Plaza: ${item.title}`, { kind: "plaza", id: pid });
            this.overlay.remove();
        });
    }

    async remove(pid) {
        return this.run(async () => {
            if (!await dlgConfirm("Delete public copy", "Delete this public copy? Your local puzzle is not affected.")) return;
            await AkariOnline.request(`/api/plaza/${pid}`, { method: "DELETE" }, true);
            this.say("Public copy deleted; the local puzzle was not changed."); await this.refresh();
        });
    }
}

window.AkariOnline = AkariOnline;
window.PlazaDialog = PlazaDialog;
