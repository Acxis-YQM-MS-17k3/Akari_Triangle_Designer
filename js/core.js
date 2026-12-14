/* core.js —— Akari_Triangle Designer · Algorithm Core Layer (Web port of aktri_core.py)
 * Pure logic module, independent of the DOM. Loaded by both the main page
 * and the Web Worker. Including: data model, puzzle file I/O, constraint
 * solving engine, logic solver based on human techniques and difficulty
 * quantification, and 「Dig for Hard!」.
 *
 * Akari_Triangle: the cells are EQUILATERAL TRIANGLES (half of them point up,
 * half point down). A light illuminates all the Not Wall cells along
 * 3 straight lines (6 directions) until blocked by walls/holes.
 * A wall clue counts the lights on its (at most) 3 edge-adjacent cells,
 * so the clue numbers range over 0~3 (4 is impossible).
 *
 * What is new in v1.1.0 (the same changes as the desktop aktri_core.py):
 *   · The board size limit is raised from 50 × 50 to 100 × 100 (MAX_DIM).
 *   · Every solver call now accepts a wall-clock budget (in MILLISECONDS),
 *     so no operation can freeze the page any more: an over-large or
 *     over-hard board comes back as 「not determined within the budget」
 *     instead of hanging.
 *   · The backtracking search is an explicit stack, not recursion, so a
 *     100 × 100 board can never overflow the JavaScript stack.
 *   · The 「Two adjoining Not Wall cells without any clue」 shortcut is
 *     applied before any searching (it proves MULTIPLE SOLUTIONS instantly);
 *     on a triangular board 「adjoining」 means sharing one of the 3 edges.
 *   · T4 「Shallow」 is now quantitatively defined (depth-1 propagation), and
 *     T5 counts the Necessary Assumption Branches instead of the old guess
 *     depth, with the weight re-tuned from 300 to 120.
 *   · 「Dig for Hard!」 accepts up to 48 valid clues, runs under a user-chosen
 *     time limit and uses a generalized greedy algorithm (the best several
 *     candidates per round, and the best several outputs in the end).
 *
 * A note on the difficulty coefficients of THIS programme (please read before
 * comparing a triangular puzzle with a square one):
 *   · The tier NAMES are deliberately the same as in Akari Designer, but the
 *     numbers behind them are NOT comparable between the two programmes.
 *   · On the triangular lattice a lamp has only 3 edge-neighbours instead of
 *     4, so a single 「deduction closure」 (T1/T2 propagation) settles fewer
 *     cells per step; at the same time the same closure tends to fire T2
 *     「Only Light」 and T3 「Structure Technique」 more often per cell, because
 *     the six rays overlap in a tighter way.
 *   · The net effect measured on the bundled examples is that a triangular
 *     board of comparable human difficulty lands somewhat HIGHER on the raw
 *     coefficient scale. The thresholds below are therefore nudged DOWN by
 *     about 20% (24 / 80 / 240 / 640 instead of 30 / 100 / 300 / 800) so that
 *     a puzzle still reads in the tier a human would name. The same tier
 *     names are kept on purpose; no new tier is invented.
 */
"use strict";

const WHITE = 0, WALL = 1, OUTSIDE = 2;   // Not Wall Cell / Wall / Hole

const FILE_FORMAT = "akari_tri";
const FILE_VERSION = 1;
const MAX_DIM = 100;                      // Board size limit (v1.1.0: raised from 50 to 100)
const MIN_DIM = 2;

// Default wall-clock budgets (Milliseconds). They only exist to keep the
// interface responsive; a normal-size board never comes close to them.
const BUDGET_DETERMINE = 8000;            // ① Solvability Determination
const BUDGET_DIFFICULTY = 6000;           // ③ Difficulty Evaluation
const BUDGET_STEP = 2500;                 // One uniqueness check inside the digging
const BUDGET_DIG_EVAL = 1000;             // One difficulty evaluation inside the digging

const RC = (r, c) => r + "," + c;         // canonical cell key
const unRC = (k) => k.split(",").map(Number);

/* The wall-clock source: performance.now() in the page and in the worker,
 * Date.now() only as a last resort. */
const _now = (typeof performance !== "undefined" && performance && performance.now)
    ? () => performance.now()
    : () => Date.now();

// ---------------- Triangular grid geometry ----------------
// Cell (r, c) occupies the x-span [c*s/2, c*s/2 + s] and y-span
// [r*h, r*h + h] (s = side length, h = s*sqrt(3)/2), and points UP
// (apex on top) iff (r + c) is even. The 3 edge-adjacent cells of an
// up triangle are W/E/S; of a down triangle W/E/N.
// A light ray travels straight; each of the 6 directions crosses one
// triangle edge per step. Note that the SE/SW rays leaving an UP cell
// both pass through the S edge-neighbour first and then diverge
// (likewise the NW/NE rays leaving a DOWN cell via the N neighbour) —
// this is the correct geometry of straight lines on a triangular lattice.

function triIsUp(r, c) { return (r + c) % 2 === 0; }

/* One step from cell (r, c) along direction d (0~5):
 * 0=E 1=W 2=SE 3=NW 4=SW 5=NE. */
function rayStep(r, c, d) {
    if (d === 0) return [r, c + 1];                  // E
    if (d === 1) return [r, c - 1];                  // W
    if ((r + c) % 2 === 0) {                         // up triangle
        if (d === 2) return [r + 1, c];              // SE (via S edge)
        if (d === 3) return [r, c - 1];              // NW (via W edge)
        if (d === 4) return [r + 1, c];              // SW (via S edge)
        return [r, c + 1];                           // NE (via E edge)
    }                                                // down triangle
    if (d === 2) return [r, c + 1];                  // SE (via E edge)
    if (d === 3) return [r - 1, c];                  // NW (via N edge)
    if (d === 4) return [r, c - 1];                  // SW (via W edge)
    return [r - 1, c];                               // NE (via N edge)
}

/* The 3 (possibly out of board) edge-adjacent cells of (r, c):
 * W, E and S for an up triangle; W, E and N for a down triangle. */
function edgeNeighbors(r, c) {
    if ((r + c) % 2 === 0) return [[r, c - 1], [r, c + 1], [r + 1, c]];
    return [[r, c - 1], [r, c + 1], [r - 1, c]];
}

// ---------------- Board Outline Shapes (v1.0.1) ----------------
// The board is always the full R × C lattice; the 「outline」 only decides
// which cells are OUTSIDE the puzzle scope (the Hole type, which blocks
// light rays and is excluded from every determination). Coordinates of the
// in-puzzle cells are therefore ALWAYS read on the completed lattice —
// adding an outline never renumbers any cell.
const OUTLINE_SHAPES = ["rectangle", "triangle", "hexagon", "snowflake"];
// (label, size prompt, min, max, default) for the shaped outlines
const OUTLINE_META = {
    triangle: ["Equilateral Triangle", "Small triangles on each side", 3, 25, 7],
    hexagon:  ["Regular Hexagon", "Small triangles on each side", 2, 12, 4],
    snowflake:["Snowflake (Hexagram)", "Small triangles on each point", 1, 8, 2],
};

function _centroidXY(r, c) {
    /* Centroid of cell (r, c) in (hs, hh) units: hs = half side, hh = height. */
    return [c + 1, r + (triIsUp(r, c) ? 2 / 3 : 1 / 3)];
}

function _inPoly(x, y, poly) {
    /* Ray-casting point-in-polygon test (boundaries never hit a centroid,
     * so no tie handling is needed). */
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi)
            inside = !inside;
    }
    return inside;
}

function outlineMask(kind, size) {
    /* Return [R, C, inside:Set("r,c")] for the given shape.
     * C is always odd and the shape is exactly centred, so the
     * 「Flip Horiz.」 mirror symmetry is always usable on shaped boards. */
    const n = Math.trunc(size);
    let cx, R, polys;
    if (kind === "triangle") {
        cx = n % 2 === 1 ? n : n + 1;        // apex cell must point up
        R = n;
        polys = [[[cx, 0], [cx - n, n], [cx + n, n]]];
    } else if (kind === "hexagon") {
        cx = (2 * n) % 2 === 1 ? 2 * n : 2 * n + 1;
        R = 2 * n;
        polys = [[[cx - n, 0], [cx + n, 0], [cx + 2 * n, n],
                  [cx + n, 2 * n], [cx - n, 2 * n], [cx - 2 * n, n]]];
    } else {                                 // snowflake (hexagram)
        cx = (3 * n) % 2 === 1 ? 3 * n : 3 * n + 1;
        R = 4 * n;
        polys = [[[cx, 0], [cx - 3 * n, 3 * n], [cx + 3 * n, 3 * n]],
                 [[cx, 4 * n], [cx - 3 * n, n], [cx + 3 * n, n]]];
    }
    const C = 2 * cx - 1;
    const inside = new Set();
    for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++) {
            const [x, y] = _centroidXY(r, c);
            if (polys.some(poly => _inPoly(x, y, poly))) inside.add(RC(r, c));
        }
    return [R, C, inside];
}

class Puzzle {
    /* Puzzle data: grid records cell types; clues records clues on walls;
     * clue_active records whether each clue is currently valid;
     * lights records the currently put lights. */
    constructor(rows, cols) {
        this.rows = rows; this.cols = cols;
        this.grid = Array.from({ length: rows }, () => new Array(cols).fill(WHITE));
        this.clues = new Map();        // "r,c" -> int, walls only
        this.clue_active = new Map();  // "r,c" -> bool
        this.lights = new Set();       // "r,c"
    }

    *white_cells() {
        for (let r = 0; r < this.rows; r++)
            for (let c = 0; c < this.cols; c++)
                if (this.grid[r][c] === WHITE) yield [r, c];
    }
    white_count() {
        let n = 0;
        for (let r = 0; r < this.rows; r++)
            for (let c = 0; c < this.cols; c++)
                if (this.grid[r][c] === WHITE) n++;
        return n;
    }

    lit_info() {
        /* Return Map {Not Wall cell: how many lights light it} (only lighted cells). */
        const info = new Map();
        const add = (k) => info.set(k, (info.get(k) || 0) + 1);
        for (const key of this.lights) {
            const [r, c] = unRC(key);
            add(key);
            for (let d = 0; d < 6; d++) {          // 6 illumination directions
                let [rr, cc] = rayStep(r, c, d);
                while (rr >= 0 && rr < this.rows && cc >= 0 && cc < this.cols
                       && this.grid[rr][cc] === WHITE) {
                    add(RC(rr, cc));
                    [rr, cc] = rayStep(rr, cc, d);
                }
            }
        }
        return info;
    }

    // ---------------- Puzzle file I/O (.akari3, JSON text format) ----------------
    to_dict() {
        const out = [], walls = [];
        for (let r = 0; r < this.rows; r++)
            for (let c = 0; c < this.cols; c++) {
                if (this.grid[r][c] === OUTSIDE) out.push([r, c]);
                else if (this.grid[r][c] === WALL) walls.push([r, c]);
            }
        const clues = {};
        for (const [k, v] of this.clues)
            clues[k] = { n: v, on: this.clue_active.get(k) !== false };
        return {
            format: FILE_FORMAT, version: FILE_VERSION,
            rows: this.rows, cols: this.cols,
            outside: out, walls: walls, clues: clues,
            lights: [...this.lights].map(unRC),
        };
    }
    serialize() { return JSON.stringify(this.to_dict(), null, 1); }

    static from_dict(d) {
        /* Raise Error when the format mismatches. */
        if (!d || typeof d !== "object" || d.format !== FILE_FORMAT)
            throw new Error("This is not a puzzle file of this software (Format mark mismatched).");
        try {
            const R = parseInt(d.rows), C = parseInt(d.cols);
            if (!(R >= 1 && R <= MAX_DIM && C >= 1 && C <= MAX_DIM)) throw new Error("size out of range");
            const p = new Puzzle(R, C);
            for (const [r, c] of d.outside || []) {
                if (!(r >= 0 && r < R && c >= 0 && c < C)) throw new Error("bad outside");
                p.grid[r][c] = OUTSIDE;
            }
            for (const [r, c] of d.walls || []) {
                if (!(r >= 0 && r < R && c >= 0 && c < C)) throw new Error("bad wall");
                if (p.grid[r][c] !== WHITE) throw new Error("overlap");
                p.grid[r][c] = WALL;
            }
            for (const [key, v] of Object.entries(d.clues || {})) {
                const [r, c] = unRC(key);
                if (!(r >= 0 && r < R && c >= 0 && c < C)) throw new Error("bad clue");
                if (p.grid[r][c] !== WALL || !(+v.n >= 0 && +v.n <= 3)) throw new Error("bad clue");
                p.clues.set(key, +v.n);
                p.clue_active.set(key, v.on !== false);
            }
            for (const [r, c] of d.lights || []) {
                if (!(r >= 0 && r < R && c >= 0 && c < C && p.grid[r][c] === WHITE))
                    throw new Error("bad light");
                p.lights.add(RC(r, c));
            }
            return p;
        } catch (e) {
            throw new Error("The puzzle file is broken or illegal: " + e.message);
        }
    }
    static load(text) {
        let d;
        try { d = JSON.parse(text); }
        catch (e) { throw new Error("Cannot read the file: " + e.message); }
        return Puzzle.from_dict(d);
    }
}

class Contradiction extends Error { /* A contradiction is found during propagation. */ }
class BudgetExhausted extends Error { /* The wall-clock budget is exhausted mid-run. */ }

class _PyIntSet {
    /* A tiny replica of the Python set of small integers, used ONLY to
     * reproduce the order in which the desktop reference tries the T4
     * 「Shallow Reductio Ad Absurdum」 candidates.
     *
     * Why this exists: the reference collects the trial positions in a Python
     * `set`, and `list(cands)[:40]` therefore walks the *hash table slots*, not
     * the insertion order. CPython puts an int in slot `hash & mask` (hash ==
     * the int itself) and resolves a collision with up to 9 linear probes, so
     * the order is neither ascending nor insertion order once the ids pass the
     * table size. Reproducing it keeps the WEB difficulty numbers identical to
     * the desktop ones (the trial order decides which deduction is found
     * first, and therefore the whole rest of the logical run).
     *
     * The growth policy is CPython's: resize with `used * 4` when the table
     * would become more than 60% full, rounding the new size up to a power of
     * two. That is what makes the reproduction exact rather than approximate.
     */
    constructor() { this._init(8); }
    _init(size) {
        this.size = size; this.mask = size - 1;
        this.slots = new Array(size).fill(undefined);
        this.used = 0; this.fill = 0;
    }
    _resize(minused) {
        let size = 8;
        while (size <= minused) size <<= 1;
        const old = this.slots;
        this._init(size);
        for (const v of old) if (v !== undefined) this._insert(v);
    }
    _insert(v) {
        const mask = this.mask, slots = this.slots;
        let i = v & mask;
        let perturb = v;
        for (;;) {
            for (let j = 0; j < 9; j++) {          // CPython's LINEAR_PROBES
                const k = i + j;
                if (k > mask) break;
                if (slots[k] === undefined) {
                    slots[k] = v; this.used++; this.fill++;
                    return;
                }
                if (slots[k] === v) return;
            }
            i = (i * 5 + 1 + perturb) & mask;
            perturb = Math.floor(perturb / 32);
        }
    }
    add(v) {
        if (this._has(v)) return;
        if ((this.fill + 1) * 5 >= this.mask * 3) this._resize(this.used * 4);
        this._insert(v);
    }
    _has(v) {
        const mask = this.mask, slots = this.slots;
        let i = v & mask, perturb = v;
        for (;;) {
            for (let j = 0; j < 9; j++) {
                const k = i + j;
                if (k > mask) break;
                if (slots[k] === undefined) return false;
                if (slots[k] === v) return true;
            }
            i = (i * 5 + 1 + perturb) & mask;
            perturb = Math.floor(perturb / 32);
        }
    }
    values() {
        const out = [];
        for (const v of this.slots) if (v !== undefined) out.push(v);
        return out;
    }
}

// ============================================================
// Cheap facts about the board (the v1.1.0 common sense)
// ============================================================

function adjacent_white_pairs(puzzle) {
    /* How many pairs of Not Wall cells share a common edge.
     * On the triangular lattice every cell has 3 edges: the E edge of every
     * cell and the S edge of every UP triangle together walk each shared edge
     * exactly once. Holes are not Not Wall cells, so they cut the board into
     * islands. */
    let n = 0;
    const R = puzzle.rows, C = puzzle.cols;
    for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
            if (puzzle.grid[r][c] !== WHITE) continue;
            if (c + 1 < C && puzzle.grid[r][c + 1] === WHITE) n++;
            if (triIsUp(r, c) && r + 1 < R && puzzle.grid[r + 1][c] === WHITE) n++;
        }
    }
    return n;
}

function no_clue_multiple(puzzle) {
    /* The common sense spelled out in the quest:
     * 「As long as at least 2 Not Wall cells share a common edge, a puzzle in
     * which NO wall carries a clue is bound to have MULTIPLE SOLUTIONS.」
     * It is only a one-way implication (No clue ⇒ many solutions), so it is
     * used as a cheap proof of MULTIPLE SOLUTIONS before any searching.
     * On a triangular board 「adjoining」 means sharing one of the 3 edges. */
    for (const [key, k] of puzzle.clues) {
        const [r, c] = unRC(key);
        if (puzzle.grid[r][c] === WALL && puzzle.clue_active.get(key) !== false)
            return false;                       // There is at least one usable clue
    }
    return adjacent_white_pairs(puzzle) >= 1;
}

function valid_clue_count(puzzle) {
    /* The number of clues that actually take part in solving. */
    let n = 0;
    for (const [key, on] of puzzle.clue_active) {
        if (!on) continue;
        const [r, c] = unRC(key);
        if (puzzle.grid[r][c] === WALL && puzzle.clues.has(key)) n++;
    }
    return n;
}

// ============================================================
// Constraint Solving Engine (Existence / Uniqueness / Another Solution)
// ============================================================

/* The result of a solution count. It carries two named fields, and it is
 * also iterable, so both of these keep working:
 *     const { solutions, aborted } = solver.count_solutions(2);
 *     const [solutions, aborted] = solver.count_solutions(2);   // old style */
class Solutions {
    constructor(solutions, aborted) {
        this.solutions = solutions;
        this.aborted = aborted;
    }
    *[Symbol.iterator]() { yield this.solutions; yield this.aborted; }
    toJSON() { return { solutions: this.solutions, aborted: this.aborted }; }
}

class Solver {
    /* Akari_Triangle constraint solver: constraint propagation +
     * partition-style backtracking without repetition.
     * countSolutions(limit = 2) is used for the Uniqueness Determination
     * (Only needs to count up to 2 solutions). */
    constructor(puzzle, use_clues = true, node_cap = 400000, budget_ms = null) {
        this.n = 0;
        this.idx = new Map();
        this.cells = [];
        // A flat position table: id of the Not Wall cell at r * cols + c (-1 =
        // not a Not Wall cell). Building the rays through it instead of through
        // a Map of 「r,c」 strings is what keeps a 100 × 100 board's construction
        // down to milliseconds.
        this.rows = puzzle.rows;
        this.cols = puzzle.cols;
        this.pos = new Int32Array(puzzle.rows * puzzle.cols).fill(-1);
        for (let r = 0; r < puzzle.rows; r++)
            for (let c = 0; c < puzzle.cols; c++)
                if (puzzle.grid[r][c] === WHITE) {
                    this.idx.set(RC(r, c), this.n);
                    this.pos[r * this.cols + c] = this.n;
                    this.cells.push([r, c]);
                    this.n++;
                }
        // rays[v]: ids of all the Not Wall cells that a light at v can light (v itself included).
        // By symmetry, it is also 「all the candidate light positions that can light v」.
        // Every direction is a straight lattice LINE: the walk simply stops at
        // the first Hole/Wall (or the board border), exactly like the desktop
        // reference's line-suffix construction.
        const R = this.rows, C = this.cols, pos = this.pos;
        this.rays = [];
        for (const [r, c] of this.cells) {
            const see = [pos[r * C + c]];
            for (let d = 0; d < 6; d++) {
                let [rr, cc] = rayStep(r, c, d);
                while (rr >= 0 && rr < R && cc >= 0 && cc < C) {
                    const id = pos[rr * C + cc];
                    if (id < 0) break;
                    see.push(id);
                    [rr, cc] = rayStep(rr, cc, d);
                }
            }
            this.rays.push(see);
        }
        // Clue constraints (Only 「valid」 clues are collected)
        this.clues = [];
        this.cell_clues = Array.from({ length: this.n }, () => []);
        if (use_clues) {
            for (const [key, k] of puzzle.clues) {
                const [r, c] = unRC(key);
                if (puzzle.grid[r][c] !== WALL) continue;
                if (puzzle.clue_active.get(key) === false) continue;
                const nb = [];
                for (const [rr, cc] of edgeNeighbors(r, c)) {   // 3 edge-adjacent cells
                    if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
                    const id = pos[rr * C + cc];
                    if (id >= 0) nb.push(id);
                }
                const ci = this.clues.length;
                this.clues.push([nb, k]);
                for (const v of nb) this.cell_clues[v].push(ci);
            }
        }
        // The branching order: the cells beside a clue come first. They are the
        // ones that actually decide the puzzle, so the search stays narrow on
        // big boards. (The Python reference rebuilds this list at every node;
        // it only depends on the board, so it is built once here.)
        this.order = [];
        const seen = new Uint8Array(this.n);
        for (const [nb] of this.clues)
            for (const v of nb)
                if (!seen[v]) { seen[v] = 1; this.order.push(v); }
        for (let x = 0; x < this.n; x++) if (!seen[x]) this.order.push(x);

        this.node_cap = node_cap;
        this.budget = budget_ms;      // wall-clock budget in ms (null = unlimited)
        this.deadline = null;         // absolute ms deadline
        this.nodes = 0;
        this.aborted = false;
    }

    // ---------- Budget ----------
    start_budget(budget_ms) {
        /* Arm the wall-clock budget. Every entry point of the solver calls it,
         * so the same object can be re-used and every run gets its own budget. */
        const b = (budget_ms === undefined || budget_ms === null) ? this.budget : budget_ms;
        this.budget = b;
        this.deadline = (b && isFinite(b) && b > 0) ? _now() + b : null;
        this.nodes = 0;
        this.aborted = false;
    }
    out_of_budget() {
        return this.deadline !== null && _now() > this.deadline;
    }

    // ---------- State Operations ----------
    new_state() {
        return {
            light: new Uint8Array(this.n), banned: new Uint8Array(this.n),
            lit: new Array(this.n).fill(0),
            cplaced: new Array(this.clues.length).fill(0),
            cfree: this.clues.map(([nb]) => nb.length),
            queue: [], lights: [],
        };
    }
    copy_state(st) {
        return {
            light: st.light.slice(), banned: st.banned.slice(),
            lit: st.lit.slice(), cplaced: st.cplaced.slice(), cfree: st.cfree.slice(),
            queue: [], lights: st.lights.slice(),
        };
    }
    _ban(st, v) {
        if (st.light[v]) throw new Contradiction();
        if (st.banned[v]) return;
        st.banned[v] = 1;
        for (const ci of this.cell_clues[v]) {
            st.cfree[ci]--;
            st.queue.push(['clue', ci]);
        }
        for (const x of this.rays[v])            // x loses one candidate that may light it
            if (st.lit[x] === 0) st.queue.push(['cell', x]);
    }
    _place(st, v) {
        if (st.banned[v]) throw new Contradiction();
        if (st.light[v]) return;
        st.light[v] = 1;
        st.lights.push(v);
        for (const ci of this.cell_clues[v]) {
            st.cplaced[ci]++;
            st.cfree[ci]--;
            st.queue.push(['clue', ci]);
        }
        for (const w of this.rays[v]) {
            st.lit[w]++;
            if (w !== v && !st.light[w] && !st.banned[w]) this._ban(st, w);
        }
    }

    // ---------- Constraint Propagation ----------
    propagate(st) {
        const q = st.queue;
        let steps = 0;
        while (q.length) {
            // One queue entry on a 100 × 100 board can be expensive, so the
            // budget is checked even inside a single closure; otherwise a
            // pathological position could run far past the promised limit.
            steps++;
            if ((steps & 1023) === 0 && this.out_of_budget()) {
                this.aborted = true;
                throw new BudgetExhausted();
            }
            const item = q.pop();
            const kind = item[0], i = item[1];
            if (kind === 'clue') {
                const nb = this.clues[i][0], k = this.clues[i][1];
                const placed = st.cplaced[i], free = st.cfree[i];
                if (placed > k || placed + free < k) throw new Contradiction();
                if (free > 0) {
                    if (placed === k) {              // satisfied → ban all the other adjacent cells
                        for (const v of nb)
                            if (!st.light[v] && !st.banned[v]) this._ban(st, v);
                    } else if (free === k - placed) { // all the remaining cells must be lights
                        for (const v of nb)
                            if (!st.light[v] && !st.banned[v]) this._place(st, v);
                    }
                }
            } else {                                 // an unlighted cell must be able to be lighted
                const x = i;
                if (st.lit[x] > 0) continue;
                const cand = [];
                for (const v of this.rays[x]) if (!st.banned[v]) cand.push(v);
                if (!cand.length) throw new Contradiction();
                if (cand.length === 1) this._place(st, cand[0]);
            }
        }
        return true;
    }

    // ---------- Branch choice ----------
    _candidates(st, x) {
        const cand = [];
        for (const v of this.rays[x]) if (!st.banned[v]) cand.push(v);
        return cand;
    }
    _pick_target(st) {
        /* Branch on the most constrained Not Wall cell, in the clue-first order.
         * On a very large board one candidate scan already costs a lot, so a
         * bounded sample keeps the search responsive (the same 2000-cell cap
         * as the Python reference). */
        let target = -1, best = null, scanned = 0;
        for (const x of this.order) {
            if (st.lit[x] !== 0) continue;
            const cand = this._candidates(st, x);
            if (best === null || cand.length < best.length) {
                target = x; best = cand;
                if (best.length === 2) break;
            }
            scanned++;
            if (scanned > 2000 && best !== null) break;
        }
        return [target, best];
    }

    // ---------- Backtracking Search (Partition-style branching, no repeated counting) ----------
    _search_iter(limit, out) {
        /* An explicit stack instead of recursion: a 100 × 100 board may nest
         * thousands of levels deep, which would overflow the JavaScript stack.
         * Items are either a state to expand or a pending branch. */
        const stack = [{ st: this.new_state() }];
        let tick = 0;
        while (stack.length) {
            if (this.aborted || out.length >= limit) return;
            if ((++tick & 31) === 0 && this.out_of_budget()) { this.aborted = true; return; }
            const item = stack.pop();
            if (item.best !== undefined) {              // a pending branch
                const st = item.st, best = item.best, j = item.j;
                if (j >= best.length) continue;
                stack.push({ st, best, j: j + 1 });     // the remaining siblings, later
                const st2 = this.copy_state(st);
                try {
                    for (let u = 0; u < j; u++) this._ban(st2, best[u]); // ban the first j candidates
                    this._place(st2, best[j]);                           // put a light at the j-th
                } catch (e) {
                    if (e instanceof Contradiction) continue;
                    throw e;
                }
                stack.push({ st: st2 });
                continue;
            }
            // a state to expand
            this.nodes++;
            // On a 100 × 100 board one node is expensive, so the budget is
            // checked at every node: the page never waits much longer than asked.
            if (this.nodes > this.node_cap || this.out_of_budget()) {
                this.aborted = true;
                return;
            }
            const st = item.st;
            try { this.propagate(st); } catch (e) {
                if (e instanceof Contradiction) continue;
                if (e instanceof BudgetExhausted) { this.aborted = true; return; }
                throw e;
            }
            const [target, best] = this._pick_target(st);
            if (target < 0) {                            // all lighted → a complete solution
                out.push(st.lights.map(v => this.cells[v]));
                continue;
            }
            stack.push({ st, best, j: 0 });
        }
    }

    count_solutions(limit = 2, budget_ms) {
        /* Return {solutions, aborted} — aborted by the node cap or the budget. */
        this.start_budget(budget_ms);
        const out = [];
        try {
            this._search_iter(limit, out);
        } catch (e) {
            if (e instanceof BudgetExhausted) this.aborted = true;
            else throw e;
        }
        return new Solutions(out, this.aborted);
    }
}

Solver.countSolutions = function (puzzle, limit = 2, budget_ms = null, use_clues = true) {
    return new Solver(puzzle, use_clues).count_solutions(limit, budget_ms);
};
Solver.prototype.countSolutions = Solver.prototype.count_solutions;

function countSolutions(puzzle, limit = 2, budget_ms = null, use_clues = true) {
    return Solver.countSolutions(puzzle, limit, budget_ms, use_clues);
}

// ============================================================
// Logic Solver Based on Human Techniques & Difficulty Quantification
// ============================================================
//
// Technique tiers (Referring to the recognized basic/advanced structures of
// the Akari_Triangle community; no brute-force enumeration included):
//   T1 Direct Deduction from Numbers (×1 score each time)
//        · Number 0: all the 3 adjacent cells are marked ×;
//        · Number fulfilled: all the other adjacent cells are marked ×;
//        · Remaining free cells = remaining lights needed: all the free cells are lights.
//   T2 Only Light (×3 score each time)
//        · A Not Wall cell has only one position left that can light it
//          → that position must be a light.
//   T3 Structure Technique (×8 score each time)
//        a) 「One short」 diagonal elimination: when a number is 1 short of
//           being fulfilled, any cell seen by ≥2 of its free adjacent cells
//           at the same time cannot be a light;
//        b) Block elimination: cells commonly seen by all the candidate light
//           positions of an unlighted cell cannot be lights.
//   T4 Shallow 「Reductio Ad Absurdum」 (×25 score each time)
//        · Assume a cell is / is not a light; ONE propagation closure gives
//          a contradiction → the opposite is determined.
//        · 「Shallow」 is quantitatively defined: the assumption is followed by
//          exactly one unit-propagation closure, with NO further assumption
//          nested inside it. The moment a nested assumption would be required,
//          the trial is abandoned and the position is handed over to T5.
//   T5 Necessary Assumption Branches (×120 score each time)
//        · When all the techniques above stall, only assumption branching
//          remains (「Trial and error」 from the human view).
//        · Counted as the number of branch points on the cheapest solving
//          path — that is, how many times the solver has to stop and open a
//          branch — NOT how many alternatives exist at that branch. A place
//          with 2 or 3 possible placements therefore still counts ONCE.
//          (The old weight 300 over-rated assumption puzzles; 120 is a
//          fairer price: one branch ≈ five T4 steps.)
//
// Difficulty level division (A self-defined standard of THIS programme.
// The tier names are shared with Akari Designer, but the coefficients are
// NOT comparable across the two programmes: a triangle has 3 edge-neighbours
// instead of 4, so T1/T2 settle fewer cells and T2/T3 fire more often per
// cell. The thresholds are therefore ~20% lower than the square ones):
//   Coefficient < 24 NOVICE | 24~79 EASY | 80~239 MEDIUM | 240~639 HARD
//   ≥640, or assumptions needed EXPERT

class LogicSolver extends Solver {
    constructor(puzzle) {
        super(puzzle, true);
        this.stats = {};
    }
    static W = { T1: 1, T2: 3, T3: 8, T4: 25, T5: 120 };

    _ban_l(st, v, tech) {
        if (st.banned[v] || st.light[v]) return false;
        this._ban(st, v);
        this.stats[tech] = (this.stats[tech] || 0) + 1;
        return true;
    }
    _place_l(st, v, tech) {
        if (st.light[v]) return false;
        this._place(st, v);
        this.stats[tech] = (this.stats[tech] || 0) + 1;
        return true;
    }

    // ---- T1: Direct Deduction from Numbers ----
    round_T1(st) {
        let changed = false;
        for (let i = 0; i < this.clues.length; i++) {
            // The budget is checked inside the round too: on a 100 × 100 board
            // a single sweep over every clue can be expensive.
            if ((i & 127) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            const nb = this.clues[i][0], k = this.clues[i][1];
            const placed = st.cplaced[i], free = st.cfree[i];
            if (placed > k || placed + free < k) throw new Contradiction();
            if (free === 0) continue;
            if (placed === k) {
                for (const v of nb)
                    if (!st.light[v] && !st.banned[v]) changed = this._ban_l(st, v, 'T1') || changed;
            } else if (free === k - placed) {
                for (const v of nb)
                    if (!st.light[v] && !st.banned[v]) changed = this._place_l(st, v, 'T1') || changed;
            }
        }
        return changed;
    }

    // ---- T2: Only Light ----
    round_T2(st) {
        let changed = false;
        for (let x = 0; x < this.n; x++) {
            if ((x & 511) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            if (st.lit[x] === 0) {
                const cand = this._candidates(st, x);
                if (!cand.length) throw new Contradiction();
                if (cand.length === 1) changed = this._place_l(st, cand[0], 'T2') || changed;
            }
        }
        return changed;
    }

    // ---- T3: Structure Technique ----
    round_T3(st) {
        let changed = false;
        // (a) 「One short」 diagonal elimination
        for (let i = 0; i < this.clues.length; i++) {
            if ((i & 127) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            const nb = this.clues[i][0], k = this.clues[i][1];
            const need = k - st.cplaced[i];
            const rest = nb.filter(v => !st.light[v] && !st.banned[v]);
            if (need >= 1 && rest.length === need + 1) {
                const cnt = new Map();
                for (const v of rest)
                    for (const w of this.rays[v]) cnt.set(w, (cnt.get(w) || 0) + 1);
                const inRest = new Set(rest);
                for (const [w, c] of cnt)
                    if (c >= 2 && !inRest.has(w)) changed = this._ban_l(st, w, 'T3') || changed;
            }
        }
        // (b) Block elimination
        for (let x = 0; x < this.n; x++) {
            if ((x & 511) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            if (st.lit[x] === 0) {
                const cand = this._candidates(st, x);
                if (!cand.length) throw new Contradiction();
                if (cand.length >= 2 && cand.length <= 4) {
                    const common = new Set(this.rays[cand[0]]);
                    for (const v of cand.slice(1))
                        for (const w of [...common])
                            if (!this.rays[v].includes(w)) common.delete(w);
                    const inCand = new Set(cand);
                    for (const w of common)
                        if (w !== x && !inCand.has(w)) changed = this._ban_l(st, w, 'T3') || changed;
                }
            }
        }
        return changed;
    }

    // ---- T4: Shallow 「Reductio Ad Absurdum」 (One-step assumption) ----
    round_T4(st, max_trials = 40) {
        /* The candidate set is a Python-set replica on purpose: the reference
         * walks its hash slots, and the order decides which deduction is found
         * first (see _PyIntSet). */
        const cands = new _PyIntSet();
        for (let i = 0; i < this.clues.length; i++) {
            if ((i & 127) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            const nb = this.clues[i][0], k = this.clues[i][1];
            if (k - st.cplaced[i] > 0)
                for (const v of nb)
                    if (!st.light[v] && !st.banned[v]) cands.add(v);
        }
        for (let x = 0; x < this.n; x++) {
            if ((x & 511) === 0 && this.out_of_budget()) throw new BudgetExhausted();
            if (st.lit[x] === 0) {
                const c = this._candidates(st, x);
                if (c.length >= 2 && c.length <= 3) for (const v of c) cands.add(v);
            }
        }
        for (const v of cands.values().slice(0, max_trials)) {
            if (this.out_of_budget()) throw new BudgetExhausted();
            const st2 = this.copy_state(st);         // assume v is NOT a light
            try {
                this._ban(st2, v);
                this.propagate(st2);
            } catch (e) {
                if (e instanceof Contradiction) return this._place_l(st, v, 'T4');
                throw e;
            }
            const st3 = this.copy_state(st);         // assume v IS a light
            try {
                this._place(st3, v);
                this.propagate(st3);
            } catch (e) {
                if (e instanceof Contradiction) return this._ban_l(st, v, 'T4');
                throw e;
            }
        }
        return false;
    }

    solve_logically(budget_ms) {
        /* Return [the pure logic solution or null, technique statistics,
         * the number of guesses needed (-1 = clue contradiction,
         * -2 = gave up because of the budget)]. */
        this.start_budget(budget_ms);
        const st = this.new_state();
        try {
            for (;;) {
                if (this.out_of_budget()) throw new BudgetExhausted();
                while (this.round_T1(st) || this.round_T2(st))
                    if (this.out_of_budget()) throw new BudgetExhausted();
                if (this.round_T3(st)) continue;
                if (this.round_T4(st)) continue;
                break;
            }
            let allLit = true;
            for (let x = 0; x < this.n; x++) if (st.lit[x] === 0) { allLit = false; break; }
            if (allLit)
                return [st.lights.map(v => this.cells[v]), this.stats, 0];
        } catch (e) {
            if (e instanceof Contradiction) return [null, this.stats, -1];
            if (e instanceof BudgetExhausted) return [null, this.stats, -2];
            throw e;
        }
        // The logical techniques stalled: the rest is a matter of assumptions,
        // which is measured by _count_guesses under the same budget.
        return [null, this.stats, this._count_guesses(st)];
    }

    _pick_target_full(st) {
        /* The assumption counter scans every Not Wall cell (no sample cap). */
        let target = -1, best = null;
        for (let x = 0; x < this.n; x++) {
            if (st.lit[x] !== 0) continue;
            const cand = this._candidates(st, x);
            if (best === null || cand.length < best.length) { target = x; best = cand; }
        }
        return [target, best];
    }

    _count_guesses(st0, cap = 20000) {
        /* The Necessary Assumption Branches on the cheapest solving path.
         * (One branch point counts once, whatever the width of the branch.)
         * Return null when the position is contradictory, and -2 when the
         * search had to stop because of the budget.
         * An explicit stack again: the recursion depth equals the number of
         * assumptions on the path, which is not bounded on a huge board. */
        const stack = [{ st: st0, depth: 0, phase: 0, best: null, j: 0, ans: null }];
        while (stack.length) {
            const fr = stack[stack.length - 1];
            let value;                      // undefined = 「still working」
            if (fr.phase === 0) {
                fr.phase = 1;
                this.nodes++;
                if (this.nodes > cap) value = 99;      // 「Far too many assumptions」
                else if (this.out_of_budget()) return -2;
                else {
                    try { this.propagate(fr.st); } catch (e) {
                        if (e instanceof Contradiction) value = null;
                        else if (e instanceof BudgetExhausted) return -2;
                        else throw e;
                    }
                }
                if (value === undefined) {
                    const [target, best] = this._pick_target_full(fr.st);
                    if (target < 0) value = fr.depth;
                    else { fr.best = best; fr.j = 0; fr.ans = null; }
                }
                if (value === undefined) continue;     // branch out
            } else if (fr.j < fr.best.length) {
                const j = fr.j++;
                const st2 = this.copy_state(fr.st);
                try {
                    for (let u = 0; u < j; u++) this._ban(st2, fr.best[u]);
                    this._place(st2, fr.best[j]);
                } catch (e) {
                    if (e instanceof Contradiction) continue;
                    throw e;
                }
                stack.push({ st: st2, depth: fr.depth + 1, phase: 0, best: null, j: 0, ans: null });
                continue;
            } else {
                value = fr.ans;
            }
            // This frame is finished with `value`.
            stack.pop();
            if (value === -2) return -2;
            if (!stack.length) return value;
            const parent = stack[stack.length - 1];
            if (value !== null)
                parent.ans = (parent.ans === null) ? value : Math.min(parent.ans, value);
        }
        return null;
    }

    difficulty(budget_ms = BUDGET_DIFFICULTY) {
        /* Quantify the difficulty. `budget_ms` is a wall-clock limit in
         * MILLISECONDS; when it is exceeded the evaluation gives up politely
         * instead of freezing the page (This is the cure of the old
         * 「Not Responding」). */
        const started = _now();
        const [sol, stats, guesses] = this.solve_logically(budget_ms);
        const spent = (_now() - started) / 1000;
        if (guesses === -1)
            return { ok: false, msg: "The current valid clues contradict each other. " +
                                     "NO SOLUTION. Cannot evaluate the difficulty." };
        if (guesses === -2) {
            const secs = Math.round((budget_ms || 0) / 1000);
            return { ok: false, timeout: true, seconds: spent,
                     msg: "The evaluation ran out of its time limit " +
                          `(${secs} s).\n` +
                          "Some clue configuration here makes the assumption " +
                          "search explode, even though the board may look plain.\n" +
                          "Try a determination ① first, remove the clues that " +
                          "cannot be satisfied, or use a smaller board." };
        }
        const branches = (guesses === 99) ? 99 : Math.max(guesses, 0);
        const W = LogicSolver.W;
        let score = 0;
        for (const t of ['T1', 'T2', 'T3', 'T4']) score += W[t] * (stats[t] || 0);
        score += W.T5 * branches;
        let level;
        if (branches >= 99) level = "EXPERT (MANY Assumptions needed)";
        else if (branches >= 2) level = "EXPERT (Assumptions needed)";
        else if (branches === 1) level = "HARD (1 assumption needed)";
        else if (score < 24) level = "NOVICE";
        else if (score < 80) level = "EASY";
        else if (score < 240) level = "MEDIUM";
        else if (score < 640) level = "HARD";
        else level = "EXPERT";
        return { ok: true, score: score, level: level, stats: { ...stats },
                 guesses: branches, seconds: spent,
                 logical_solved: sol !== null };
    }
}

LogicSolver.difficulty = function (puzzle, budget_ms = BUDGET_DIFFICULTY) {
    return new LogicSolver(puzzle).difficulty(budget_ms);
};

function quickDifficulty(puzzle, budget_ms = 2000) {
    /* A cheap difficulty read used when generating a default file name:
     * it never blocks for long, and it never raises. */
    try {
        const d = LogicSolver.difficulty(puzzle, budget_ms);
        return (d && d.ok) ? d : null;
    } catch (e) {
        return null;
    }
}

// ============================================================
// Dig for Hard! (Remove clues while keeping the UNIQUE SOLUTION,
// maximizing the difficulty)
// ============================================================
//
// Principle (Time complexity in the docstring):
//   Suppose there are k valid clues and w Not Wall cells.
//   · Complete enumeration: 2^k subsets × one backtracking verification each
//     (O(2^w) at worst, with a node cap).
//     Pruning by 「multiplicity being monotonic about deletion」: if the
//     deletion set S already gives MULTIPLE SOLUTIONS ⇒ any S' ⊇ S also
//     does, so the whole branch is cut; the number of actually visited
//     sets is far below 2^k.
//   · Greedy digging: each round tries removing every still removable clue
//     once (Accepted only when uniqueness is kept), accepts the best `beam`
//     ones and continues, at most k rounds in total ⇒ O(k^2) solver calls.
//   · 「Uniqueness」 is downward closed: if a deletion set keeps uniqueness ⇒
//     any of its subsets also does, so enumeration only needs a DFS inside
//     the family of 「uniqueness-keeping sets」.

class DigAbort extends Error { /* The user clicks cancel during the digging process. */ }
class _CapReached extends Error { /* Security limit reached (not cancelled by the user). */ }
class _TimeUp extends Error { /* The user-chosen time limit of the digging is reached. */ }

function _dig_view(puzzle, off) {
    /* A lightweight puzzle view: share grid/clues (read-only) with puzzle,
     * only mark the clues in the 「off」 set as invalid. */
    const q = new Puzzle(puzzle.rows, puzzle.cols);
    q.grid = puzzle.grid;
    q.clues = puzzle.clues;
    q.clue_active = new Map();
    for (const cell of puzzle.clues.keys())
        q.clue_active.set(cell, !off.has(cell) && puzzle.clue_active.get(cell) !== false);
    return q;
}

function _off_key(off) {
    /* A canonical string key for a deletion set (a Set of "r,c"). */
    return [...off].sort().join("|");
}
function _is_subset(a, b) {
    for (const x of a) if (!b.has(x)) return false;
    return true;
}
function _coords(off) {
    return [...off].map(unRC).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
function _seconds_text(v) {
    /* Mimic Python's 「{:g}」 formatting: 5 → "5", 2.5 → "2.5". */
    const n = Number(v);
    return (Math.abs(n - Math.round(n)) < 1e-9) ? String(Math.round(n)) : String(n);
}
function _keep_cells(keep) {
    /* Accept both 「r,c」 strings and [r, c] pairs. */
    const out = new Set();
    for (const x of keep || []) {
        if (typeof x === "string") { const [r, c] = unRC(x); out.add(RC(r, c)); }
        else if (Array.isArray(x) && x.length >= 2) out.add(RC(+x[0], +x[1]));
    }
    return out;
}

function digForHardest(puzzle, opts) {
    /* Starting from the current valid clues, find the hardest deletion among
     * those that 「keep the UNIQUE SOLUTION」.
     *
     * opts:
     *   mode        "greedy" (Recommended) or "exhaustive" (needs k ≤ enumLimit)
     *   enumLimit   Upper limit of valid clues for the exhaustive mode
     *               (v1.1.1: raised from 28 to 36 and now to 48; O(2^k), use a time limit)
 *               When omitted, the ceiling is 48.
     *   logicOnly   Also require 「solvable by pure logic, no assumption」
     *   beam        How many of the best candidates each round keeps (1..5)
     *   outputs     How many different digging methods are reported (1..5)
     *   timeLimit   Wall-clock limit in SECONDS for the whole digging
     *               (null = unlimited); on reaching it the best found is kept
     *   keep        Clues designated as 「must be preserved」
     *   onProgress(text) / shouldCancel()
     */
    opts = opts || {};
    const mode = opts.mode || "greedy";
    let enum_limit = (opts.enumLimit !== undefined) ? opts.enumLimit
                   : (opts.enum_limit !== undefined) ? opts.enum_limit : 48;
    enum_limit = parseInt(enum_limit, 10);
    if (!isFinite(enum_limit) || enum_limit < 1) enum_limit = 48;
    const logic_only = opts.logicOnly !== undefined ? !!opts.logicOnly : !!opts.logic_only;
    const beam = Math.max(1, Math.min(5, parseInt(opts.beam || 1, 10) || 1));
    const outputs = Math.max(1, Math.min(5, parseInt(opts.outputs || 1, 10) || 1));
    const time_limit = (opts.timeLimit !== undefined) ? opts.timeLimit
                     : (opts.time_limit !== undefined) ? opts.time_limit : null;
    const keep = _keep_cells(opts.keep);
    const on_progress = opts.onProgress || opts.on_progress || null;
    const should_cancel = opts.shouldCancel || opts.should_cancel || null;
    const check_cap = parseInt(opts.checkCap || opts.check_cap || 400000, 10);
    const eval_cap = parseInt(opts.evalCap || opts.eval_cap || 20000, 10);

    const candidates = [...puzzle.clues.keys()].filter(
        cell => puzzle.clue_active.get(cell) !== false && !keep.has(cell));
    const k = candidates.length;
    if (k === 0) return { ok: false, msg: "No hints to delete!"
        + (keep.size ? " (All the valid clues are preserved.)" : "") };

    const state = { checks: 0, evals: 0, pruned: 0, aborted_unknown: 0 };

    const _cancelled = () => should_cancel !== null && !!should_cancel();
    const _progress = (t) => { if (on_progress !== null) on_progress(t); };

    // ---------- Time limit ----------
    const started = _now();
    const deadline = (time_limit && isFinite(time_limit) && time_limit > 0)
        ? started + Number(time_limit) * 1000 : null;
    const _out_of_time = () => deadline !== null && _now() > deadline;
    const _tick = () => {
        if (_cancelled()) throw new DigAbort();
        if (_out_of_time()) throw new _TimeUp();
    };

    // ---------- Basic determination: the current (undug) puzzle must HAVE a UNIQUE SOLUTION ----------
    const r0 = new Solver(puzzle, true).count_solutions(2, BUDGET_DETERMINE);
    if (r0.aborted && !r0.solutions.length)
        return { ok: false, msg: "This puzzle is TOO LARGE to determine the uniqueness.\nCannot dig on it! >_<" };
    if (r0.solutions.length === 0)
        return { ok: false, msg: "This puzzle has NO SOLUTION.\nPlease correct it first!" };
    if (r0.solutions.length > 1)
        return { ok: false, msg: "This puzzle already has MULTIPLE SOLUTIONS.\nPlease re-add some hints or change some walls." };

    // ---------- Inner tools ----------
    function unique_ok(off) {
        /* true=UNIQUE SOLUTION; false=NO/MULTIPLE SOLUTIONS; null=TOO LARGE. */
        if (_cancelled()) throw new DigAbort();
        state.checks++;
        if (state.checks % 50 === 0)
            _progress(`Uniqueness verification: ${state.checks} times executed...`);
        if (state.checks > check_cap)
            throw new _CapReached("Max operation times of uniqueness verification reached!");
        const r = new Solver(_dig_view(puzzle, off), true).count_solutions(2, BUDGET_STEP);
        if (r.aborted) { state.aborted_unknown++; return null; }
        return r.solutions.length === 1;
    }
    function accept(off) {
        const u = unique_ok(off);
        if (u !== true) return u;
        if (logic_only) {
            const [sol] = new LogicSolver(_dig_view(puzzle, off)).solve_logically(BUDGET_STEP);
            if (sol === null) return false;    // reject when the assumption method must be used
        }
        return true;
    }
    function diff_eval(off) {
        state.evals++;
        if (state.evals > eval_cap)
            throw new _CapReached("Max operation times of difficulty evaluating reached!");
        const d = new LogicSolver(_dig_view(puzzle, off)).difficulty(BUDGET_DIG_EVAL);
        if (!d.ok) return [-1, d];
        return [d.score, d];
    }
    function _report(entry) {
        return { removed: _coords(entry.off),
                 score: entry.score, level: entry.d.level,
                 guesses: entry.d.guesses,
                 logical_solved: entry.d.logical_solved,
                 logicalSucceeded: entry.d.logical_solved };
    }
    function _pick_alternatives(pool, count, primary) {
        /* Choose up to `count` different digging methods: the applied one
         * first, then the highest coefficients, skipping the sets that are
         * just a copy (a subset or a superset) of one already chosen. */
        const picked = [];
        if (primary) { picked.push(primary); count = Math.max(count, 1); }
        const sorted = [...pool].sort((a, b) =>
            (b.score - a.score) || (b.off.size - a.off.size));
        for (const entry of sorted) {
            if (picked.length >= count) break;
            if (picked.some(q => _is_subset(entry.off, q.off) || _is_subset(q.off, entry.off)))
                continue;
            picked.push(entry);
        }
        return picked.map(_report);
    }

    // ---------- Mode 1: Digging by the generalized greedy algorithm ----------
    if (mode === "greedy") {
        const cache = new Map();       // deletion set -> {ok, s, d}
        const pool = [];               // every accepted deletion set, for the alternatives
        let truncated = null;

        function evaluate(off) {
            /* Uniqueness first, then the difficulty; cached, because the same
             * deletion set may be reached along several greedy paths. */
            const key = _off_key(off);
            const hit = cache.get(key);
            if (hit !== undefined) return hit;
            const ok = accept(off);
            if (ok !== true) {
                const bad = { ok: false, s: -1, d: null };
                cache.set(key, bad);
                return bad;
            }
            const [s, d] = diff_eval(off);
            const good = { ok: true, s: s, d: d };
            cache.set(key, good);
            if (d !== null && d.ok) pool.push({ off: off, score: s, d: d });
            return good;
        }

        // The frontier holds several parallel greedy paths when beam > 1.
        let frontier = [{ off: new Set(), remaining: [...candidates] }];
        const best = { score: -1, off: new Set(), d: null };
        try {
            while (frontier.length) {
                _tick();
                const options = [];
                for (const node of frontier) {
                    for (const cell of node.remaining) {
                        _tick();
                        const off = new Set(node.off); off.add(cell);
                        const ev = evaluate(off);
                        if (ev.ok && ev.d !== null && ev.d.ok)
                            options.push({ s: ev.s, off: off, d: ev.d });
                    }
                }
                if (!options.length) break;
                options.sort((a, b) => (b.s - a.s) || (b.off.size - a.off.size));
                if (options[0].s > best.score)
                    best.score = options[0].s, best.off = options[0].off, best.d = options[0].d;
                _progress(`${best.off.size}/${k} hints removed, current difficulty coefficient is ${options[0].s}, historical best is ${best.score}...`);
                // Next frontier: the `beam` best distinct extensions.
                const over = new Set();
                const next = [];
                for (const op of options) {
                    if (next.length >= beam) break;
                    const key = _off_key(op.off);
                    if (over.has(key)) continue;
                    over.add(key);
                    next.push({ off: op.off, remaining: candidates.filter(c => !op.off.has(c)) });
                }
                frontier = next;
            }
        } catch (e) {
            if (e instanceof _CapReached) truncated = e.message;
            else if (e instanceof _TimeUp) truncated =
                `The time limit of ${_seconds_text(time_limit)} s was reached; ` +
                "the result below is the best of the searched part.";
            else throw e;
        }
        if (best.d === null)
            return { ok: false, msg: "No hints can be removed from the current board!",
                     checks: state.checks, evals: state.evals };
        const d = best.d;
        const res = { ok: true, removed: _coords(best.off),
                      score: d.score, level: d.level, guesses: d.guesses,
                      logical_solved: d.logical_solved,
                      logicalSucceeded: d.logical_solved,
                      checks: state.checks, evals: state.evals,
                      pruned: 0, max_removed: best.off.size,
                      kept: keep.size, beam: beam, truncated: truncated,
                      elapsed: (_now() - started) / 1000 };
        res.alternatives = _pick_alternatives(pool, outputs,
            { off: best.off, score: best.score, d: d });
        return res;
    }

    // ---------- Mode 2: Complete Enumeration (Monotonicity pruning using DFS) ----------
    if (candidates.length > enum_limit)
        return { ok: false,
                 msg: `${k} valid hints here, more than the upper limit ${enum_limit}!` +
                      "\n(The exhaustive mode is O(2^k): use Greedy Mode, raise the " +
                      "limit, or reduce the valid clues first.)" };
    const cand = [...candidates].sort((a, b) => {
        const A = unRC(a), B = unRC(b);
        return (A[0] - B[0]) || (A[1] - B[1]);
    });
    const best = { score: -1, off: null, d: null };
    const max_removed = { n: 0 };
    const pool = [];
    let truncated = null;

    function dfs(idx, off) {
        /* off is a validated deletion set that maintains uniqueness; we attempt
         * to continue expanding it with cand[idx:] here. Only 'maximal deletion
         * sets' are involved in difficulty comparisons. */
        if (_cancelled()) throw new DigAbort();
        _tick();
        let extended = false;
        for (let j = idx; j < cand.length; j++) {
            const next = new Set(off); next.add(cand[j]);
            const a = accept(next);
            if (a === true) {
                extended = true;
                dfs(j + 1, next);
            } else {
                // MULTIPLE SOLUTIONS or too large scale: cut all its hypersets off.
                state.pruned += Math.pow(2, cand.length - j - 1) - 1;
            }
        }
        if (!extended) {
            max_removed.n = Math.max(max_removed.n, off.size);
            const [s, d] = diff_eval(off);
            if (d !== null && d.ok) pool.push({ off: off, score: s, d: d });
            if (s > best.score) {
                best.score = s; best.off = new Set(off); best.d = d;
                _progress(`Enumarating: ${state.checks} subsets verified, historical best is ${s} (Delete ${off.size} hints)...`);
            }
        }
    }

    try { dfs(0, new Set()); }
    catch (e) {
        if (e instanceof _CapReached) truncated = e.message;
        else if (e instanceof _TimeUp) truncated =
            `The time limit of ${_seconds_text(time_limit)} s was reached; ` +
            "the result below is the best of the searched part.";
        else throw e;
    }
    if (best.off === null)
        return { ok: false, msg: "No deletion founded after enumeration!"
            + (truncated ? `(${truncated})` : ""),
                 checks: state.checks, evals: state.evals };
    const d2 = best.d;
    const res2 = { ok: true, removed: _coords(best.off),
                   score: d2.score, level: d2.level, guesses: d2.guesses,
                   logical_solved: d2.logical_solved,
                   logicalSucceeded: d2.logical_solved,
                   checks: state.checks, evals: state.evals,
                   pruned: state.pruned, max_removed: max_removed.n,
                   aborted_unknown: state.aborted_unknown,
                   kept: keep.size, beam: beam, truncated: truncated,
                   elapsed: (_now() - started) / 1000 };
    res2.alternatives = _pick_alternatives(pool, outputs,
        { off: best.off, score: best.score, d: d2 });
    return res2;
}

// Export for both browser window and Web Worker global scope
const _g = (typeof self !== "undefined") ? self : window;
const AkariCore = { WHITE, WALL, OUTSIDE, FILE_FORMAT, FILE_VERSION,
                    MAX_DIM, MIN_DIM,
                    BUDGET_DETERMINE, BUDGET_DIFFICULTY, BUDGET_STEP, BUDGET_DIG_EVAL,
                    RC, unRC, triIsUp, rayStep, edgeNeighbors,
                    OUTLINE_SHAPES, OUTLINE_META, outlineMask,
                    Puzzle, Contradiction, BudgetExhausted, Solutions,
                    Solver, LogicSolver, countSolutions, quickDifficulty,
                    adjacentWhitePairs: adjacent_white_pairs,
                    noClueMultiple: no_clue_multiple,
                    validClueCount: valid_clue_count,
                    DigAbort, digForHardest, dig_for_hardest: digForHardest };
Object.assign(_g, AkariCore, {
    adjacent_white_pairs, no_clue_multiple, valid_clue_count, dig_for_hardest: digForHardest,
    AkariCore: AkariCore,
});
if (typeof window !== "undefined" && window !== _g) window.AkariCore = AkariCore;
