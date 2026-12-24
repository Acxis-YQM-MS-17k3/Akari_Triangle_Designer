/* Akari Designer Series 2.0.0 — shared web interaction and gallery layer. */
(function () {
"use strict";
const triangular = /Triangle/i.test(document.title);
const ACTIONS = ["0", "1", "2", "3"].concat(triangular ? [] : ["4"], ["wall", "hole", "light", "mark", "white"]);
const LABELS = { "0":"Clue 0", "1":"Clue 1", "2":"Clue 2", "3":"Clue 3", "4":"Clue 4",
    wall:"Wall without a clue", hole:"Hole", light:"Light", mark:"× mark", white:"Plain white cell" };
const DEFAULTS = { "0":"0", "1":"1", "2":"2", "3":"3", wall:"W", hole:"H", light:"L", mark:"N", white:"O" };
if (!triangular) DEFAULTS["4"] = "4";
S.shortcut_enabled = S.shortcut_enabled !== false;
S.light_animation = S.light_animation !== false;
S.guide_enabled = S.guide_enabled !== false;
S.shortcut_keys = S.shortcut_keys || {};
for (const a of ACTIONS) if (typeof S.shortcut_keys[a] !== "string" || S.shortcut_keys[a].length !== 1) S.shortcut_keys[a] = DEFAULTS[a];
S.toolbar_folds = S.toolbar_folds || {};
S.online_api_base = S.online_api_base || "http://127.0.0.1:8765";
S.online_session = S.online_session || "";
S.online_user = S.online_user || null;

function applyShortcut(app, action) {
    if (!app || !ACTIONS.includes(action)) return false;
    if (app.anchor === null) { app.status("Select a Reference Cell before using keyboard editing."); bell(); return true; }
    if (app._edit_locked("Keyboard editing")) return true;
    const cell = app.anchor.slice(), [r, c] = cell, p = app.puzzle, key = RC(r, c);
    if (action === "light") {
        if (!p.lights.has(key)) app._toggle_light(cell);
        return true;
    }
    if (action === "mark") {
        if (!app.marks.has(key)) app._toggle_mark(cell);
        return true;
    }
    const desired = action === "wall" ? "swall" : action === "hole" ? "shole" : action === "white" ? "swhite" : "s" + action;
    const pre = app._cell_state(r, c);
    let changed = pre !== desired;
    if (desired === "swhite") changed = changed || p.lights.has(key) || app.marks.has(key);
    if (desired === "shole") changed = changed || app.marks.has(key);
    if (!changed) return true;
    app._push_undo("Keyboard: " + LABELS[action]);
    for (const rc of app._sym_targets(cell, pre)) {
        app._apply_state(rc, desired);
        const k2 = RC(...rc), [rr, cc] = rc;
        if (desired === "swhite" || desired === "shole") app.marks.delete(k2);
        if (desired === "swhite") p.lights.delete(k2);
        if (app.paradigm === "lights") {
            for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
                const nr = rr + dr, nc = cc + dc;
                if (nr >= 0 && nr < p.rows && nc >= 0 && nc < p.cols) app._update_clue(nr, nc);
            }
        }
    }
    app._mark_unverified(); app._redraw();
    app.status(`${LABELS[action]} set at (${r + 1},${c + 1}).`);
    return true;
}

function typingTarget(t) {
    return t && ((t.tagName === "INPUT" && !["checkbox","radio","range","button"].includes(t.type)) ||
        t.tagName === "TEXTAREA" || t.isContentEditable);
}

function installKeyboard(app) {
    document.addEventListener("keydown", e => {
        if (!S.shortcut_enabled || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) return;
        if (document.querySelector(".dlg-overlay,.solve-overlay")) return;
        const key = String(e.key || "").toUpperCase();
        const action = ACTIONS.find(a => String(S.shortcut_keys[a]).toUpperCase() === key);
        if (!action) return;                    // unrelated keys have no feedback
        e.preventDefault(); applyShortcut(app, action);
    });

    const panel = document.createElement("section");
    panel.id = "v200KeyPanel"; panel.className = "v200-key-panel"; panel.hidden = true;
    const head = document.createElement("div"); head.className = "v200-key-head";
    const title = document.createElement("strong"); title.textContent = "Reference Cell keys";
    const close = document.createElement("button"); close.type = "button"; close.textContent = "Close";
    close.addEventListener("click", () => { panel.hidden = true; });
    head.append(title, close); panel.appendChild(head);
    const input = document.createElement("input");
    input.id = "v200MobileInput"; input.type = "text"; input.autocomplete = "off";
    input.autocapitalize = "characters"; input.spellcheck = false;
    input.placeholder = "Tap here, then use the system keyboard";
    input.setAttribute("aria-label", "Reference Cell keyboard input");
    input.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const key = String(e.key || "").toUpperCase();
        const action = ACTIONS.find(a => String(S.shortcut_keys[a]).toUpperCase() === key);
        if (!action) { if (key.length === 1) e.preventDefault(); return; }
        e.preventDefault(); e.stopPropagation();
        applyShortcut(app, action); input.value = "";
    });
    input.addEventListener("input", () => {
        const chars = Array.from(input.value.toUpperCase());
        for (const ch of chars) {
            const action = ACTIONS.find(a => String(S.shortcut_keys[a]).toUpperCase() === ch);
            if (action) applyShortcut(app, action);
        }
        input.value = "";
    });
    panel.appendChild(input);
    const grid = document.createElement("div"); grid.className = "v200-key-grid";
    for (const action of ACTIONS) {
        const b = document.createElement("button"); b.type = "button";
        b.textContent = `${S.shortcut_keys[action]} · ${action === "white" ? "White" : LABELS[action]}`;
        b.addEventListener("click", () => applyShortcut(app, action)); grid.appendChild(b);
    }
    panel.appendChild(grid); document.body.appendChild(panel);
    const toggle = document.createElement("button");
    toggle.id = "btnKeypad"; toggle.type = "button"; toggle.className = "tb-btn v200-key-toggle";
    toggle.textContent = "Keys"; toggle.title = "Reference Cell keyboard (mobile compatible)";
    toggle.addEventListener("click", () => {
        panel.hidden = !panel.hidden;
        if (!panel.hidden) setTimeout(() => input.focus(), 0);
    });
    const edit = document.getElementById("editRow");
    if (edit && edit.parentNode) edit.parentNode.insertBefore(toggle, edit.nextSibling);
}

function patchSettings(app) {
    const board = SettingsDialog.prototype._buildBoard;
    SettingsDialog.prototype._buildBoard = function (panel) {
        board.call(this, panel);
        const f = this._fieldset(panel, "Reference Cell keyboard shortcuts");
        this._check(f, "shortcut_enabled", "Enable keyboard editing (Default: on)");
        this._help(f, "Text fields keep ordinary typing. On a phone, open Keys and tap its input to summon the system keyboard.");
        const grid = document.createElement("div"); grid.className = "v200-rebind-grid"; f.appendChild(grid);
        const buttons = new Map();
        const refresh = () => {
            for (const a of ACTIONS) if (buttons.has(a)) buttons.get(a).textContent = `${LABELS[a]}: ${S.shortcut_keys[a]}`;
        };
        for (const a of ACTIONS) {
            const b = document.createElement("button"); b.type = "button"; b.className = "dlg-btn";
            b.addEventListener("click", () => {
                const old = S.shortcut_keys[a]; b.textContent = `${LABELS[a]}: press a key…`;
                const capture = e => {
                    if (e.ctrlKey || e.metaKey || e.altKey) return;
                    const key = String(e.key || "").toUpperCase();
                    if (key.length !== 1) { e.preventDefault(); return; }
                    e.preventDefault(); e.stopImmediatePropagation();
                    for (const other of ACTIONS) if (other !== a && S.shortcut_keys[other] === key) S.shortcut_keys[other] = old;
                    S.shortcut_keys[a] = key; save_settings();
                    document.removeEventListener("keydown", capture, true); refresh();
                    document.querySelectorAll("#v200KeyPanel .v200-key-grid button").forEach((el, i) => {
                        const action = ACTIONS[i]; el.textContent = `${S.shortcut_keys[action]} · ${action === "white" ? "White" : LABELS[action]}`;
                    });
                };
                document.addEventListener("keydown", capture, true);
            });
            buttons.set(a, b); grid.appendChild(b);
        }
        const reset = document.createElement("button"); reset.type = "button"; reset.className = "dlg-btn";
        reset.textContent = "Restore default keys";
        reset.addEventListener("click", () => { S.shortcut_keys = { ...DEFAULTS }; save_settings(); refresh(); });
        f.appendChild(reset); refresh();
    };
    const appearance = SettingsDialog.prototype._buildAppearance;
    SettingsDialog.prototype._buildAppearance = function (panel) {
        appearance.call(this, panel);
        const f = this._fieldset(panel, "Motion and Lumi, the gallery guide");
        this._check(f, "light_animation", "Propagate new illumination cell by cell");
        this._check(f, "guide_enabled", "Show Lumi, the draggable guide and desktop pet");
        const guide = this.optVars.guide_enabled;
        if (guide) guide.addEventListener("change", () => setTimeout(() => toggleGuide(S.guide_enabled), 0));
        const online = this._fieldset(panel, "Online Mode and Akari Plaza");
        this._help(online, "Offline Mode is the default. Connect only when you want public plaza features; local banks never upload automatically.");
        const row = document.createElement("div"); row.className = "plaza-actions";
        const b = document.createElement("button"); b.type = "button"; b.className = "dlg-btn";
        b.textContent = triangular ? "Open Akari_Triangle Plaza" : "Open Akari Plaza";
        b.addEventListener("click", () => new PlazaDialog(app, triangular ? "triangle" : "square"));
        row.appendChild(b); online.appendChild(row);
        const baseLabel = document.createElement("label"); baseLabel.className = "plaza-base-label";
        baseLabel.textContent = "Server address";
        const base = document.createElement("input"); base.value = S.online_api_base;
        base.addEventListener("change", () => { S.online_api_base = base.value.trim(); save_settings(); });
        baseLabel.appendChild(base); online.appendChild(baseLabel);
    };
}

function installFolds() {
    const names = ["Board", "Edit", "Checks", "Files", "Play"];
    document.querySelectorAll("#toolbar > .tb-row").forEach((row, i) => {
        if (row.querySelector(":scope > .v200-fold")) return;
        const name = names[i] || "Tools", key = "row" + i;
        const b = document.createElement("button"); b.type = "button";
        b.className = "tb-btn v200-fold"; b.textContent = name + " ▾";
        b.setAttribute("aria-expanded", String(!S.toolbar_folds[key]));
        row.insertBefore(b, row.firstChild);
        const apply = () => {
            const folded = !!S.toolbar_folds[key];
            for (const child of row.children) if (child !== b) child.hidden = folded;
            b.textContent = name + (folded ? " ▸" : " ▾");
            b.setAttribute("aria-expanded", String(!folded));
        };
        b.addEventListener("click", () => { S.toolbar_folds[key] = !S.toolbar_folds[key]; save_settings(); apply(); });
        apply();
    });
}

const TIPS = [
    "Click a cell to make it the Reference Cell.",
    "Rebind shortcuts in Settings → Board & Editing.",
    "Fold a toolbar group when the board needs more room.",
    "New illumination travels outwards from the lamp.",
    "Drag me anywhere. Use the × to hide me; Settings brings me back.",
    "Plaza uploads are public copies; your local bank stays private.",
];
let lumi = null;
function toggleGuide(show) {
    if (lumi) { lumi.remove(); lumi = null; }
    if (!show) return;
    lumi = document.createElement("aside"); lumi.className = "v200-lumi"; lumi.dataset.pose = "idle";
    lumi.setAttribute("aria-label", "Lumi, the draggable gallery guide");
    const bubble = document.createElement("button"); bubble.type = "button"; bubble.className = "v200-lumi-tip";
    bubble.textContent = TIPS[0];
    const close = document.createElement("button"); close.type = "button"; close.className = "v200-lumi-close";
    close.textContent = "×"; close.title = "Hide Lumi";
    close.addEventListener("click", e => { e.stopPropagation(); S.guide_enabled = false; save_settings(); toggleGuide(false); });
    const art = document.createElement("div"); art.className = "v200-lumi-art";
    art.innerHTML = `<svg viewBox="0 0 120 132" role="img" aria-label="Lumi"><path class="hood" d="M30 57 Q30 17 60 12 Q90 17 90 57Z"/><circle class="face" cx="60" cy="48" r="25"/><path class="eye left" d="M47 46h5"/><path class="eye right" d="M68 46h5"/><path class="smile" d="M51 57q9 9 18 0"/><path class="body" d="M35 69h50l10 49H25Z"/><path class="arm arm-left" d="M37 76L17 94"/><path class="arm arm-right" d="M83 76l20 18"/><path class="leg leg-left" d="M46 116l-4 12"/><path class="leg leg-right" d="M74 116l4 12"/><text x="60" y="94" text-anchor="middle">Lumi</text></svg>`;
    lumi.append(bubble, close, art); document.body.appendChild(lumi);
    const pos = S.guide_position;
    lumi.style.left = (pos && Number.isFinite(pos.x) ? pos.x : Math.max(8, innerWidth - 202)) + "px";
    lumi.style.top = (pos && Number.isFinite(pos.y) ? pos.y : Math.max(70, innerHeight - 250)) + "px";
    let tip = 0, drag = null, moved = false;
    lumi.addEventListener("pointerdown", e => {
        if (e.target === close || e.target === bubble) return;
        drag = { x:e.clientX, y:e.clientY, left:lumi.offsetLeft, top:lumi.offsetTop }; moved = false;
        lumi.setPointerCapture(e.pointerId); lumi.dataset.pose = "walk";
    });
    lumi.addEventListener("pointermove", e => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        lumi.style.left = Math.max(0, Math.min(innerWidth - lumi.offsetWidth, drag.left + dx)) + "px";
        lumi.style.top = Math.max(0, Math.min(innerHeight - lumi.offsetHeight, drag.top + dy)) + "px";
    });
    lumi.addEventListener("pointerup", () => {
        drag = null; lumi.dataset.pose = "idle";
        S.guide_position = { x:lumi.offsetLeft, y:lumi.offsetTop }; save_settings();
    });
    bubble.addEventListener("click", () => { tip = (tip + 1) % TIPS.length; bubble.textContent = TIPS[tip]; lumi.dataset.pose = "point"; });
    const clamp = () => {
        if (!lumi) return;
        lumi.style.left = Math.max(0, Math.min(innerWidth - lumi.offsetWidth, lumi.offsetLeft)) + "px";
        lumi.style.top = Math.max(0, Math.min(innerHeight - lumi.offsetHeight, lumi.offsetTop)) + "px";
    };
    window.addEventListener("resize", clamp);
    clamp();
}

function installPlaza(app) {
    const b = document.getElementById("btnPlaza");
    if (b) b.addEventListener("click", () => new PlazaDialog(app, triangular ? "triangle" : "square"));
}

function patchMotion() {
    const proto = BoardView.prototype;
    const originalBuild = proto.build, originalRedraw = proto.redraw;
    proto.build = function (p) {
        this._v200Prev = null; this._v200PrevLights = null; this._v200Wave = null;
        return originalBuild.call(this, p);
    };
    proto._lightAlpha = function (key) {
        const wave = this._v200Wave;
        if (!wave || this._flashMap.has(key)) return 1;
        const elapsed = performance.now() - wave.start - (wave.delays.get(key) || 0);
        return Math.max(0, Math.min(1, elapsed / 180));
    };
    proto.redraw = function (opts = null) {
        const p = this.puzzle;
        let lit = null;
        if (p) {
            lit = p.lit_info();
            const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            if (S.light_animation && !reduced && this._v200Prev && this._v200PrevLights) {
                const added = [...p.lights].filter(k => !this._v200PrevLights.has(k));
                const fresh = [...lit].filter(([k]) => !this._v200Prev.has(k)).map(([k]) => k);
                if (added.length && fresh.length) {
                    const delays = new Map();
                    for (const key of fresh) {
                        const [r,c] = unRC(key);
                        const d = Math.min(...added.map(source => { const [sr,sc] = unRC(source); return Math.abs(sr-r) + Math.abs(sc-c); }));
                        delays.set(key, Math.min(420, d * 34));
                    }
                    this._v200Wave = { start:performance.now(), delays };
                }
            }
        }
        const result = originalRedraw.call(this, opts);
        if (p) {
            this._v200Prev = lit; this._v200PrevLights = new Set(p.lights);
            if (this._v200Wave) {
                const wave = this._v200Wave;
                if (performance.now() - wave.start < 650 && !this._v200Frame) {
                    this._v200Frame = requestAnimationFrame(() => { this._v200Frame = null; this.redraw(); });
                } else if (performance.now() - wave.start >= 650) this._v200Wave = null;
            }
        }
        return result;
    };
}

function init() {
    const app = window.app;
    if (!app) return;
    installKeyboard(app); patchSettings(app); installFolds(); installPlaza(app); patchMotion();
    // The app was constructed before this extension's DOMContentLoaded hook;
    // seed the light state so the very first newly placed lamp also animates.
    if (app.board && app.puzzle) {
        app.board._v200Prev = app.puzzle.lit_info();
        app.board._v200PrevLights = new Set(app.puzzle.lights);
    }
    if (S.guide_enabled) toggleGuide(true);
}
window.addEventListener("DOMContentLoaded", init);
window.AkariV200 = { applyShortcut, ACTIONS, LABELS };
})();
