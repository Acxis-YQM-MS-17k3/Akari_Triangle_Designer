/* canvas.js —— Akari_Triangle Designer · Puzzle Board Canvas
 * (Web port of aktri_widgets.py, v1.1.0)
 * Triangular-grid board canvas with scrolling and zoom. Every cell is an
 * equilateral triangle: cell (r, c) spans x in [c*hs, (c+2)*hs] and y in
 * [r*hh, (r+1)*hh] (hs = side/2, hh = side*sqrt(3)/2), pointing UP when
 * (r+c) is even. Mouse/touch events are forwarded to the handler
 * (canvas_press / canvas_drag / canvas_release / canvas_right /
 * canvas_right_drag / canvas_right_release). Built-in non-blocking
 * animations: conflict flashing, clue shaking, border flashing in red,
 * whole-board color changing.
 *
 * v1.1.0: every lamp — outline included — is a TRIANGLE that points the same
 * way as its cell (quest item 1.(2)), and the pointer handling is the one of
 * the square web version, so a held right button paints a sweep of 「×」
 * marks in Test Mode and two fingers pinch-zoom / pan the board.
 */
"use strict";

class BoardView {
    static ZOOM_MIN = 10;
    static ZOOM_MAX = 400;

    constructor(container, handler) {
        this.handler = handler;
        this.puzzle = null;
        this.zoom = 100;
        this.base_cs = 36;
        this.cs = 36;
        this.anchor = null;               // Reference cell (base of inserting/deleting rows/columns)
        // When true, fainter clues are always showed (used by the design
        // canvas under 「Clues First」).
        this.show_inactive = false;
        this._last = { solve_feedback: false, marks: new Set(), alarms: new Set() };
        this._alarms = new Set();
        this._alarmPhase = false;
        this._alarmTimer = null;
        this._flashMap = new Map();       // cell -> color (temporary fill override)
        this._flashTimer = null;
        this._shakeMap = new Map();       // cell -> x offset for clue text
        this._shakeTimer = null;

        this.wrap = container;            // scrollable wrapper (overflow:auto)
        this.wrap.classList.add("board-wrap");
        this.cv = document.createElement("canvas");
        this.cv.classList.add("board-canvas");
        this.wrap.appendChild(this.cv);
        this.ctx = this.cv.getContext("2d");

        // ---------- Pointer events (mouse, pen and touch) ----------
        // Pointer events replace the separate mouse/touch handlers so that
        // holding the right button and dragging can paint a sweep of 「×」
        // marks (Test Mode) — with a finger, a long press starts that sweep
        // when the handler asks for it (`mark_on_long_press`).
        this._pressCell = undefined;      // cell of the active left press (undefined = none)
        this._rightCell = undefined;      // cell of the active right press
        this._pointers = new Map();       // pointerId -> {x, y, type}
        this._pinch = null;               // {dist, zoom} while two fingers are down
        this._longTimer = null;
        this._longFired = false;
        this._touchStart = null;
        this.mark_on_long_press = false;  // A finger's long press is a right-click
                                          // (the Test Mode window uses it to start
                                          // the 「×」 sweep; the design board turns it
                                          // on too, for 「switch the attribute」)

        const clearLong = () => {
            if (this._longTimer !== null) { clearTimeout(this._longTimer); this._longTimer = null; }
        };

        this.cv.addEventListener("pointerdown", (e) => {
            if (e.pointerType === "touch") {
                this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: "touch" });
                if (this._pointers.size === 2) {
                    // Two fingers: pinch to zoom the board (the page itself
                    // never scrolls, so this is the natural mobile gesture)
                    clearLong();
                    this._pressCell = undefined;
                    this._touchStart = null;
                    const pts = [...this._pointers.values()];
                    this._pinch = {
                        dist: Math.max(1, Math.hypot(pts[0].x - pts[1].x,
                                                    pts[0].y - pts[1].y)),
                        zoom: this.zoom,
                        midX: (pts[0].x + pts[1].x) / 2,
                        midY: (pts[0].y + pts[1].y) / 2,
                        scrollLeft: this.wrap.scrollLeft,
                        scrollTop: this.wrap.scrollTop,
                    };
                    e.preventDefault();
                    return;
                }
                if (this._pointers.size !== 1) return;
                e.preventDefault();
                const cell = this._cellAt(e);
                this._touchStart = { x: e.clientX, y: e.clientY, cell, armed: false,
                                     ev: { clientX: e.clientX, clientY: e.clientY } };
                this._longFired = false;
                this._pressCell = cell;
                // Every touch press waits a moment: a quick second finger then
                // means 「pinch」 instead of accidentally painting a cell.
                const delay = this.mark_on_long_press ? 420 : 120;
                this._longTimer = setTimeout(() => {
                    this._longTimer = null;
                    if (!this._touchStart) return;
                    if (this.mark_on_long_press) {
                        // Long press = right click: start the 「×」 sweep
                        this._longFired = true;
                        this._pressCell = undefined;
                        this._relay("right", this._touchStart.ev);
                    } else {
                        this._touchStart.armed = true;
                        this._relay("press", this._touchStart.ev);
                    }
                }, delay);
                return;
            }
            if (e.button === 0) {
                this._pressCell = this._cellAt(e);
                this._relay("press", e);
            } else if (e.button === 2) {
                this._rightCell = this._cellAt(e);
                this._relay("right", e);
            }
            e.preventDefault();
        });

        this.cv.addEventListener("pointermove", (e) => {
            if (e.pointerType === "touch") {
                const rec = this._pointers.get(e.pointerId);
                if (rec) { rec.x = e.clientX; rec.y = e.clientY; }
                if (this._pinch && this._pointers.size === 2) {
                    const pts = [...this._pointers.values()];
                    const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x,
                                                       pts[0].y - pts[1].y));
                    const midX = (pts[0].x + pts[1].x) / 2;
                    const midY = (pts[0].y + pts[1].y) / 2;
                    // Two fingers: pinch to zoom, and move together to pan the
                    // board (the page itself never scrolls, so this is the
                    // natural mobile gesture for a magnified board).
                    this.wrap.scrollLeft = this._pinch.scrollLeft - (midX - this._pinch.midX);
                    this.wrap.scrollTop = this._pinch.scrollTop - (midY - this._pinch.midY);
                    this.set_zoom(this._pinch.zoom * dist / this._pinch.dist);
                    if (this.onzoom) this.onzoom(this.zoom);
                    e.preventDefault();
                    return;
                }
                if (!this._touchStart) return;
                const moved = Math.hypot(e.clientX - this._touchStart.x,
                                         e.clientY - this._touchStart.y);
                if (this._longFired) {           // the 「×」 sweep keeps going
                    this._relay("right_drag", e);
                    e.preventDefault();
                    return;
                }
                if (this.mark_on_long_press) {
                    if (moved > 8) {
                        // A drag instead of a long press: that is a left drag
                        clearLong();
                        this._touchStart = null;
                        this._pressCell = undefined;
                        this._relay("press", e);
                        this._relay("drag", e);
                    }
                    return;
                }
                if (moved > 2) {
                    if (!this._touchStart.armed) {
                        clearLong();
                        this._touchStart.armed = true;
                        this._relay("press", this._touchStart.ev);
                    }
                    this._relay("drag", e);
                }
                e.preventDefault();
                return;
            }
            if ((e.buttons & 2) && this._rightCell !== undefined) {
                this._relay("right_drag", e);
            } else if ((e.buttons & 1) && this._pressCell !== undefined) {
                this._relay("drag", e);
            }
        });

        const finishPointer = (e, cancelled = false) => {
            if (e.pointerType === "touch") {
                this._pointers.delete(e.pointerId);
                if (this._pinch) {
                    if (this._pointers.size < 2) this._pinch = null;
                    return;
                }
                clearLong();
                if (!cancelled) {
                    if (this._longFired) {
                        this._relay("right_release", e);
                    } else if (this._touchStart) {
                        if (!this._touchStart.armed) this._relay("press", this._touchStart.ev);
                        this._relay("release", e);
                    }
                }
                this._longFired = false;
                this._touchStart = null;
                this._pressCell = undefined;
                return;
            }
            if (e.button === 2 || (this._rightCell !== undefined && !(e.buttons & 2))) {
                this._rightCell = undefined;
                this._relay("right_release", e);
            }
            if (this._pressCell !== undefined) {
                this._relay("release", e);
                this._pressCell = undefined;
            }
        };
        this.cv.addEventListener("pointerup", (e) => finishPointer(e));
        this.cv.addEventListener("pointercancel", (e) => finishPointer(e, true));
        this.cv.addEventListener("pointerleave", (e) => {
            // Touch already goes through pointercancel/pointerup; this only
            // ends a mouse press that left the canvas, like the old window-level
            // mouseup did.
            if (e.pointerType !== "touch") finishPointer(e);
        });
        window.addEventListener("pointerup", (e) => {
            if (e.pointerType !== "touch") finishPointer(e);
        });
        this.cv.addEventListener("contextmenu", (e) => e.preventDefault());
        // Ctrl+wheel = zoom (25% per step), like the desktop version
        this.cv.addEventListener("wheel", (e) => {
            if (e.ctrlKey) {
                e.preventDefault();
                this.set_zoom(this.zoom + (e.deltaY < 0 ? 25 : -25));
                if (this.onzoom) this.onzoom(this.zoom);
            }
        }, { passive: false });
    }

    // ---------- Zoom ----------
    set_zoom(pct) {
        this.zoom = Math.max(BoardView.ZOOM_MIN, Math.min(BoardView.ZOOM_MAX, Math.round(pct)));
        if (this.puzzle !== null) this._rebuild();
        if (this.onzoom) this.onzoom(this.zoom);
    }

    static board_size(base_cs, rows, cols) {
        /* Pixel size of a rows × cols triangular board at 100 %: it is
         * ((cols + 1) / 2 · cs) wide and (rows · cs · √3/2) high. */
        const hs = base_cs / 2, hh = base_cs * Math.sqrt(3) / 2;
        return [Math.ceil((cols + 1) * hs) + 2, Math.ceil(rows * hh) + 2];
    }

    static zoom_for_fit(base_cs, rows, cols, width, height) {
        /* The largest zoom (in %) at which a rows × cols board fits completely
         * inside width × height pixels. Used on the first load, so that a
         * 10 × 10 triangular board plus the status bar is visible on a phone
         * (quest, mobile section), without forcing a desktop down from 100 %. */
        const [bw, bh] = BoardView.board_size(base_cs, rows, cols);
        const zx = (Math.max(40, width) - 4) / Math.max(1, bw) * 100;
        const zy = (Math.max(40, height) - 4) / Math.max(1, bh) * 100;
        return Math.max(BoardView.ZOOM_MIN,
                        Math.min(BoardView.ZOOM_MAX, Math.floor(Math.min(zx, zy))));
    }

    // ---------- Building ----------
    build(puzzle) {
        this.puzzle = puzzle;
        // Board pixel size ≈ ((cols+1)/2 * cs) wide and (rows*0.866 * cs) high
        const eff = Math.max((puzzle.cols + 1) / 2, puzzle.rows * 0.866, 1);
        this.base_cs = Math.max(16, Math.min(38, Math.floor(680 / eff))); // cell side at 100%
        this._rebuild();
    }

    _rebuild() {
        const p = this.puzzle;
        this.cs = Math.max(6, Math.round(this.base_cs * this.zoom / 100));
        const [, hs, hh] = this._metrics();
        const w = Math.ceil((p.cols + 1) * hs) + 2, h = Math.ceil(p.rows * hh) + 2;
        const dpr = window.devicePixelRatio || 1;
        this.cv.style.width = w + "px";
        this.cv.style.height = h + "px";
        this.cv.width = Math.round(w * dpr);
        this.cv.height = Math.round(h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.redraw();
    }

    // ---------- Triangular geometry helpers ----------
    _metrics() {                    // [side, half side, height] in pixels
        const cs = this.cs;
        return [cs, cs / 2, cs * Math.sqrt(3) / 2];
    }
    _cellPoly(r, c, inset = 0) {    // 3 vertices of cell (r, c) (+1px board offset)
        const [, hs, hh] = this._metrics();
        const x0 = c * hs + 1, y0 = r * hh + 1;
        if (triIsUp(r, c))          // apex at top, base at bottom
            return [[x0 + hs, y0 + inset],
                    [x0 + 2 * hs - inset, y0 + hh - inset],
                    [x0 + inset, y0 + hh - inset]];
        return [[x0 + inset, y0 + inset],
                [x0 + 2 * hs - inset, y0 + inset],
                [x0 + hs, y0 + hh - inset]];
    }
    _bulbPoly(r, c) {
        /* The lamp itself, drawn as a TRIANGLE that points the SAME way as its
         * cell (v1.1.0, quest item 1.(2)): 「every lamp, outline included, is a
         * triangle」. It is concentric with the cell and shrunk toward the
         * centroid, but never smaller than a few pixels, so it still reads as a
         * triangle at the smallest zoom instead of collapsing into a dot. */
        const cs = this.cs;
        const inset = Math.min(0.37, Math.max(0.0, 1.0 - 5.0 / Math.max(cs, 1)));
        return this._shrink(this._cellPoly(r, c), inset);
    }
    _shrink(poly, amount) {
        /* Shrink a triangle toward its centroid by `amount` (0 = unchanged). */
        const cx = (poly[0][0] + poly[1][0] + poly[2][0]) / 3;
        const cy = (poly[0][1] + poly[1][1] + poly[2][1]) / 3;
        return poly.map(([x, y]) => [x + (cx - x) * amount, y + (cy - y) * amount]);
    }
    _cellCenter(r, c) {             // centroid of cell (r, c)
        const [, hs, hh] = this._metrics();
        const x = (c + 1) * hs + 1;
        const y = triIsUp(r, c) ? r * hh + 1 + 2 * hh / 3
                                : r * hh + 1 + hh / 3;
        return [x, y];
    }
    _tracePath(poly) {
        const ctx = this.ctx;
        ctx.beginPath();
        ctx.moveTo(poly[0][0], poly[0][1]);
        ctx.lineTo(poly[1][0], poly[1][1]);
        ctx.lineTo(poly[2][0], poly[2][1]);
        ctx.closePath();
    }

    apply_theme() {
        this.wrap.style.background = C("bg");
        this._rebuild();
    }

    set_anchor(cell) {
        this.anchor = cell;
        this.redraw();
    }

    // ---------- Redrawing ----------
    redraw(opts = null) {
        /* opts.solve_feedback: feedback in Test Mode (exceeded clues show
         * negative values; unfulfilled clues are marked red according to the
         * setting; when 「Countdown」 is on, the remaining number is showed);
         * opts.marks: the Set of 「×」 marks (cell keys);
         * opts.alarms: the Set of clues that need continuous flashing alarms. */
        if (opts) {
            this._last = {
                solve_feedback: !!opts.solve_feedback,
                marks: opts.marks || new Set(),
                alarms: opts.alarms || new Set(),
            };
        }
        const { solve_feedback, marks, alarms } = this._last;
        this._alarms = new Set(alarms);
        this._sync_alarm_loop();

        const p = this.puzzle;
        if (p === null) return;
        const ctx = this.ctx, cs = this.cs;
        const [, hs, hh] = this._metrics();
        const w = Math.ceil((p.cols + 1) * hs) + 2, h = Math.ceil(p.rows * hh) + 2;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = C("bg");
        ctx.fillRect(0, 0, w, h);

        const lit = p.lit_info();
        const hide_off = S.hide_inactive_clues && !this.show_inactive;
        const red_unsat = S.red_unsatisfied;

        // ---- Cells (triangles) ----
        ctx.lineWidth = 1;
        for (let r = 0; r < p.rows; r++) {
            for (let c = 0; c < p.cols; c++) {
                const key = RC(r, c);
                const t = p.grid[r][c];
                let color;
                if (t === OUTSIDE) color = C("outside");
                else if (t === WALL) color = C("wall");
                else {
                    const n = lit.get(key) || 0;
                    color = n >= 3 ? C("lit3") : n === 2 ? C("lit2")
                          : (n === 1 ? C("lit1") : C("unlit"));
                }
                if (this._flashMap.has(key)) color = this._flashMap.get(key);
                this._tracePath(this._cellPoly(r, c));
                ctx.fillStyle = color;
                const alpha = (t === WHITE && this._lightAlpha) ? this._lightAlpha(key) : 1;
                if (alpha < 1) {
                    ctx.fillStyle = C("unlit"); ctx.fill();
                    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
                }
                ctx.fill();
                if (alpha < 1) ctx.restore();
                ctx.strokeStyle = C("grid");
                ctx.stroke();
                if (t === WALL) {
                    // A restrained inset bevel keeps the triangular masonry
                    // tactile without hiding the clue or the thick outline.
                    ctx.save();
                    ctx.lineWidth = Math.max(1, cs / 28);
                    ctx.strokeStyle = "rgba(255,255,255,.20)";
                    this._tracePath(this._cellPoly(r, c, 1)); ctx.stroke();
                    ctx.strokeStyle = "rgba(0,0,0,.28)";
                    this._tracePath(this._cellPoly(r, c)); ctx.stroke();
                    ctx.restore();
                }
            }
        }
        // ---- Clues (at the centroid of each triangle) ----
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const [key, k] of p.clues) {
            const [r, c] = unRC(key);
            if (p.grid[r][c] !== WALL) continue;
            const active = p.clue_active.get(key) !== false;
            if (!active && hide_off) continue;      // clues not used as conditions are directly hidden
            let text = String(k), color = active ? C("clue") : C("clueoff");
            if (solve_feedback && active) {
                const actual = this._adjacent_lights(r, c);
                if (S.clue_countdown) {             // remaining number = clue − adjacent lights
                    const rest = k - actual;
                    text = String(rest);
                    if (rest < 0) color = C("bad"); // too many lights put
                    else if (rest > 0 && red_unsat) color = C("bad");
                } else {
                    if (actual > k) { text = `-${actual - k}`; color = C("bad"); }
                    else if (actual < k && red_unsat) color = C("bad");
                }
            }
            if (this._alarms.has(key) && this._alarmPhase) color = C("bad");
            const dx = this._shakeMap.get(key) || 0;
            const [cx, cy] = this._cellCenter(r, c);
            ctx.fillStyle = color;
            ctx.font = `bold ${Math.max(9, Math.floor(hh * 0.42))}px Arial, sans-serif`;
            ctx.fillText(text, cx + dx, cy);
        }
        // ---- Lights: every lamp is a TRIANGLE, outline included ----
        for (const key of p.lights) {
            const [r, c] = unRC(key);
            this._tracePath(this._bulbPoly(r, c));
            ctx.fillStyle = C("bulb");
            ctx.fill();
            ctx.lineWidth = Math.max(1, Math.floor(cs / 14));
            ctx.strokeStyle = C("bulb_edge");
            ctx.stroke();
        }
        ctx.lineWidth = 1;
        // ---- 「×」 marks ----
        const hide_lit_marks = S.hide_lit_marks;
        ctx.fillStyle = C("mark");
        ctx.font = `bold ${Math.max(8, Math.floor(hh * 0.5))}px Arial, sans-serif`;
        for (const key of marks) {
            const [r, c] = unRC(key);
            if (hide_lit_marks && (lit.get(key) || 0) > 0) continue; // hidden on lighted cells per setting
            const [cx, cy] = this._cellCenter(r, c);
            ctx.fillText("×", cx, cy);
        }
        // ---- Thick outline of the puzzle scope (v1.0.1): edges between an
        // in-puzzle cell and a Hole / the board border ----
        let hasOutside = false;
        for (let r = 0; r < p.rows && !hasOutside; r++)
            for (let c = 0; c < p.cols; c++)
                if (p.grid[r][c] === OUTSIDE) { hasOutside = true; break; }
        if (hasOutside) {
            ctx.strokeStyle = C("outline");
            ctx.lineWidth = Math.max(2, Math.round(hh * 0.09));
            ctx.lineCap = "square";         // ≈ the desktop's projecting cap
            for (let r = 0; r < p.rows; r++) {
                for (let c = 0; c < p.cols; c++) {
                    if (p.grid[r][c] === OUTSIDE) continue;
                    const pts = this._cellPoly(r, c);
                    const nbrs = edgeNeighbors(r, c);   // [W, E, horiz]
                    // vertex pairs per edge; up poly = [T,BR,BL],
                    // down poly = [TL,TR,B]
                    const edges = triIsUp(r, c)
                        ? [[2, 0, nbrs[0]], [0, 1, nbrs[1]], [1, 2, nbrs[2]]]
                        : [[2, 0, nbrs[0]], [1, 2, nbrs[1]], [0, 1, nbrs[2]]];
                    for (const [i1, i2, [nr, nc]] of edges) {
                        if (nr < 0 || nr >= p.rows || nc < 0 || nc >= p.cols
                                || p.grid[nr][nc] === OUTSIDE) {
                            ctx.beginPath();
                            ctx.moveTo(pts[i1][0], pts[i1][1]);
                            ctx.lineTo(pts[i2][0], pts[i2][1]);
                            ctx.stroke();
                        }
                    }
                }
            }
            ctx.lineCap = "butt";
            ctx.lineWidth = 1;
        }
        // ---- Reference cell (small blue triangle at the centroid) ----
        if (this.anchor !== null) {
            const [r, c] = this.anchor;
            if (r >= 0 && r < p.rows && c >= 0 && c < p.cols) {
                const [cx, cy] = this._cellCenter(r, c);
                const t = Math.max(5, Math.floor(hh / 4));
                ctx.fillStyle = "#1E88E5";
                ctx.beginPath();
                ctx.moveTo(cx - t / 2, cy - t / 2);
                ctx.lineTo(cx + t / 2, cy - t / 2);
                ctx.lineTo(cx - t / 2, cy + t / 2);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    // ---------- Continuous Flashing Alarm of Clues (Test Mode) ----------
    _sync_alarm_loop() {
        if (this._alarms.size && this._alarmTimer === null) {
            this._alarmPhase = false;
            this._alarmTimer = setInterval(() => {
                if (!this._alarms.size) { clearInterval(this._alarmTimer); this._alarmTimer = null; return; }
                this._alarmPhase = !this._alarmPhase;
                this.redraw();
            }, 420);
        } else if (!this._alarms.size && this._alarmTimer !== null) {
            clearInterval(this._alarmTimer);
            this._alarmTimer = null;
        }
    }

    _adjacent_lights(r, c) {
        const p = this.puzzle;
        let n = 0;
        for (const [rr, cc] of edgeNeighbors(r, c)) {   // 3 edge-adjacent cells
            if (rr >= 0 && rr < p.rows && cc >= 0 && cc < p.cols && p.lights.has(RC(rr, cc))) n++;
        }
        return n;
    }

    // ---------- Non-blocking Animations ----------
    flash_cells(cells, color = FLASH_RED, times = 4, interval = 110) {
        /* Let a group of cells flash between the given color and their
         * original colors several times (light-conflict prompts). */
        const p = this.puzzle;
        cells = cells.filter(([r, c]) => r >= 0 && r < p.rows && c >= 0 && c < p.cols);
        clearInterval(this._flashTimer);
        let i = 0;
        const step = () => {
            if (i >= times * 2) {
                this._flashMap.clear();
                this._flashTimer = null;
                this.redraw();
                return;
            }
            this._flashMap.clear();
            if (i % 2 === 0) for (const [r, c] of cells) this._flashMap.set(RC(r, c), color);
            this.redraw();
            i++;
        };
        step();
        this._flashTimer = setInterval(step, interval);
    }

    flash_conflict(cell) {
        /* For light conflicts: flash the cell and the whole line segment
         * between each light lighting it and the cell (walking the 6
         * illumination directions of the triangular grid). */
        const p = this.puzzle;
        const [r, c] = cell;
        const cells = new Set([RC(r, c)]);
        for (const lk of p.lights) {
            const [lr, lc] = unRC(lk);
            for (let d = 0; d < 6; d++) {
                const seg = [];
                let rr = lr, cc = lc, hit = false;
                for (;;) {
                    [rr, cc] = rayStep(rr, cc, d);
                    if (rr < 0 || rr >= p.rows || cc < 0 || cc >= p.cols
                        || p.grid[rr][cc] !== WHITE) break;
                    seg.push(RC(rr, cc));
                    if (rr === r && cc === c) { hit = true; break; }
                }
                if (hit) for (const k of seg) cells.add(k);
            }
        }
        this.flash_cells([...cells].map(unRC));
    }

    shake_cell(key, dx = 3, times = 8, interval = 45) {
        /* Let a clue text shake left and right (clue warnings). */
        clearInterval(this._shakeTimer);
        let i = times;
        const step = () => {
            if (i <= 0) {
                this._shakeMap.delete(key);
                this._shakeTimer = null;
                this.redraw();
                return;
            }
            this._shakeMap.set(key, (i % 2 === 0) ? dx : -dx);
            this.redraw();
            i--;
        };
        step();
        this._shakeTimer = setInterval(step, interval);
    }

    flash_border(color = FLASH_RED, times = 3, interval = 130) {
        /* Flash the canvas border in red (「All lighted but some clues
         * unfulfilled」 warning). */
        let i = 0;
        const step = () => {
            if (i >= times * 2) { this.wrap.style.boxShadow = ""; return; }
            this.wrap.style.boxShadow = (i % 2 === 0) ? `inset 0 0 0 5px ${color}` : "";
            i++;
            setTimeout(step, interval);
        };
        step();
    }

    flash_bg(colors = [FLASH_GOOD, FLASH_GOLD], times = 4, interval = 130) {
        /* Flash the whole-board background color (completion celebration). */
        let i = 0;
        const step = () => {
            if (i >= times * 2) { this.wrap.style.background = C("bg"); return; }
            this.wrap.style.background = colors[i % colors.length];
            i++;
            setTimeout(step, interval);
        };
        step();
    }

    // ---------- Event helpers ----------
    _cellAt(e) {
        /* Point-in-triangle test. With u = x/hs and v = (y - r*hh)/hh
         * (v = 0 at the top of the row): an UP cell satisfies
         * |u - (c+1)| <= v, a DOWN cell satisfies |u - (c+1)| <= 1 - v. */
        if (this.puzzle === null) return null;
        const rect = this.cv.getBoundingClientRect();
        const x = e.clientX - rect.left - 1, y = e.clientY - rect.top - 1;
        const [, hs, hh] = this._metrics();
        const r = Math.floor(y / hh);
        if (r < 0 || r >= this.puzzle.rows) return null;
        const u = x / hs, v = (y - r * hh) / hh;
        const uc = Math.floor(u);
        for (let c = Math.max(0, uc - 2); c <= Math.min(this.puzzle.cols - 1, uc + 1); c++) {
            const half = triIsUp(r, c) ? v : 1 - v;
            if (Math.abs(u - (c + 1)) <= half + 1e-9) return [r, c];
        }
        return null;
    }
    _relay(kind, e) {
        const cell = this._cellAt(e);
        const fn = this.handler["canvas_" + kind];
        if (fn) fn.call(this.handler, cell, e);
    }

    static line_cells(a, b) {
        /* An 8-connected interpolation path between two cells (endpoints
         * included), ensuring that dragging a diagonal line can also paint
         * walls continuously. */
        const [[r0, c0], [r1, c1]] = [a, b];
        const dr = r1 - r0, dc = c1 - c0;
        const steps = Math.max(Math.abs(dr), Math.abs(dc));
        if (steps === 0) return [a];
        const out = [];
        for (let i = 0; i <= steps; i++)
            out.push([r0 + Math.floor(dr * i / steps + 0.5),
                      c0 + Math.floor(dc * i / steps + 0.5)]);
        return out;
    }
}
