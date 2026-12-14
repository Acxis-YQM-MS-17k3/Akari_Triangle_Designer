/* app.js —— Akari_Triangle Designer · Main Program Layer
 * (Web port of aktri_app.py v1.1.0)
 * Main window (Design Mode) and entrance of the web app.
 * Triangular-grid variant of Akari: every cell is an equilateral triangle,
 * a lamp illuminates along 3 straight lines (6 directions), and wall clues
 * count the lights on the 3 edge-adjacent cells (clues range 0~3, never 4).
 *   · 2 Design Approaches: Lights First(以灯定数) / Clues First(以数验题)
 *   · Attribute of cells (0/1/2/3/No Clue/Not Wall & Hole)
 *   · 「×」 marks (Design aid), Reference cell, Symmetry options,
 *     Flip the Board, Undo (Ctrl+Z), Naming, Automatic file names,
 *     Solvability/Uniqueness determination, Difficulty evaluation,
 *     Dig for Hard!, I/O of .akari3 files and .png/.bmp graphs,
 *     Akari Bank, Akari Graph Bank, shareable links, accounts (v1.1.0).
 */
"use strict";

// The one line that the triangle version adds to the ① / ② determination
// report: «on a triangular board uniqueness is judged on the triangular
// lattice, and holes cut the board into islands».
const TRI_UNIQUENESS_NOTE = ("For this triangular board, uniqueness is judged on the "
                             + "triangular lattice (3 edge-neighbours per cell); "
                             + "holes cut the board into islands.");

// ---------------- Small bridges to the logic layer ----------------
// web-logic exposes both bare globals and window.AkariCore; the UI accepts
// either, so an older core.js keeps the page usable.
function _core() { return window.AkariCore || window; }
function _maxDim() {
    const c = window.AkariCore;
    if (c && typeof c.MAX_DIM === "number") return c.MAX_DIM;
    try { if (typeof MAX_DIM === "number") return MAX_DIM; } catch (e) { /* not loaded */ }
    return 100;
}
function _validClueCount(p) {
    const c = _core();
    if (typeof c.validClueCount === "function") return c.validClueCount(p);
    if (typeof c.valid_clue_count === "function") return c.valid_clue_count(p);
    let n = 0;
    for (const [k, v] of p.clue_active) {
        const [r, col] = unRC(k);
        if (v && p.grid[r][col] === WALL && p.clues.has(k)) n++;
    }
    return n;
}
function _adjacentWhitePairs(p) {
    /* The 3-neighbour version: the E edge of every cell and the S edge of
     * every UP triangle together walk each shared edge exactly once. */
    const c = _core();
    if (typeof c.adjacentWhitePairs === "function") return c.adjacentWhitePairs(p);
    let n = 0;
    for (let r = 0; r < p.rows; r++)
        for (let col = 0; col < p.cols; col++) {
            if (p.grid[r][col] !== WHITE) continue;
            if (col + 1 < p.cols && p.grid[r][col + 1] === WHITE) n++;
            if (triIsUp(r, col) && r + 1 < p.rows && p.grid[r + 1][col] === WHITE) n++;
        }
    return n;
}
function _noClueMultiple(p) {
    const c = _core();
    if (typeof c.noClueMultiple === "function") return c.noClueMultiple(p);
    if (typeof c.no_clue_multiple === "function") return c.no_clue_multiple(p);
    for (const [k, v] of p.clues) {
        const [r, col] = unRC(k);
        if (v && p.grid[r][col] === WALL && p.clue_active.get(k) !== false) return false;
    }
    return _adjacentWhitePairs(p) >= 1;
}
const _accounts = () => window.AkariAccounts || null;
const _urls = () => window.AkariUrls || null;

class AkariDesignerApp {
    static UNDO_CAP = 60;          // max operations that can be undone

    // Cell attributes under 「Clues First」 (the sequence is also that when right-clicking)
    // (A triangle has only 3 edge-neighbours, so clues range 0~3 — there is no "4".)
    static B_STATES = ["s0", "s1", "s2", "s3", "swall", "swhite", "shole"];
    static B_LABELS = { s0: "0", s1: "1", s2: "2", s3: "3",
                        swall: "No Clue", swhite: "No Wall", shole: "Hole",
                        slight: "Light", smark: "× Mark" };
    // Difficulties
    static LEVEL_EN = [["NOVICE", "Novice"], ["EASY", "Easy"], ["MEDIUM", "Medium"],
                       ["HARD", "Hard"], ["EXPERT", "Expert"]];

    constructor() {
        load_settings();
        this.drag_op = null;       // operation when dragging (Wall/Un-Wall/Remove/Restore)
        this.last_cell = null;
        this.anchor = null;        // reference cell: base of adding/deleting rows/columns
        this.backup_lights = null;
        this.solveWin = null;      // main Test Mode window (locks the board)
        this.solveWins = [];       // independent Test windows from Akari Bank
        this.settingsDlg = null;
        this.settingsTab = null;
        this.digDlg = null;
        this.digOpen = false;      // a digging dialog is on screen (the board stays editable)
        this.libraryWin = null;
        this.examplesWin = null;   // the read-only EXAMPLES Bank sub-window
        this._examples_notice_shown = false;
        this.graphWin = null;
        this.loginWin = null;
        this.profileWin = null;
        this.extDirHandle = null;  // File System Access handle of the External Bank
        this.extGraphDirHandle = null;
        this.graphExtFiles = new Map();
        this._dig_undo = null;     // snapshot of clues before digging
        this._undo_stack = [];     // snapshots before operations
        this.marks = new Set();    // 「×」 marks on the design board (not saved into .akari3 files)
        this._verified_unique = false;
        this._diff_busy = false;
        this.currentSource = null; // {kind:'local'|'ext', name} — for 「Save in place」
        this.vault = null;
        this.account = null;

        this.paradigm = "lights";  // lights=Lights First, walls=Clues First
        this.edit_tool = "wall";
        this.add_count = 1;

        this._bindToolbar();
        this._buildEditRow();
        this.board = new BoardView(document.getElementById("boardArea"), this);
        // With a finger, a long press is a right-click on the triangular
        // board as well (the v1.0.1 TRI web did this, and it is the only way
        // to reach 「switch the attribute」/「remove the wall」 without the
        // toolbar). In Test Mode the same long press starts the 「×」 sweep.
        this.board.mark_on_long_press = true;
        this.statusEl = document.getElementById("statusText");
        this.zoomBar = makeZoomBar(() => this.board.zoom, (v) => this._set_zoom(v));
        document.getElementById("zoomHost").appendChild(this.zoomBar);
        this.board.onzoom = () => this.zoomBar.refresh();

        this.puzzle = new Puzzle(10, 10);
        this.board.build(this.puzzle);
        this._sync_span_ceiling();
        // Put the first status text in place BEFORE the automatic zoom is
        // measured: the status bar is part of the layout, and on a phone its
        // wrapped text takes real space that the 10 × 10 board must not use.
        this.status("Ready." +
                    "\nClick any cell on the board to record it as 「Reference Cell」, " +
                    "you can operate in「Add/Del Rows/Cols ▾」 based on it." +
                    "\n「Design Approach」 can be switched whenever you like." +
                    "\nEvery cell is a triangle; a lamp lights along 3 straight lines and a " +
                    "clue counts at most 3 lights.");
        this._auto_zoom_first_load();
        this.applyThemeAll();

        document.addEventListener("keydown", (e) => {
            const t = e.target;
            const typing = t && ((t.tagName === "INPUT" &&
                                  !["checkbox", "radio", "range", "button"].includes(t.type))
                                 || t.tagName === "TEXTAREA" || t.isContentEditable);
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                if (typing) return;   // keep native undo in text fields
                e.preventDefault();
                this.undo();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                this.save_puzzle();
            } else if (e.key === "Escape" && !typing) {
                if (document.querySelector(".dlg-overlay,.solve-overlay")) return;
                if (this.anchor !== null) { e.preventDefault(); this.clear_anchor(); }
            }
        });
        window.addEventListener("resize", () => {
            if (!S.zoom) {
                clearTimeout(this._fitTimer);
                this._fitTimer = setTimeout(() => this._auto_zoom_first_load(true), 150);
            }
        });

        this._refresh_account_widgets();
        this._initAccounts();

        // A shared link 「…/#tri/<cols>/<rows>/<body>」 puts that puzzle on the
        // board the moment the page opens (quest: 打开即做题).
        this._openFromHash();
        window.addEventListener("hashchange", () => this._openFromHash());
    }

    // ---------------- Link that opens a puzzle ----------------
    _openFromHash() {
        const hash = String(location.hash || "").replace(/^#/, "");
        if (!hash) return;
        let text = hash;
        try { text = decodeURIComponent(hash); } catch (e) { /* keep it raw */ }
        const U = _urls();
        if (!U || typeof U.readUrl !== "function") return;
        let got;
        try {
            got = U.readUrl(text);
        } catch (e) {
            this.status("This link could not be read: " + ((e && e.message) || e));
            return;
        }
        this._adopt_puzzle(got.puzzle, null, "", "a shared link");
        this.status("Opened from a link: " + got.info.rows + " × " +
                    got.info.cols + ", " + got.info.clues + " clues.");
    }

    _syncHash() {
        /* The address bar always shows the shareable link of the board. */
        const U = _urls();
        if (!U || typeof U.puzzleUrl !== "function") return;
        if (!this.puzzle || !this.puzzle.white_count()) return;
        try {
            const url = U.puzzleUrl(this.puzzle);
            const frag = url.slice(url.indexOf("#"));
            history.replaceState(null, "", frag);
        } catch (e) { /* a convenience, never a failure */ }
    }

    // ---------------- Status & zoom ----------------
    status(t) { this.statusEl.textContent = t; }

    _set_zoom(v) {
        this.board.set_zoom(v);
        S.zoom = Math.round(v);
        save_settings();
    }

    _auto_zoom_first_load(again = false) {
        /* Mobile rule (quest, mobile section): on the first load, choose the
         * zoom at which a 10 × 10 board AND the status bar are completely
         * visible instead of blindly using 100 %. From the available board
         * area (the status bar and the toolbar already take their space) and
         * the triangular board's 100 % size:
         *     zoom = min(areaW / boardW, areaH / boardH) × 100
         * Desktops stay at 100 % because the fit is only allowed to shrink the
         * view, never to enlarge it; the user can change the zoom at any time
         * afterwards (then S.zoom is stored and the automatic rule stops). */
        if (S.zoom) { this.board.set_zoom(S.zoom); return; }
        const area = document.getElementById("boardArea");
        const w = (area && area.clientWidth) || Math.max(200, window.innerWidth - 24);
        const h = (area && area.clientHeight) || Math.max(160, window.innerHeight - 260);
        const fit = BoardView.zoom_for_fit(this.board.base_cs, this.puzzle.rows,
                                           this.puzzle.cols, w, h);
        this.board.set_zoom(Math.min(100, fit));
    }

    // ---------------- Toolbar wiring ----------------
    _bindToolbar() {
        const $ = (id) => document.getElementById(id);
        $("btnSettings").addEventListener("click", () => this.open_settings());
        $("btnRebuild").addEventListener("click", () => this.new_puzzle());
        $("paraLights").addEventListener("change", () => this._switch_paradigm("lights"));
        $("paraWalls").addEventListener("change", () => this._switch_paradigm("walls"));
        $("btnSolvable").addEventListener("click", () => this.check_solvable());
        $("btnUnique").addEventListener("click", () => this.check_unique());
        $("btnDifficulty").addEventListener("click", () => this.check_difficulty());
        $("btnDig").addEventListener("click", () => this.open_dig());
        $("btnUndo").addEventListener("click", () => this.undo());
        $("btnUndoDig").addEventListener("click", () => this.undo_dig());
        $("btnClearLights").addEventListener("click", () => this.clear_lights());
        $("btnClearClues").addEventListener("click", () => this.clear_all_clues());
        $("btnBackup").addEventListener("click", () => this.open_backup());
        $("btnOpen").addEventListener("click", () => this.open_puzzle());
        $("btnOpenLink").addEventListener("click", () => this.open_url());
        $("btnImportImg").addEventListener("click", () => this.import_image());
        $("btnSave").addEventListener("click", () => this.save_puzzle());
        $("btnQuickSave").addEventListener("click", () => this.quick_save_library());
        $("btnLibrary").addEventListener("click", () => this.open_library());
        $("btnExamples").addEventListener("click", () => this.open_examples_bank());
        $("btnGraphBank").addEventListener("click", () => this.open_graph_bank());
        $("btnTestMode").addEventListener("click", () => this.enter_solve());
        this._attachMenu($("btnAccount"), () => this._account_menu_items());

        // ---- How many rows / columns (v1.1.0) ----
        $("btnCountDown").addEventListener("click", () => this._bump(-1));
        $("btnCountUp").addEventListener("click", () => this._bump(+1));
        $("inpCount").addEventListener("change", () => this._clamp_count());
        $("inpCount").addEventListener("blur", () => this._clamp_count());
        $("inpCount").addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); this._clamp_count(); $("inpCount").blur(); }
        });

        $("fileOpen").addEventListener("change", async (e) => {
            const f = e.target.files[0];
            e.target.value = "";
            if (f) await this._load_content(await f.text(), f.name, { ask_lights: true });
        });
        $("fileImport").addEventListener("change", async (e) => {
            const f = e.target.files[0];
            e.target.value = "";
            if (f) await this._import_image_file(f);
        });

        // ---- Add/Del Rows/Cols menu ----
        this._attachMenu($("btnAddDel"), [
            { label: "Add Row(s)", sub: [
                { label: "Add Row(s) ↑↑  (At the top)", fn: () => this.insert_row(0, "top") },
                { label: "Add Row(s) ↓↓  (At the bottom)", fn: () => this.insert_row(null, "bottom") },
                { sep: true },
                { label: "Add Row(s) ↑  (Beside the reference cell)", fn: () => this.insert_row_rel("above") },
                { label: "Add Row(s) ↓  (Beside the reference cell)", fn: () => this.insert_row_rel("below") },
            ]},
            { label: "Add Col(s)", sub: [
                { label: "Add Col(s) ←←  (At the left)", fn: () => this.insert_col(0, "leftmost") },
                { label: "Add Col(s) →→  (At the right)", fn: () => this.insert_col(null, "rightmost") },
                { sep: true },
                { label: "Add Col(s) ←  (Beside the reference cell)", fn: () => this.insert_col_rel("left") },
                { label: "Add Col(s) →  (Beside the reference cell)", fn: () => this.insert_col_rel("right") },
            ]},
            { label: "Del Row(s)", sub: [
                { label: "Del Row(s) ↑↑  (At the top)", fn: () => this.delete_row(0, "top") },
                { label: "Del Row(s) ↓↓  (At the bottom)", fn: () => this.delete_row(null, "bottom") },
                { sep: true },
                { label: "Del This Row  (Always 1)", fn: () => this.delete_row_rel() },
            ]},
            { label: "Del Col(s)", sub: [
                { label: "Del Col(s) ←←  (At the left)", fn: () => this.delete_col(0, "leftmost") },
                { label: "Del Col(s) →→  (At the right)", fn: () => this.delete_col(null, "rightmost") },
                { sep: true },
                { label: "Del This Col  (Always 1)", fn: () => this.delete_col_rel() },
            ]},
            { sep: true },
            { label: "Clear the Reference Cell  (Esc)", fn: () => this.clear_anchor() },
        ]);
        // ---- Outline menu (v1.0.1): the cells OUTSIDE the scope become
        // 「Hole」 cells; the scope is marked by a bold outline and can be
        // edited freely with the 「Hole」 tool afterwards ----
        this._attachMenu($("btnOutline"), [
            { label: "Rectangle (Full Board)", fn: () => this.apply_outline("rectangle") },
            ...["triangle", "hexagon", "snowflake"].map(k => (
                { label: OUTLINE_META[k][0] + "...", fn: () => this.apply_outline(k) })),
            { sep: true },
            { label: "About Free-form Outlines...", fn: () => dlgAlert(
                "Free-form Outlines",
                "Besides the preset shapes, the puzzle scope can be edited freely: " +
                "use the 「Hole」 tool (「Lights First」 approach) or the 「Hole」 " +
                "attribute (「Clues First」 approach) to knock cells out of the scope " +
                "or add them back. The scope — including inner holes — is always " +
                "marked by a bold outline.\n\n" +
                "Cell coordinates are ALWAYS read on the completed triangular " +
                "lattice: changing the outline never renumbers any cell.") },
        ]);
        // ---- Flip the Board menu (only the geometrically valid operations
        // exist on a triangular grid; parity is checked inside flip_puzzle) ----
        this._attachMenu($("btnFlip"), [
            { label: "Flip Horiz. (←→)", fn: () => this.flip_puzzle("h") },
            { label: "Flip Verti. (↑↓)", fn: () => this.flip_puzzle("v") },
            { label: "Rotate 180°", fn: () => this.flip_puzzle("c") },
        ]);
        // ---- Share the Link menu ----
        this._attachMenu($("btnShare"), [
            { label: "Copy the link (Opens as a puzzle)", fn: () => this.copy_url(false) },
            { label: "Show the link...", fn: () => this.copy_url(true) },
            { label: "Puzzle code: used in the file name", fn: () => this.show_puzzle_code() },
        ]);
        // ---- Output Akari Graph menu ----
        this._attachMenu($("btnExportImg"), [
            { label: "(No Lights) → Akari Graph Bank", fn: () => this.export_image(false) },
            { label: "(With Lights) → Akari Graph Bank", fn: () => this.export_image(true) },
            { sep: true },
            { label: "(No Lights) → Download", fn: () => this.export_image(false, false) },
            { label: "(With Lights) → Download", fn: () => this.export_image(true, false) },
        ]);
        // ---- Symmetry options (parity guards on a triangular grid) ----
        this._bindSym($("symH"), "Horiz.", (R, C) => C % 2 === 1,
                      "Symmetry 「Horiz.」 needs an ODD number of columns");
        this._bindSym($("symV"), "Verti.", (R, C) => R % 2 === 1,
                      "Symmetry 「Verti.」 needs an ODD number of rows");
        this._bindSym($("symC"), "Centr.", (R, C) => (R + C) % 2 === 1,
                      "Symmetry 「Centr.」 needs rows + columns to be ODD");
        this._syncSpanLabel();
    }

    _bindSym(chk, label, ok, reason) {
        /* Symmetry checkbox with a parity guard: impossible symmetries
         * (which would not map the triangular grid onto itself) are rejected. */
        if (!chk) return;
        chk.addEventListener("change", () => {
            if (chk.checked && this.puzzle && !ok(this.puzzle.rows, this.puzzle.cols)) {
                chk.checked = false;
                this.status(`${reason}.`);
                bell();
            }
        });
    }

    // ---------------- Dropdown menu (one level of submenus) ----------------
    _attachMenu(btn, items) {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            document.querySelectorAll(".menu-pop").forEach(m => m.remove());
            if (btn.disabled) return;
            const list = (typeof items === "function") ? items() : items;
            const pop = document.createElement("div");
            pop.className = "menu-pop";
            const onDoc = (ev) => { if (!pop.contains(ev.target)) closeAll(); };
            const onMove = () => closeAll();      // scrolling/resizing detaches a fixed menu from its button
            const closeAll = () => {
                pop.remove();
                document.removeEventListener("click", onDoc);
                window.removeEventListener("resize", onMove);
                document.removeEventListener("scroll", onMove, true);
            };
            setTimeout(() => {
                document.addEventListener("click", onDoc);
                window.addEventListener("resize", onMove);
                document.addEventListener("scroll", onMove, true);
            }, 0);
            const buildInto = (container, list) => {
                for (const it of list) {
                    if (it.sep) {
                        const s = document.createElement("div");
                        s.className = "menu-sep";
                        container.appendChild(s);
                        continue;
                    }
                    const wrap = document.createElement("div");
                    wrap.className = "menu-item-wrap";
                    const b = document.createElement("button");
                    b.className = "menu-item" + (it.sub ? " has-sub" : "");
                    b.textContent = it.label;
                    if (it.disabled) b.disabled = true;
                    if (it.sub) {
                        let sub = null;
                        const openSub = () => {
                            if (sub || it.disabled) return;
                            sub = document.createElement("div");
                            sub.className = "menu-sub";
                            buildInto(sub, it.sub);
                            wrap.appendChild(sub);
                            // flip the submenu leftwards when it would run off the right edge
                            const sr = sub.getBoundingClientRect();
                            if (sr.right > window.innerWidth - 4) sub.style.left = `calc(-100% + 4px)`;
                        };
                        const closeSub = () => { if (sub) { sub.remove(); sub = null; } };
                        // click always opens (touch taps fire mouseenter first,
                        // a toggle would close the submenu it just opened)
                        b.addEventListener("click", (ev) => { ev.stopPropagation(); openSub(); });
                        wrap.addEventListener("mouseenter", openSub);
                        wrap.addEventListener("mouseleave", closeSub);
                    } else {
                        b.addEventListener("click", () => {
                            if (it.disabled) return;
                            closeAll();
                            it.fn();
                        });
                    }
                    wrap.appendChild(b);
                    container.appendChild(wrap);
                }
            };
            buildInto(pop, list);
            // The popup lives on <body> with fixed coordinates —
            // inside the toolbar row it would be clipped by overflow-x: auto
            document.body.appendChild(pop);
            const r = btn.getBoundingClientRect();
            pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 4)) + "px";
            let top = r.bottom + 2;
            if (top + pop.offsetHeight > window.innerHeight - 4) {
                top = Math.max(4, r.top - pop.offsetHeight - 2);   // open upwards when no room below
            }
            pop.style.top = top + "px";
        });
    }

    // ---------------- Row 2(Right): Edit tools (change with Design Approach) ----------------
    _buildEditRow() {
        const row = document.getElementById("editRow");
        row.innerHTML = "";
        const mkLbl = (t) => {
            const s = document.createElement("span");
            s.className = "tb-lbl";
            s.textContent = t;
            row.appendChild(s);
        };
        const mkRadio = (text, val) => {
            const lb = document.createElement("label");
            lb.className = "tb-chk lockable";
            const r = document.createElement("input");
            r.type = "radio";
            r.name = "edit-tool";
            r.value = val;
            r.checked = this.edit_tool === val;
            r.addEventListener("change", () => { this.edit_tool = val; });
            lb.appendChild(r);
            lb.appendChild(document.createTextNode(text));
            row.appendChild(lb);
        };
        if (this.paradigm === "lights") {
            mkLbl("Mode:");
            if (!["wall", "mask", "light", "clue", "mark"].includes(this.edit_tool))
                this.edit_tool = "wall";
            for (const [txt, val] of [["Wall", "wall"], ["Hole", "mask"], ["Light", "light"],
                                      ["Clue", "clue"], ["× Mark", "mark"]])
                mkRadio(txt, val);
        } else {
            mkLbl("Attribute:");
            if (![...AkariDesignerApp.B_STATES, "slight", "smark"].includes(this.edit_tool))
                this.edit_tool = "s0";
            for (const val of [...AkariDesignerApp.B_STATES, "slight", "smark"])
                mkRadio(AkariDesignerApp.B_LABELS[val], val);
            // The left/right-click reminder moved to the status bar, so that
            // the 「Attribute」 row stays short (quest item 6.(1)).
        }
        this._refresh_lock_ui();
    }

    _switch_paradigm(v) {
        this.paradigm = v;
        this._buildEditRow();
        // Faded clues under 「Clues First」 still exist
        this.board.show_inactive = (v === "walls");
        this._redraw();
        if (v === "walls") {
            const hidden = [...this.puzzle.clue_active.values()].filter(x => !x).length;
            let tip = "「Clues First」 Approach: Directly put walls and set their attributes!" +
                      "\nLeft-click: set the attribute chosen on the toolbar; " +
                      "Right-click: switch to the next attribute." +
                      "\nClues are not counted by lights; putting lights is only for testing.";
            if (hidden)
                tip += ` CAUTION: ${hidden} fainter clues showed in paler color,` +
                       "\nwhich cannot be involved in the determination ① and ②!" +
                       "\nYou can right-click to explicitly show them.";
            this.status(tip);
        } else {
            let tip = "「Lights First」 Approach: Put lights to automatically generate or update clues!" +
                      "\nLeft-click: set / paint the chosen tool; Right-click: remove a wall or a hole.";
            if (this._clues_diverge())
                tip += " CAUTION:Current clues not matched with the lights!" +
                       "\nYou can set how Clues update when putting lights or removing a cell" +
                       "\nat「⚙ Settings → Clues Recounting and Effect」.";
            this.status(tip);
        }
    }

    // ---------------- 「Modifying Lock」 of Test Mode ----------------
    _solving() { return this.solveWin !== null; }

    _refresh_lock_ui() {
        /* Switch of Test Mode: only disable 「Puzzle Modifying」 widgets. */
        const locked = this._solving();
        document.querySelectorAll(".lockable").forEach(el => {
            if (el.tagName === "INPUT" || el.tagName === "BUTTON") el.disabled = locked;
            else el.querySelectorAll("input,button").forEach(x => { x.disabled = locked; });
        });
        // The number stepper is a span: its own inputs/buttons are included above.
        let title = `Akari_Triangle Designer —— v${APP_VERSION} —— Design Mode (by Acxis_Official)`;
        if (locked) title += "(In Test Mode: Board Protected)";
        document.title = title;
    }
    _set_edit_lock(locked) {
        // locked=true is called by the Test Mode window itself; false by exit_solve
        this._refresh_lock_ui();
    }

    _edit_locked(action = "This function") {
        if (this._solving()) {
            this.status(`In Test Mode(Board protected): ${action} is not avaiable!`);
            bell();
            return true;
        }
        return false;
    }

    // ---------------- Reference cell ----------------
    _set_anchor(cell) {
        if (JSON.stringify(cell) !== JSON.stringify(this.anchor)) {
            this.anchor = cell;
            this.board.set_anchor(cell);
            if (cell !== null)
                this.status(`Reference cell: (${cell[0] + 1},${cell[1] + 1}). ` +
                            "You can operate based on it at 「Add/Del Rows/Cols ▾」.");
        }
    }

    clear_anchor() {
        /* Cancel the Reference Cell (v1.1.0): the Escape key, or
         * 「Add/Del Rows/Cols ▾ → Clear the Reference Cell」. Right-click keeps
         * its old meaning, so it never clears the reference cell. */
        if (this.anchor === null) return;
        this.anchor = null;
        this.board.set_anchor(null);
        this.status("The reference cell has been cleared.");
    }

    // ---------------- How many rows / columns (v1.1.0) ----------------
    _span() {
        let n = parseInt(this.add_count);
        if (isNaN(n)) n = 1;
        return Math.max(1, n);
    }

    _span_ceiling() {
        /* The dynamic ceiling: it follows the current board size and the
         * 100 × 100 limit (quest item 2.(2)). */
        const p = this.puzzle;
        return Math.max(1, _maxDim() - Math.min(p.rows, p.cols));
    }

    _syncSpanLabel() {
        const n = this._span();
        const word = n === 1 ? "Row" : "Rows";
        const btn = document.getElementById("btnAddDel");
        if (btn) btn.textContent = `Add/Del ${n} ${word}/Cols ▾`;
    }

    _bump(delta) {
        /* One click of the little arrows: never pass the dynamic ceiling, and
         * say why in the status bar when the ceiling is reached. */
        const cur = this._span();
        const ceil = this._span_ceiling();
        const nw = cur + delta;
        if (nw > ceil) {
            this.add_count = ceil;
            document.getElementById("inpCount").value = ceil;
            this.status(`The number cannot go above ${ceil}: it follows ` +
                        `the current ${this.puzzle.rows} × ${this.puzzle.cols} board and the ` +
                        `${_maxDim()} × ${_maxDim()} limit.`);
            bell();
            this._syncSpanLabel();
            return;
        }
        if (nw < 1) {
            this.add_count = 1;
            document.getElementById("inpCount").value = 1;
            this.status("At least 1 row or column is added or deleted each time.");
            bell();
            this._syncSpanLabel();
            return;
        }
        this.add_count = nw;
        document.getElementById("inpCount").value = nw;
        this.status(`The next 「Add/Del Rows/Cols」 acts on ${nw} ` +
                    `row${nw > 1 ? "s" : ""} or column${nw > 1 ? "s" : ""}.`);
        this._syncSpanLabel();
    }

    _clamp_count(silent = false) {
        /* Pull whatever has been typed back into the legal range. */
        let n = parseInt(document.getElementById("inpCount").value);
        if (isNaN(n)) n = 1;
        const ceil = this._span_ceiling();
        const n2 = Math.max(1, Math.min(ceil, n));
        this.add_count = n2;
        document.getElementById("inpCount").value = n2;
        if (n2 !== n && !silent)
            this.status(`Only ${n2} can be added or deleted at once ` +
                        `(Current board, ${_maxDim()} × ${_maxDim()} limit).`);
        this._syncSpanLabel();
        return n2;
    }

    _sync_span_ceiling() {
        const inp = document.getElementById("inpCount");
        const ceil = this._span_ceiling();
        inp.max = ceil;
        inp.title = `Add up to ${_maxDim()} × ${_maxDim()} now — ${ceil} row(s)/column(s) at a time here.`;
        const btn = document.getElementById("btnAddDel");
        if (btn) btn.title = `Add up to ${_maxDim()} × ${_maxDim()} now — acts on the number in 「How many」.`;
        if (this._span() > ceil) this._clamp_count(true);
        this._syncSpanLabel();
    }

    // ---------------- Add Rows/Cols ----------------
    insert_row(idx, label, n = null, keep_anchor = false) {
        /* Add `n` rows at idx (None indicates the end). */
        if (this._edit_locked("Add/Del Rows/Cols")) return;
        const p = this.puzzle;
        n = (n === null || n === undefined) ? this._span() : n;
        const room = _maxDim() - p.rows;
        if (room <= 0) {
            this.status(`No more than ${_maxDim()} rows!`);
            bell();
            return;
        }
        if (n > room) {
            this.status(`Only ${room} more row(s) fit: the board cannot pass ${_maxDim()} rows.`);
            bell();
            n = room;
        }
        if (idx === null) idx = p.rows;
        this._push_undo(`Add ${n} Row(s)`);
        p.grid.splice(idx, 0, ...Array.from({ length: n }, () => new Array(p.cols).fill(WHITE)));
        p.rows += n;
        const shift = (r) => r + (r >= idx ? n : 0);
        p.clues = new Map([...p.clues].map(([k, v]) => { const [r, c] = unRC(k); return [RC(shift(r), c), v]; }));
        p.clue_active = new Map([...p.clue_active].map(([k, v]) => { const [r, c] = unRC(k); return [RC(shift(r), c), v]; }));
        p.lights = new Set([...p.lights].map(k => { const [r, c] = unRC(k); return RC(shift(r), c); }));
        this._shift_marks((r, c) => [shift(r), c]);
        if (this.anchor && this.anchor[0] >= idx && !keep_anchor)
            this.anchor = [this.anchor[0] + n, this.anchor[1]];
        this._mark_unverified();
        this._after_resize();
        this.status(`Added ${n} row${n > 1 ? "s" : ""} at ${label} ` +
                    `(${p.rows} × ${p.cols} now).`);
    }

    insert_col(idx, label, n = null, keep_anchor = false) {
        if (this._edit_locked("Add/Del Rows/Cols")) return;
        const p = this.puzzle;
        n = (n === null || n === undefined) ? this._span() : n;
        const room = _maxDim() - p.cols;
        if (room <= 0) {
            this.status(`No more than ${_maxDim()} columns!`);
            bell();
            return;
        }
        if (n > room) {
            this.status(`Only ${room} more column(s) fit: the board cannot pass ${_maxDim()} columns.`);
            bell();
            n = room;
        }
        if (idx === null) idx = p.cols;
        this._push_undo(`Add ${n} Column(s)`);
        for (const row of p.grid) row.splice(idx, 0, ...new Array(n).fill(WHITE));
        p.cols += n;
        const shift = (c) => c + (c >= idx ? n : 0);
        p.clues = new Map([...p.clues].map(([k, v]) => { const [r, c] = unRC(k); return [RC(r, shift(c)), v]; }));
        p.clue_active = new Map([...p.clue_active].map(([k, v]) => { const [r, c] = unRC(k); return [RC(r, shift(c)), v]; }));
        p.lights = new Set([...p.lights].map(k => { const [r, c] = unRC(k); return RC(r, shift(c)); }));
        this._shift_marks((r, c) => [r, shift(c)]);
        if (this.anchor && this.anchor[1] >= idx && !keep_anchor)
            this.anchor = [this.anchor[0], this.anchor[1] + n];
        this._mark_unverified();
        this._after_resize();
        this.status(`Added ${n} column${n > 1 ? "s" : ""} at ${label} ` +
                    `(${p.rows} × ${p.cols} now).`);
    }

    // ---------------- Delete Rows/Cols ----------------
    delete_row(idx, label, n = null) {
        if (this._edit_locked("Add/Del Rows/Cols")) return;
        const p = this.puzzle;
        n = (n === null || n === undefined) ? this._span() : n;
        const room = p.rows - 2;
        if (room <= 0) {
            this.status("Please remain at least 2 rows. Cannot delete!");
            bell();
            return;
        }
        if (n > room) {
            this.status(`Only ${room} row(s) can be deleted: at least 2 rows must remain.`);
            bell();
            n = room;
        }
        if (idx === null) idx = p.rows - n;
        idx = Math.max(0, Math.min(idx, p.rows - n));
        this._push_undo(`Del ${n} Row(s)`);
        const removed = new Set(Array.from({ length: n }, (_, i) => idx + i));
        p.grid.splice(idx, n);
        p.rows -= n;
        const less = (x) => Array.from(removed).filter(v => v < x).length;
        const shift = (r) => removed.has(r) ? null : r - less(r);
        const remap = (k) => { const [r, c] = unRC(k); const r2 = shift(r); return r2 === null ? null : RC(r2, c); };
        p.clues = new Map([...p.clues].map(([k, v]) => [remap(k), v]).filter(([k]) => k !== null));
        p.clue_active = new Map([...p.clue_active].map(([k, v]) => [remap(k), v]).filter(([k]) => k !== null));
        p.lights = new Set([...p.lights].map(remap).filter(k => k !== null));
        this._shift_marks((r, c) => { const r2 = shift(r); return r2 === null ? null : [r2, c]; });
        if (this.anchor) {
            if (removed.has(this.anchor[0])) this.anchor = null;
            else if (this.anchor[0] > idx) this.anchor = [shift(this.anchor[0]), this.anchor[1]];
        }
        this._mark_unverified();
        this._after_resize();
        this.status(`Deleted ${n} row${n > 1 ? "s" : ""} at ${label} ` +
                    `(${p.rows} × ${p.cols} now).`);
    }

    delete_col(idx, label, n = null) {
        if (this._edit_locked("Add/Del Rows/Cols")) return;
        const p = this.puzzle;
        n = (n === null || n === undefined) ? this._span() : n;
        const room = p.cols - 2;
        if (room <= 0) {
            this.status("Please remain at least 2 columns. Cannot delete!");
            bell();
            return;
        }
        if (n > room) {
            this.status(`Only ${room} column(s) can be deleted: at least 2 columns must remain.`);
            bell();
            n = room;
        }
        if (idx === null) idx = p.cols - n;
        idx = Math.max(0, Math.min(idx, p.cols - n));
        this._push_undo(`Del ${n} Column(s)`);
        const removed = new Set(Array.from({ length: n }, (_, i) => idx + i));
        for (const row of p.grid) row.splice(idx, n);
        p.cols -= n;
        const less = (x) => Array.from(removed).filter(v => v < x).length;
        const shift = (c) => removed.has(c) ? null : c - less(c);
        const remap = (k) => { const [r, c] = unRC(k); const c2 = shift(c); return c2 === null ? null : RC(r, c2); };
        p.clues = new Map([...p.clues].map(([k, v]) => [remap(k), v]).filter(([k]) => k !== null));
        p.clue_active = new Map([...p.clue_active].map(([k, v]) => [remap(k), v]).filter(([k]) => k !== null));
        p.lights = new Set([...p.lights].map(remap).filter(k => k !== null));
        this._shift_marks((r, c) => { const c2 = shift(c); return c2 === null ? null : [r, c2]; });
        if (this.anchor) {
            if (removed.has(this.anchor[1])) this.anchor = null;
            else if (this.anchor[1] > idx) this.anchor = [this.anchor[0], shift(this.anchor[1])];
        }
        this._mark_unverified();
        this._after_resize();
        this.status(`Deleted ${n} column${n > 1 ? "s" : ""} at ${label} ` +
                    `(${p.rows} × ${p.cols} now).`);
    }

    insert_row_rel(where) {
        /* Insert beside the reference cell. The setting 「Anchor Inclusive」
         * decides whether the reference cell's own row is regarded as part
         * of the block, i.e. whether the reference cell keeps its
         * coordinate (off = it moves with its content). */
        if (this.anchor === null) { this._need_anchor(); return; }
        const inclusive = !!S.anchor_inclusive;
        if (where === "above")
            this.insert_row(this.anchor[0], "above the reference cell", null, inclusive);
        else
            this.insert_row(this.anchor[0] + 1, "below the reference cell");
    }
    insert_col_rel(where) {
        if (this.anchor === null) { this._need_anchor(); return; }
        const inclusive = !!S.anchor_inclusive;
        if (where === "left")
            this.insert_col(this.anchor[1], "on the left of the reference cell", null, inclusive);
        else
            this.insert_col(this.anchor[1] + 1, "on the right of the reference cell");
    }
    delete_row_rel() {
        if (this.anchor === null) { this._need_anchor(); return; }
        this.delete_row(this.anchor[0], "the reference cell", 1);
    }
    delete_col_rel() {
        if (this.anchor === null) { this._need_anchor(); return; }
        this.delete_col(this.anchor[1], "the reference cell", 1);
    }
    _need_anchor() {
        this.status("Please select a 「Reference Cell」 first (Left-click any cell).");
        bell();
    }

    _after_resize() {
        const p = this.puzzle;
        this.board.build(p);
        this.board.set_anchor(this.anchor);
        document.getElementById("inpRows").value = p.rows;
        document.getElementById("inpCols").value = p.cols;
        this._sync_span_ceiling();
        // Uncheck symmetry options whose parity became invalid after resizing
        const symRules = [["symH", (R, C) => C % 2 === 1],
                          ["symV", (R, C) => R % 2 === 1],
                          ["symC", (R, C) => (R + C) % 2 === 1]];
        for (const [id, ok] of symRules) {
            const chk = document.getElementById(id);
            if (chk && chk.checked && !ok(p.rows, p.cols)) chk.checked = false;
        }
        this.zoomBar.refresh();
    }

    _redraw() { this.board.redraw({ marks: this.marks }); }

    _shift_marks(f) {
        /* Move the 「×」 marks along with row/column inserting/deleting:
         * f maps an old coordinate to a new one (null = the mark disappears). */
        const nw = new Set();
        for (const k of this.marks) {
            const tgt = f(...unRC(k));
            if (tgt !== null) nw.add(RC(...tgt));
        }
        this.marks = nw;
    }

    // ---------------- Flip the Board ----------------
    // On a triangular grid a flip is a valid geometric map only when:
    //   Flip Horiz. (←→): odd number of columns  (triangles keep orientation)
    //   Flip Verti. (↑↓): odd number of rows     (triangles invert orientation)
    //   Rotate 180°:      rows + columns odd     (triangles invert orientation)
    // Transpose (Main/Anti-Diag.) is impossible on a triangular grid.
    static FLIP_OPS = {
        h: ["Flip Horiz.", (r, c, R, C) => [r, C - 1 - c]],
        v: ["Flip Verti.", (r, c, R, C) => [R - 1 - r, c]],
        c: ["Rotate 180°", (r, c, R, C) => [R - 1 - r, C - 1 - c]],
    };
    static FLIP_PARITY = {
        h: (R, C) => C % 2 === 1,
        v: (R, C) => R % 2 === 1,
        c: (R, C) => (R + C) % 2 === 1,
    };
    static FLIP_REASON = {
        h: "Flip Horiz. needs an ODD number of columns",
        v: "Flip Verti. needs an ODD number of rows",
        c: "Rotate 180° needs rows + columns to be ODD",
    };

    flip_puzzle(kind) {
        /* Flip/Rotate the whole puzzle: cell types, clues (with their
         * valid states), lights, 「×」 marks and the reference cell are all
         * transformed together. Operations whose parity does not fit the
         * triangular grid are rejected. Undoable by 「↩ Undo (Ctrl+Z)」. */
        if (this._edit_locked("Flip the Board")) return;
        const [label, f] = AkariDesignerApp.FLIP_OPS[kind];
        const p = this.puzzle;
        const R = p.rows, Cn = p.cols;
        if (!AkariDesignerApp.FLIP_PARITY[kind](R, Cn)) {
            this.status(`${label} is impossible on a ${R} × ${Cn} triangular board: ` +
                        `${AkariDesignerApp.FLIP_REASON[kind]} ` +
                        "(Otherwise a triangle would land on a cell of the opposite orientation).");
            bell();
            return;
        }
        const [nR, nC] = [R, Cn];
        this._push_undo(label);
        const q = new Puzzle(nR, nC);
        for (let r = 0; r < R; r++)
            for (let c = 0; c < Cn; c++) {
                const [rr, cc] = f(r, c, R, Cn);
                q.grid[rr][cc] = p.grid[r][c];
            }
        const mapKey = (k) => { const [r, c] = unRC(k); return RC(...f(r, c, R, Cn)); };
        q.clues = new Map([...p.clues].map(([k, v]) => [mapKey(k), v]));
        q.clue_active = new Map([...p.clue_active].map(([k, v]) => [mapKey(k), v]));
        q.lights = new Set([...p.lights].map(mapKey));
        this.puzzle = q;
        this.marks = new Set([...this.marks].map(mapKey));
        if (this.anchor !== null) this.anchor = f(this.anchor[0], this.anchor[1], R, Cn);
        this._mark_unverified();
        this._after_resize();
        this._redraw();
        this.status(`${label} completed (${nR} × ${nC} now).`);
    }

    // ---------------- Undo (Ctrl+Z) ----------------
    _snapshot() {
        const p = this.puzzle;
        return { rows: p.rows, cols: p.cols,
                 grid: p.grid.map(row => row.slice()),
                 clues: new Map(p.clues),
                 clue_active: new Map(p.clue_active),
                 lights: new Set(p.lights),
                 marks: new Set(this.marks),
                 name: document.getElementById("inpName").value,
                 anchor: this.anchor ? [...this.anchor] : null,
                 verified: this._verified_unique,
                 source: this.currentSource };
    }
    _push_undo(label) {
        /* Save a snapshot BEFORE an operation. Call it at the beginning of
         * every 「Puzzle Modifying」 operation (after all the guards that may
         * cancel the operation). */
        this._undo_stack.push([label, this._snapshot()]);
        if (this._undo_stack.length > AkariDesignerApp.UNDO_CAP) this._undo_stack.shift();
    }
    undo() {
        // v1.1.1: the digging dialog no longer locks the board (the digging
        // runs on a snapshot), so Undo stays available while it computes.
        if (this._edit_locked("Undo")) return;
        if (!this._undo_stack.length) {
            this.status("Nothing can be undone!");
            bell();
            return;
        }
        const [label, snap] = this._undo_stack.pop();
        const p = new Puzzle(snap.rows, snap.cols);
        p.grid = snap.grid.map(row => row.slice());
        p.clues = new Map(snap.clues);
        p.clue_active = new Map(snap.clue_active);
        p.lights = new Set(snap.lights);
        this.puzzle = p;
        this.marks = new Set(snap.marks);
        document.getElementById("inpName").value = snap.name;
        this.anchor = snap.anchor;
        this._verified_unique = snap.verified;
        this.currentSource = snap.source || null;
        this._after_resize();
        this._redraw();
        const left = this._undo_stack.length;
        this.status(`Undone: ${label}.` +
                    (left ? ` (${left} more operations can be undone)` : " (No more operations can be undone)"));
    }
}

// ============================================================
// AkariDesignerApp —— Part 2: Board Interaction & Editing
// ============================================================

Object.assign(AkariDesignerApp.prototype, {

    // ---------------- Canvas events under Design Mode (BoardView handler interface) ----------------
    canvas_press(cell, e) {
        if (cell === null) return;
        if (this._edit_locked("Edit the Board")) return;
        this._set_anchor(cell);
        if (this.paradigm === "walls") { this._press_walls(cell); return; }
        const mode = this.edit_tool;
        const p = this.puzzle;
        const [r, c] = cell;
        if (mode === "wall") {
            if (p.grid[r][c] === OUTSIDE) return;
            // Drag from a wall cell = Wipe out a wall; from a not wall cell = Draw a wall
            this._push_undo("Paint/Wipe Walls");
            this.drag_op = p.grid[r][c] === WALL ? WHITE : WALL;
            this._apply_wall(cell);
            this.last_cell = cell;
        } else if (mode === "mask") {
            this._push_undo("Dig/Fill Holes");
            this.drag_op = p.grid[r][c] !== OUTSIDE ? OUTSIDE : WHITE;
            this._apply_mask(cell);
            this.last_cell = cell;
        } else if (mode === "light") {
            this._toggle_light(cell);
        } else if (mode === "clue") {
            this._toggle_clue(cell);
        } else if (mode === "mark") {
            this._toggle_mark(cell);
        }
    },

    canvas_drag(cell, e) {
        if (this.drag_op === null || this.last_cell === null || cell === null) return;
        if (this._solving()) return;         // another insurance
        if (cell[0] === this.last_cell[0] && cell[1] === this.last_cell[1]) return;
        for (const cc of BoardView.line_cells(this.last_cell, cell)) {
            if (this.edit_tool === "wall") this._apply_wall(cc);
            else if (this.edit_tool === "mask") this._apply_mask(cc);
        }
        this.last_cell = cell;
    },

    canvas_release(cell, e) {
        this.drag_op = null;
        this.last_cell = null;
    },

    canvas_right(cell, e) {
        /* Clues First: switch the attribute of the cell;
         * Clues First → × Mark / Lights First → × Mark: put/remove a 「×」 mark;
         * Lights First → Wall: remove the wall at the cell;
         * Lights First → Hole: remove the hole at the cell. */
        if (cell === null) return;
        if (this._edit_locked("Edit the Board")) return;
        this._set_anchor(cell);
        const p = this.puzzle;
        const [r, c] = cell;
        if (this.paradigm === "walls") {
            const tool = this.edit_tool;
            if (tool === "slight") return;   // right-click does nothing when putting lights
            if (tool === "smark") { this._toggle_mark(cell); return; }
            const pre = this._cell_state(r, c);
            const B = AkariDesignerApp.B_STATES;
            const nxt = B[(B.indexOf(pre) + 1) % B.length];
            this._push_undo("Switch the Attribute");
            for (const rc of this._sym_targets(cell, pre)) this._apply_state(rc, nxt);
            this._mark_unverified();
            this._redraw();
            this.status(`Attribute of (${r + 1},${c + 1}) has been switch to 「${AkariDesignerApp.B_LABELS[nxt]}」.`);
            return;
        }
        if (this.edit_tool === "mark") {
            this._toggle_mark(cell);
        } else if (this.edit_tool === "wall" && p.grid[r][c] === WALL) {
            this._push_undo("Wipe a Wall");
            this.drag_op = WHITE;
            this._apply_wall(cell);
            this.drag_op = null;
        } else if (this.edit_tool === "mask" && p.grid[r][c] === OUTSIDE) {
            this._push_undo("Fill a Hole");
            this.drag_op = WHITE;
            this._apply_mask(cell);
            this.drag_op = null;
        }
    },

    // ---------------- Cell Attributes (Clues First) ----------------
    _cell_state(r, c) {
        /* Attribute string of cells: s0~s3 / swall / swhite / shole. */
        const p = this.puzzle;
        const t = p.grid[r][c];
        if (t === OUTSIDE) return "shole";
        if (t === WALL) return p.clues.has(RC(r, c)) ? `s${p.clues.get(RC(r, c))}` : "swall";
        return "swhite";
    },

    _mark_under_wall(cell) {
        /* A wall has just been put on this cell: the 「×」 mark is kept
         * (locked) or cleared, according to the setting (quest item 6.(2)). */
        const key = RC(...cell);
        if (this.marks.has(key) && !S.lock_marks_under_wall) this.marks.delete(key);
    },

    _apply_state(cell, state) {
        /* Set the attribute of one cell (symmetry processing not included). */
        const p = this.puzzle;
        const [r, c] = cell;
        const key = RC(r, c);
        if (state === "shole") p.grid[r][c] = OUTSIDE;
        else if (state === "swhite") p.grid[r][c] = WHITE;
        else p.grid[r][c] = WALL;
        if (["shole", "swhite", "swall"].includes(state)) {
            p.clues.delete(key);
            p.clue_active.delete(key);
        } else {                             // s0~s3: walls with clues
            p.clues.set(key, parseInt(state[1]));
            p.clue_active.set(key, true);
        }
        if (p.grid[r][c] !== WHITE) {
            p.lights.delete(key);
            if (p.grid[r][c] === WALL) this._mark_under_wall(cell);
        }
    },

    _press_walls(cell) {
        /* Left-click under 「Clues First」: set the attribute of the cell. */
        const tool = this.edit_tool;
        if (tool === "slight") { this._toggle_light(cell); return; }
        if (tool === "smark") { this._toggle_mark(cell); return; }
        const pre = this._cell_state(...cell);
        if (pre === tool) return;            // no change, no undo record either
        this._push_undo("Set the Attribute");
        for (const rc of this._sym_targets(cell, pre)) this._apply_state(rc, tool);
        this._mark_unverified();
        this._redraw();
    },

    // ---------------- Symmetry ----------------
    _sym_cells(r, c) {
        /* The symmetric cell set of (r, c) under the checked symmetry options.
         * On a triangular grid only the horizontal, the vertical and the
         * central symmetry map the lattice onto itself; the diagonal ones are
         * impossible and therefore not offered. */
        const p = this.puzzle;
        const cells = new Map();
        const add = (rr, cc) => cells.set(RC(rr, cc), [rr, cc]);
        add(r, c);
        if (document.getElementById("symH").checked) add(r, p.cols - 1 - c);
        if (document.getElementById("symV").checked) add(p.rows - 1 - r, c);
        if (document.getElementById("symC").checked) add(p.rows - 1 - r, p.cols - 1 - c);
        return [...cells.values()];
    },

    _sym_targets(cell, pre_state) {
        /* The actually effective cell set of this operation: the cell itself &
         * the symmetric cell (if its current state remains consistent with
         * that before the cell was modified). */
        return this._sym_cells(...cell).filter(rc =>
            (rc[0] === cell[0] && rc[1] === cell[1]) || this._cell_state(...rc) === pre_state);
    },

    // ---------------- Edit Operations (Lights First) ----------------
    _apply_wall(cell) {
        const p = this.puzzle;
        const pre = this._cell_state(...cell);
        for (const [r, c] of this._sym_targets(cell, pre)) {
            const key = RC(r, c);
            if (p.grid[r][c] === OUTSIDE) continue;     // holes cannot be walls
            if (this.drag_op === WALL) {
                p.grid[r][c] = WALL;
                p.lights.delete(key);
                this._update_clue(r, c);
                this._mark_under_wall([r, c]);
            } else {
                p.grid[r][c] = WHITE;
                p.clues.delete(key);
                p.clue_active.delete(key);
                this._update_neighbors_clue(r, c);
            }
        }
        this._mark_unverified();
        this._redraw();
    },

    _apply_mask(cell) {
        const p = this.puzzle;
        const pre = this._cell_state(...cell);
        for (const [r, c] of this._sym_targets(cell, pre)) {
            const key = RC(r, c);
            if (this.drag_op === OUTSIDE) {
                p.grid[r][c] = OUTSIDE;
                p.lights.delete(key);
                p.clues.delete(key);
                p.clue_active.delete(key);
            } else {
                p.grid[r][c] = WHITE;
            }
            this._update_neighbors_clue(r, c);
        }
        this._mark_unverified();
        this._redraw();
    },

    async _toggle_light(cell) {
        /* Put/Remove lights (usable under both Design Approaches; does not
         * update clues under 「Clues First」). */
        const p = this.puzzle;
        const [r, c] = cell;
        const key = RC(r, c);
        if (p.grid[r][c] !== WHITE) return;
        const pre = p.lights.has(key);
        if (!pre && (p.lit_info().get(key) || 0) > 0) {
            // Checked BEFORE any modification, so a conflict never leaves half-modified symmetric cells
            this.status("This cell is already illuminated!");
            this.board.flash_conflict(cell);
            bell();
            return;
        }
        const targets = this._sym_cells(r, c).filter(rc =>
            (rc[0] === r && rc[1] === c) || (p.lights.has(RC(...rc)) === pre));
        this._push_undo("Put/Remove Lights");
        for (const rc of targets) {
            const [rr, cc] = rc;
            const k2 = RC(rr, cc);
            if (p.grid[rr][cc] !== WHITE) continue;
            if (pre) p.lights.delete(k2);
            else {
                if ((p.lit_info().get(k2) || 0) > 0) continue;   // silently skip on conflict at symmetric cell
                p.lights.add(k2);
            }
        }
        if (this.paradigm === "lights") await this._auto_update_clues();
        this._mark_unverified();
        this._redraw();
    },

    _toggle_mark(cell) {
        /* Put/Remove 「×」 marks on Not Wall cells without lights
         * (Design aid; symmetric operation included; not saved into .akari3 files). */
        const p = this.puzzle;
        const [r, c] = cell;
        const key = RC(r, c);
        if (p.grid[r][c] !== WHITE || p.lights.has(key)) return;
        const pre = this.marks.has(key);
        const targets = this._sym_cells(r, c).filter(rc => {
            const k2 = RC(...rc);
            return (rc[0] === r && rc[1] === c) ||
                   (p.grid[rc[0]][rc[1]] === WHITE && !p.lights.has(k2) && (this.marks.has(k2) === pre));
        });
        if (!targets.length) return;
        this._push_undo("Mark 「×」");
        for (const rc of targets) {
            const k2 = RC(...rc);
            if (pre) this.marks.delete(k2);
            else this.marks.add(k2);
        }
        this.status(`「×」 @(${r + 1},${c + 1}) ${pre ? "removed" : "marked"}` +
                    `(${targets.length} in total including symmetric ones).`);
        this._redraw();
    },

    _toggle_clue(cell) {
        /* Clue mode under 「Lights First」: whether they are given.
         * Normal = Given; Fainter = Not given. Symmetric operation included. */
        const p = this.puzzle;
        const [r, c] = cell;
        const key = RC(r, c);
        if (p.grid[r][c] === WALL && p.clues.has(key)) {
            const pre = p.clue_active.get(key) !== false;
            const targets = this._sym_cells(r, c).filter(rc => {
                const k2 = RC(...rc);
                return (rc[0] === r && rc[1] === c) ||
                       (p.grid[rc[0]][rc[1]] === WALL && p.clues.has(k2)
                        && (p.clue_active.get(k2) !== false) === pre);
            });
            this._push_undo("Give/Remove a Clue");
            for (const rc of targets) p.clue_active.set(RC(...rc), !pre);
            const state = !pre ? "restored" : "removed(Fainter) (Click again to restore)";
            this.status(`Clue ${p.clues.get(key)} @(${r + 1},${c + 1}) ${state}` +
                        `(${targets.length} in total including symmetric ones).`);
            this._mark_unverified();
            this._redraw();
        }
    },

    // ---------------- Clues Maintenance ----------------
    _clue_of(r, c) {
        /* How many lights stand on the (at most) 3 edge-adjacent cells. */
        const p = this.puzzle;
        let n = 0;
        for (const [rr, cc] of edgeNeighbors(r, c)) {
            if (rr >= 0 && rr < p.rows && cc >= 0 && cc < p.cols && p.lights.has(RC(rr, cc))) n++;
        }
        return n;
    },
    _update_clue(r, c) {
        const p = this.puzzle;
        if (p.grid[r][c] === WALL) {
            p.clues.set(RC(r, c), this._clue_of(r, c));
            if (!p.clue_active.has(RC(r, c))) p.clue_active.set(RC(r, c), true);
        }
    },
    _update_neighbors_clue(r, c) {
        const p = this.puzzle;
        for (const [rr, cc] of [[r, c], ...edgeNeighbors(r, c)]) {
            if (rr >= 0 && rr < p.rows && cc >= 0 && cc < p.cols) this._update_clue(rr, cc);
        }
    },
    _update_all_clues() {
        const p = this.puzzle;
        for (let r = 0; r < p.rows; r++)
            for (let c = 0; c < p.cols; c++)
                if (p.grid[r][c] === WALL) {
                    p.clues.set(RC(r, c), this._clue_of(r, c));
                    if (!p.clue_active.has(RC(r, c))) p.clue_active.set(RC(r, c), true);
                }
    },

    _clues_diverge() {
        /* Whether current clues are inconsistent with lights. */
        const p = this.puzzle;
        for (let r = 0; r < p.rows; r++)
            for (let c = 0; c < p.cols; c++)
                if (p.grid[r][c] === WALL && p.clues.get(RC(r, c)) !== this._clue_of(r, c))
                    return true;
        return false;
    },

    async _auto_update_clues() {
        /* Recounting strategy under 「Lights First」:
         * ask (default) / auto / keep. Return whether recounting is executed. */
        const policy = S.clue_recalc || "ask";
        if (policy === "keep") {
            this.status("Manually set clues kept (No auto recount).\n" +
                        "You can set recounting strategy at 「⚙ Settings → Clues Recounting and Effect」).");
            return false;
        }
        if (policy === "ask" && this._clues_diverge()) {
            const yes = await dlgConfirm(
                "Clues Recounting",
                "Under rules of 「Lights First」, all clues should be recount.\n" +
                "Recounting may cover your clue settings.\n\n" +
                "Continue?\n" +
                "「Yes」Recount & Cover　「No」Keep\n" +
                "(You can set recounting strategy at 「⚙ Settings → Clues Recounting and Effect」)");
            if (!yes) {
                this.status("Manually set clues kept (No auto recount).");
                return false;
            }
        }
        this._update_all_clues();
        return true;
    },

    _mark_unverified() { this._verified_unique = false; },

    async clear_lights() {
        /* Clear every light — with a confirmation, exactly like
         * 「(Re-)Build the Board」 (quest item 7.(1)). */
        if (this._edit_locked("Clear All Lights")) return;
        if (!this.puzzle.lights.size) {
            this.status("No lights to clear!");
            bell();
            return;
        }
        if (!await dlgConfirm(
                "Clear All Lights",
                `All ${this.puzzle.lights.size} lights will be removed.\n` +
                "Walls, clues and 「×」 marks are kept.\n\n" +
                "Continue?\n" +
                "(「↩ Undo (Ctrl+Z)」 can bring them back.)"))
            return;
        this._push_undo("Clear All Lights");
        const n = this.puzzle.lights.size;
        this.puzzle.lights.clear();
        if (this.paradigm === "lights") await this._auto_update_clues();
        this._mark_unverified();
        this._redraw();
        this.status(`All ${n} lights cleared.`);
    },

    async clear_all_clues() {
        /* Keep only the walls: drop every clue number, so that the clue
         * design can start over while the shape of the walls stays
         * (quest item 7.(2), 「Clues First」). */
        if (this._edit_locked("Clear All Clues")) return;
        const p = this.puzzle;
        if (!p.clues.size) {
            this.status("No clues to clear!");
            bell();
            return;
        }
        if (this.paradigm === "lights") {
            if (!await dlgConfirm(
                    "Clear All Clues",
                    "This board is under 「Lights First」, where the clues are " +
                    "recounted from the lights.\nClearing them here makes " +
                    "little sense, but it is possible.\n\n" +
                    "Continue?"))
                return;
        }
        if (!await dlgConfirm(
                "Clear All Clues",
                `All ${p.clues.size} clue numbers will be removed; the walls ` +
                "stay as they are, as 「No Clue」 walls.\n\n" +
                "This is meant for redesigning the clues of a finished shape " +
                "(For instance with the same walls but new logic).\n" +
                "「↩ Undo (Ctrl+Z)」 can bring the clues back."))
            return;
        this._push_undo("Clear All Clues");
        const n = p.clues.size;
        p.clues.clear();
        p.clue_active.clear();
        this._mark_unverified();
        if (this.paradigm === "lights") await this._auto_update_clues();   // recounted from the lights at once
        this._redraw();
        this.status(`All ${n} clues cleared: only the walls remain.`);
    },

    async apply_outline(kind) {
        /* Apply an outline shape to the puzzle scope (v1.0.1).
         * 「rectangle」 only brings every Hole cell back into the scope;
         * the shaped outlines rebuild the board (after confirmation). */
        if (this._edit_locked("Change the Outline")) return;
        const p = this.puzzle;
        if (kind === "rectangle") {
            let any = false;
            for (let r = 0; r < p.rows && !any; r++)
                for (let c = 0; c < p.cols; c++)
                    if (p.grid[r][c] === OUTSIDE) { any = true; break; }
            if (!any) {
                this.status("The board is already a full rectangle (No Hole cells).");
                bell();
                return;
            }
            this._push_undo("Outline: Rectangle (Full Board)");
            for (let r = 0; r < p.rows; r++)
                for (let c = 0; c < p.cols; c++)
                    if (p.grid[r][c] === OUTSIDE) p.grid[r][c] = WHITE;
            this._verified_unique = false;
            this._redraw();
            this.status("All the Hole cells are back in the puzzle scope: full rectangle.");
            return;
        }
        const [label, prompt, lo, hi, dflt] = OUTLINE_META[kind];
        const ans = await dlgPrompt(`Outline: ${label}`, `${prompt} (${lo}~${hi}):`, String(dflt));
        if (ans === null || ans === undefined) return;
        const n = parseInt(ans);
        if (isNaN(n) || n < lo || n > hi) {
            await dlgAlert("Input Error", `Please enter an integer between ${lo} and ${hi}!`);
            return;
        }
        if (!await dlgConfirm("Confirm",
                `The board will be REBUILT with a 「${label}」 outline (ALL ELEMENTS cleared), Continue?`))
            return;
        this._push_undo(`Outline: ${label}`);
        const [R, Cn, inside] = outlineMask(kind, n);
        const np = new Puzzle(R, Cn);
        for (let r = 0; r < R; r++)
            for (let c = 0; c < Cn; c++)
                if (!inside.has(RC(r, c))) np.grid[r][c] = OUTSIDE;
        this.puzzle = np;
        this.anchor = null;
        this.backup_lights = null;
        this._dig_undo = null;
        this._verified_unique = false;
        this.currentSource = null;
        this.marks.clear();
        document.getElementById("inpName").value = "";
        this.board.set_anchor(null);
        this.board.build(this.puzzle);
        this._after_resize();
        this._redraw();
        this.status(`Outline 「${label}」 applied: board rebuilt to ${R} × ${Cn} ` +
                    `(${inside.size} cells in the scope). Coordinates are never renumbered.`);
    },

    async new_puzzle() {
        if (this._edit_locked("Rebuild the Board")) return;
        const R = parseInt(document.getElementById("inpRows").value);
        const Cn = parseInt(document.getElementById("inpCols").value);
        if (isNaN(R) || isNaN(Cn)) {
            await dlgAlert("Input Error", "The number of rows and columns must be integers!");
            return;
        }
        if (!(R >= 2 && R <= _maxDim() && Cn >= 2 && Cn <= _maxDim())) {
            await dlgAlert("Input Error",
                           `The number of rows and columns must be between 2 and ${_maxDim()}(Inclusive)!`);
            return;
        }
        if (!await dlgConfirm("Confirm", "ALL ELEMENTS will be cleared after rebuilding the board, Continue?"))
            return;
        this._push_undo("Rebuild the Board");
        this.puzzle = new Puzzle(R, Cn);
        this.anchor = null;
        this.backup_lights = null;
        this._dig_undo = null;
        this._verified_unique = false;
        this.currentSource = null;
        this.marks.clear();
        document.getElementById("inpName").value = "";
        this.board.set_anchor(null);
        this.board.build(this.puzzle);
        this._after_resize();
        this._redraw();
        this.status(`Void board of ${R} × ${Cn} is rebuilt! Please choose the Design Approach and start designing.`);
    },
});

// ============================================================
// AkariDesignerApp —— Part 3: Determinations ①②③
// ============================================================

Object.assign(AkariDesignerApp.prototype, {

    _judged_puzzle() {
        /* Construct puzzle for determination: consider valid clues; whether to
         * consider fainter(hidden) clues depends on settings.
         * Return [tmp, active_n, hidden_n, hidden_used]. */
        const p = this.puzzle;
        const includeHidden = !!S.judge_include_hidden;
        const tmp = new Puzzle(p.rows, p.cols);
        tmp.grid = p.grid.map(row => row.slice());
        let activeN = 0, hiddenN = 0;
        for (const [key, k] of p.clues) {
            const [r, c] = unRC(key);
            if (p.grid[r][c] !== WALL) continue;
            if (p.clue_active.get(key) !== false) activeN++;
            else {
                hiddenN++;
                if (!includeHidden) continue;      // hidden clues are not included
            }
            tmp.clues.set(key, k);
            tmp.clue_active.set(key, true);
        }
        return [tmp, activeN, hiddenN, includeHidden];
    },

    async check_solvable() {
        const p = this.puzzle;
        const w = p.white_count();
        if (!w) {
            await dlgAlert("Cannot Determine", "No valid 「Not Wall」 cells!");
            return;
        }
        if (w > 300 && !await dlgConfirm("Scale Prompt",
                `${w} 「Not Wall」 cells currently. Determination may last long, continue?`))
            return;

        const [tmp, activeN, hiddenN, hiddenUsed] = this._judged_puzzle();
        // Explicit statement of clues effect
        let clueNote = `${activeN} valid clues considered in this determination`;
        if (hiddenN) {
            if (hiddenUsed)
                clueNote += `. ${hiddenN} fainter/hiden clues considered additionally (Checked in settings to consider).`;
            else
                clueNote += `; ${hiddenN} other fainter/hiden clues not considered.` +
                            "\nYou can change this setting in 「⚙ Settings → Clues Recounting and Effect」.";
        } else clueNote += "; no fainter/hiden clues.";
        clueNote += "\n" + TRI_UNIQUENESS_NOTE;

        this.status(`Solvability determinating (${activeN + (hiddenUsed ? hiddenN : 0)} clues considered)...`);

        // (0) The common sense of the quest, applied before any searching:
        //     a board without a single usable clue but with 2 adjoining
        //     Not Wall cells is bound to have MULTIPLE SOLUTIONS.
        if (_noClueMultiple(tmp)) {
            this._verified_unique = false;
            this.status("Determination ①:MULTIPLE SOLUTIONS ✘ (No clue at all)");
            await dlgAlert(
                "Solvability Determination",
                "MULTIPLE SOLUTIONS ✘:\n" +
                "      There is not a single usable clue, while at least two\n" +
                "      Not Wall cells share a common edge.\n" +
                "      Any such board has many solutions — no searching was " +
                "needed to tell.\n\n" + clueNote);
            return;
        }

        // (1) Existence: consider walls together with clues
        let res1;
        try {
            res1 = await runDetermine(tmp, true, 2, 8000);
        } catch (e) {
            await dlgAlert("Solvability Determination",
                           "The determination stopped because of an internal error:\n" +
                           String((e && e.message) || e));
            return;
        }
        const sols = (res1.solutions || []).map(sol =>
            new Set(sol.map(([r, c]) => RC(r, c))));
        const aborted = !!res1.aborted;
        if (aborted && !sols.length) {
            this.status("Determination ①: Too large scale, cannot determine in time limit!");
            await dlgAlert("Solvability Determination",
                           "Too large searching scale, cannot determine!\nYou can downsize the board or add clues.\n\n" + clueNote);
            return;
        }
        if (!sols.length) {
            // Diagnosis: is the cause of NO SOLUTION related to clues or just to the walls
            let wallSols = Array.isArray(res1.wallSolutions) ? res1.wallSolutions : null;
            if (wallSols === null) {
                try { wallSols = (await runDetermine(p, false, 1, 8000)).solutions || []; }
                catch (e) { wallSols = []; }
            }
            this._verified_unique = false;
            this.status("Determination ①:NO SOLUTION ✘ (Under current walls and clues)");
            const msg = wallSols.length
                ? "NO SOLUTION ✘:\n      There exists some feasible light positions only regarding the walls.\n      But they will all go wrong under current clues!\n      Please change some clues or walls before determinating again."
                : "NO SOLUTION ✘:\n      There does not exist any feasible light positions even only regarding the walls!\n      Please change some walls before determinating again.";
            await dlgAlert("Solvability Determination", msg + "\n\n" + clueNote);
            return;
        }
        let S_ = sols[0];
        this.backup_lights = S_;

        // (2) Uniqueness: consider clues and the walls
        // (The uniqueness result also refreshes the 「verified」 flag used by
        // the default file name, taking over the role of Determination ②)
        let uniqMsg;
        if (aborted) {
            uniqMsg = "Uniqueness Determination: Too large scale, cannot determine!";
        } else if (sols.length >= 2) {
            this._verified_unique = false;
            uniqMsg = "MULTIPLE SOLUTIONS for considered clues ✔✘!\nAnother solution has been showed for backup configuration.";
            const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
            const alt = same(new Set(p.lights), sols[0]) ? sols[1] : sols[0];
            S_ = alt;
            this.backup_lights = alt;
        } else {
            this._verified_unique = true;
            uniqMsg = "UNIQUE SOLUTION for considered clues ✔✔!";
        }

        // (3) Uniqueness only considering the walls
        let wallSols2 = Array.isArray(res1.wallSolutions) ? res1.wallSolutions : null;
        let wallAborted = !!res1.wallAborted;
        if (wallSols2 === null) {
            try {
                const r2 = await runDetermine(p, false, 2, 8000);
                wallSols2 = r2.solutions || [];
                wallAborted = !!r2.aborted;
            } catch (e) { wallSols2 = []; wallAborted = false; }
        }
        let inherent;
        if (wallAborted && wallSols2.length < 2)
            inherent = "Uniqueness Determination (Only considering the walls): Too large scale, cannot determine!";
        else if (wallSols2.length >= 2)
            inherent = "MULTIPLE SOLUTIONS when only considering the walls ✔✘!";
        else
            inherent = "UNIQUE SOLUTION even when only considering the walls ✔✔!";

        this._show_backup(S_, "Backup Configuration (Another solution found by Determination ①)");
        this.status("Determination ① completed:" + uniqMsg.replace(/\n/g, " "));
        await dlgAlert("Solvability Determination",
                       `Feasible light positions exist ✔! (${S_.size} lights in total, showed as backup configuation)\n\n${uniqMsg}\n\n${inherent}\n\n${clueNote}`);
    },

    // ---------------- Determination ②: Uniqueness (NO/UNIQUE/MULTIPLE SOLUTIONS) ----------------
    async check_unique() {
        const p = this.puzzle;
        const [tmp, active, hiddenN, hiddenUsed] = this._judged_puzzle();
        let hiddenNote = "";
        if (hiddenN)
            hiddenNote = hiddenUsed ? ` (${hiddenN} fainter clues considered additionally)`
                                    : ` (${hiddenN} fainter clues not considered)`;
        const w = p.white_count();
        if (w > 300 && !await dlgConfirm("Scale Prompt",
                `${w} Not Wall cells currently (${active + (hiddenUsed ? hiddenN : 0)} clues considered ${hiddenNote}),` +
                "The time complexity of Uniqueness Determination is an exponential function of the number of Not Wall cells." +
                "The determination may last long. Continue?"))
            return;
        this.status(`Determinating uniqueness with ${active + (hiddenUsed ? hiddenN : 0)} clues${hiddenNote}, please wait...`);

        let res;
        try {
            res = await runDetermine(tmp, true, 2, 8000);
        } catch (e) {
            await dlgAlert("Uniqueness Determination",
                           "The determination stopped because of an internal error:\n" +
                           String((e && e.message) || e));
            return;
        }
        const sols = (res.solutions || []).map(sol =>
            new Set(sol.map(([r, c]) => RC(r, c))));
        const aborted = !!res.aborted;
        if (aborted && !sols.length) {
            this.status("Determination ②: Too large scale, cannot determine in time limit!");
            await dlgAlert("Uniqueness Determination",
                           "Too large searching scale, cannot determine!\nYou can downsize the board or add clues.\n\n" +
                           TRI_UNIQUENESS_NOTE);
            return;
        }
        if (!sols.length) {
            this._verified_unique = false;
            this.status("Determination ②: NO SOLUTION ✘ - Cannot meet all Akari rules wherever lights are set.");
            await dlgAlert("Uniqueness Determination",
                           "NO SOLUTION ✘:\nCannot meet all Akari rules wherever lights are set under current walls and clues.\n\n" +
                           TRI_UNIQUENESS_NOTE);
            return;
        }
        const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
        if (sols.length === 1) {
            const S_ = sols[0];
            this._verified_unique = true;
            let msg;
            if (same(new Set(p.lights), S_)) {
                msg = "UNIQUE SOLUTION ✔✔!\nCurrent light positions are just the solution!";
            } else if (this._user_board_complete()) {
                msg = "UNIQUE SOLUTION ✔✔!\nCurrent light positions are not the solution!\nThe solution has been showed in an independent window.";
                this._show_backup(S_, "The UNIQUE SOLUTION");
            } else {
                msg = "UNIQUE SOLUTION under current clues ✔✔!\nYou can continue putting lights.";
            }
            this.status("Determination ②:" + msg.replace(/\n/g, " "));
            await dlgAlert("Uniqueness Determination", msg + "\n\n" + TRI_UNIQUENESS_NOTE);
            return;
        }

        this._verified_unique = false;
        const alt = !same(new Set(p.lights), sols[0]) ? sols[0] : sols[1];
        this._show_backup(alt, "Another Solution");
        this.status("Determination ②: MULTIPLE SOLUTIONS ✔✘ - Another solution must exist however lights are put.");
        await dlgAlert("Uniqueness Determination",
                       "MULTIPLE SOLUTIONS ✔✘!\nThere must exist another solution under current walls and clues.\n\n" +
                       "Another solution has been showed in an independent window.\n" +
                       "You can restore some clues, add some clues or change the walls to determine again.\n\n" +
                       TRI_UNIQUENESS_NOTE);
    },

    _user_board_complete() {
        const p = this.puzzle;
        const lit = p.lit_info();
        for (const cell of p.white_cells()) {
            const k = RC(...cell);
            if (!(lit.get(k) > 0) && !p.lights.has(k)) return false;
        }
        return true;
    },

    // ---------------- Determination ③: Difficulty Evaluation ----------------
    async check_difficulty() {
        /* Evaluate the difficulty in the background, with a wall-clock
         * budget: the interface never freezes on large boards (quest item
         * 4.(2), cured by running ③ through the worker). */
        if (this._diff_busy) {
            this.status("The difficulty is already being evaluated — one moment…");
            return;
        }
        const [tmp, activeN, hiddenN, hiddenUsed] = this._judged_puzzle();
        if (!tmp.white_count()) {
            await dlgAlert("Cannot Evaluate", "No valid 「Not Wall」 cells!");
            return;
        }
        this._diff_busy = true;
        const counted = activeN + (hiddenUsed ? hiddenN : 0);
        this.status(`Difficulty evaluating (${counted} clues considered, up to 6 s)…`);
        let d;
        try {
            d = await runDifficulty(tmp, 6000);
        } catch (e) {
            this._diff_busy = false;
            this.status("Difficulty Evaluation: an internal error occurred.");
            await dlgAlert("Difficulty Evaluation",
                           "The evaluation stopped because of an internal error:\n" +
                           String((e && e.message) || e));
            return;
        }
        this._diff_busy = false;
        if (!d || !d.ok) {
            const m = (d && d.msg) || "The evaluation could not be completed.";
            this.status("Determination ③:" + m.split("\n")[0]);
            await dlgAlert("Difficulty Evaluation", m);
            return;
        }
        const s = d.stats || {};
        const lines = [
            `Difficulty Coefficient: ${d.score}`,
            `Difficulty Level: ${d.level}`,
            "",
            "Used Skills Statistics:",
            `     T1 Direct Deduction                                  × ${s.T1 || 0} (Weighted 1)`,
            `     T2 Only Light                                             × ${s.T2 || 0} (Weighted 3)`,
            `     T3 Structure Technique                            × ${s.T3 || 0} (Weighted 8)`,
            `     T4 Shallow 「Reductio Ad Absurdum」 × ${s.T4 || 0} (Weighted 25)`,
        ];
        if (d.guesses > 0)
            lines.push(`     T5 Necessary Assumption Branches       × ${d.guesses} (Weighted 120)`);
        else
            lines.push("     No assumptions needed! ✔");
        lines.push(
            "",
            "Where 「shallow」 ends (v1.1.0, quantitatively):",
            "     T4 = an assumption whose contradiction appears inside ONE",
            "          propagation closure (Assumption depth 1).",
            "     T5 = a position that needs assumption depth 2 or more;",
            "          it is counted by the number of branch points on the",
            "          cheapest path, so a 2-way or 3-way choice at the",
            "          same place still counts ONCE.",
            "",
            "Difficulty Ranges (Triangular board):",
            "     ≤23                                                    NOVICE",
            "     24~79                                                EASY",
            "     80~239                                            MEDIUM",
            "     240~639                                              HARD",
            "     ≥640 (Or Assumption Needed)      EXPERT",
            "",
            "The tier NAMES are shared with Akari Designer, but the",
            "coefficients are NOT comparable between the two programmes: a",
            "triangular cell has 3 edge-neighbours instead of 4, so T1/T2",
            "settle fewer cells while T2/T3 fire more often per cell. The",
            "thresholds are ~20% lower for that reason, and no new tier is",
            "invented.");
        if (d.seconds) lines.push("", `(Took ${Number(d.seconds).toFixed(1)} s.)`);
        this.status(`Determination ③:Difficulty Coefficient ${d.score} → ${d.level}`);
        await dlgAlert("Difficulty Evaluation", lines.join("\n"));
    },
});

// ============================================================
// AkariDesignerApp —— Part 4: Digging, File I/O, Graphs, Banks, Links, Settings
// ============================================================

Object.assign(AkariDesignerApp.prototype, {

    // ---------------- Determination ④: Dig for Hard! ----------------
    open_dig() {
        if (this.digDlg) { this.digDlg.bringToFront(); return; }
        if (this._edit_locked("Dig for Hard!")) return;
        if (![...this.puzzle.clue_active.values()].some(v => v)) {
            dlgAlert("Cannot Dig", "No valid clues to remove!");
            return;
        }
        this.digDlg = new DigDialog(this);
    },

    apply_dig(removed) {
        /* Apply the digging result: removed clues are marked as invalid
         * (Fainter), and a snapshot is saved for 「↩ Undo Digging」. */
        if (this._edit_locked("Apply the Digging Result")) return;
        const p = this.puzzle;
        this._push_undo("Dig for Hard!");
        this._dig_undo = new Map();
        for (const [r, c] of removed) {
            const key = RC(r, c);
            if (p.clues.has(key)) this._dig_undo.set(key, p.clue_active.get(key) !== false);
        }
        for (const [r, c] of removed) {
            const key = RC(r, c);
            if (p.clues.has(key)) p.clue_active.set(key, false);
        }
        // Uniqueness of the digging result has been guaranteed by the digging algorithm.
        this._verified_unique = true;
        this._redraw();
        this.status(`Digging completed: ${removed.length} clues removed (Showed in fainter color).\n` +
                    "You can click 「↩ Undo Digging」 to restore them, or manually set one by one.");
    },

    undo_dig() {
        if (this._edit_locked("Undo Digging")) return;
        if (!this._dig_undo) {
            this.status("No digging operation can be undone!");
            bell();
            return;
        }
        this._push_undo("Undo Digging");
        let restored = 0;
        for (const [key, on] of this._dig_undo) {
            if (this.puzzle.clues.has(key)) {
                this.puzzle.clue_active.set(key, on);
                restored++;
            }
        }
        this._dig_undo = null;
        this._mark_unverified();
        this._redraw();
        this.status(`${restored} clues before digging restored.`);
    },

    // ---------------- Puzzle File: Open / Save (interface metadata included) ----------------
    _save_text() {
        /* .akari3 data: puzzle data + interface metadata (Design Approach &
         * Puzzle Name). Metadata lives in an independent UI field and is
         * ignored by old versions of the software. */
        const d = this.puzzle.to_dict();
        d.ui = { paradigm: this.paradigm,
                 name: document.getElementById("inpName").value.trim() };
        return JSON.stringify(d, null, 1);
    },

    _adopt_puzzle(p, paradigm = null, name = "", source = "", sourceRef = null) {
        /* Load a puzzle into the main interface (Open & Import). */
        this._push_undo("Open/Import a Puzzle");
        this.puzzle = p;
        this.currentSource = sourceRef || null;
        this.marks.clear();
        if (!["lights", "walls"].includes(paradigm))
            // No metadata → a reasonable deduce: no lights probably leads to 「Clues First」
            paradigm = (p.clues.size && !p.lights.size) ? "walls" : "lights";
        this.paradigm = paradigm;
        document.getElementById("paraLights").checked = paradigm === "lights";
        document.getElementById("paraWalls").checked = paradigm === "walls";
        this._buildEditRow();
        this.board.show_inactive = (paradigm === "walls");
        document.getElementById("inpName").value = name;
        this.anchor = null;
        this.backup_lights = null;
        this._dig_undo = null;
        this._verified_unique = false;
        this.board.set_anchor(null);
        this.board.build(this.puzzle);
        this._after_resize();
        this._redraw();
        this.status(`Opened: ${source}(${p.rows} × ${p.cols}, ${paradigm === "walls" ? "Clues First" : "Lights First"})` +
                    (sourceRef && sourceRef.kind === "example"
                        ? "\nThis is a read-only EXAMPLES Bank puzzle: saving will create a copy in your Akari Bank."
                        : ""));
        this.zoomBar.refresh();
    },

    async save_puzzle() {
        /* Save the board. With 「Save in place」 on, a board that came from
         * the Local Bank or the External Bank is written straight back into
         * that entry instead of asking for a new name (quest item 9.(0)).
         * A board opened from the EXAMPLES Bank is NEVER written back: it
         * always goes through 「Save As」, i.e. a new name in the Local Bank. */
        if (this.currentSource && this.currentSource.kind === "example") {
            await this._save_example_copy();
            return;
        }
        if (S.save_in_place && this.currentSource &&
            ["local", "ext"].includes(this.currentSource.kind)) {
            try {
                const text = this._save_text();
                if (this.currentSource.kind === "local") {
                    const bank = bankLoad();
                    bank[this.currentSource.name] = text;
                    bankSave(bank);
                } else if (this.currentSource.kind === "ext" && this.extDirHandle) {
                    const fh = await this.extDirHandle.getFileHandle(this.currentSource.name, { create: true });
                    const w = await fh.createWritable();
                    await w.write(text);
                    await w.close();
                } else {
                    throw new Error("This board no longer belongs to a writable bank entry.");
                }
                this.status(`Saved in place: ${this.currentSource.name}`);
                this._refresh_library();
                return;
            } catch (e) {
                await dlgAlert("Failed to save!", String((e && e.message) || e));
                return;
            }
        }
        const name = await this.auto_filename();
        downloadBlob(new Blob([this._save_text()], { type: "application/json" }), name + ".akari3");
        this.currentSource = { kind: "download", name: name + ".akari3" };
        this.status(`Akari saved: ${name}.akari3 (Check the Downloads folder)`);
    },

    async _example_notice() {
        /* The first time a puzzle from the EXAMPLES Bank is saved, say plainly
         * that the example itself is never overwritten. */
        if (this._examples_notice_shown) return;
        this._examples_notice_shown = true;
        await dlgAlert("EXAMPLES Bank",
            "This puzzle comes from the EXAMPLES Bank; saving will create a copy in your Akari Bank.");
    },

    async _save_example_copy() {
        /* 「Save As」 for a puzzle opened from the EXAMPLES Bank: always a NEW
         * name in the Local Bank, never the example file. */
        await this._example_notice();
        const name = await this.auto_filename();
        const bank = bankLoad();
        let finalName = name, i = 1;
        while (finalName + ".akari3" in bank) finalName = `${name}_${++i}`;
        bank[finalName + ".akari3"] = this._save_text();
        bankSave(bank);
        this.status(`Saved as a copy in Akari Bank: ${finalName}.akari3 ` +
                    "(The EXAMPLES Bank file was not touched.)");
        this._refresh_library();
        return finalName + ".akari3";
    },

    async quick_save_library() {
        /* Saving into Akari Bank via one-click: automatically named. */
        if (this.currentSource && this.currentSource.kind === "example")
            await this._example_notice();
        const name = await this.auto_filename();
        const bank = bankLoad();
        let finalName = name, i = 1;
        while (finalName + ".akari3" in bank) finalName = `${name}_${++i}`;
        bank[finalName + ".akari3"] = this._save_text();
        bankSave(bank);
        this.status(`Akari saved into Akari Bank: ${finalName}.akari3`);
        this._refresh_library();
    },

    open_puzzle() {
        if (this._edit_locked("Open Akari")) return;
        document.getElementById("fileOpen").click();
    },

    async _load_content(text, sourceName, { ask_lights = true, sourceRef = null } = {}) {
        let p, ui = {};
        try {
            const d = JSON.parse(text);
            ui = (d && typeof d === "object" && d.ui) || {};
            p = Puzzle.from_dict(d);
        } catch (e) {
            await dlgAlert("Failed to open!", String((e && e.message) || e));
            return false;
        }
        if (p.lights.size && ask_lights) {
            const ans = await dlgYesNoCancel(
                "Open Akari",
                "This akari file contains lights. Keep them?\n\n" +
                "「Yes」 Open with the lights\n(Recommended for continuing designing the puzzle)\n" +
                "「No」 Open without the lights\n(Recommended for testing the puzzle)\n" +
                "You can select 「No」 to avoid being spoiled by seeing the answer!\n" +
                "「Cancel」 Cancel opening");
            if (ans === null) return false;
            if (!ans) p.lights.clear();
        }
        this._adopt_puzzle(p, ui.paradigm || null, ui.name || "", sourceName, sourceRef);
        return true;
    },

    // ---------------- Shareable links (v1.1.0) ----------------
    async open_url() {
        /* Open a puzzle from its link (quest item 10). */
        if (this._edit_locked("Open a link")) return;
        const U = _urls();
        if (!U || typeof U.readUrl !== "function") {
            await dlgAlert("Open a Link", "The link layer is not available in this copy.");
            return;
        }
        const text = await dlgLinkPrompt();
        if (!text) return;
        let puzzle, info;
        try {
            ({ puzzle, info } = U.readUrl(text));
        } catch (e) {
            await dlgAlert("Open a Link", String((e && e.message) || e));
            return;
        }
        this._adopt_puzzle(puzzle, null, "", "a shared link");
        this.status(`Opened from a link: ${info.rows} × ${info.cols}, ` +
                    `${info.clues} clues.`);
    },

    async copy_url(show = false) {
        /* Copy the shareable link of the current board to the clipboard.
         * When the address of this deployment is known (the page itself, or
         * the 「web_base_url」 setting), the copied text is a complete,
         * clickable URL; otherwise only the 「#tri/…」 fragment can be copied
         * and the dialog says so. */
        const U = _urls();
        const p = this.puzzle;
        if (!p.white_count()) {
            await dlgAlert("Share the Link", "The board has no Not Wall cell yet.");
            return;
        }
        if (!U || typeof U.puzzleUrl !== "function") {
            await dlgAlert("Share the Link", "The link layer is not available in this copy.");
            return;
        }
        this._syncHash();
        const url = U.puzzleUrl(p);
        const complete = url.startsWith("#") === false;
        let note = "";
        if (!complete)
            note += "\n\nThe text above is only the fragment part of the link. " +
                    "Append it to the address of the Akari_Triangle Designer " +
                    "web version to open it.\n" +
                    "Set that address once at 「⚙ Settings → Files & Banks → " +
                    "Share links」: every copied link will then be complete " +
                    "and clickable.";
        if (p.lights.size)
            note += "\nThe link carries the puzzle, not the answer, so the " +
                    "lights are not included.";
        const copied = await copyText(url);
        this.status(copied
            ? (complete ? `Link copied (${url.length} characters).`
                        : "Fragment copied. Set the web version's address in " +
                          "「⚙ Settings → Files & Banks → Share links」 to copy a complete link.")
            : "The clipboard was not available; the link is shown instead.");
        if (show || !copied || !complete)
            await dlgAlert("Share the Link", (copied ? "" : "The link could not be copied automatically.\n\n") + url + note);
        else if (note)
            await dlgAlert("Share the Link", "The link has been copied." + note);
    },

    async show_puzzle_code() {
        const U = _urls();
        if (!U || typeof U.puzzleCode !== "function") {
            await dlgAlert("Puzzle Code", "The link layer is not available in this copy.");
            return;
        }
        const code = U.puzzleCode(this.puzzle);
        await dlgAlert(
            "Puzzle Code",
            `The puzzle code of this board is\n\n        ${code}\n\n` +
            "It appears in the default file name, so a file can always be " +
            "traced back to its link — the long URL never has to be a file " +
            "name.\n\nThe link itself:\n" + U.puzzleUrl(this.puzzle));
    },

    // ---------------- Import graphs ----------------
    import_image() {
        if (this._edit_locked("Import Akari Graph")) return;
        document.getElementById("fileImport").click();
    },

    async _import_image_file(file) {
        let p, st;
        try {
            [p, st] = await import_puzzle_image(file);
        } catch (e) {
            await dlgAlert("Failed to import!", String((e && e.message) || e));
            return;
        }
        let msg = `Graph identified: ${st.rows} × ${st.cols} board, ${st.clues} clues` +
                  `${st.lights ? ", lights included" : ""}.`;
        if (st.dim)
            msg += `\nCAUTION: ${st.dim} clues on the wall cannot be identified. ` +
                   "\nThey are regarded as 「No Clue」 walls. Please check manually.";
        if (st.uncertain)
            msg += `\nCAUTION: The color of ${st.uncertain} sampling points deviate significantly from the known theme, ` +
                   "indicating a potential error in the grid pattern.\nPlease check manually.";
        if (p.lights.size) {
            const ans = await dlgYesNoCancel(
                "Import Akari Graph",
                msg + "\n\nLights included in the graph, keep them?\n" +
                "(Recommended for testing the puzzle. Select 「No」 to avoid being spoiled by seeing the answer!)");
            if (ans === null) return;
            if (!ans) p.lights.clear();
        } else {
            await dlgAlert("Import Akari Graph", msg);
        }
        this._adopt_puzzle(p, null, "", file.name);
    },

    async import_graph_blob(blob, name) {
        /* Entry point used by the Akari Graph Bank. */
        const file = new File([blob], name || "graph.png",
                              { type: blob.type || "image/png" });
        await this._import_image_file(file);
    },

    // ---------------- Default file name format ----------------
    _next_serial() {
        /* The next serial number in the Local Bank (scan all 6-digit prefixes). */
        let n = 0;
        for (const fn of Object.keys(bankLoad())) {
            const m = fn.match(/^(\d{6})_/);
            if (m) n = Math.max(n, parseInt(m[1]));
        }
        return n + 1;
    },

    _level_en(level) {
        for (const [prefix, en] of AkariDesignerApp.LEVEL_EN)
            if (String(level).startsWith(prefix)) return en;
        return "Unknown";
    },

    _completeness() {
        /* The Completeness tag in the default file name:
         * (Sparse_k_w) = k valid clues on w walls in total;
         * (Full_w) = every one of the w walls has a valid clue.
         * Marked only when Uniqueness Determination has been executed, or "▲" there. */
        if (!this._verified_unique) return "▲";
        const p = this.puzzle;
        let walls = 0;
        for (let r = 0; r < p.rows; r++)
            for (let c = 0; c < p.cols; c++)
                if (p.grid[r][c] === WALL) walls++;
        const active = _validClueCount(p);
        return active === walls ? `(Full_${walls})` : `(Sparse_${active}_${walls})`;
    },

    _attribution_prefix() {
        /* The part of the default file name that tells who exported the
         * puzzle (quest item 1.(7)):
         *     full → channel badge + user name   「AK-Acxis」「G-Alice」
         *     name → only the user name          「Acxis」
         *     none → nothing */
        const mode = S.filename_attribution || "full";
        if (mode === "none") return "";
        const acc = this.account;
        if (acc === null) return mode === "full" ? "Guest" : "";
        if (mode === "name") return acc.name || "Guest";
        const A = _accounts();
        return (A && typeof A.attribution === "function")
            ? A.attribution(acc, 12) : (acc.name || "Guest");
    },

    async auto_filename() {
        /* e.g. 「AK-Acxis_000005_Hard(Sparse_6_16)_wvb7jx_【Ciallo】_20261208_190000」.
         * Difficulty is evaluated on the spot with a short budget, so a hard
         * board cannot make saving slow; when it is not finished in time,
         * 「▲」 is written instead. */
        const parts = [];
        const prefix = this._attribution_prefix();
        if (prefix) parts.push(prefix);
        parts.push(String(this._next_serial()).padStart(6, "0"));
        const U = _urls();
        const p = this.puzzle;
        const active = _validClueCount(p);
        const w = p.white_count();
        let level = "▲";
        if (active > 0 && w <= 4000) {
            try {
                const d = await runDifficulty(p, 2000);
                if (d && d.ok) level = this._level_en(d.level);
            } catch (e) { /* keep ▲ */ }
        }
        parts.push(`${level}${this._completeness()}`);
        if (U && typeof U.puzzleCode === "function") {
            try { parts.push(U.puzzleCode(p)); } catch (e) { /* no code */ }
        }
        const name = document.getElementById("inpName").value.trim();
        parts.push(name ? `【${name}】` : "【▲】");
        if (S.filename_with_time) {
            const d = new Date();
            parts.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}` +
                       `_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`);
        }
        return parts.join("_");
    },

    // ---------------- Akari Bank ----------------
    open_library() {
        /* Re-show the bank when it is already open — including when it is
         * behind other windows (quest item 9.(1)). */
        if (this.libraryWin) { this.libraryWin.bringToFront(); return; }
        this.libraryWin = new LibraryWindow(this);
    },
    _refresh_library() { if (this.libraryWin) this.libraryWin.refresh(); },

    // ---------------- EXAMPLES Bank (v1.1.1) ----------------
    open_examples_bank() {
        if (this.examplesWin) { this.examplesWin.bringToFront(); return; }
        this.examplesWin = new ExamplesBankWindow(this);
    },
    _refresh_examples_bank() { if (this.examplesWin) this.examplesWin.refresh(); },

    // ---------------- Akari Graph Bank (v1.1.0) ----------------
    open_graph_bank() {
        if (this.graphWin) { this.graphWin.bringToFront(); return; }
        this.graphWin = new GraphBankWindow(this);
    },
    _refresh_graph_bank() { if (this.graphWin) this.graphWin.refresh(); },

    // ---------------- Output graphs ----------------
    async export_image(with_lights, bank = true) {
        /* Output the graph. With `bank=true` (The default) the file goes into
         * the 「Akari Graph Bank」 (IndexedDB in the browser), exactly as
         * 「⚡ Save into Akari Bank」 does for .akari3 files (quest item 9.(3));
         * the download variant is still offered. */
        let name = await this.auto_filename();
        name += with_lights ? "(With Lights)" : "(No Lights)";
        const blob = await export_puzzle_image(this.puzzle, { cell: 40, show_lights: with_lights, format: "png" });
        if (bank) {
            try {
                const rec = await GraphBankStore.add(blob, name + ".png");
                this.status(`Graph output into 「Akari Graph Bank」: ${rec.name}` +
                            "\nUse 「🖼 Akari Graph Bank」 to see it, or " +
                            "「Import Akari Graph…」 to read it back." +
                            (GraphBankStore.memoryOnly
                                ? "\n(IndexedDB is unavailable here: the picture is kept for this session only — use Download to keep it.)"
                                : ""));
                this._refresh_graph_bank();
            } catch (e) {
                await dlgAlert("Failed to output!", String((e && e.message) || e));
            }
        } else {
            downloadBlob(blob, name + ".png");
            this.status(`Graph output: ${name}.png (Check the Downloads folder)` +
                        "\nUse 「Import Akari Graph...」 to import graphs.");
        }
    },

    // ---------------- Settings dialog ----------------
    open_settings(tab = null) {
        if (this.settingsDlg) {
            this.settingsDlg.bringToFront(tab);
            return;
        }
        this.settingsDlg = new SettingsDialog(this, tab);
    },

    applyThemeAll() {
        /* Theme/display options changed: re-color everything. */
        this.board.apply_theme();
        this._redraw();
        if (this.solveWin)
            this.solveWin.board.redraw({ solve_feedback: true,
                                         marks: this.solveWin.marks,
                                         alarms: this.solveWin._alarms });
        for (const w of this.solveWins)
            w.board.redraw({ solve_feedback: true, marks: w.marks, alarms: w._alarms });
    },

    // ---------------- Account (v1.1.0) ----------------
    async _initAccounts() {
        const A = _accounts();
        if (!A || typeof A.loadVault !== "function") {
            this._refresh_account_widgets();
            return;
        }
        try {
            this.vault = await A.loadVault();
            // Finish an external-channel sign-in that came back from the
            // provider's page (?code=…&state=…), then reload the vault.
            let pending = null;
            try { pending = A.pendingLogin ? A.pendingLogin() : null; } catch (e) { pending = null; }
            const hasCode = (typeof URLSearchParams !== "undefined")
                ? !!new URLSearchParams(location.search || "").get("code") : false;
            if (pending && hasCode && typeof A.completeExternalLogin === "function") {
                try {
                    await A.completeExternalLogin(this.vault);
                    this.vault = await A.loadVault();
                    this.status("Signed in as: " + A.describe(A.currentAccount(this.vault)));
                } catch (e) {
                    this.status("Sign in: " + String((e && e.message) || e));
                }
            } else if (pending && !hasCode && A.forgetPendingLogin) {
                A.forgetPendingLogin();
            }
            if (hasCode || pending) {
                // The authorisation code has been used; do not leave it in the
                // address bar, where a refresh would replay it.
                try {
                    if (typeof history !== "undefined" && history.replaceState)
                        history.replaceState(null, "",
                            location.pathname + (location.hash || ""));
                } catch (e) { /* the address bar is a convenience */ }
            }
            this.account = A.currentAccount ? A.currentAccount(this.vault) : null;
        } catch (e) {
            this.vault = null;
            this.account = null;
        }
        this._refresh_account_widgets();
        if (this.settingsDlg) this.settingsDlg.refreshAccountTab();
        if (this.profileWin) this.profileWin.reload();
    },

    _refresh_account_widgets() {
        /* Keep the little avatar chip in step with the vault. */
        const A = _accounts();
        const cv = document.getElementById("avatarBadge");
        if (cv) drawAvatarBadge(cv, this.account, 30);
        const acc = this.account;
        const label = document.getElementById("accountName");
        if (label) {
            let name = acc ? (acc.name || "Account") : "Guest";
            if (name.length > 14) name = name.slice(0, 13) + "…";
            label.textContent = name;
        }
        const btn = document.getElementById("btnAccount");
        if (btn)
            btn.title = (A && typeof A.describe === "function")
                ? A.describe(acc) : (acc ? (acc.name || "Account") : "Guest");
    },

    async _account_changed(acc) {
        /* Called by the account windows after every switch or edit. */
        const A = _accounts();
        if (A && typeof A.loadVault === "function") {
            try {
                this.vault = await A.loadVault();
                this.account = A.currentAccount ? A.currentAccount(this.vault) : null;
            } catch (e) { /* keep the previous one */ }
        }
        this._refresh_account_widgets();
        if (this.settingsDlg) this.settingsDlg.refreshAccountTab();
        if (this.loginWin) this.loginWin.refreshAccounts();
        if (this.profileWin) this.profileWin.reload();
        const describe = (A && typeof A.describe === "function")
            ? A.describe(this.account)
            : (this.account ? this.account.name : "Guest (Not signed in)");
        this.status(`Signed in as: ${describe}`);
    },

    open_account() {
        /* Clicking the account chip offers the two windows that matter:
         * the profile of the current user, or the sign-in window.
         * (The menu items themselves are built by _account_menu_items.) */
        document.getElementById("btnAccount").click();
    },

    _account_menu_items() {
        const A = _accounts();
        const acc = this.account;
        const describe = (A && typeof A.describe === "function")
            ? A.describe(acc) : (acc ? (acc.name || "Account") : "Guest (Not signed in)");
        const items = [
            { label: `👤 ${describe}`, fn: () => {}, disabled: true },
            { sep: true },
            { label: "Profile…", fn: () => this.open_profile() },
            { label: "Switch account…", fn: () => this.open_login() },
        ];
        if (acc === null) items.push({ label: "Sign in…", fn: () => this.open_login() });
        else items.push({ label: "Sign out", fn: () => this.sign_out() });
        items.push({ sep: true },
                   { label: "Account window in the Settings…", fn: () => this.open_settings("account") });
        return items;
    },

    open_login() {
        if (!_accounts()) { dlgAlert("Account", "The account layer is not available in this copy."); return; }
        if (this.loginWin) { this.loginWin.bringToFront(); return; }
        this.loginWin = new LoginWindow(this, (acc) => this._account_changed(acc));
    },

    open_profile() {
        if (!_accounts()) { dlgAlert("Account", "The account layer is not available in this copy."); return; }
        if (this.profileWin) { this.profileWin.bringToFront(); return; }
        this.profileWin = new ProfileWindow(this, (acc) => this._account_changed(acc));
    },

    async sign_out() {
        if (!_accounts()) return;
        if (!await dlgConfirm("Sign out", "Sign out and continue as a Guest?")) return;
        try {
            await _accounts().signOut(this.vault);
        } catch (e) {
            await dlgAlert("Sign out", String((e && e.message) || e));
            return;
        }
        await this._account_changed(null);
    },

    // ---------------- Test Mode ----------------
    enter_solve() {
        if (this.solveWin) return;
        if (!this.puzzle.white_count()) {
            dlgAlert("Cannot Enter!", "No valid cells to fill!");
            return;
        }
        this.solveWin = new SolveWindow(this, this.puzzle);
        this._set_edit_lock(true);     // SolveWindow was still being constructed above
        this.status("Test Mode opened. Puzzle board protected.");
    },
    exit_solve() {
        this.solveWin = null;
        this._set_edit_lock(false);          // unlock all edit widgets and restore the title
        this._redraw();
        this.status("Back to Design Mode.");
    },

    // ---------------- Backup configuration window ----------------
    _show_backup(lights, title) {
        showSolutionWindow(this.puzzle, lights, title);
    },
    open_backup() {
        if (this.backup_lights === null) {
            this.status("No backup configuration: Please click 「① Solvab. Determ.」 first.");
            return;
        }
        this._show_backup(this.backup_lights, "Backup Configuration");
    },
});

// ============================================================
// Entrance
// ============================================================
window.addEventListener("DOMContentLoaded", () => {
    window.app = new AkariDesignerApp();
});
