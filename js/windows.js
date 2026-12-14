/* windows.js —— Akari_Triangle Designer · Independent Windows Layer
 * (Web port of aktri_windows.py / aktri_profile.py, v1.1.0)
 * Modal dialog system (alert / confirm / yes-no-cancel / prompt / link),
 * clipboard helper, avatar badge, background task runner,
 * Backup configuration window, Test Mode overlay, 「Dig for Hard!」 dialog,
 * Akari Bank managing window, Akari Graph Bank, Settings dialog and the
 * account windows (Sign in / Profile).
 *
 * Triangular board: every window below draws the same triangular cells and
 * the same TRIANGULAR lamps as the design canvas (quest item 1.(2)).
 */
"use strict";

// ============================================================
// Small bridges to the link layer (js/urls.js)
// ============================================================

function urlsModule() {
    /* The triangle link layer, or null when this copy does not ship it. */
    try { return window.AkariUrls || null; } catch (e) { return null; }
}

// ============================================================
// Modal Dialog System (replacing tkinter messagebox / simpledialog)
// ============================================================

function dlgFinalize(box) {
    /* Re-shape a dialog into the v1.1.1 layout:
     *     <div class="dlg-box">
     *         <div class="dlg-title">…</div>
     *         <div class="dlg-body">… (scrolls) …</div>
     *         <div class="dlg-foot">… (never scrolls) …</div>
     *     </div>
     * Everything that is neither the title nor the button bar(s) is moved into
     * .dlg-body, so long text and the two banks scroll while Close / Apply /
     * Cancel stay reachable at the bottom — on a phone too. Idempotent. */
    if (!box) return null;
    const detach = (node) => {
        try {
            const p = node.parentNode || node.parent;
            if (p && p.removeChild) p.removeChild(node);
        } catch (e) { /* ignore */ }
    };
    let body = null, foot = null;
    for (const ch of [...box.children]) {
        if (!ch.classList) continue;
        if (!body && ch.classList.contains("dlg-body")) body = ch;
        if (!foot && ch.classList.contains("dlg-foot")) foot = ch;
    }
    if (!body) {
        body = document.createElement("div");
        body.className = "dlg-body";
    }
    if (!foot) {
        foot = document.createElement("div");
        foot.className = "dlg-foot";
    }
    const movable = [];
    for (const ch of [...box.children]) {
        if (ch === body || ch === foot) continue;
        if (ch.classList && ch.classList.contains("dlg-title")) continue;
        if (ch.classList && ch.classList.contains("dlg-btns")) {
            if (ch.parentNode !== foot) { detach(ch); foot.appendChild(ch); }
            continue;
        }
        movable.push(ch);
    }
    for (const ch of movable) { detach(ch); body.appendChild(ch); }
    detach(body);
    detach(foot);
    box.appendChild(body);
    box.appendChild(foot);
    return body;
}

function _dlg_base(title, msg, buttons, { input = null, inputValue = "", wide = false } = {}) {
    return new Promise((resolve) => {
        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        const box = document.createElement("div");
        box.className = "dlg-box" + (wide ? " dlg-wide" : "");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-label", title);
        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = title;
        box.appendChild(h);
        if (msg) {
            const m = document.createElement("div");
            m.className = "dlg-msg";
            m.textContent = msg;
            box.appendChild(m);
        }
        let inp = null;
        if (input) {
            inp = document.createElement("input");
            inp.type = "text";
            inp.className = "dlg-input";
            inp.value = inputValue;
            box.appendChild(inp);
        }
        const bar = document.createElement("div");
        bar.className = "dlg-btns";
        const close = (val) => {
            document.removeEventListener("keydown", onKey, true);
            ov.remove();
            resolve(val);
        };
        const onKey = (e) => {
            if (e.key === "Escape") { e.stopPropagation(); close(null); }
            if (e.key === "Enter" && input) { e.stopPropagation(); close(inp.value); }
        };
        document.addEventListener("keydown", onKey, true);
        let firstBtn = null;
        for (const [label, val, kind] of buttons) {
            const b = document.createElement("button");
            b.className = "dlg-btn" + (kind ? " " + kind : "");
            b.textContent = label;
            b.addEventListener("click", () => close(input ? (val === null ? null : inp.value) : val));
            bar.appendChild(b);
            if (!firstBtn) firstBtn = b;
        }
        box.appendChild(bar);
        dlgFinalize(box);
        ov.appendChild(box);
        ov.addEventListener("mousedown", (e) => { if (e.target === ov && !input) close(null); });
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        (inp || firstBtn).focus();
        if (inp) inp.select();
    });
}

const dlgAlert = (title, msg) => _dlg_base(title, msg, [["OK", true, "primary"]]);
const dlgConfirm = (title, msg) =>
    _dlg_base(title, msg, [["Yes", true, "primary"], ["No", false]])
        .then(v => v === true);
const dlgYesNoCancel = (title, msg) =>
    _dlg_base(title, msg, [["Yes", true, "primary"], ["No", false], ["Cancel", null]])
        .then(v => v);   // true / false / null
const dlgPrompt = (title, msg, initial = "") =>
    _dlg_base(title, msg, [["OK", true, "primary"], ["Cancel", null]],
              { input: true, inputValue: initial });

function dlgTextPrompt(title, msg, initial = "") {
    /* A small multi-line prompt (tkinter has none for long text; the browser
     * needs one for the profile code). */
    return new Promise((resolve) => {
        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        const box = document.createElement("div");
        box.className = "dlg-box";
        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = title;
        box.appendChild(h);
        const m = document.createElement("div");
        m.className = "dlg-msg";
        m.textContent = msg;
        box.appendChild(m);
        const ta = document.createElement("textarea");
        ta.className = "dlg-textarea";
        ta.value = initial;
        box.appendChild(ta);
        const bar = document.createElement("div");
        bar.className = "dlg-btns";
        const close = (v) => {
            document.removeEventListener("keydown", onKey, true);
            ov.remove();
            resolve(v);
        };
        const onKey = (e) => {
            if (e.key === "Escape") { e.stopPropagation(); close(null); }
        };
        document.addEventListener("keydown", onKey, true);
        const ok = document.createElement("button");
        ok.className = "dlg-btn primary";
        ok.textContent = "OK";
        ok.addEventListener("click", () => close(ta.value.trim()));
        const cancel = document.createElement("button");
        cancel.className = "dlg-btn";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", () => close(null));
        bar.appendChild(cancel);
        bar.appendChild(ok);
        box.appendChild(bar);
        dlgFinalize(box);
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        ta.focus();
    });
}

function dlgLinkPrompt() {
    /* The one-field prompt for a puzzle link or a bare 「tri/columns/rows/body」. */
    return new Promise((resolve) => {
        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        const box = document.createElement("div");
        box.className = "dlg-box";
        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "Open a Link";
        box.appendChild(h);
        const m = document.createElement("div");
        m.className = "dlg-msg";
        m.textContent =
            "Paste the shareable link of an Akari_Triangle puzzle:\n" +
            "a full URL on the web version, its 「#tri/…」 fragment, the\n" +
            "「tri/…」 part, or only 「columns/rows/body」.\n" +
            "For example:\n" +
            "    https://<the web version's address>/#tri/11/7/…";
        box.appendChild(m);
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "dlg-input";
        inp.placeholder = "https://…/#tri/11/7/…";
        box.appendChild(inp);
        const bar = document.createElement("div");
        bar.className = "dlg-btns";
        const close = (v) => {
            document.removeEventListener("keydown", onKey, true);
            ov.remove();
            resolve(v);
        };
        const onKey = (e) => {
            if (e.key === "Escape") { e.stopPropagation(); close(""); }
            if (e.key === "Enter" && e.target === inp) { e.stopPropagation(); close(inp.value.trim()); }
        };
        document.addEventListener("keydown", onKey, true);
        const paste = document.createElement("button");
        paste.className = "dlg-btn";
        paste.textContent = "Paste";
        paste.addEventListener("click", async () => {
            try {
                if (navigator.clipboard && navigator.clipboard.readText)
                    inp.value = (await navigator.clipboard.readText()).trim();
            } catch (e) { /* permission denied: leave the field alone */ }
            inp.focus();
        });
        const cancel = document.createElement("button");
        cancel.className = "dlg-btn";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", () => close(""));
        const open = document.createElement("button");
        open.className = "dlg-btn primary";
        open.textContent = "Open";
        open.addEventListener("click", () => close(inp.value.trim()));
        bar.appendChild(paste);
        bar.appendChild(cancel);
        bar.appendChild(open);
        box.appendChild(bar);
        dlgFinalize(box);
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        inp.focus();
    });
}

// Stacking order for overlays: each new layer goes above the existing ones
function overlayZ() {
    return 100 + document.querySelectorAll(".dlg-overlay,.solve-overlay").length * 10;
}

function bringOverlayToFront(overlay) {
    if (!overlay) return;
    overlay.style.zIndex = overlayZ();
    overlay.style.display = "";
}

// Small notification bell (replacement for tkinter bell())
let _audioCtx = null;
function bell() {
    try {
        _audioCtx = _audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const o = _audioCtx.createOscillator(), g = _audioCtx.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.08, _audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, _audioCtx.currentTime + 0.12);
        o.connect(g).connect(_audioCtx.destination);
        o.start();
        o.stop(_audioCtx.currentTime + 0.12);
    } catch (e) { /* silent */ }
}

// ============================================================
// Clipboard helper (navigator.clipboard with an execCommand fallback)
// ============================================================

async function copyText(text) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) { /* fall through to the old way */ }
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        ta.style.top = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
    } catch (e) {
        return false;
    }
}

// ============================================================
// Avatar with the channel badge (port of akari_profile.AvatarBadge)
// ============================================================

function _channel_info(ch) {
    const A = window.AkariAccounts;
    const table = (A && A.CHANNELS) || {};
    return table[ch] || { label: "Guest", short: "Guest", badge: "👤", colour: "#78909C" };
}

function drawAvatarBadge(canvas, account, size = 28) {
    /* A round avatar drawn from the account's colour and initial, with the
     * badge of the channel at the upper-right corner. Nothing but the canvas
     * is used, so no image library has to be shipped. */
    if (!canvas) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const s = size;
    canvas.width = Math.round(s * dpr);
    canvas.height = Math.round(s * dpr);
    canvas.style.width = s + "px";
    canvas.style.height = s + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s, s);
    const A = window.AkariAccounts;
    const ch = (A && typeof A.channelOf === "function") ? A.channelOf(account)
               : ((account && account.channel) || "guest");
    const info = _channel_info(ch);
    const avatar = (account && account.avatar) || {};
    const colour = avatar.colour
        || (account === null ? ((A && A.GUEST_AVATAR_COLOUR) || "#78909C") : info.colour)
        || "#78909C";
    const initial = avatar.initial || (account && account.name ? account.name.slice(0, 1).toUpperCase() : "👤");
    const pad = Math.max(1, Math.floor(s / 16));
    const badgeR = Math.max(5, Math.floor(s / 4));
    const r = s / 2 - pad - Math.max(1, Math.floor(badgeR / 2));
    const cx = s / 2, cy = s / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    const paintInitial = () => {
        ctx.fillStyle = "#FFFFFF";
        ctx.font = `bold ${Math.max(8, Math.floor(r * 0.9))}px Arial, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(initial).slice(0, 2), cx, cy);
    };
    const image = avatar.image || avatar.remote || "";
    if (image && /^(data:|blob:|https?:)/i.test(image)) {
        const img = new Image();
        img.onload = () => {
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.clip();
            try { ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); } catch (e) { /* ignore */ }
            ctx.restore();
            drawBadge();
        };
        img.onerror = () => { paintInitial(); drawBadge(); };
        img.src = image;
    } else {
        paintInitial();
        drawBadge();
    }
    function drawBadge() {
        /* The badge of the channel (Google / Discord / X / QQ / WeChat / …) */
        const bx = s - badgeR - pad, by = badgeR + pad;
        ctx.beginPath();
        ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = info.colour || "#78909C";
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#F0F0F0";
        ctx.stroke();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = `bold ${Math.max(6, Math.floor(badgeR * 0.95))}px Arial, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(info.badge || "?", bx, by + 0.5);
    }
}

// ============================================================
// Background Computation Runner (Web Worker with main-thread fallback)
// ============================================================
// The message carries BOTH the new {op, payload} protocol and the old
// ({type, …}) one, so a worker that implements either shape answers. Replies
// of both shapes are accepted.

let _taskId = 0;

function _workerSafePayload(payload) {
    const flat = Object.assign({}, payload);
    if (flat.puzzle && typeof flat.puzzle.to_dict === "function")
        flat.puzzle = flat.puzzle.to_dict();
    return flat;
}

function runTask(op, payload, onProgress = null, holder = null) {
    /* Run a computation in a Web Worker; resolve with its message.
     * If workers are unavailable (e.g. file://), fall back to a synchronous
     * run on the main thread. */
    const flat = _workerSafePayload(payload);
    if (!window.Worker) return Promise.resolve().then(() => _runSync(op, flat));
    const oldType = op === "determine" ? "count" : op;
    const msg = Object.assign({}, flat, {
        id: 0, op, type: oldType, payload: flat,
    });
    if (flat.budget_ms != null) {
        msg.budget = flat.budget_ms;
        msg.budgetMs = flat.budget_ms;
    }
    return new Promise((resolve, reject) => {
        let worker;
        try { worker = new Worker("js/worker.js"); }
        catch (e) {
            try { resolve(_runSync(op, flat)); } catch (e2) { reject(e2); }
            return;
        }
        const id = ++_taskId;
        msg.id = id;
        if (holder) { holder.worker = worker; holder.id = id; }
        let settled = false;
        const finish = (fn) => {
            if (settled) return;
            settled = true;
            try { worker.terminate(); } catch (e) { /* ignore */ }
            if (holder && holder.worker === worker) holder.worker = null;
            fn();
        };
        worker.onmessage = (e) => {
            const m = e.data || {};
            if (m.id !== undefined && m.id !== null && m.id !== id) return;
            if (m.kind === "progress") { if (onProgress) onProgress(m.text || ""); return; }
            if (typeof m.progress === "string" && m.ok === undefined) {
                if (onProgress) onProgress(m.progress);
                return;
            }
            if (m.kind === "done") { finish(() => resolve(m)); return; }
            if (m.kind === "error") {
                finish(() => reject(new Error(m.error || "Unknown computation error")));
                return;
            }
            if (m.ok === true) { finish(() => resolve(m)); return; }
            if (m.ok === false) {
                finish(() => reject(new Error(m.error || "Unknown computation error")));
                return;
            }
        };
        worker.onerror = () => {
            // Fallback: try synchronously (e.g. the worker is blocked)
            finish(() => {
                try { resolve(_runSync(op, flat)); }
                catch (e2) { reject(e2); }
            });
        };
        try { worker.postMessage(msg); }
        catch (e) {
            finish(() => {
                try { resolve(_runSync(op, flat)); }
                catch (e2) { reject(e2); }
            });
        }
    });
}

function _syncDifficulty(p, budgetMs) {
    const C = window.AkariCore || {};
    const LS = C.LogicSolver || (typeof LogicSolver !== "undefined" ? LogicSolver : null);
    if (!LS) throw new Error("The logic layer is not loaded.");
    // New core: static LogicSolver.difficulty(puzzle, budgetMs).
    if (typeof LS.difficulty === "function") return LS.difficulty(p, budgetMs);
    // Old core: new LogicSolver(puzzle).difficulty() with no budget.
    if (typeof LS === "function") {
        const inst = new LS(p);
        if (typeof inst.difficulty === "function") return inst.difficulty(budgetMs);
    }
    throw new Error("Difficulty evaluation is not available.");
}

function _syncCount(p, useClues, limit, budgetMs) {
    const C = window.AkariCore || {};
    if (C.Solver && typeof C.Solver.countSolutions === "function")
        return C.Solver.countSolutions(p, limit, budgetMs, useClues);
    if (typeof countSolutions === "function")
        return countSolutions(p, limit, budgetMs, useClues);
    const [sols, aborted] = new Solver(p, useClues).count_solutions(limit);
    return { solutions: sols, aborted };
}

function _syncDig(p, opts) {
    const C = window.AkariCore || {};
    let fn = C.digForHardest || C.dig_for_hardest || null;
    if (!fn) {
        if (typeof digForHardest === "function") fn = digForHardest;
        else if (typeof dig_for_hardest === "function") fn = dig_for_hardest;
    }
    if (!fn) throw new Error("The digging algorithm is not available.");
    const o = Object.assign({}, opts);
    delete o.puzzle; delete o.id; delete o.op; delete o.type; delete o.payload;
    return fn(p, o);
}

function _runSync(op, body) {
    const p = (body.puzzle && typeof body.puzzle.to_dict === "function")
        ? body.puzzle : Puzzle.from_dict(body.puzzle);
    if (op === "determine") {
        const useClues = body.use_clues !== false;
        const limit = body.limit || 2;
        const budget = body.budget_ms || 8000;
        return { op, result: _syncCount(p, useClues, limit, budget) };
    }
    if (op === "difficulty") {
        return { op, result: _syncDifficulty(p, body.budget_ms || 6000) };
    }
    if (op === "dig") {
        return { op, result: _syncDig(p, body) };
    }
    throw new Error("Unknown task: " + op);
}

async function runDetermine(puzzle, useClues = true, limit = 2, budgetMs = 8000) {
    const r = await runTask("determine", { puzzle, use_clues: useClues, limit, budget_ms: budgetMs });
    const raw = (r && r.result !== undefined) ? r.result : r;
    const b = raw || {};
    return {
        solutions: b.solutions || b.sols || [],
        aborted: !!b.aborted,
        wallSolutions: b.wallSolutions,
        wallAborted: !!b.wallAborted,
        elapsed: b.elapsed,
    };
}

async function runDifficulty(puzzle, budgetMs = 6000) {
    const r = await runTask("difficulty", { puzzle, budget_ms: budgetMs });
    return (r && r.result !== undefined) ? r.result : r;
}

async function runDig(puzzle, opts, onProgress = null, holder = null) {
    const payload = Object.assign({}, opts, { puzzle });
    const r = await runTask("dig", payload, onProgress, holder);
    return (r && r.result !== undefined) ? r.result : r;
}

// ============================================================
// Backup Configuration / Another Feasible Solution Showing Window
// ============================================================

function _sol_tri_verts(r, c, hs, hh) {
    /* The three vertices of cell (r, c) in the solution window's pixels. */
    if (triIsUp(r, c))
        return [[c * hs + 1, (r + 1) * hh + 1], [(c + 2) * hs + 1, (r + 1) * hh + 1],
                [(c + 1) * hs + 1, r * hh + 1]];
    return [[c * hs + 1, r * hh + 1], [(c + 2) * hs + 1, r * hh + 1],
            [(c + 1) * hs + 1, (r + 1) * hh + 1]];
}

function _sol_centroid(r, c, hs, hh) {
    return [(c + 1) * hs + 1,
            r * hh + hh * (triIsUp(r, c) ? 2 / 3 : 1 / 3) + 1];
}

function _sol_bulb_verts(r, c, hs, hh, cs) {
    /* The lamp as a TRIANGLE pointing the same way as its cell, shrunk toward
     * the centroid (v1.1.0, quest item 1.(2); the same shape and the same
     * shrink factor as aktri_windows.SolutionWindow). */
    const pts = _sol_tri_verts(r, c, hs, hh);
    const [cx, cy] = _sol_centroid(r, c, hs, hh);
    const keep = Math.min(0.56, Math.max(0.22, 1.0 - 5.0 / Math.max(cs, 1)));
    return pts.map(([x, y]) => [x + (cx - x) * (1 - keep), y + (cy - y) * (1 - keep)]);
}

function showSolutionWindow(puzzle, lights, title) {
    /* Non-modal panel: show a light configuration and its lighted ranges. */
    document.querySelectorAll(".sol-overlay").forEach(x => x.remove());
    const ov = document.createElement("div");
    ov.className = "dlg-overlay sol-overlay";
    const box = document.createElement("div");
    box.className = "dlg-box dlg-wide";
    const h = document.createElement("div");
    h.className = "dlg-title";
    h.textContent = title;
    box.appendChild(h);
    const wrap = document.createElement("div");
    wrap.className = "sol-canvas-wrap";
    box.appendChild(wrap);
    const btnBar = document.createElement("div");
    btnBar.className = "dlg-btns";
    const btnClose = document.createElement("button");
    btnClose.className = "dlg-btn";
    btnClose.textContent = "Close";
    btnClose.addEventListener("click", () => ov.remove());
    btnBar.appendChild(btnClose);
    box.appendChild(btnBar);
    dlgFinalize(box);
    ov.appendChild(box);
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
    ov.style.zIndex = overlayZ();

    // ---- Draw (port of SolutionWindow._draw, triangular geometry) ----
    const cs = Math.max(16, Math.min(36, Math.floor(640 / Math.max(puzzle.rows, puzzle.cols, 1))));
    const hs = cs / 2, hh = cs * Math.sqrt(3) / 2;
    const w = Math.ceil((puzzle.cols + 1) * hs) + 2;
    const hgt = Math.ceil(puzzle.rows * hh) + 2;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = hgt;
    wrap.appendChild(cv);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = C("bg");
    ctx.fillRect(0, 0, w, hgt);
    const saved = puzzle.lights;                 // borrow the puzzle to compute lighted ranges
    puzzle.lights = new Set(lights);
    const lit = puzzle.lit_info();
    puzzle.lights = saved;
    const poly = (pts) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.closePath();
    };
    for (let r = 0; r < puzzle.rows; r++) {
        for (let c = 0; c < puzzle.cols; c++) {
            const t = puzzle.grid[r][c];
            let color;
            if (t === OUTSIDE) color = C("outside");
            else if (t === WALL) color = C("wall");
            else {
                const n = lit.get(RC(r, c)) || 0;
                color = n >= 3 ? C("lit3") : n === 2 ? C("lit2")
                      : (n === 1 ? C("lit1") : C("unlit"));
            }
            poly(_sol_tri_verts(r, c, hs, hh));
            ctx.fillStyle = color;
            ctx.fill();
            ctx.strokeStyle = C("grid");
            ctx.lineWidth = 1;
            ctx.stroke();
            if (t === WALL && puzzle.clues.has(RC(r, c))) {
                const active = puzzle.clue_active.get(RC(r, c)) !== false;
                if (!active && S.hide_inactive_clues) continue;
                ctx.fillStyle = active ? C("clue") : C("clueoff");
                ctx.font = `bold ${Math.max(9, Math.floor(hh * 0.42))}px Arial, sans-serif`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                const [cx, cy] = _sol_centroid(r, c, hs, hh);
                ctx.fillText(String(puzzle.clues.get(RC(r, c))), cx, cy);
            }
        }
    }
    for (const key of lights) {
        const [r, c] = Array.isArray(key) ? key : unRC(key);
        poly(_sol_bulb_verts(r, c, hs, hh, cs));
        ctx.fillStyle = C("bulb");
        ctx.fill();
        ctx.lineWidth = Math.max(1, Math.floor(cs / 14));
        ctx.strokeStyle = C("bulb_edge");
        ctx.stroke();
    }
    btnClose.focus();
}

// ============================================================
// Test Mode (Full-page overlay; closing it ≡ Exiting Test Mode)
// ============================================================

class SolveWindow {
    /* Test Mode: get a copy with only walls and valid clues, without lights;
     * the user solves it in place; left-click to put/remove lights,
     * right-click (Long-press on touch) to mark 「×」.
     * Holding the right button and dragging paints a whole sweep of 「×」
     * marks (v1.1.0, quest item 8); the left button still toggles lights.
     *
     * independent=true is used by 「Test the Puzzle」 of Akari Bank: the
     * editing of the main window is not locked, and closing the window only
     * closes itself; keep_lights=true keeps the lights that the puzzle
     * already has. */
    constructor(app, puzzle, { independent = false, keep_lights = false, name = "" } = {}) {
        this.app = app;
        this.independent = independent;
        this.marks = new Set();
        this._exceeded = new Set();        // clues currently in the 「exceeded」 state
        this._alarms = new Set();          // unfulfilled clues needing continuous flashing
        this._mark_op = null;              // the current 「×」 sweep: add (true) or remove (false)
        this._last_mark_cell = null;
        // Copy the puzzle: walls / holes / clues are taken as they are;
        // lights are cleared by default
        this.puzzle = new Puzzle(puzzle.rows, puzzle.cols);
        this.puzzle.grid = puzzle.grid.map(row => row.slice());
        this.puzzle.clues = new Map(puzzle.clues);
        this.puzzle.clue_active = new Map(puzzle.clue_active);
        if (keep_lights) this.puzzle.lights = new Set(puzzle.lights);

        // ---------- Build the overlay ----------
        const ov = document.createElement("div");
        ov.className = "solve-overlay";
        this.overlay = ov;
        const tbar = document.createElement("div");
        tbar.className = "solve-tbar";
        ov.appendChild(tbar);
        const mk = (text, fn) => {
            const b = document.createElement("button");
            b.className = "tb-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            tbar.appendChild(b);
            return b;
        };
        mk("← Exit Test Mode", () => this._close());
        mk("Check Progress", () => this.check_progress());
        mk("Clear & Restart", () => this.reset());
        mk("Show Answer", () => this.show_answer());
        const sep = document.createElement("span");
        sep.className = "tb-sep";
        tbar.appendChild(sep);
        // Quick display switches (linked with the options of the same names in 「⚙ Settings」)
        const mkChk = (label, key) => {
            const lb = document.createElement("label");
            lb.className = "tb-chk";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = S[key];
            cb.addEventListener("change", () => this._quick_opt(key, cb.checked));
            lb.appendChild(cb);
            lb.appendChild(document.createTextNode(label));
            tbar.appendChild(lb);
            return cb;
        };
        this._vHideMarks = mkChk("Hide “×” on lighted cells", "hide_lit_marks");
        this._vCountdown = mkChk("Clue Countdown", "clue_countdown");
        const hint = document.createElement("span");
        hint.className = "tb-hint";
        hint.textContent = "Left-click: Put / Remove a light　" +
                           "Right-click (Long-press on touch): Mark 「×」 and drag for a sweep";
        tbar.appendChild(hint);

        const body = document.createElement("div");
        body.className = "solve-body";
        ov.appendChild(body);

        const bottom = document.createElement("div");
        bottom.className = "status-bar";
        ov.appendChild(bottom);
        this.statusEl = document.createElement("div");
        this.statusEl.className = "status-text";
        this.statusEl.textContent = "Test Mode: Left-click to put lights; right-click to mark 「×」.";
        bottom.appendChild(this.statusEl);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        this.board = new BoardView(body, this);
        this.board.mark_on_long_press = true;    // a long press with a finger starts the 「×」 sweep
        this.board.build(this.puzzle);
        this.board.set_zoom(app.board.zoom);
        const zb = makeZoomBar(() => this.board.zoom, (v) => this.board.set_zoom(v));
        bottom.appendChild(zb);
        this.board.onzoom = () => zb.refresh();
        this.board.redraw({ solve_feedback: true, marks: this.marks });

        // Protection of the puzzle data is implemented by the 「Puzzle
        // Modifying Lock」 of the main window; independent windows opened by
        // 「Test the Puzzle」 of Akari Bank do not trigger the editing lock.
        if (!independent) app._set_edit_lock(true);
        if (keep_lights) this._after_change();
        this.status(name ? `Test the Puzzle —— ${name}` : null);
    }

    status(t) { if (t !== null && t !== undefined) this.statusEl.textContent = t; }

    _quick_opt(key, value) {
        /* Display switches on the toolbar: write into the global settings and
         * redraw immediately (linked with the Settings dialog). */
        S[key] = value;
        save_settings();
        if (key === "hide_lit_marks")
            this.board.redraw({ solve_feedback: true, marks: this.marks, alarms: this._alarms });
        else if (key === "clue_countdown")
            this._after_change();
        // If the Settings dialog is open, synchronize the check state in it
        if (this.app.settingsDlg && key in this.app.settingsDlg.optVars)
            this.app.settingsDlg.optVars[key].checked = value;
    }

    _close() {
        this.overlay.remove();
        if (this.independent) {
            const i = this.app.solveWins.indexOf(this);
            if (i >= 0) this.app.solveWins.splice(i, 1);
        } else {
            this.app.exit_solve();
        }
    }

    // ---------- BoardView Events ----------
    canvas_press(cell) {
        if (cell === null) return;
        const p = this.puzzle;
        const [r, c] = cell;
        if (p.grid[r][c] !== WHITE) return;
        const key = RC(r, c);
        if (p.lights.has(key)) {
            p.lights.delete(key);
            this._after_change();
        } else {
            if ((p.lit_info().get(key) || 0) > 0) {
                // The conflict cell flashes red along with the line segment lighting it
                this.status("This cell is already illuminated by another light!");
                this.board.flash_conflict(cell);
                bell();
                return;
            }
            p.lights.add(key);
            this.marks.delete(key);
            this._after_change();
        }
    }
    canvas_drag() { /* no light dragging in Test Mode */ }
    canvas_release() { /* no light dragging in Test Mode */ }

    // ---------- The 「×」 sweep (right button held and dragged) ----------
    _markable(cell) {
        if (!cell) return null;
        const [r, c] = cell;
        const p = this.puzzle;
        if (!(r >= 0 && r < p.rows && c >= 0 && c < p.cols)) return null;
        return (p.grid[r][c] === WHITE && !p.lights.has(RC(r, c))) ? cell : null;
    }

    _apply_mark(cell) {
        if (this._markable(cell) === null) return;
        const key = RC(...cell);
        if (this._mark_op) this.marks.add(key);
        else this.marks.delete(key);
        this.board.redraw({ solve_feedback: true, marks: this.marks, alarms: this._alarms });
    }

    canvas_right(cell) {
        /* Right-click marks 「×」; holding the button and dragging paints a
         * whole sweep of them. */
        if (cell === null) return;
        if (this._markable(cell) === null) {
            this._mark_op = null;
            this._last_mark_cell = null;
            return;
        }
        this._mark_op = !this.marks.has(RC(...cell));
        this._apply_mark(cell);
        this._last_mark_cell = cell;
    }

    canvas_right_drag(cell) {
        if (cell === null || this._last_mark_cell === null) return;
        if (cell[0] === this._last_mark_cell[0] && cell[1] === this._last_mark_cell[1]) return;
        for (const cc of BoardView.line_cells(this._last_mark_cell, cell)) this._apply_mark(cc);
        this._last_mark_cell = cell;
    }

    canvas_right_release() {
        this._mark_op = null;
        this._last_mark_cell = null;
    }

    // ---------- Unified processing after each change ----------
    _after_change() {
        const p = this.puzzle;
        const lit = p.lit_info();
        let allLit = true;
        for (const cell of p.white_cells())
            if (!(lit.get(RC(...cell)) > 0)) { allLit = false; break; }
        const [lacking, exceeded] = this._clue_state();
        this._alarms = allLit ? new Set([...lacking, ...exceeded]) : new Set();
        this.board.redraw({ solve_feedback: true, marks: this.marks, alarms: this._alarms });
        // Newly 「exceeded」 clues → shake for warning
        for (const rc of exceeded)
            if (!this._exceeded.has(rc)) this.board.shake_cell(rc);
        this._exceeded = exceeded;
        this._check_end();
    }

    _clue_state() {
        /* Return [unfulfilled set, exceeded set]; only valid clues are counted. */
        const p = this.puzzle;
        const lacking = new Set(), exceeded = new Set();
        for (const [key, k] of p.clues) {
            if (p.clue_active.get(key) === false) continue;
            const [r, c] = unRC(key);
            const actual = this.board._adjacent_lights(r, c);
            if (actual < k) lacking.add(key);
            else if (actual > k) exceeded.add(key);
        }
        return [lacking, exceeded];
    }

    _check_end() {
        const p = this.puzzle;
        const lit = p.lit_info();
        for (const cell of p.white_cells())
            if (!(lit.get(RC(...cell)) > 0)) return;
        const [lacking, exceeded] = this._clue_state();
        const bad = new Set([...lacking, ...exceeded]);
        if (!bad.size) {
            // The board matches the answer → the whole board changes color for celebration
            this.status("🎉 Completed! All cells are lighted, and all clues are satisfied!");
            this.board.flash_bg();
            bell();
            dlgAlert("Completed", "🎉 Congratulations! The board completely matches the correct answer!");
        } else {
            // All lighted but some clues unfulfilled → the border flashes red + related clues shake
            this.status(`All cells are lighted, but ${bad.size} clues are still unfulfilled!`);
            this.board.flash_border();
            for (const rc of bad) this.board.shake_cell(rc);
        }
    }

    // ---------- Function Buttons ----------
    async check_progress() {
        const p = this.puzzle;
        const lit = p.lit_info();
        const unlit = [...p.white_cells()].filter(cell => !(lit.get(RC(...cell)) > 0));
        const [lacking, exceeded] = this._clue_state();
        if (!unlit.length && !lacking.size && !exceeded.size) {
            this.status("Congratulations, completed!");
            await dlgAlert("Check Progress", "🎉 Congratulations! All cells are lighted, all clues are satisfied, and the puzzle is completed!");
            return;
        }
        const parts = [];
        if (unlit.length) parts.push(`${unlit.length} cells are still unlighted`);
        if (lacking.size) parts.push(`${lacking.size} clues do not have enough lights beside`);
        if (exceeded.size) parts.push(`${exceeded.size} clues are exceeded (Showed as negative values)`);
        this.status("Test Mode: " + parts.join("; "));
        await dlgAlert("Check Progress", "Not completed yet:\n· " + parts.join("\n· "));
    }

    reset() {
        this.puzzle.lights.clear();
        this.marks.clear();
        this._exceeded = new Set();
        this._alarms = new Set();
        this.board.redraw({ solve_feedback: true, marks: this.marks });
        this.status("Test Mode: Cleared. Restart!");
    }

    async show_answer() {
        if (!await dlgConfirm("Show Answer", "Are you sure to show the answer? The complete solution will be directly showed."))
            return;
        this.status("Solving...");
        let sols;
        try {
            const res = await runDetermine(this.puzzle, true, 1, 8000);
            sols = res.solutions;
        } catch (e) {
            sols = [];
        }
        if (!sols || !sols.length) {
            await dlgAlert("Show Answer", "The current puzzle (According to the valid clues) has NO SOLUTION, or the searching timed out.");
            return;
        }
        this.puzzle.lights = new Set(sols[0].map(([r, c]) => RC(r, c)));
        this.marks.clear();
        this._exceeded = new Set();
        this._alarms = new Set();
        this.board.redraw({ solve_feedback: true, marks: this.marks });
        this.status("Test Mode: The answer has been showed.");
    }
}

// ============================================================
// Word-style Zoom Control (slider + number input + % sign)
// ============================================================

function makeZoomBar(getZoom, setZoom) {
    // WPS-style zoom control: [− Zoom out] [slider] [+ Zoom in] [number] %
    const box = document.createElement("div");
    box.className = "zoom-bar";
    const out = document.createElement("button");
    out.type = "button";
    out.className = "zoom-end";
    out.textContent = "−";
    out.title = "Zoom out (Drag the slider to the left to shrink)";
    out.setAttribute("aria-label", "Zoom out");
    const scale = document.createElement("input");
    scale.type = "range";
    scale.min = BoardView.ZOOM_MIN;
    scale.max = BoardView.ZOOM_MAX;
    scale.value = getZoom();
    scale.className = "zoom-scale";
    scale.title = "Drag left to shrink, right to enlarge";
    const inn = document.createElement("button");
    inn.type = "button";
    inn.className = "zoom-end";
    inn.textContent = "+";
    inn.title = "Zoom in (Drag the slider to the right to enlarge)";
    inn.setAttribute("aria-label", "Zoom in");
    const num = document.createElement("input");
    num.type = "number";
    num.min = BoardView.ZOOM_MIN;
    num.max = BoardView.ZOOM_MAX;
    num.step = 25;
    num.value = getZoom();
    num.className = "zoom-num";
    const pct = document.createElement("span");
    pct.textContent = "%";
    scale.addEventListener("input", () => { setZoom(+scale.value); num.value = Math.round(getZoom()); });
    const step = (d) => {
        const v = Math.max(BoardView.ZOOM_MIN, Math.min(BoardView.ZOOM_MAX, getZoom() + d));
        setZoom(v); num.value = v; scale.value = v;
    };
    out.addEventListener("click", () => step(-25));
    inn.addEventListener("click", () => step(25));
    const commit = () => {
        let v = parseInt(num.value);
        if (isNaN(v)) { num.value = getZoom(); return; }
        v = Math.max(BoardView.ZOOM_MIN, Math.min(BoardView.ZOOM_MAX, v));
        setZoom(v);
        num.value = v;
        scale.value = v;
    };
    num.addEventListener("change", commit);
    box.refresh = () => { scale.value = getZoom(); num.value = getZoom(); };
    box.appendChild(out);
    box.appendChild(scale);
    box.appendChild(inn);
    box.appendChild(num);
    box.appendChild(pct);
    return box;
}

// ============================================================
// Dig for Hard! (Background worker + Progress feedback + Result applying)
// ============================================================

class DigDialog {
    /* 「④ Dig for Hard!」 dialog.
     * Starting from the current valid clues, search for the deletion with the
     * highest difficulty among those that 「keep the UNIQUE SOLUTION」.
     * The computation runs in a Web Worker on a SNAPSHOT of the board taken
     * when 「Start」 is pressed: the design board is NOT locked, so the
     * Reference Cell, the coordinates, panning and zooming keep working while
     * the digging runs in the background. */
    constructor(app) {
        this.app = app;
        this._holder = {};
        this._result = null;
        this._methods = [];
        this._runId = 0;
        this._cancelled = false;

        const ov = document.createElement("div");
        // Non-modal on purpose (v1.1.1): the backdrop does not swallow the
        // clicks, so the design board keeps its Reference Cell, coordinates,
        // panning and zoom while the digging runs on a snapshot.
        ov.className = "dlg-overlay dlg-floating";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-wide dlg-dig";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "④ Dig for Hard! —— Remove clues to raise the difficulty";
        box.appendChild(h);

        // ---------- Description ----------
        const f0 = document.createElement("fieldset");
        f0.className = "dlg-fieldset";
        f0.innerHTML = "<legend>Function Description</legend>";
        const d0 = document.createElement("div");
        d0.className = "dlg-msg";
        d0.textContent =
            "Under the premise of keeping the 「UNIQUE SOLUTION」, try to\n" +
            "remove several valid clues and find the deletion with the highest\n" +
            "difficulty coefficient. Removed clues become fainter (Not deleted).\n" +
            "After applying the result, you can use 「↩ Undo Digging」 or\n" +
            "「↩ Undo (Ctrl+Z)」 on the main interface to restore them.";
        f0.appendChild(d0);
        box.appendChild(f0);

        // ---------- Options ----------
        const f1 = document.createElement("fieldset");
        f1.className = "dlg-fieldset";
        f1.innerHTML = "<legend>Searching Mode</legend>";
        box.appendChild(f1);
        const mkRadio = (parent, labelText, value, checked) => {
            const lb = document.createElement("label");
            lb.className = "dlg-radio";
            const r = document.createElement("input");
            r.type = "radio";
            r.name = "dig-mode";
            r.value = value;
            r.checked = checked;
            lb.appendChild(r);
            lb.appendChild(document.createTextNode(labelText));
            parent.appendChild(lb);
            return r;
        };
        mkRadio(f1, "Greedy Digging (Recommended): Try removing every candidate each round and accept the one with the highest difficulty; complexity O(k²), also applicable when there are many clues", "greedy", true);
        const row = document.createElement("div");
        row.className = "dlg-radio dig-enum-row";
        const r2 = document.createElement("input");
        r2.type = "radio"; r2.name = "dig-mode"; r2.value = "exhaustive";
        row.appendChild(r2);
        row.appendChild(document.createTextNode("Complete Enumeration: Enumerate all the uniqueness-keeping deletions (With monotonicity pruning), guaranteeing the global optimum; only for no more than "));
        this.enumLimit = document.createElement("input");
        this.enumLimit.type = "number";
        this.enumLimit.min = 4; this.enumLimit.max = 48; this.enumLimit.value = 24;
        this.enumLimit.className = "dig-enum-limit";
        row.appendChild(this.enumLimit);
        row.appendChild(document.createTextNode(" valid clues  (O(2^k) — the enumeration grows fast, keep a time limit on)"));
        f1.appendChild(row);

        // ---- The generalized greedy algorithm (v1.1.0) ----
        const f1b = document.createElement("div");
        f1b.className = "dig-inline-row";
        f1b.appendChild(document.createTextNode("Greedy Mode keeps the best "));
        this.beam = document.createElement("input");
        this.beam.type = "number"; this.beam.min = 1; this.beam.max = 5; this.beam.value = 1;
        this.beam.className = "dig-enum-limit";
        f1b.appendChild(this.beam);
        f1b.appendChild(document.createTextNode(" candidate(s) at each round, and reports the best "));
        this.outputs = document.createElement("input");
        this.outputs.type = "number"; this.outputs.min = 1; this.outputs.max = 5; this.outputs.value = 1;
        this.outputs.className = "dig-enum-limit";
        f1b.appendChild(this.outputs);
        f1b.appendChild(document.createTextNode(" different method(s) at the end"));
        f1.appendChild(f1b);

        // ---- Time limit (v1.1.0) ----
        const f1c = document.createElement("div");
        f1c.className = "dig-inline-row";
        f1c.appendChild(document.createTextNode("Time limit for the whole digging:"));
        this.limitChoice = document.createElement("select");
        this.limitChoice.className = "dlg-select";
        this.TIME_LIMITS = [
            ["Default (60 s Greedy / 300 s Enumeration)", "default"],
            ["30 seconds", "30"], ["1 minute", "60"], ["2 minutes", "120"],
            ["3 minutes", "180"], ["5 minutes", "300"], ["10 minutes", "600"],
            ["15 minutes", "900"], ["20 minutes", "1200"],
            ["No limit (Please watch the progress!)", "none"],
        ];
        for (const [label, val] of this.TIME_LIMITS) {
            const o = document.createElement("option");
            o.value = val;
            o.textContent = label;
            this.limitChoice.appendChild(o);
        }
        f1c.appendChild(this.limitChoice);
        f1.appendChild(f1c);

        const lbLogic = document.createElement("label");
        lbLogic.className = "dlg-radio";
        this.logicOnly = document.createElement("input");
        this.logicOnly.type = "checkbox";
        lbLogic.appendChild(this.logicOnly);
        lbLogic.appendChild(document.createTextNode("Additional requirement: the dug puzzle must be 「solvable by pure logic, no assumption needed」 (Stricter acceptance standard, more conservative digging)"));
        box.appendChild(lbLogic);

        // ---------- Preserved clues (Never removed in this digging) ----------
        const fkp = document.createElement("fieldset");
        fkp.className = "dlg-fieldset";
        fkp.innerHTML = "<legend>Preserved Clues (Must be kept in this digging)</legend>";
        box.appendChild(fkp);
        const kpBar = document.createElement("div");
        kpBar.className = "keep-bar";
        const kpTip = document.createElement("span");
        kpTip.className = "keep-tip";
        kpTip.textContent = "The checked clues will NOT be removed this time, and are excluded from the enumeration count of the Complete Enumeration mode:";
        kpBar.appendChild(kpTip);
        const btnAll = document.createElement("button");
        btnAll.type = "button"; btnAll.className = "dlg-btn keep-mini-btn"; btnAll.textContent = "All";
        const btnNone = document.createElement("button");
        btnNone.type = "button"; btnNone.className = "dlg-btn keep-mini-btn"; btnNone.textContent = "None";
        kpBar.appendChild(btnNone);
        kpBar.appendChild(btnAll);
        fkp.appendChild(kpBar);
        this.keepCount = document.createElement("div");
        this.keepCount.className = "keep-count";
        fkp.appendChild(this.keepCount);
        this.keepList = document.createElement("div");
        this.keepList.className = "keep-list";
        fkp.appendChild(this.keepList);
        this._keepBoxes = [];                // [{cell, box}]
        const activeCells = [...this.app.puzzle.clues.keys()]
            .filter(cell => this.app.puzzle.clue_active.get(cell) !== false)
            .map(unRC).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        for (const [r, c] of activeCells) {
            const lb = document.createElement("label");
            lb.className = "keep-item";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.addEventListener("change", () => this._updateKeepCount());
            lb.appendChild(cb);
            lb.appendChild(document.createTextNode(`(${r + 1},${c + 1}) = ${this.app.puzzle.clues.get(RC(r, c))}`));
            this.keepList.appendChild(lb);
            this._keepBoxes.push({ cell: RC(r, c), box: cb });
        }
        if (!activeCells.length) {
            const em = document.createElement("div");
            em.className = "keep-tip";
            em.textContent = "(No valid clues on the board)";
            this.keepList.appendChild(em);
        }
        btnAll.addEventListener("click", () => { this._keepBoxes.forEach(k => k.box.checked = true); this._updateKeepCount(); });
        btnNone.addEventListener("click", () => { this._keepBoxes.forEach(k => k.box.checked = false); this._updateKeepCount(); });
        this._updateKeepCount();

        // ---------- Progress & Result ----------
        this.progress = document.createElement("progress");
        this.progress.className = "dig-progress";
        this.progress.style.display = "none";
        box.appendChild(this.progress);
        this.progText = document.createElement("div");
        this.progText.className = "dig-progtext";
        this.progText.textContent = "Ready.";
        box.appendChild(this.progText);
        this.report = document.createElement("textarea");
        this.report.className = "dig-report";
        this.report.readOnly = true;
        box.appendChild(this.report);

        // ---------- Buttons ----------
        // The buttons (and the method chooser) live in a footer that never
        // scrolls away, while the long description and the report scroll above.
        const foot = document.createElement("div");
        foot.className = "dlg-foot";
        box.appendChild(foot);
        const f3 = document.createElement("div");
        f3.className = "dlg-btns dig-btns";
        foot.appendChild(f3);
        const mkBtn = (text, fn, cls = "") => {
            const b = document.createElement("button");
            b.className = "dlg-btn " + cls;
            b.textContent = text;
            b.addEventListener("click", fn);
            f3.appendChild(b);
            return b;
        };
        this.btnStart = mkBtn("Start Digging", () => this._start(), "primary");
        this.btnCancel = mkBtn("Cancel", () => this._cancelDig());
        this.btnCancel.disabled = true;
        mkBtn("Close", () => this._onClose());
        this.btnApply = mkBtn("Apply the Result", () => this._apply(), "primary");
        this.btnApply.disabled = true;

        // The list of digging methods (v1.1.0): one or several results
        this.f4 = document.createElement("div");
        this.f4.className = "dig-methods";
        foot.appendChild(this.f4);
        dlgFinalize(box);

        // The board itself stays usable (v1.1.1): digOpen only tells the rest
        // of the interface that a digging dialog is on screen. It does NOT
        // lock the design board — the computation works on a snapshot.
        app.digOpen = true;
        app._refresh_lock_ui();
    }

    bringToFront() { bringOverlayToFront(this.overlay); }

    _set_report(t) { this.report.value = t; }

    _keptCells() {
        return this._keepBoxes.filter(k => k.box.checked).map(k => k.cell);
    }

    _updateKeepCount() {
        const total = this._keepBoxes.length;
        const kept = this._keptCells().length;
        this.keepCount.textContent =
            `${total} valid clues in total; ${kept} preserved → ${total - kept} actually involved in the digging/enumeration`;
    }

    _limit_seconds() {
        const v = this.limitChoice.value;
        if (v === "default") return null;
        if (v === "none") return -1;
        return parseInt(v);
    }

    async _start() {
        let limit = parseInt(this.enumLimit.value);
        if (isNaN(limit)) limit = 18;
        limit = Math.max(4, Math.min(36, limit));
        let beam = parseInt(this.beam.value);
        if (isNaN(beam)) beam = 1;
        beam = Math.max(1, Math.min(5, beam));
        let outputs = parseInt(this.outputs.value);
        if (isNaN(outputs)) outputs = 1;
        outputs = Math.max(1, Math.min(5, outputs));
        let seconds = this._limit_seconds();
        if (seconds === -1 && !await dlgConfirm(
                "No time limit",
                "The digging will run until it finishes by itself.\n" +
                "On a large board or in Complete Enumeration Mode it may run for a " +
                "very long time, and a very long search also keeps this window busy.\n\n" +
                "Watch the progress line, and use 「Cancel」 whenever you like.\n\nContinue?"))
            return;
        if (seconds === null)
            seconds = (document.querySelector('input[name="dig-mode"]:checked').value === "greedy") ? 60 : 300;

        // Take a SNAPSHOT of the board now: the design board stays editable
        // (Reference Cell, panning, zoom) while the digging runs, and the
        // result always refers to the board as it was at 「Start」.
        const p = Puzzle.from_dict(this.app.puzzle.to_dict());
        this.snapshot = p;
        const keep = this._keptCells();
        const k = [...p.clue_active.values()].filter(v => v).length;
        this._result = null;
        this._methods = [];
        this.btnApply.disabled = true;
        this.btnStart.disabled = true;
        this.btnCancel.disabled = false;
        this.progress.style.display = "";
        this.progress.removeAttribute("value");
        this.progText.textContent =
            `Started digging: ${k} valid clues` +
            (keep.length ? ` (${keep.length} preserved)` : "") +
            `, limit ${seconds} s, computing in the background...`;
        this._set_report("");
        this.f4.innerHTML = "";

        const mode = document.querySelector('input[name="dig-mode"]:checked').value;
        const payload = {
            mode, enum_limit: limit, logic_only: this.logicOnly.checked,
            beam, outputs, time_limit: seconds, keep,
        };
        const run = ++this._runId;
        this._cancelled = false;
        try {
            const res = await runDig(p, payload, (t) => { this.progText.textContent = t; }, this._holder);
            if (run !== this._runId || this._cancelled) return;
            this._finish(res);
        } catch (e) {
            if (run !== this._runId || this._cancelled) return;
            this._stop_ui("An exception occurred during computation: " + String((e && e.message) || e));
        }
    }

    _cancelDig() {
        this._cancelled = true;
        this._runId++;
        const w = this._holder.worker;
        if (w) {
            try { w.postMessage({ id: this._holder.id, op: "cancel" }); } catch (e) { /* ignore */ }
            try { w.terminate(); } catch (e) { /* ignore */ }
            this._holder.worker = null;
        }
        this._stop_ui("Cancelled.");
    }

    _stop_ui(text) {
        this.progress.style.display = "none";
        this.progText.textContent = text;
        this.btnStart.disabled = false;
        this.btnCancel.disabled = true;
        this._holder.worker = null;
    }

    _finish(res) {
        this._stop_ui("Computation completed.");
        if (!res || !res.ok) {
            this._set_report("Cannot complete the digging:\n" + ((res && res.msg) || "Unknown reason") +
                             `\n\n(Uniqueness verification executed ${(res && res.checks) || 0} times)`);
            return;
        }
        this._result = res;
        const lines = [
            "✔ Found the hardest deletion that keeps the UNIQUE SOLUTION:",
            "",
            `  Remove ${res.removed.length} clues:`,
            "  " + res.removed.map(([r, c]) => `(${r + 1},${c + 1})`).join(", "),
            "",
            `  Difficulty coefficient after deletion: ${res.score} (${res.level})`,
        ];
        if (res.guesses > 0)
            lines.push(`  Solving after deletion still needs assumption branches × ${res.guesses} layers`);
        else
            lines.push("  No assumption needed after deletion; solvable by pure logic ✔");
        if (res.pruned)
            lines.push("",
                       `  Complete enumeration statistics: ${res.checks} subsets verified, ${res.pruned} skipped by pruning; at most ${res.max_removed} clues removable while keeping the UNIQUE SOLUTION`);
        else
            lines.push("", `  Statistics: uniqueness verification × ${res.checks}, difficulty evaluation × ${res.evals}` +
                       (res.beam > 1 ? `, ${res.beam} parallel greedy path(s)` : ""));
        if (res.kept)
            lines.push(`  ${res.kept} clues designated as preserved were not involved in this digging.`);
        if (res.aborted_unknown)
            lines.push(`  CAUTION: ${res.aborted_unknown} verifications were aborted due to too large scale (Treated as unremovable).`);
        if (res.truncated)
            lines.push(`  CAUTION: ${res.truncated} The result is the optimum of the searched part (May not be the global optimum).`);
        if (res.elapsed)
            lines.push(`  (The digging took ${Number(res.elapsed).toFixed(1)} s.)`);
        const alts = res.alternatives || [];
        if (alts.length > 1) {
            lines.push("", `The ${alts.length} different digging methods found, best first:`);
            for (let i = 0; i < alts.length; i++) {
                const alt = alts[i];
                lines.push(`  #${i + 1}  remove ${alt.removed.length} clues → ` +
                           `coefficient ${alt.score} (${alt.level})` +
                           (i === 0 ? "" : "   " + alt.removed.map(([r, c]) => `(${r + 1},${c + 1})`).join(", ").slice(0, 70)));
            }
            lines.push("", "Choose the one to apply in the list below the buttons.");
        }
        lines.push("",
                   "Click 「Apply the Result」 to mark these clues as removed (Fainter);",
                   "after applying, you can use 「↩ Undo Digging」 or 「↩ Undo (Ctrl+Z)」 on the main interface to restore them.");
        this._set_report(lines.join("\n"));
        this.btnApply.disabled = false;
        this._build_method_row(alts);
    }

    _build_method_row(alts) {
        this.f4.innerHTML = "";
        this._methods = (alts && alts.length)
            ? alts.slice()
            : [ { removed: this._result.removed, score: this._result.score, level: this._result.level } ];
        if (this._methods.length <= 1) return;
        const label = document.createElement("span");
        label.textContent = "Method to apply:";
        this.f4.appendChild(label);
        const sel = document.createElement("select");
        sel.className = "dlg-select";
        this._methods.forEach((m, i) => {
            const o = document.createElement("option");
            o.value = String(i);
            o.textContent = `#${i + 1}  remove ${m.removed.length} → ${m.score} (${m.level})`;
            sel.appendChild(o);
        });
        this.f4.appendChild(sel);
        const btn = document.createElement("button");
        btn.className = "dlg-btn";
        btn.textContent = "Apply this one";
        btn.addEventListener("click", () => {
            const m = this._methods[parseInt(sel.value) || 0];
            if (m) {
                this.app.apply_dig(m.removed);
                this._onClose();
            }
        });
        this.f4.appendChild(btn);
    }

    _apply() {
        if (this._result !== null) this.app.apply_dig(this._result.removed);
        this._onClose();
    }

    _onClose() {
        this._cancelled = true;
        this._runId++;
        const w = this._holder.worker;
        if (w) {
            try { w.postMessage({ id: this._holder.id, op: "cancel" }); } catch (e) { /* ignore */ }
            try { w.terminate(); } catch (e) { /* ignore */ }
            this._holder.worker = null;
        }
        this.overlay.remove();
        this.app.digOpen = false;
        this.app.digDlg = null;
        this.app._refresh_lock_ui();
    }
}

// ============================================================
// Akari Bank Managing Window (Local Bank + External Bank + Examples)
// ============================================================

const BANK_KEY = "akari_tri_bank_v1";

function bankLoad() {
    try { return JSON.parse(localStorage.getItem(BANK_KEY) || "{}"); }
    catch (e) { return {}; }
}
function bankSave(bank) {
    try { localStorage.setItem(BANK_KEY, JSON.stringify(bank)); } catch (e) { /* full */ }
}

function _g_examples() {
    /* The bundled example puzzles, carried by examples/examples.js. They are a
     * plain <script> table instead of a fetch() on purpose: a page opened from
     * a file:// path cannot fetch a local file, and the programme has to keep
     * working there. */
    try {
        const t = window.AKARI_TRI_EXAMPLES;
        if (Array.isArray(t)) return t;
    } catch (e) { /* not loaded */ }
    return [];
}

class NameList {
    /* A scrollable, horizontally scrollable list of names inside one half of
     * a bank window (v1.1.0: the two halves are independent, so a long file
     * name can be read without widening the whole window). */
    constructor(host) {
        this.el = document.createElement("div");
        this.el.className = "bank-list";
        this.el.tabIndex = 0;
        this.el.setAttribute("role", "listbox");
        host.appendChild(this.el);
        this.items = [];
        this.selected = -1;
        this.onchange = null;
        this.onactivate = null;
        this.el.addEventListener("click", (e) => {
            const it = e.target.closest(".bank-item");
            if (!it) return;
            this.selected = +it.dataset.i;
            this._paint();
            if (this.onchange) this.onchange(this.selected);
        });
        this.el.addEventListener("dblclick", () => {
            if (this.selected >= 0 && this.onactivate) this.onactivate(this.selected);
        });
        this.el.addEventListener("keydown", (e) => {
            if (!this.items.length) return;
            if (e.key === "ArrowDown") { this.selected = Math.min(this.items.length - 1, this.selected + 1); this._paint(); e.preventDefault(); }
            else if (e.key === "ArrowUp") { this.selected = Math.max(0, this.selected - 1); this._paint(); e.preventDefault(); }
            else if (e.key === "Enter" && this.onactivate && this.selected >= 0) this.onactivate(this.selected);
        });
    }
    setItems(names) {
        this.items = names.slice();
        this.selected = -1;
        this.el.innerHTML = "";
        names.forEach((name, i) => {
            const d = document.createElement("div");
            d.className = "bank-item";
            d.dataset.i = String(i);
            d.title = name;
            d.textContent = name;
            this.el.appendChild(d);
        });
        this._paint();
    }
    clearSelection() { this.selected = -1; this._paint(); }
    _paint() {
        [...this.el.children].forEach((c, i) => c.classList.toggle("selected", i === this.selected));
        const cur = this.el.children[this.selected];
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    }
    get value() { return this.selected >= 0 ? this.items[this.selected] : null; }
}

class LibraryWindow {
    /* Akari Bank: centrally manage the saved .akari3 puzzle files.
     * · Local Bank: stored in the browser (localStorage) — the destination of
     *   「⚡ Save into Akari Bank」;
     * · External Bank: any folder chosen by the user (File System Access API),
     *   or .akari3 files picked for this session;
     * · Examples: the EXAMPLE puzzles bundled with the web version (read-only).
     * The two banks are resizable on their own (a draggable splitter), and
     * each list scrolls horizontally and vertically inside its half. */
    constructor(app) {
        this.app = app;
        this.examples = [];                // [{file, title}]
        this.extFiles = new Map();         // name -> File (session-picked files, fallback)
        this._localNames = [];
        this._extNames = [];
        this._exNames = [];

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-library";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "📚 Akari Bank —— Manage the saved puzzles";
        box.appendChild(h);
        const tip = document.createElement("div");
        tip.className = "lib-tip";
        tip.textContent = "Akari Bank can be used at the same time with the Design/Test windows; " +
                          "double-click an item = Test the Puzzle.";
        box.appendChild(tip);

        const paned = document.createElement("div");
        paned.className = "lib-paned";
        this.paned = paned;
        box.appendChild(paned);

        // ---- Local Bank ----
        const f1 = document.createElement("fieldset");
        f1.className = "dlg-fieldset lib-col";
        f1.innerHTML = "<legend>Local Bank (「⚡ Save into Akari Bank」 saves here)</legend>";
        const sub1 = document.createElement("div");
        sub1.className = "lib-sub";
        sub1.textContent = "Stored in this browser (localStorage)";
        f1.appendChild(sub1);
        this.localList = new NameList(f1);
        paned.appendChild(f1);
        this.paneLocal = f1;

        // ---- The draggable splitter ----
        const splitter = document.createElement("div");
        splitter.className = "lib-splitter";
        splitter.setAttribute("role", "separator");
        splitter.setAttribute("aria-orientation", "vertical");
        splitter.title = "Drag this dotted bar to widen one of the two banks";
        paned.appendChild(splitter);
        this._bindSplitter(splitter);

        // ---- External Bank ----
        const f2 = document.createElement("fieldset");
        f2.className = "dlg-fieldset lib-col";
        f2.innerHTML = "<legend>External Bank (A folder of your choice)</legend>";
        const row2t = document.createElement("div");
        row2t.className = "lib-ext-row";
        this.extLabel = document.createElement("span");
        this.extLabel.className = "lib-sub lib-ext-label";
        row2t.appendChild(this.extLabel);
        const btnPick = document.createElement("button");
        btnPick.className = "dlg-btn";
        btnPick.textContent = "Choose Folder...";
        btnPick.addEventListener("click", () => this._pickExt());
        row2t.appendChild(btnPick);
        f2.appendChild(row2t);
        if (!window.showDirectoryPicker) {
            const btnFiles = document.createElement("button");
            btnFiles.className = "dlg-btn";
            btnFiles.textContent = "Add .akari3 Files...";
            btnFiles.title = "This browser does not support folder access; picked files stay for this session only.";
            btnFiles.addEventListener("click", () => this._pickFiles());
            row2t.appendChild(btnFiles);
        }
        this.extList = new NameList(f2);
        paned.appendChild(f2);
        this.paneExt = f2;

        // The selections of the two lists are mutually exclusive; double-click = Test
        this.localList.onchange = () => { this.extList.clearSelection(); this.exList.clearSelection(); };
        this.extList.onchange = () => { this.localList.clearSelection(); this.exList.clearSelection(); };
        this.localList.onactivate = () => this._test();
        this.extList.onactivate = () => this._test();

        // ---- Examples (Bundled, read-only) ----
        const details = document.createElement("details");
        details.className = "lib-examples";
        const summary = document.createElement("summary");
        summary.textContent = "Examples (Bundled, read-only)";
        details.appendChild(summary);
        this.exList = new NameList(details);
        this.exList.onchange = () => { this.localList.clearSelection(); this.extList.clearSelection(); };
        this.exList.onactivate = () => this._test();
        box.appendChild(details);

        // ---- Operation Buttons ----
        const btns = document.createElement("div");
        btns.className = "dlg-btns lib-btns";
        box.appendChild(btns);
        const mk = (text, fn) => {
            const b = document.createElement("button");
            b.className = "dlg-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            btns.appendChild(b);
            return b;
        };
        mk("Continue Designing (Open in the Design window)", () => this._continue());
        mk("Test the Puzzle (Open in the Test window)", () => this._test());
        mk("EXAMPLES Bank", () => this.app.open_examples_bank());
        mk("Output Puzzle Graph", () => this._export());
        mk("Rename...", () => this._rename());
        mk("Delete...", () => this._delete());
        mk("Refresh", () => this.refresh());
        const bc = document.createElement("button");
        bc.className = "dlg-btn";
        bc.textContent = "Close";
        bc.addEventListener("click", () => this._close());
        btns.appendChild(bc);

        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });

        this._updateExtLabel();
        dlgFinalize(box);
        this._loadExamples();
        this.refresh();
    }

    bringToFront() {
        bringOverlayToFront(this.overlay);
        this.refresh();
    }

    // ---------------- Splitter ----------------
    _bindSplitter(splitter) {
        let dragging = false;
        const onMove = (e) => {
            if (!dragging) return;
            const rect = this.paned.getBoundingClientRect();
            let pct = (e.clientX - rect.left) / Math.max(1, rect.width) * 100;
            pct = Math.max(18, Math.min(82, pct));
            this._split = pct;
            this.paneLocal.style.flex = `0 0 ${pct}%`;
            this.paneExt.style.flex = `1 1 auto`;
        };
        splitter.addEventListener("pointerdown", (e) => {
            dragging = true;
            splitter.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        splitter.addEventListener("pointermove", onMove);
        splitter.addEventListener("pointerup", () => { dragging = false; });
        splitter.addEventListener("pointercancel", () => { dragging = false; });
        // Keyboard access for the splitter
        splitter.tabIndex = 0;
        splitter.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const pct = Math.max(18, Math.min(82, (this._split || 50) + (e.key === "ArrowLeft" ? -4 : 4)));
            this._split = pct;
            this.paneLocal.style.flex = `0 0 ${pct}%`;
            e.preventDefault();
        });
    }
    _clampSplit() {
        if (!this._split) return;
        this.paneLocal.style.flex = `0 0 ${this._split}%`;
    }
    // ---------------- List Maintenance ----------------
    async _loadExamples() {
        /* The bundled examples are carried by examples/examples.js as a plain
         * <script> table (window.AKARI_TRI_EXAMPLES), deliberately NOT fetched:
         * the programme must keep working from a file:// page, where a fetch of
         * a local file is blocked. The same four .akari3 files still sit in
         * examples/ for anyone who wants to open one directly. */
        const table = _g_examples();
        this.examples = table.map(ex => ({ file: ex.file, title: ex.title || ex.file }));
        this._exNames = this.examples.map(ex => ex.file);
        this.exList.setItems(this.examples.map(ex => ex.title || ex.file));
    }

    _fillLocal() {
        this._localNames = Object.keys(bankLoad()).sort();
        this.localList.setItems(this._localNames);
    }

    async _fillExt() {
        this._extNames = [];
        if (this.app.extDirHandle) {
            try {
                const names = [];
                for await (const entry of this.app.extDirHandle.values())
                    if (entry.kind === "file" && entry.name.toLowerCase().endsWith(".akari3"))
                        names.push(entry.name);
                this._extNames = names.sort();
            } catch (e) { this._extNames = []; }
        } else {
            this._extNames = [...this.extFiles.keys()].sort();
        }
        this.extList.setItems(this._extNames);
    }

    refresh() {
        this._fillLocal();
        this._fillExt();
        this._updateExtLabel();
    }

    _updateExtLabel() {
        this.extLabel.textContent =
            (this.app.extDirHandle && this.app.extDirHandle.name)
            || (this.extFiles.size ? `${this.extFiles.size} file(s) picked for this session` : "")
            || (S.ext_library_dir ? `${S.ext_library_dir} (Choose the folder again to reconnect it)` : "")
            || "(No folder chosen yet)";
    }

    // ---------------- Source of the Selection ----------------
    _selected() {
        if (this.localList.value !== null)
            return { src: "local", name: this.localList.value };
        if (this.extList.value !== null)
            return { src: "ext", name: this.extList.value };
        if (this.exList.value !== null) {
            const i = this.exList.selected;
            const ex = this.examples[i];
            return { src: "example", name: this._exNames[i],
                     title: ex ? (ex.title || ex.file) : this._exNames[i], i };
        }
        return null;
    }

    async _readSelected(sel) {
        if (sel.src === "local") {
            const content = bankLoad()[sel.name];
            if (content === undefined) throw new Error("The file no longer exists in the Local Bank.");
            return content;
        }
        if (sel.src === "example") {
            const ex = _g_examples().find(e => e.file === sel.name);
            if (!ex) throw new Error("Cannot read the bundled example file.");
            return ex.text;
        }
        if (this.app.extDirHandle) {
            const fh = await this.app.extDirHandle.getFileHandle(sel.name);
            const f = await fh.getFile();
            return await f.text();
        }
        const f = this.extFiles.get(sel.name);
        if (!f) throw new Error("The file is not available anymore.");
        return await f.text();
    }

    // ---------------- External Bank ----------------
    async _pickExt() {
        if (!window.showDirectoryPicker) {
            this._pickFiles();
            return;
        }
        try {
            const dir = await window.showDirectoryPicker({ mode: "readwrite" });
            this.app.extDirHandle = dir;
            S.ext_library_dir = dir.name;
            save_settings();
            this.refresh();
        } catch (e) { /* cancelled */ }
    }

    _pickFiles() {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".akari3";
        inp.multiple = true;
        inp.addEventListener("change", () => {
            for (const f of inp.files) this.extFiles.set(f.name, f);
            this.refresh();
        });
        document.body.appendChild(inp);
        inp.addEventListener("change", () => setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 0));
        inp.click();
        setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 120000);
    }

    // ---------------- Operations ----------------
    async _continue() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        if (this.app._edit_locked("Open a puzzle from Akari Bank")) return;
        try {
            const content = await this._readSelected(sel);
            const ref = (sel.src === "local") ? { kind: "local", name: sel.name }
                : (sel.src === "ext" && this.app.extDirHandle) ? { kind: "ext", name: sel.name }
                : null;
            await this.app._load_content(content, sel.title || sel.name, { ask_lights: true, sourceRef: ref });
            if (this.overlay && this.overlay.style) bringOverlayToFront(this.overlay);
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
        }
    }

    async _test() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        let p;
        try {
            p = Puzzle.load(await this._readSelected(sel));
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
            return;
        }
        const name = sel.name.replace(/\.akari3$/i, "");
        const win = new SolveWindow(this.app, p, { independent: true, name });
        this.app.solveWins.push(win);
    }

    async _export() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        let p;
        try {
            p = Puzzle.load(await this._readSelected(sel));
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
            return;
        }
        let withLights = false;
        if (p.lights.size)
            withLights = await dlgConfirm(
                "Output Puzzle Graph",
                "This puzzle contains lights. Should the output graph contain the lights?\n" +
                "(Choose 「No」 for puzzle collections and 「Yes」 for the answer reference)");
        let base = sel.name.replace(/\.akari3$/i, "");
        base += withLights ? "(With Lights)" : "(No Lights)";
        const blob = await export_puzzle_image(p, { cell: 40, show_lights: withLights, format: "png" });
        const bank = await dlgConfirm("Output Puzzle Graph",
                                      "Save the graph into the 「Akari Graph Bank」?\n\n" +
                                      "「Yes」 save it there (The default)\n" +
                                      "「No」 download it instead");
        if (bank) {
            try {
                await GraphBankStore.add(blob, base + ".png");
                this.app.status(`Graph output into 「Akari Graph Bank」: ${base}.png`);
                this.app._refresh_graph_bank();
            } catch (e) {
                await dlgAlert("Failed to Output", String((e && e.message) || e));
            }
        } else {
            downloadBlob(blob, base + ".png");
        }
    }

    async _rename() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        if (sel.src === "example") {
            await dlgAlert("Rename the Puzzle", "Bundled examples are read-only and cannot be renamed.");
            return;
        }
        const old = sel.name.replace(/\.akari3$/i, "");
        let nw = await dlgPrompt("Rename the Puzzle",
                                 "Input a new name (The extension .akari3 is kept automatically):\n\nCurrent name:\n" + old,
                                 old);
        if (nw === null) return;
        nw = nw.trim();
        if (!nw || nw === old) return;
        if (nw.toLowerCase().endsWith(".akari3")) nw = nw.slice(0, -7);
        if (/[\\/:*?"<>|]/.test(nw)) {
            await dlgAlert("Failed to Rename", "The name cannot contain the following characters:\n  \\ / : * ? \" < > |");
            return;
        }
        const newName = nw + ".akari3";
        try {
            if (sel.src === "local") {
                const bank = bankLoad();
                if (newName in bank) {
                    await dlgAlert("Failed to Rename", "A file with the same name already exists!");
                    return;
                }
                bank[newName] = bank[sel.name];
                delete bank[sel.name];
                bankSave(bank);
            } else if (this.app.extDirHandle) {
                const fh = await this.app.extDirHandle.getFileHandle(sel.name);
                const f = await fh.getFile();
                const content = await f.text();
                let exists = true;
                try { await this.app.extDirHandle.getFileHandle(newName); }
                catch (e) { exists = false; }
                if (exists) {
                    await dlgAlert("Failed to Rename", "A file with the same name already exists!");
                    return;
                }
                const nh = await this.app.extDirHandle.getFileHandle(newName, { create: true });
                const w = await nh.createWritable();
                await w.write(content);
                await w.close();
                await this.app.extDirHandle.removeEntry(sel.name);
            } else {
                const f = this.extFiles.get(sel.name);
                if (this.extFiles.has(newName)) {
                    await dlgAlert("Failed to Rename", "A file with the same name already exists!");
                    return;
                }
                this.extFiles.set(newName, new File([f], newName));
                this.extFiles.delete(sel.name);
            }
        } catch (e) {
            await dlgAlert("Failed to Rename", String((e && e.message) || e));
            return;
        }
        this.refresh();
        // Select the renamed item again for convenient continuous operations
        const list = sel.src === "local" ? this.localList : this.extList;
        const names = sel.src === "local" ? this._localNames : this._extNames;
        const idx = names.indexOf(newName);
        if (idx >= 0) { list.selected = idx; list._paint(); }
    }

    async _delete() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        if (sel.src === "example") {
            await dlgAlert("Delete the Puzzle", "Bundled examples are read-only and cannot be deleted.");
            return;
        }
        if (!await dlgConfirm("Delete the Puzzle",
                              `Are you sure to delete the following puzzle file?\n\n${sel.name}\n\n` +
                              "CAUTION: Deleting directly removes the file without entering the Recycle Bin, and it cannot be restored."))
            return;
        try {
            if (sel.src === "local") {
                const bank = bankLoad();
                delete bank[sel.name];
                bankSave(bank);
            } else if (this.app.extDirHandle) {
                await this.app.extDirHandle.removeEntry(sel.name);
            } else {
                this.extFiles.delete(sel.name);
            }
        } catch (e) {
            await dlgAlert("Failed to Delete", String((e && e.message) || e));
            return;
        }
        this.refresh();
    }

    _close() {
        this.overlay.remove();
        this.app.libraryWin = null;
    }
}

// ============================================================
// EXAMPLES Bank (v1.1.1) —— the read-only reference puzzles
// ============================================================

function examplesBankTable() {
    /* The EXAMPLES Bank puzzles, carried by examples/examples.js as a plain
     * <script> table (window.AKARI_EXAMPLES_BANK) so the list also works from
     * a file:// page, where fetching a local file is not allowed. */
    try {
        const t = window.AKARI_EXAMPLES_BANK;
        if (Array.isArray(t)) return t;
    } catch (e) { /* not loaded */ }
    return [];
}

function exampleSizeText(n) {
    const v = Number(n);
    if (n === undefined || n === null || isNaN(v)) return "";
    if (v < 1024) return `${v} B`;
    return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`;
}

class ExamplesBankWindow {
    /* The dedicated sub-window of the EXAMPLES Bank: the example puzzles copied
     * into examples/ from the square (.akari) or triangular (.akari3) bank.
     * They are strictly READ-ONLY: opening one never writes back into the
     * example file, and 「Save」 always makes a copy in the Local Akari Bank
     * with the usual default name. */
    constructor(app) {
        this.app = app;
        this.entries = [];
        this.selected = -1;
        this.rows = [];

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-examples";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "EXAMPLES Bank";
        box.appendChild(h);

        const tip = document.createElement("div");
        tip.className = "ex-tip";
        tip.textContent = "These are read-only reference puzzles: opening or testing one never changes the example file, and saving always creates a copy in your Akari Bank.";
        box.appendChild(tip);

        this.listEl = document.createElement("div");
        this.listEl.className = "ex-list";
        this.listEl.tabIndex = 0;
        this.listEl.setAttribute("role", "listbox");
        box.appendChild(this.listEl);

        this.statusEl = document.createElement("div");
        this.statusEl.className = "ex-status";
        box.appendChild(this.statusEl);

        const btns = document.createElement("div");
        btns.className = "dlg-btns ex-btns";
        box.appendChild(btns);
        const mk = (text, fn) => {
            const b = document.createElement("button");
            b.className = "dlg-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            btns.appendChild(b);
            return b;
        };
        mk("Open on the Design Board", () => this._open_design());
        mk("Test the Puzzle", () => this._test());
        mk("Refresh", () => this.refresh());
        const bc = document.createElement("button");
        bc.className = "dlg-btn";
        bc.textContent = "Close";
        bc.addEventListener("click", () => this._close());
        btns.appendChild(bc);

        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });
        dlgFinalize(box);
        this.refresh();
    }

    bringToFront() { bringOverlayToFront(this.overlay); }

    async refresh() {
        let table = examplesBankTable();
        if (!table.length && typeof fetch === "function") {
            try {
                const res = await fetch("examples/manifest.json");
                if (res && res.ok) table = await res.json();
            } catch (e) { table = []; }
        }
        this.entries = table.slice();
        this.selected = -1;
        this.rows = [];
        this.listEl.innerHTML = "";
        const head = document.createElement("div");
        head.className = "ex-row ex-head";
        for (const [cls, text] of [["ex-name", "Name"], ["ex-size", "Size"], ["ex-level", "Level"]]) {
            const s = document.createElement("span");
            s.className = cls;
            s.textContent = text;
            head.appendChild(s);
        }
        this.listEl.appendChild(head);
        if (!this.entries.length) {
            const em = document.createElement("div");
            em.className = "ex-empty";
            em.textContent = "(No example could be read from examples/examples.js)";
            this.listEl.appendChild(em);
            this.statusEl.textContent = "";
            return;
        }
        this.entries.forEach((e, i) => {
            const row = document.createElement("div");
            row.className = "ex-row";
            row.dataset.i = String(i);
            row.title = e.file || "";
            const name = document.createElement("span");
            name.className = "ex-name";
            name.textContent = e.title || e.file || "?";
            const size = document.createElement("span");
            size.className = "ex-size";
            size.textContent = exampleSizeText(e.size);
            const level = document.createElement("span");
            level.className = "ex-level";
            level.textContent = e.level || "—";
            row.appendChild(name);
            row.appendChild(size);
            row.appendChild(level);
            row.addEventListener("click", () => { this.selected = i; this._paint(); });
            row.addEventListener("dblclick", () => this._open_design());
            this.listEl.appendChild(row);
            this.rows.push(row);
        });
        this._paint();
        this.statusEl.textContent =
            `${this.entries.length} read-only example(s). ` +
            "Double-click a row = Open on the Design Board.";
    }

    _paint() {
        this.rows.forEach((row, i) => row.classList.toggle("selected", i === this.selected));
        const cur = this.rows[this.selected];
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    }

    currentEntry() {
        return (this.selected >= 0 && this.selected < this.entries.length)
            ? this.entries[this.selected] : null;
    }

    async _read(entry) {
        if (entry.text) return entry.text;
        const path = String(entry.file || "").split("/").map(encodeURIComponent).join("/");
        const res = await fetch("examples/" + path);
        if (!res || !res.ok) throw new Error("Cannot fetch the example file.");
        return await res.text();
    }

    async _open_design() {
        const entry = this.currentEntry();
        if (!entry) { bell(); return; }
        if (this.app._edit_locked("Open a puzzle from the EXAMPLES Bank")) return;
        let text;
        try {
            text = await this._read(entry);
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
            return;
        }
        const ok = await this.app._load_content(text, entry.title || entry.file,
            { ask_lights: true,
              sourceRef: { kind: "example", name: entry.file, title: entry.title || entry.file } });
        if (ok) {
            this.statusEl.textContent =
                `Opened 「${entry.title || entry.file}」 on the Design Board (Read-only).`;
            if (this.overlay) bringOverlayToFront(this.overlay);
        }
    }

    async _test() {
        const entry = this.currentEntry();
        if (!entry) { bell(); return; }
        let p;
        try {
            p = Puzzle.load(await this._read(entry));
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
            return;
        }
        const win = new SolveWindow(this.app, p,
            { independent: true, name: entry.title || entry.file });
        this.app.solveWins.push(win);
    }

    _close() {
        this.overlay.remove();
        this.app.examplesWin = null;
    }
}

// ============================================================
// Akari Graph Bank (v1.1.0): an image library in IndexedDB, plus an
// External bank mode through the File System Access API when available.
// ============================================================

const GRAPH_DB_NAME = "akari_tri_graph_bank_v1";
const GRAPH_STORE = "graphs";
const GRAPH_EXTS = [".png", ".bmp", ".gif", ".jpg", ".jpeg", ".webp"];

const GraphBankStore = {
    /* The browser cannot write into an arbitrary folder, so the Local Akari
     * Graph Bank is an IndexedDB store of the produced PNG blobs. The
     * External bank is a real folder, but only when the browser supports
     * showDirectoryPicker (quest item 9.(3)). */
    _db: null,
    _mem: new Map(),
    _memOnly: false,
    get supported() { return typeof indexedDB !== "undefined"; },
    get memoryOnly() { return !this.supported || this._memOnly; },

    _unique(list, name) {
        const names = new Set(list.map(r => r.name));
        if (!names.has(name)) return name;
        const dot = name.lastIndexOf(".");
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : "";
        let i = 1;
        let out = `${base}(${i})${ext}`;
        while (names.has(out)) out = `${base}(${++i})${ext}`;
        return out;
    },

    async open() {
        if (!this.supported) throw new Error("IndexedDB is not available in this browser.");
        if (this._memOnly) throw new Error("IndexedDB could not be opened; using memory for this session.");
        if (this._db) return this._db;
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(GRAPH_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(GRAPH_STORE))
                    db.createObjectStore(GRAPH_STORE, { keyPath: "id" });
            };
            req.onsuccess = () => { this._db = req.result; resolve(this._db); };
            req.onerror = () => {
                this._memOnly = true;
                reject(req.error || new Error("Cannot open the graph store."));
            };
        });
    },

    async list() {
        if (this.memoryOnly) return [...this._mem.values()].sort((a, b) => a.added - b.added);
        try {
            const db = await this.open();
            return await new Promise((resolve, reject) => {
                const rq = db.transaction(GRAPH_STORE, "readonly").objectStore(GRAPH_STORE).getAll();
                rq.onsuccess = () => resolve((rq.result || []).sort((a, b) => a.added - b.added));
                rq.onerror = () => reject(rq.error);
            });
        } catch (e) {
            this._memOnly = true;
            return [...this._mem.values()].sort((a, b) => a.added - b.added);
        }
    },

    async add(blob, name) {
        const memAdd = () => {
            const rec = { id: "mem-" + Date.now() + "-" + Math.random(),
                          name: this._unique([...this._mem.values()], name || "graph.png"),
                          blob, added: Date.now() };
            this._mem.set(rec.id, rec);
            return rec;
        };
        if (this.memoryOnly) return memAdd();
        try {
            const db = await this.open();
            const all = await this.list();
            const rec = {
                id: (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
                    : "g-" + Date.now() + "-" + Math.random(),
                name: this._unique(all, name || "graph.png"),
                blob, added: Date.now(),
            };
            await new Promise((resolve, reject) => {
                const tx = db.transaction(GRAPH_STORE, "readwrite");
                tx.objectStore(GRAPH_STORE).put(rec);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            return rec;
        } catch (e) {
            this._memOnly = true;
            return memAdd();
        }
    },

    async rename(id, name) {
        if (this.memoryOnly) {
            const rec = this._mem.get(id);
            if (rec) rec.name = name;
            return;
        }
        const db = await this.open();
        const all = await this.list();
        const rec = all.find(r => r.id === id);
        if (!rec) throw new Error("The picture no longer exists.");
        rec.name = this._unique(all.filter(r => r.id !== id), name);
        await new Promise((resolve, reject) => {
            const tx = db.transaction(GRAPH_STORE, "readwrite");
            tx.objectStore(GRAPH_STORE).put(rec);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async remove(id) {
        if (this.memoryOnly) { this._mem.delete(id); return; }
        const db = await this.open();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(GRAPH_STORE, "readwrite");
            tx.objectStore(GRAPH_STORE).delete(id);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },
};

class GraphList {
    /* A list with thumbnails; each item is {name, blob} (Local) or
     * {name, file?} (External, where the blob is loaded lazily). */
    constructor(host, { thumbs = true } = {}) {
        this.el = document.createElement("div");
        this.el.className = "bank-list graph-list";
        this.el.tabIndex = 0;
        host.appendChild(this.el);
        this.items = [];
        this.selected = -1;
        this.thumbs = thumbs;
        this._urls = [];
        this.onchange = null;
        this.onactivate = null;
        this.el.addEventListener("click", (e) => {
            const it = e.target.closest(".bank-item");
            if (!it) return;
            this.selected = +it.dataset.i;
            this._paint();
            if (this.onchange) this.onchange(this.selected);
        });
        this.el.addEventListener("dblclick", () => {
            if (this.selected >= 0 && this.onactivate) this.onactivate(this.selected);
        });
    }
    setItems(items) {
        this._revoke();
        this.items = items.slice();
        this.selected = -1;
        this.el.innerHTML = "";
        items.forEach((it, i) => {
            const row = document.createElement("div");
            row.className = "bank-item graph-item";
            row.dataset.i = String(i);
            row.title = it.name;
            if (this.thumbs && it.blob) {
                const img = document.createElement("img");
                img.className = "graph-thumb";
                img.alt = "";
                const url = URL.createObjectURL(it.blob);
                this._urls.push(url);
                img.src = url;
                row.appendChild(img);
            } else if (this.thumbs) {
                const ph = document.createElement("span");
                ph.className = "graph-thumb graph-thumb-empty";
                ph.textContent = "🖼";
                row.appendChild(ph);
            }
            const span = document.createElement("span");
            span.textContent = it.name;
            row.appendChild(span);
            this.el.appendChild(row);
        });
        this._paint();
    }
    _revoke() {
        for (const u of this._urls) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } }
        this._urls = [];
    }
    clearSelection() { this.selected = -1; this._paint(); }
    _paint() {
        [...this.el.children].forEach((c, i) => c.classList.toggle("selected", i === this.selected));
        const cur = this.el.children[this.selected];
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    }
    get value() { return this.selected >= 0 ? this.items[this.selected] : null; }
    destroy() { this._revoke(); }
}

class GraphBankWindow {
    /* Two lists side by side: the Local Akari Graph Bank (IndexedDB; where
     * 「Output Akari Graph」 writes by default) and an External bank of any
     * folder the browser lets the page open (File System Access API). */
    constructor(app) {
        this.app = app;
        this.localRecords = [];
        this.extNames = [];

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-graphbank";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "🖼 Akari Graph Bank —— Manage the output puzzle graphs";
        box.appendChild(h);
        const tip = document.createElement("div");
        tip.className = "lib-tip";
        tip.textContent = "Double-click a picture to recognise it and put it on the design board.";
        box.appendChild(tip);

        const paned = document.createElement("div");
        paned.className = "lib-paned";
        this.paned = paned;
        box.appendChild(paned);

        // ---- Local Graph Bank ----
        const f1 = document.createElement("fieldset");
        f1.className = "dlg-fieldset lib-col";
        f1.innerHTML = "<legend>Local Akari Graph Bank (「🖼 Output Akari Graph…」 writes here)</legend>";
        const sub1 = document.createElement("div");
        sub1.className = "lib-sub";
        sub1.textContent = GraphBankStore.supported
            ? "Stored in this browser (IndexedDB). Drop pictures here to import them."
            : "IndexedDB is not available in this browser; pictures last only for this session.";
        f1.appendChild(sub1);
        this.dropHint = document.createElement("div");
        this.dropHint.className = "graph-drop-hint";
        this.dropHint.textContent = "Drop pictures here, or use 「Import pictures…」";
        f1.appendChild(this.dropHint);
        this.localList = new GraphList(f1);
        paned.appendChild(f1);
        this.paneLocal = f1;
        this._bindDrop(f1);

        // ---- Splitter ----
        const splitter = document.createElement("div");
        splitter.className = "lib-splitter";
        splitter.setAttribute("role", "separator");
        splitter.title = "Drag this dotted bar to widen one of the two banks";
        paned.appendChild(splitter);
        this._bindSplitter(splitter);

        // ---- External Graph Bank ----
        const f2 = document.createElement("fieldset");
        f2.className = "dlg-fieldset lib-col";
        f2.innerHTML = "<legend>External Akari Graph Bank (A folder of your choice)</legend>";
        const row2t = document.createElement("div");
        row2t.className = "lib-ext-row";
        this.extLabel = document.createElement("span");
        this.extLabel.className = "lib-sub lib-ext-label";
        row2t.appendChild(this.extLabel);
        if (window.showDirectoryPicker) {
            const btnPick = document.createElement("button");
            btnPick.className = "dlg-btn";
            btnPick.textContent = "Choose Folder...";
            btnPick.addEventListener("click", () => this._pickExt());
            row2t.appendChild(btnPick);
        }
        f2.appendChild(row2t);
        if (!window.showDirectoryPicker) {
            const note = document.createElement("div");
            note.className = "lib-sub graph-warn";
            note.textContent = "This browser cannot open a folder directly (The File System Access API is not available). " +
                               "Use 「Import pictures…」 instead — those pictures live in this browser, in the Local Akari Graph Bank.";
            f2.appendChild(note);
        }
        this.extList = new GraphList(f2);
        paned.appendChild(f2);
        this.paneExt = f2;

        this.localList.onchange = () => this.extList.clearSelection();
        this.extList.onchange = () => this.localList.clearSelection();
        this.localList.onactivate = () => this._open();
        this.extList.onactivate = () => this._open();

        // ---- Buttons ----
        const btns = document.createElement("div");
        btns.className = "dlg-btns lib-btns";
        box.appendChild(btns);
        const mk = (text, fn) => {
            const b = document.createElement("button");
            b.className = "dlg-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            btns.appendChild(b);
            return b;
        };
        mk("Import pictures…", () => this._importPictures());
        mk("Open on the Design Board", () => this._open());
        mk("Download", () => this._download());
        mk("Rename...", () => this._rename());
        mk("Delete...", () => this._delete());
        mk("Refresh", () => this.refresh());
        const bc = document.createElement("button");
        bc.className = "dlg-btn";
        bc.textContent = "Close";
        bc.addEventListener("click", () => this._close());
        btns.appendChild(bc);
        dlgFinalize(box);

        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });

        this.refresh();
    }

    bringToFront() {
        bringOverlayToFront(this.overlay);
        this.refresh();
    }

    _bindSplitter(splitter) {
        let dragging = false;
        splitter.tabIndex = 0;
        splitter.addEventListener("pointerdown", (e) => { dragging = true; splitter.setPointerCapture(e.pointerId); e.preventDefault(); });
        splitter.addEventListener("pointermove", (e) => {
            if (!dragging) return;
            const rect = this.paned.getBoundingClientRect();
            let pct = (e.clientX - rect.left) / Math.max(1, rect.width) * 100;
            pct = Math.max(18, Math.min(82, pct));
            this._split = pct;
            this.paneLocal.style.flex = `0 0 ${pct}%`;
            this.paneExt.style.flex = "1 1 auto";
        });
        splitter.addEventListener("pointerup", () => { dragging = false; });
        splitter.addEventListener("pointercancel", () => { dragging = false; });
        splitter.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const pct = Math.max(18, Math.min(82, (this._split || 50) + (e.key === "ArrowLeft" ? -4 : 4)));
            this._split = pct;
            this.paneLocal.style.flex = `0 0 ${pct}%`;
            e.preventDefault();
        });
    }

    _bindDrop(host) {
        host.addEventListener("dragover", (e) => { e.preventDefault(); host.classList.add("drag-over"); });
        host.addEventListener("dragleave", () => host.classList.remove("drag-over"));
        host.addEventListener("drop", async (e) => {
            e.preventDefault();
            host.classList.remove("drag-over");
            const files = [...(e.dataTransfer ? e.dataTransfer.files : [])]
                .filter(f => f.type.startsWith("image/") || GRAPH_EXTS.some(x => f.name.toLowerCase().endsWith(x)));
            if (!files.length) {
                await dlgAlert("Import pictures", "No picture was found in the dropped items.");
                return;
            }
            for (const f of files) {
                try { await GraphBankStore.add(f, f.name); }
                catch (err) { await dlgAlert("Failed to import", String((err && err.message) || err)); }
            }
            this.refresh();
            this.app._refresh_graph_bank();
        });
    }

    async refresh() {
        try {
            this.localRecords = await GraphBankStore.list();
        } catch (e) {
            this.localRecords = [];
            this.dropHint.textContent = "Cannot open the graph store: " + String((e && e.message) || e);
        }
        if (GraphBankStore.memoryOnly) {
            this.dropHint.textContent = "Stored in memory for this session only (IndexedDB is unavailable). " +
                                        "Use 「Download」 to keep a picture.";
        }
        this.localList.setItems(this.localRecords);
        if (window.showDirectoryPicker) {
            await this._fillExternal();
        } else {
            this.extList.setItems([]);
            this.extLabel.textContent = "(No folder can be opened in this browser)";
        }
    }

    async _fillExternal() {
        const dir = this.app.extGraphDirHandle;
        if (!dir) {
            this.extLabel.textContent = S.ext_graph_dir
                ? `${S.ext_graph_dir} (Choose the folder again to reconnect it)`
                : "(No folder chosen yet)";
            this.extList.setItems([]);
            return;
        }
        this.extLabel.textContent = dir.name;
        const items = [];
        try {
            for await (const entry of dir.values()) {
                if (entry.kind !== "file") continue;
                if (!GRAPH_EXTS.some(x => entry.name.toLowerCase().endsWith(x))) continue;
                let blob = null;
                try { blob = await entry.getFile(); } catch (e) { blob = null; }
                items.push({ name: entry.name, blob });
            }
        } catch (e) { /* permission revoked */ }
        items.sort((a, b) => a.name.localeCompare(b.name));
        this.extNames = items.map(i => i.name);
        this.extList.setItems(items);
    }

    async _pickExt() {
        try {
            const dir = await window.showDirectoryPicker({ mode: "readwrite" });
            this.app.extGraphDirHandle = dir;
            S.ext_graph_dir = dir.name;
            save_settings();
            this.refresh();
        } catch (e) { /* cancelled */ }
    }

    async _importPictures() {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = "image/png,image/bmp,image/gif,image/jpeg,image/webp";
        inp.multiple = true;
        inp.addEventListener("change", async () => {
            for (const f of inp.files) {
                try { await GraphBankStore.add(f, f.name); }
                catch (err) { await dlgAlert("Failed to import", String((err && err.message) || err)); }
            }
            this.refresh();
            this.app._refresh_graph_bank();
        });
        document.body.appendChild(inp);
        inp.addEventListener("change", () => setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 0));
        inp.click();
        setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 120000);
    }

    _selected() {
        if (this.localList.value) return { src: "local", rec: this.localList.value };
        if (this.extList.value) return { src: "ext", rec: this.extList.value };
        return null;
    }

    async _blobOf(sel) {
        if (sel.src === "local") return sel.rec.blob;
        const rec = sel.rec;
        if (rec.blob) return rec.blob;
        if (this.app.extGraphDirHandle) {
            const fh = await this.app.extGraphDirHandle.getFileHandle(rec.name);
            return await fh.getFile();
        }
        throw new Error("The picture is not available anymore.");
    }

    async _open() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        try {
            const blob = await this._blobOf(sel);
            await this.app.import_graph_blob(blob, sel.rec.name);
            if (this.overlay) bringOverlayToFront(this.overlay);
        } catch (e) {
            await dlgAlert("Failed to Open", String((e && e.message) || e));
        }
    }

    async _download() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        try {
            const blob = await this._blobOf(sel);
            downloadBlob(blob, sel.rec.name);
            this.app.status(`Downloaded: ${sel.rec.name}`);
        } catch (e) {
            await dlgAlert("Failed to Download", String((e && e.message) || e));
        }
    }

    async _rename() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        const dot = sel.rec.name.lastIndexOf(".");
        const old = dot > 0 ? sel.rec.name.slice(0, dot) : sel.rec.name;
        const ext = dot > 0 ? sel.rec.name.slice(dot) : "";
        let nw = await dlgPrompt("Rename the Picture",
                                 "Input a new name (The extension is kept automatically):\n\nCurrent name:\n" + old,
                                 old);
        if (nw === null) return;
        nw = nw.trim();
        if (!nw || nw === old) return;
        if (/[\\/:*?"<>|]/.test(nw)) {
            await dlgAlert("Failed to Rename", "The name cannot contain:\n  \\ / : * ? \" < > |");
            return;
        }
        try {
            const newName = nw + ext;
            if (sel.src === "local") {
                await GraphBankStore.rename(sel.rec.id, newName);
            } else if (this.app.extGraphDirHandle) {
                const dir = this.app.extGraphDirHandle;
                const fh = await dir.getFileHandle(sel.rec.name);
                const f = await fh.getFile();
                let exists = true;
                try { await dir.getFileHandle(newName); }
                catch (e) { exists = false; }
                if (exists) {
                    await dlgAlert("Failed to Rename", "A file with the same name already exists!");
                    return;
                }
                const nh = await dir.getFileHandle(newName, { create: true });
                const w = await nh.createWritable();
                await w.write(await f.arrayBuffer());
                await w.close();
                await dir.removeEntry(sel.rec.name);
            }
        } catch (e) {
            await dlgAlert("Failed to Rename", String((e && e.message) || e));
            return;
        }
        this.refresh();
    }

    async _delete() {
        const sel = this._selected();
        if (!sel) { bell(); return; }
        if (!await dlgConfirm("Delete the Picture",
                              `Delete this picture?\n\n${sel.rec.name}\n\n` +
                              "It is removed directly, not moved to the Recycle Bin."))
            return;
        try {
            if (sel.src === "local") {
                await GraphBankStore.remove(sel.rec.id);
            } else if (this.app.extGraphDirHandle) {
                await this.app.extGraphDirHandle.removeEntry(sel.rec.name);
            }
        } catch (e) {
            await dlgAlert("Failed to Delete", String((e && e.message) || e));
            return;
        }
        this.refresh();
    }

    _close() {
        this.localList.destroy();
        this.extList.destroy();
        this.overlay.remove();
        this.app.graphWin = null;
    }
}

// ============================================================
// Download Helper
// ============================================================

function downloadBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

// ============================================================
// Settings Dialog (tabs: Appearance / Board & Editing / Clues &
// Determination / Files & Banks / Account) — v1.1.0, quest item 11.(1)
// ============================================================

class SettingsDialog {
    constructor(app, tab = null) {
        this.app = app;
        this.optVars = {};
        this.swatches = {};
        this._tab = null;

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-settings";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        this.box = box;

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "Settings";
        box.appendChild(h);

        this.tabbar = document.createElement("div");
        this.tabbar.className = "tabbar";
        box.appendChild(this.tabbar);
        this.panels = document.createElement("div");
        this.panels.className = "tab-panels";
        box.appendChild(this.panels);
        this.tabButtons = {};
        this.tabPanels = {};
        for (const [key, title] of [
            ["appearance", "Appearance"],
            ["board", "Board & Editing"],
            ["clues", "Clues & Determination"],
            ["files", "Files & Banks"],
            ["account", "Account"],
        ]) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "tab-btn";
            b.textContent = title;
            b.addEventListener("click", () => this.selectTab(key));
            this.tabbar.appendChild(b);
            const p = document.createElement("div");
            p.className = "tab-panel";
            this.panels.appendChild(p);
            this.tabButtons[key] = b;
            this.tabPanels[key] = p;
        }

        this._buildAppearance(this.tabPanels.appearance);
        this._buildBoard(this.tabPanels.board);
        this._buildClues(this.tabPanels.clues);
        this._buildFiles(this.tabPanels.files);
        this.accountPanel = this.tabPanels.account;
        this._buildAccount(this.accountPanel);

        const foot = document.createElement("div");
        foot.className = "dlg-btns";
        const bc = document.createElement("button");
        bc.className = "dlg-btn";
        bc.textContent = "Close";
        bc.addEventListener("click", () => this._close());
        foot.appendChild(bc);
        box.appendChild(foot);
        dlgFinalize(box);
        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });

        this.selectTab(tab || "appearance");
    }

    bringToFront(tab = null) {
        bringOverlayToFront(this.overlay);
        if (tab && this.tabPanels[tab]) this.selectTab(tab);
    }

    selectTab(key) {
        if (!this.tabPanels[key]) return;
        this._tab = key;
        for (const [k, b] of Object.entries(this.tabButtons))
            b.classList.toggle("active", k === key);
        for (const [k, p] of Object.entries(this.tabPanels))
            p.classList.toggle("active", k === key);
    }

    // ---------------- Small builders ----------------
    _fieldset(parent, legend) {
        const f = document.createElement("fieldset");
        f.className = "dlg-fieldset";
        if (legend) {
            const l = document.createElement("legend");
            l.textContent = legend;
            f.appendChild(l);
        }
        parent.appendChild(f);
        return f;
    }
    _check(parent, key, label) {
        const lb = document.createElement("label");
        lb.className = "dlg-radio";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!S[key];
        cb.addEventListener("change", () => this._applyOptions());
        this.optVars[key] = cb;
        lb.appendChild(cb);
        lb.appendChild(document.createTextNode(label));
        parent.appendChild(lb);
        return cb;
    }
    _help(parent, text) {
        const d = document.createElement("div");
        d.className = "dlg-help";
        d.textContent = text;
        parent.appendChild(d);
        return d;
    }
    _radio(parent, name, value, label, checked, onchange) {
        const lb = document.createElement("label");
        lb.className = "dlg-radio";
        const r = document.createElement("input");
        r.type = "radio";
        r.name = name;
        r.value = value;
        r.checked = checked;
        r.addEventListener("change", onchange);
        lb.appendChild(r);
        lb.appendChild(document.createTextNode(label));
        parent.appendChild(lb);
        return r;
    }

    // ---------------- Appearance ----------------
    _buildAppearance(panel) {
        const f1 = this._fieldset(panel, "Theme");
        for (const [key, label] of [["light", "DAY"], ["dark", "NIGHT"]])
            this._radio(f1, "set-theme", key, label, S.theme === key,
                        () => this._setTheme(key));

        const f2 = this._fieldset(panel, "What the board shows");
        for (const [key, label] of [
            ["hide_lit_marks", "Hide “×” on lighted cells"],
            ["hide_inactive_clues", "Hide not provided clues (Instead of being fainter)"],
            ["clue_countdown", "Show the remaining number of lights in Test Mode (-1 when a light is beside a clue)"],
            ["red_unsatisfied", "Mark unfulfilled clues in red"],
        ]) this._check(f2, key, label);

        const f3 = this._fieldset(panel, "Colour scheme for the current theme (Click a colour block to change it)");
        const grid = document.createElement("div");
        grid.className = "swatch-grid";
        f3.appendChild(grid);
        for (const [key, label] of COLOR_KEYS) {
            const lb = document.createElement("label");
            lb.className = "swatch-item";
            const sp = document.createElement("span");
            sp.textContent = label;
            const sw = document.createElement("input");
            sw.type = "color";
            sw.value = S.colors[S.theme][key];
            sw.className = "swatch-color";
            sw.addEventListener("change", () => this._pickColor(key, sw.value, sw));
            lb.appendChild(sp);
            lb.appendChild(sw);
            grid.appendChild(lb);
            this.swatches[key] = sw;
        }
        const btnReset = document.createElement("button");
        btnReset.className = "dlg-btn";
        btnReset.textContent = "Restore the Default Colour Scheme of the Current Theme";
        btnReset.addEventListener("click", () => this._resetColors());
        f3.appendChild(btnReset);
    }

    // ---------------- Board & Editing ----------------
    _buildBoard(panel) {
        const f = this._fieldset(panel, "Rows and columns");
        this._check(f, "anchor_inclusive",
                    "When adding beside the reference cell, include the reference cell's own row/column");
        this._help(f,
            "Off (The default): the new rows/columns start strictly beside the reference cell, " +
            "so the reference cell moves along with its row or column.\n" +
            "On: the operation starts at the reference cell's own row/column, and the reference " +
            "cell keeps its coordinate.\n" +
            "「Del This Row / Del This Col」 always removes exactly one row/column, the reference " +
            "one, whatever this option says.");

        const f2 = this._fieldset(panel, "The 「×」 mark, the design aid");
        this._check(f2, "lock_marks_under_wall",
                    "Keep the 「×」 mark when a wall is put on that cell (The mark stays, “locked”)");
        this._help(f2,
            "「×」 marks are a design aid, typically used to draft a puzzle from a known solving " +
            "line. Keeping the mark under a new wall preserves that draft, since the wall itself " +
            "is not a light either; switching this off simply clears the mark there.");

        const f3 = this._fieldset(panel, "Cancelling the reference cell");
        this._help(f3,
            "Press 「Esc」, or pick 「Add/Del Rows/Cols ▾ → Clear the Reference Cell」. Neither " +
            "clashes with editing: right-click keeps its meaning (Switch the attribute, or mark 「×」).");
    }

    // ---------------- Clues & Determination ----------------
    _buildClues(panel) {
        const f = this._fieldset(panel, "Clue recounting under 「Lights First」");
        const cap = document.createElement("div");
        cap.className = "lib-sub";
        cap.textContent = "Recounting strategy:";
        f.appendChild(cap);
        for (const [val, label] of [
            ["ask", "Always ask when manually set clues are being covered (Default, Recommended)"],
            ["auto", "Always recount (Manually set clues may be covered) (No more reminder)"],
            ["keep", "Never recount (Manually set clues will be kept)"],
        ])
            this._radio(f, "set-recalc", val, label, S.clue_recalc === val,
                        () => this._setClueRecalc(val));

        const f2 = this._fieldset(panel, "Determination ① / ②");
        this._check(f2, "judge_include_hidden",
                    "Include fainter/hidden clues when doing determination ① / ②");
        this._help(f2,
            "v1.1.0 also applies the shortcut 「no usable clue at all + two adjoining Not Wall " +
            "cells ⇒ MULTIPLE SOLUTIONS」 before searching (on the triangular board 「adjoining」 " +
            "means sharing one of the 3 edges), and every determination now stops at a time " +
            "budget instead of hanging on a very large board.");
    }

    // ---------------- Files & Banks ----------------
    _buildFiles(panel) {
        const f1 = this._fieldset(panel, "Saving and overwriting");
        this._check(f1, "save_in_place",
                    "Save straight back into the opened file (Instead of always asking for a name)");
        this._help(f1,
            "When this is off, every save asks for a file name — the safe choice while trying " +
            "things out. When it is on, a board opened from a file is written back to it directly, " +
            "and only a brand-new board asks for a name.\n" +
            "In the browser this works for the Local Bank and for an External Bank folder the " +
            "browser is allowed to write to; a plain download cannot be overwritten.");

        const f2 = this._fieldset(panel, "Default file names");
        const cap = document.createElement("div");
        cap.className = "lib-sub";
        cap.textContent = "Prefix with the account:";
        f2.appendChild(cap);
        for (const [val, label] of [
            ["full", "Channel badge and user name   「AK-Acxis」 / 「G-Alice」 / 「Guest」"],
            ["name", "User name only   「Acxis」"],
            ["none", "No prefix"],
        ])
            this._radio(f2, "set-attribution", val, label, S.filename_attribution === val,
                        () => this._setFileOption("filename_attribution", val));
        this._check(f2, "filename_with_time", "Also put the date and the time in the name");
        this._help(f2,
            "Every name also carries a 6-character 「puzzle code」 that stands for the shareable " +
            "link, so the long URL never has to be a file name, and any file can still be traced " +
            "back to its link (「🔗 Share the Link ▾ → Puzzle code」).");

        // ---- Share links (the triangle-specific 「web_base_url」) ----
        const fs_ = this._fieldset(panel, "Share links");
        const capS = document.createElement("div");
        capS.className = "lib-sub";
        capS.textContent = "The address of the Akari_Triangle Designer web version:";
        fs_.appendChild(capS);
        const rowS = document.createElement("div");
        rowS.className = "dlg-btns lib-ext-row";
        const inpBase = document.createElement("input");
        inpBase.type = "text";
        inpBase.className = "dlg-input tb-name";
        inpBase.style.marginBottom = "0";
        inpBase.value = S.web_base_url || "";
        inpBase.placeholder = urlsModule() ? (urlsModule().pageBase() || "https://example.github.io/akari_tri") : "";
        rowS.appendChild(inpBase);
        const btnSaveBase = document.createElement("button");
        btnSaveBase.className = "dlg-btn";
        btnSaveBase.textContent = "Save";
        btnSaveBase.addEventListener("click", () => this._saveWebBase(inpBase.value));
        rowS.appendChild(btnSaveBase);
        fs_.appendChild(rowS);
        this._help(fs_,
            "Used to make share links complete. Leave it empty and every copied link points at " +
            "this very deployment (The address of the page you are on), or — when even that is " +
            "not usable, as on a file:// page — only the 「#tri/<columns>/<rows>/<body>」 fragment " +
            "is copied.\n" +
            "Fill it in (For example 「https://<your triangle web app>/」) and every copied link " +
            "becomes 「<address>/#tri/…」, ready to click, even when it is copied from a " +
            "different copy of this page.");
        const preview = document.createElement("div");
        preview.className = "dlg-help";
        preview.textContent = "Current link (Compact): " +
            (urlsModule() ? urlsModule().shortUrl(this.app.puzzle) : "");
        fs_.appendChild(preview);

        const f3 = this._fieldset(panel, "Banks");
        this._help(f3,
            "Akari Bank: stored in this browser (localStorage) — the destination of " +
            "「⚡ Save into Akari Bank」.\n" +
            "Akari Graph Bank: stored in this browser (IndexedDB); the External bank mode can " +
            "open a real folder when the browser supports the File System Access API.");
        const row = document.createElement("div");
        row.className = "dlg-btns";
        const b1 = document.createElement("button");
        b1.className = "dlg-btn";
        b1.textContent = "📚 Open the Akari Bank";
        b1.addEventListener("click", () => this.app.open_library());
        const b2 = document.createElement("button");
        b2.className = "dlg-btn";
        b2.textContent = "🖼 Open the Akari Graph Bank";
        b2.addEventListener("click", () => this.app.open_graph_bank());
        row.appendChild(b1);
        row.appendChild(b2);
        f3.appendChild(row);
    }

    // ---------------- Account ----------------
    _buildAccount(panel) {
        panel.innerHTML = "";
        const f = this._fieldset(panel, "The account in use");
        const A = window.AkariAccounts;
        const acc = this.app.account;
        const row = document.createElement("div");
        row.className = "account-row";
        const cv = document.createElement("canvas");
        cv.className = "avatar-badge account-avatar";
        row.appendChild(cv);
        drawAvatarBadge(cv, acc, 42);
        const info = document.createElement("div");
        info.className = "account-info";
        const name = document.createElement("div");
        name.className = "account-info-name";
        name.textContent = (A && typeof A.describe === "function")
            ? A.describe(acc) : (acc ? (acc.name || "Account") : "Guest (Not signed in)");
        info.appendChild(name);
        const sub = document.createElement("div");
        sub.className = "dlg-help";
        sub.textContent = "Every channel of the series shares one account vault, so the same " +
                          "sign-in works in Akari Designer and in Akari_Triangle Designer.";
        info.appendChild(sub);
        row.appendChild(info);
        f.appendChild(row);

        const row2 = document.createElement("div");
        row2.className = "dlg-btns";
        const mk = (text, fn) => {
            const b = document.createElement("button");
            b.className = "dlg-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            row2.appendChild(b);
            return b;
        };
        mk("Profile…", () => this.app.open_profile());
        mk("Switch account…", () => this.app.open_login());
        if (acc !== null) mk("Sign out", () => this.app.sign_out());
        f.appendChild(row2);
        if (!A) this._help(f, "The account layer is not available in this copy.");
    }

    refreshAccountTab() {
        if (this.accountPanel) this._buildAccount(this.accountPanel);
    }

    // ---------------- Applying ----------------
    _pickColor(key, color, sw) {
        // Color conflict check: prompt when a color is too close to another one
        const conflicts = color_conflicts(key, color);
        if (conflicts.length) {
            const names = Object.fromEntries(COLOR_KEYS);
            const lines = conflicts.map(([other, d]) =>
                ` · ${d < 1 ? "Exactly the same as" : "Very close to"} 「${names[other]}」`);
            dlgConfirm(
                "Too close colors",
                `After setting this color for 「${names[key]}」:\n    ${lines.join("\n")}\n, these elements may be difficult to distinguish.\nAre you sure to use the settings?`
            ).then(ok => {
                if (!ok) { sw.value = S.colors[S.theme][key]; return; }
                S.colors[S.theme][key] = color;
                this._applyOptions();
            });
            return;
        }
        S.colors[S.theme][key] = color;
        this._applyOptions();
    }

    _setClueRecalc(policy) {
        S.clue_recalc = policy;
        save_settings();
        const names = { ask: "Always ask when manually set clues are being covered",
                        auto: "Always recount", keep: "Never recount" };
        this.app.status(`Clues : ${names[policy]}.`);
    }

    _setFileOption(key, value) {
        S[key] = value;
        save_settings();
        this.app.status("File name setting saved: " +
            { full: "channel and user name", name: "user name only", none: "no prefix" }[value]);
    }

    _saveWebBase(value) {
        /* Persist the address of this web version (empty = the page's own
         * address, or the fragment form when that is not usable). */
        const newBase = String(value || "").trim();
        if (newBase === (S.web_base_url || "")) return;
        S.web_base_url = newBase;
        save_settings();
        this.app.status(newBase
            ? "Web version address saved: " + newBase + " (Share links will be complete)"
            : "Web version address cleared: share links point at this page, or are copied "
              + "as the 「#tri/…」 fragment.");
    }

    _resetColors() {
        S.colors[S.theme] = JSON.parse(JSON.stringify(THEMES[S.theme]));
        for (const [key, sw] of Object.entries(this.swatches))
            sw.value = S.colors[S.theme][key];
        this._applyOptions();
    }

    _setTheme(theme) {
        S.theme = theme;
        for (const [key, sw] of Object.entries(this.swatches))
            sw.value = S.colors[theme][key];
        this._applyOptions();
    }

    _applyOptions() {
        for (const [key, cb] of Object.entries(this.optVars)) S[key] = cb.checked;
        save_settings();
        this.app.applyThemeAll();
    }

    _close() {
        this.overlay.remove();
        this.app.settingsDlg = null;
    }
}

// ============================================================
// Account windows (port of akari_profile.py)
// ============================================================

class LoginWindow {
    /* Sign in through any of the channels, or continue as a Guest. */
    constructor(app, on_change = null) {
        this.app = app;
        this.on_change = on_change;
        this.vault = null;
        this._busy = false;
        this.channel = "internal";

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-login";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        this.box = box;

        const head = document.createElement("div");
        head.className = "login-head";
        const ht = document.createElement("div");
        ht.className = "dlg-title";
        ht.textContent = "Sign in —— Akari Designer Series";
        head.appendChild(ht);
        const hs = document.createElement("div");
        hs.className = "dlg-help";
        hs.textContent = "Choose a channel. The same account works in both Akari Designer and Akari_Triangle Designer.";
        head.appendChild(hs);
        box.appendChild(head);

        const body = document.createElement("div");
        body.className = "login-body";
        box.appendChild(body);
        const left = document.createElement("div");
        left.className = "channel-list";
        left.setAttribute("role", "listbox");
        body.appendChild(left);
        this.channelList = left;
        this.panel = document.createElement("div");
        this.panel.className = "login-panel";
        body.appendChild(this.panel);

        const foot = document.createElement("div");
        foot.className = "dlg-btns";
        const imp = document.createElement("button");
        imp.className = "dlg-btn";
        imp.textContent = "Import a profile code…";
        imp.addEventListener("click", () => this._import_code());
        const close = document.createElement("button");
        close.className = "dlg-btn";
        close.textContent = "Close";
        close.addEventListener("click", () => this._close());
        foot.appendChild(imp);
        foot.appendChild(close);
        box.appendChild(foot);
        dlgFinalize(box);
        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });

        this._load();
    }

    bringToFront() { bringOverlayToFront(this.overlay); }

    async _load() {
        const A = window.AkariAccounts;
        if (!A) return;
        try { this.vault = await A.loadVault(); } catch (e) { this.vault = null; }
        this._buildChannelList();
        this._showPanel();
    }

    _buildChannelList() {
        const A = window.AkariAccounts;
        this.channelList.innerHTML = "";
        this._channels = [];
        if (!A) return;
        for (const ch of A.OFFERED_CHANNELS || []) this._channels.push(ch);
        this._channels.push("guest");
        for (const ch of this._channels) {
            const info = _channel_info(ch);
            const isGuest = ch === "guest";
            const b = document.createElement("button");
            b.type = "button";
            b.className = "channel-item" + (ch === this.channel ? " selected" : "");
            b.dataset.ch = ch;
            const mark = (!isGuest && info.kind === "external" && A.providerReady
                          && A.providerReady(ch)) ? " ✔" : "";
            b.textContent = isGuest ? "Guest (Not signed in)" : info.label + mark;
            b.addEventListener("click", () => {
                this.channel = ch;
                [...this.channelList.children].forEach(x =>
                    x.classList.toggle("selected", x.dataset.ch === ch));
                this._showPanel();
            });
            this.channelList.appendChild(b);
        }
    }

    refreshAccounts() { this._load(); }

    _showPanel() {
        this.panel.innerHTML = "";
        if (this.channel === "guest") this._panel_guest();
        else if (_channel_info(this.channel).kind === "internal") this._panel_internal();
        else this._panel_external(this.channel);
    }

    // ---------------- Guest ----------------
    _panel_guest() {
        const h = document.createElement("div");
        h.className = "login-panel-title";
        h.textContent = "Continue as a Guest";
        this.panel.appendChild(h);
        const p = document.createElement("div");
        p.className = "login-panel-text";
        p.textContent =
            "Every function of the software is available to a Guest.\n" +
            "A Guest is shown with a dedicated default avatar, and the exported file names start " +
            "with 「Guest」 instead of a channel and a user name.\n\n" +
            "A Guest profile is not stored, so it cannot be kept between two launches.";
        this.panel.appendChild(p);
        const b = document.createElement("button");
        b.className = "dlg-btn primary";
        b.textContent = "Continue as a Guest";
        b.addEventListener("click", () => this._sign_in_guest());
        this.panel.appendChild(b);
    }

    async _sign_in_guest() {
        const A = window.AkariAccounts;
        try {
            await A.signInGuest(this.vault);
            this._done(null);
        } catch (e) {
            await dlgAlert("Sign in", String((e && e.message) || e));
        }
    }

    // ---------------- Internal channel ----------------
    _panel_internal() {
        const A = window.AkariAccounts;
        const h = document.createElement("div");
        h.className = "login-panel-title";
        h.textContent = "Akari Account (Internal Channel)";
        this.panel.appendChild(h);
        const p = document.createElement("div");
        p.className = "login-panel-text";
        p.textContent = "A user name and a password set for this software only. " +
                        "The password is kept only as a PBKDF2 hash in the account vault of this browser.";
        this.panel.appendChild(p);
        try {
            const warning = (A && typeof A.cryptoWarning === "function") ? A.cryptoWarning() : "";
            if (warning) {
                const w = document.createElement("div");
                w.className = "login-warn";
                w.textContent = warning;
                this.panel.appendChild(w);
            }
        } catch (e) { /* no warning available */ }
        const f = document.createElement("div");
        f.className = "login-form";
        this.panel.appendChild(f);
        const mk = (label, type) => {
            const row = document.createElement("div");
            row.className = "login-form-row";
            const l = document.createElement("label");
            l.textContent = label;
            const i = document.createElement("input");
            i.type = type;
            row.appendChild(l);
            row.appendChild(i);
            f.appendChild(row);
            return i;
        };
        this.e_user = mk("User name:", "text");
        this.e_pass = mk("Password:", "password");
        this.msg = document.createElement("div");
        this.msg.className = "login-error";
        this.panel.appendChild(this.msg);
        const btns = document.createElement("div");
        btns.className = "dlg-btns";
        const sign = document.createElement("button");
        sign.className = "dlg-btn primary";
        sign.textContent = "Sign in";
        sign.addEventListener("click", () => this._sign_in_internal());
        const create = document.createElement("button");
        create.className = "dlg-btn";
        create.textContent = "Create an account…";
        create.addEventListener("click", () => this._create_internal());
        btns.appendChild(sign);
        btns.appendChild(create);
        this.panel.appendChild(btns);
        this.e_user.addEventListener("keydown", (e) => { if (e.key === "Enter") this._sign_in_internal(); });
        this.e_pass.addEventListener("keydown", (e) => { if (e.key === "Enter") this._sign_in_internal(); });
        this.e_user.focus();
    }

    async _sign_in_internal() {
        const A = window.AkariAccounts;
        if (!A || this._busy) return;
        this._busy = true;
        this.msg.textContent = "";
        try {
            const acc = await A.signInInternal(this.vault, this.e_user.value, this.e_pass.value);
            this._busy = false;
            this._done(acc);
        } catch (e) {
            this._busy = false;
            this.msg.textContent = String((e && e.message) || e);
            bell();
        }
    }

    async _create_internal() {
        const A = window.AkariAccounts;
        if (!A) return;
        const name = this.e_user.value.trim();
        const pw = this.e_pass.value;
        if (!name || !pw) {
            this.msg.textContent = "Fill in a user name and a password first.";
            return;
        }
        const confirm = await this._ask_password(name);
        if (confirm === null) return;
        if (confirm !== pw) {
            await dlgAlert("Create an Akari Account", "The two passwords are not the same.");
            return;
        }
        try {
            const acc = await A.createInternal(this.vault, name, pw);
            this._done(acc);
        } catch (e) {
            await dlgAlert("Create an Akari Account", String((e && e.message) || e));
        }
    }

    _ask_password(name) {
        return new Promise((resolve) => {
            const ov = document.createElement("div");
            ov.className = "dlg-overlay";
            const box = document.createElement("div");
            box.className = "dlg-box";
            const h = document.createElement("div");
            h.className = "dlg-title";
            h.textContent = "Create an Akari Account";
            box.appendChild(h);
            const p = document.createElement("div");
            p.className = "dlg-msg";
            p.textContent = `User name: 「${name}」\n\nThe account is kept in this browser's account vault, and is shared with Akari_Triangle Designer.`;
            box.appendChild(p);
            const lab = document.createElement("label");
            lab.className = "login-form-row";
            lab.textContent = "Repeat the password:";
            const inp = document.createElement("input");
            inp.type = "password";
            lab.appendChild(inp);
            box.appendChild(lab);
            const bar = document.createElement("div");
            bar.className = "dlg-btns";
            const cancel = document.createElement("button");
            cancel.className = "dlg-btn";
            cancel.textContent = "Cancel";
            const create = document.createElement("button");
            create.className = "dlg-btn primary";
            create.textContent = "Create";
            const close = (v) => {
                document.removeEventListener("keydown", onKey, true);
                ov.remove();
                resolve(v);
            };
            const onKey = (e) => {
                if (e.key === "Escape") { e.stopPropagation(); close(null); }
                if (e.key === "Enter" && e.target === inp) { e.stopPropagation(); close(inp.value); }
            };
            document.addEventListener("keydown", onKey, true);
            cancel.addEventListener("click", () => close(null));
            create.addEventListener("click", () => close(inp.value));
            bar.appendChild(cancel);
            bar.appendChild(create);
            box.appendChild(bar);
            dlgFinalize(box);
            ov.appendChild(box);
            document.body.appendChild(ov);
            ov.style.zIndex = overlayZ();
            inp.focus();
        });
    }

    // ---------------- External channels ----------------
    _panel_external(ch) {
        const A = window.AkariAccounts;
        const info = _channel_info(ch);
        const h = document.createElement("div");
        h.className = "login-panel-title";
        h.textContent = `${info.label} account`;
        this.panel.appendChild(h);
        const p = document.createElement("div");
        p.className = "login-panel-text";
        p.textContent = "Sign in with the account you already have there. This software never sees " +
                        "that password: the channel returns only your public name and avatar.\n\n" +
                        "The user name and the avatar of such an account are taken from the channel, " +
                        "so they cannot be edited here; the avatar, gender and birthday inside this " +
                        "software can still be changed.";
        this.panel.appendChild(p);
        const ready = !!(A && A.providerReady && A.providerReady(ch));
        if (!ready) {
            const warn = document.createElement("div");
            warn.className = "login-warn";
            warn.textContent = `\nNot available yet: this copy has no application id registered for ${info.label}.\n` +
                               "The channel is fully implemented; it only waits for the id that the " +
                               "provider issues to the owner of the software.";
            this.panel.appendChild(warn);
        }
        this._status = document.createElement("div");
        this._status.className = "login-status";
        this.panel.appendChild(this._status);
        const b = document.createElement("button");
        b.className = "dlg-btn primary";
        b.textContent = `Continue with ${info.label}`;
        b.disabled = !ready;
        b.addEventListener("click", () => this._external(ch));
        this.panel.appendChild(b);
    }

    async _external(ch) {
        const A = window.AkariAccounts;
        if (!A || this._busy) return;
        this._busy = true;
        this._status.textContent = `Opening the ${_channel_info(ch).label} sign-in page in your browser…`;
        try {
            const res = await A.beginExternalLogin(ch);
            this._busy = false;
            if (res && res.channel) { this._done(res); return; }
            if (res && res.subject) {
                const acc = A.linkExternal(this.vault, ch, res.subject, res.name, res.avatar || "");
                this._done(acc);
                return;
            }
            this._status.textContent = "The sign-in page has been opened in this browser. Finish it there, " +
                                       "then come back: the page will continue automatically.";
        } catch (e) {
            this._busy = false;
            this._status.textContent = "";
            await dlgAlert("Sign in", String((e && e.message) || e));
        }
    }

    // ---------------- Import / finish ----------------
    async _import_code() {
        const A = window.AkariAccounts;
        const text = await dlgTextPrompt(
            "Import a profile code",
            "Paste the profile code you copied on the other device (Or in the Web version).\n" +
            "It carries an outside-channel profile only; an Akari Account is signed in with its password instead.");
        if (!text) return;
        try {
            const acc = await A.importSnapshot(this.vault, text);
            this._done(acc);
        } catch (e) {
            await dlgAlert("Import a profile code", String((e && e.message) || e));
        }
    }

    _done(acc) {
        if (this.on_change) this.on_change(acc);
        this._close();
    }

    _close() {
        this.overlay.remove();
        this.app.loginWin = null;
    }
}

class ProfileWindow {
    /* Everything about the current user, in one window: the avatar, the name,
     * the gender, the birthday, switching the account, signing out and
     * deregistering (quest item 1.(3)). */
    constructor(app, on_change = null) {
        this.app = app;
        this.on_change = on_change;
        this.vault = null;
        this.account = null;
        this._avatar = { colour: "", initial: "", image: "" };

        const ov = document.createElement("div");
        ov.className = "dlg-overlay";
        this.overlay = ov;
        const box = document.createElement("div");
        box.className = "dlg-box dlg-profile";
        ov.appendChild(box);
        document.body.appendChild(ov);
        ov.style.zIndex = overlayZ();
        this.box = box;

        const h = document.createElement("div");
        h.className = "dlg-title";
        h.textContent = "Profile";
        box.appendChild(h);

        const top = document.createElement("div");
        top.className = "account-row";
        box.appendChild(top);
        this.avatarCv = document.createElement("canvas");
        this.avatarCv.className = "avatar-badge profile-avatar";
        top.appendChild(this.avatarCv);
        const box2 = document.createElement("div");
        box2.className = "account-info";
        this.nameLabel = document.createElement("div");
        this.nameLabel.className = "account-info-name";
        this.channelLabel = document.createElement("div");
        this.channelLabel.className = "dlg-help";
        box2.appendChild(this.nameLabel);
        box2.appendChild(this.channelLabel);
        top.appendChild(box2);

        const form = document.createElement("fieldset");
        form.className = "dlg-fieldset";
        form.innerHTML = "<legend>Profile</legend>";
        box.appendChild(form);

        const mkRow = (label) => {
            const row = document.createElement("div");
            row.className = "login-form-row profile-form-row";
            const l = document.createElement("label");
            l.textContent = label;
            row.appendChild(l);
            form.appendChild(row);
            return row;
        };
        const r1 = mkRow("User name:");
        this.eName = document.createElement("input");
        this.eName.type = "text";
        this.eName.maxLength = 24;
        r1.appendChild(this.eName);
        this.nameNote = document.createElement("div");
        this.nameNote.className = "dlg-help";
        form.appendChild(this.nameNote);

        const r2 = mkRow("Gender:");
        this.vGender = document.createElement("select");
        this.vGender.className = "dlg-select";
        const A = window.AkariAccounts;
        for (const g of (A && A.GENDERS) || ["Not specified"])
            this.vGender.appendChild(new Option(g, g));
        r2.appendChild(this.vGender);

        const r3 = mkRow("Birthday:");
        this.eBirthday = document.createElement("input");
        this.eBirthday.type = "text";
        this.eBirthday.placeholder = "YYYY-MM-DD, or MM-DD";
        this.eBirthday.maxLength = 10;
        r3.appendChild(this.eBirthday);
        const bdNote = document.createElement("div");
        bdNote.className = "dlg-help";
        bdNote.textContent = "(YYYY-MM-DD, or MM-DD if the year is private)";
        form.appendChild(bdNote);

        const av = document.createElement("div");
        av.className = "profile-avatar-tools";
        form.appendChild(av);
        const avLabel = document.createElement("span");
        avLabel.textContent = "Avatar:";
        av.appendChild(avLabel);
        const mkBtn = (text, fn) => {
            const b = document.createElement("button");
            b.className = "dlg-btn";
            b.textContent = text;
            b.addEventListener("click", fn);
            av.appendChild(b);
            return b;
        };
        this.btnColour = mkBtn("Another colour", () => this._cycle_colour());
        this.btnInitial = mkBtn("Use the initial", () => this._use_initial());
        this.btnPicture = mkBtn("Choose a picture…", () => this._pick_picture());
        this.btnClearPic = mkBtn("Remove the picture", () => this._clear_picture());

        const btns = document.createElement("div");
        btns.className = "dlg-btns profile-btns";
        box.appendChild(btns);
        const mk = (text, fn, cls = "") => {
            const b = document.createElement("button");
            b.className = "dlg-btn " + cls;
            b.textContent = text;
            b.addEventListener("click", fn);
            btns.appendChild(b);
            return b;
        };
        this.btnSave = mk("Save", () => this._save(), "primary");
        this.btnSwitch = mk("Switch account…", () => this.app.open_login());
        this.btnSignOut = mk("Sign out", () => this._sign_out());
        this.btnDelete = mk("Deregister this account…", () => this._delete());
        this.btnCode = mk("Copy the profile code", () => this._export_code());
        const close = document.createElement("button");
        close.className = "dlg-btn";
        close.textContent = "Close";
        close.addEventListener("click", () => this._close());
        btns.appendChild(close);
        dlgFinalize(box);
        ov.addEventListener("mousedown", (e) => { if (e.target === ov) this._close(); });

        this._load();
    }

    bringToFront() { bringOverlayToFront(this.overlay); }

    async _load() {
        const A = window.AkariAccounts;
        if (!A) return;
        try {
            this.vault = await A.loadVault();
            this.account = A.currentAccount ? A.currentAccount(this.vault) : null;
        } catch (e) { this.account = null; }
        this._load_fields();
    }

    reload() { this._load(); }

    _load_fields() {
        const A = window.AkariAccounts;
        const acc = this.account;
        if (acc) {
            this._avatar = Object.assign({ colour: "", initial: "", image: "", remote: "" }, acc.avatar || {});
        } else {
            this._avatar = { colour: "", initial: "", image: "", remote: "" };
        }
        this._refresh_preview();
        if (!acc) {
            this.nameLabel.textContent = "Guest";
            this.channelLabel.textContent = "Not signed in — a Guest can use everything, but nothing is stored.";
            this.eName.value = "";
            this.eName.disabled = true;
            this.nameNote.textContent = "Sign in to have a profile.";
            this.vGender.value = "Not specified";
            this.eBirthday.value = "";
            this.btnSave.disabled = true;
        } else {
            this.nameLabel.textContent = (A && A.displayName) ? A.displayName(acc) : (acc.name || "Account");
            const created = acc.created ? new Date(acc.created * 1000) : null;
            const ymd = created && !isNaN(created) ? created.toISOString().slice(0, 10) : "";
            this.channelLabel.textContent =
                `Channel: ${(A && A.channelLabel) ? A.channelLabel(A.channelOf(acc)) : acc.channel}` +
                (ymd ? `　·　in use since ${ymd}` : "");
            const editable = (A && A.canRename) ? A.canRename(acc) : acc.channel === "internal";
            this.eName.disabled = !editable;
            this.eName.value = acc.name || "";
            this.nameNote.textContent = editable ? "" :
                "The user name follows the outside account, so it can only be changed there. " +
                "Everything else here is free to change.";
            this.vGender.value = acc.gender || "Not specified";
            this.eBirthday.value = acc.birthday || "";
            this.btnSave.disabled = false;
        }
        for (const b of [this.btnColour, this.btnInitial, this.btnPicture, this.btnClearPic])
            b.disabled = !acc;
        this.btnSignOut.disabled = !acc;
        this.btnDelete.disabled = !acc;
        this.btnCode.disabled = !acc;
    }

    _refresh_preview() {
        const acc = this.account;
        const preview = acc ? Object.assign({}, acc, { avatar: this._avatar }) : null;
        drawAvatarBadge(this.avatarCv, preview, 64);
    }

    _require_account() {
        if (!this.account) {
            dlgAlert("Profile", "Sign in to have a profile.");
            return false;
        }
        return true;
    }

    _cycle_colour() {
        if (!this._require_account()) return;
        const A = window.AkariAccounts;
        const palette = (A && A.AVATAR_COLOURS) || ["#1E88E5"];
        const cur = this._avatar.colour;
        let i = palette.indexOf(cur);
        this._avatar.colour = palette[(i + 1) % palette.length];
        this._avatar.image = "";
        this._avatar.remote = "";
        this._refresh_preview();
    }

    _use_initial() {
        if (!this._require_account()) return;
        const name = (window.AkariAccounts && AkariAccounts.displayName)
            ? AkariAccounts.displayName(this.account) : (this.account.name || "?");
        this._avatar.initial = (name.slice(0, 1) || "?").toUpperCase();
        this._avatar.image = "";
        this._avatar.remote = "";
        this._refresh_preview();
    }

    _pick_picture() {
        if (!this._require_account()) return;
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = "image/png,image/gif,image/jpeg,image/webp";
        inp.addEventListener("change", async () => {
            const f = inp.files && inp.files[0];
            if (!f) return;
            try {
                const A = window.AkariAccounts;
                let url;
                if (A && typeof A.avatarFromFile === "function") {
                    url = await A.avatarFromFile(f, 96);
                } else {
                    url = await new Promise((resolve, reject) => {
                        const r = new FileReader();
                        r.onload = () => resolve(String(r.result));
                        r.onerror = () => reject(new Error("This picture cannot be read."));
                        r.readAsDataURL(f);
                    });
                }
                this._avatar.image = url;
                this._avatar.remote = "";
                this._refresh_preview();
            } catch (e) {
                await dlgAlert("Choose an avatar picture", String((e && e.message) || e));
            }
        });
        document.body.appendChild(inp);
        inp.addEventListener("change", () => setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 0));
        inp.click();
        setTimeout(() => { try { inp.remove(); } catch (e) { /* ignore */ } }, 120000);
    }

    _clear_picture() {
        if (!this._require_account()) return;
        this._avatar.image = "";
        this._avatar.remote = "";
        this._refresh_preview();
    }

    async _save() {
        const A = window.AkariAccounts;
        if (!this.account) {
            await dlgAlert("Profile", "A Guest has no profile to save.");
            return;
        }
        try {
            await A.updateProfile(this.vault, this.account, {
                name: this.eName.disabled ? this.account.name : this.eName.value,
                gender: this.vGender.value,
                birthday: this.eBirthday.value,
                avatar: this._avatar,
                image: this._avatar.image,
            });
        } catch (e) {
            await dlgAlert("Profile", String((e && e.message) || e));
            return;
        }
        await this._reload_all();
        await dlgAlert("Profile", "Saved.");
    }

    async _reload_all() {
        const A = window.AkariAccounts;
        try {
            this.vault = await A.loadVault();
            this.account = A.currentAccount ? A.currentAccount(this.vault) : null;
        } catch (e) { /* keep */ }
        this._load_fields();
        if (this.on_change) this.on_change(this.account);
    }

    async _sign_out() {
        if (!this.account) return;
        if (!await dlgConfirm("Sign out", "Sign out of this account?\nThe account itself is kept, and you can sign in again."))
            return;
        try { await window.AkariAccounts.signOut(this.vault); } catch (e) { /* ignore */ }
        await this._reload_all();
    }

    async _delete() {
        const A = window.AkariAccounts;
        const acc = this.account;
        if (!acc) {
            await dlgAlert("Deregister", "A Guest has nothing to deregister.");
            return;
        }
        if (A.isExternal(acc)) {
            await dlgAlert(
                "Deregister",
                `This is a 「${A.channelLabel(A.channelOf(acc))}」 account.\n` +
                "It belongs to that outside channel, so it cannot be deregistered inside this software.\n" +
                "Sign out instead; the account disappears here by itself once it is deleted at the channel.");
            return;
        }
        if (!await dlgConfirm(
                "Deregister",
                `Deregister 「${A.displayName(acc)}」?\n\n` +
                "The account and its profile are removed from this computer. The puzzles already " +
                "exported are not affected, but the account cannot be recovered."))
            return;
        try { await A.deleteAccount(this.vault, acc); } catch (e) {
            await dlgAlert("Deregister", String((e && e.message) || e));
            return;
        }
        await this._reload_all();
    }

    async _export_code() {
        const A = window.AkariAccounts;
        if (!this.account) {
            await dlgAlert("Profile code", "Sign in first.");
            return;
        }
        const token = A.exportSnapshot(this.account);
        if (!token) {
            await dlgAlert("Profile code", "There is nothing to carry.");
            return;
        }
        const copied = await copyText(token);
        await dlgAlert(
            "Profile code",
            (copied ? "The profile code has been copied.\n" : "The profile code is:\n\n" + token + "\n\n") +
            "Paste it in the Web version (Or on another device) with 「Import a profile code」.\n\n" +
            "It carries the name, the avatar, the gender and the birthday of an outside-channel " +
            "profile only. An Akari Account is signed in with its password instead.");
    }

    _close() {
        this.overlay.remove();
        this.app.profileWin = null;
    }
}
