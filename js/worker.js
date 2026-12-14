/* worker.js —— Akari_Triangle Designer · Background Computation Worker
 * Runs the constraint solver / logic solver / 「Dig for Hard!」 off the main
 * thread, so the page never freezes on large boards.
 *
 * ---------------------------------------------------------------------------
 * MESSAGE PROTOCOL (v1.1.0, deliberately generic)
 * ---------------------------------------------------------------------------
 * Request (main thread → worker):
 *
 *     { id: <any>, op: "determine" | "difficulty" | "dig" | "count" | "cancel",
 *       payload: { ...op-specific... } }
 *
 *   · id      a number/string chosen by the caller; every reply repeats it.
 *   · op      "determine"  → payload {puzzle, use_clues/useClues?, limit?,
 *                                     budgetMs?}
 *             "difficulty" → payload {puzzle, budgetMs?}
 *             "dig"        → payload {puzzle, mode, enum_limit/enumLimit,
 *                                     logic_only/logicOnly, beam, outputs,
 *                                     time_limit/timeLimit (SECONDS), keep,
 *                                     check_cap, eval_cap}
 *             "count"      → payload {puzzle, use_clues/useClues, limit, budgetMs?}
 *             "cancel"     → payload {id} (or the message's own id): marks that
 *                            request as cancelled; the digging stops at its
 *                            next check with the normal DigAbort path.
 *   · all budgets are MILLISECONDS; the digging time limit is SECONDS.
 *
 * Reply (worker → main thread):
 *
 *     { id, op, ok: true,  result: <object> }        ← the operation finished
 *     { id, op, ok: false, error: "<message>" }      ← it failed (or was cancelled)
 *     { id, op, progress: "<text>" }                 ← it is still working
 *
 *   `result` of each op:
 *     determine  {solutions, aborted, useClues, validClues, whiteCells,
 *                 adjacentPairs, noClueMultiple, wallSolutions, wallAborted,
 *                 elapsed}
 *     difficulty the LogicSolver.difficulty() object ({ok, score, level, …})
 *     dig        the digForHardest() object ({ok, removed, alternatives, …})
 *     count      {solutions, aborted}
 *   (`solutions` is always [[ [r,c], … ], …]; with `use_clues: false` the
 *   determination is made on the walls alone, which is how the interface
 *   diagnoses a NO SOLUTION.)
 * ---------------------------------------------------------------------------
 * A request can also be abandoned by simply calling worker.terminate(), which
 * is what the interface did before; the cancel op above is the gentle version
 * that lets the digging report what it has found so far.
 */
"use strict";
importScripts("core.js");

// The ids the caller asked to cancel. A Set is enough: the worker is
// single-threaded and the digging only polls between solver calls.
const _cancelled = new Set();

function _nowMs() {
    return (typeof performance !== "undefined" && performance.now)
        ? performance.now() : Date.now();
}

function _revivePuzzle(d) {
    return Puzzle.from_dict(d);
}

function _budgetOf(payload, fallback) {
    /* Every spelling that may carry a millisecond budget. */
    let v = payload.budgetMs;
    if (v === undefined) v = payload.budget_ms;
    if (v === undefined) v = payload.budget;
    if (v === undefined) return fallback;
    v = Number(v);
    return (isFinite(v) && v > 0) ? v : fallback;
}

function _limitOf(payload, fallback) {
    const v = parseInt(payload.limit, 10);
    return (isFinite(v) && v > 0) ? v : fallback;
}

function _digOptions(payload, id, progress) {
    const timeLimit = (payload.timeLimit !== undefined) ? payload.timeLimit
                    : (payload.time_limit !== undefined) ? payload.time_limit : null;
    return {
        mode: payload.mode,
        enumLimit: (payload.enumLimit !== undefined) ? payload.enumLimit : payload.enum_limit,
        logicOnly: (payload.logicOnly !== undefined) ? payload.logicOnly : payload.logic_only,
        beam: payload.beam,
        outputs: payload.outputs,
        timeLimit: timeLimit,
        keep: payload.keep,
        checkCap: (payload.checkCap !== undefined) ? payload.checkCap : payload.check_cap,
        evalCap: (payload.evalCap !== undefined) ? payload.evalCap : payload.eval_cap,
        onProgress: progress,
        // A generous cancel check: the worker polls the Set between solver calls.
        shouldCancel: () => _cancelled.has(id),
    };
}

function _run(op, payload, id, progress) {
    if (op === "count" || op === "determine") {
        const started = _nowMs();
        const p = _revivePuzzle(payload.puzzle);
        const useClues = (payload.use_clues !== undefined) ? payload.use_clues !== false
                       : (payload.useClues !== undefined) ? payload.useClues !== false : true;
        const limit = _limitOf(payload, 2);
        const budget = _budgetOf(payload, (op === "determine") ? BUDGET_DETERMINE : null);
        const r = new Solver(p, useClues).count_solutions(limit, budget);
        if (op === "count")
            return { solutions: r.solutions, aborted: r.aborted };
        // 「determine」: everything the interface needs for the determination
        // wording, computed in one go. `solutions` follows the requested
        // `use_clues`; `wallSolutions` is always the 「only the walls」 run
        // (the same thing when `use_clues` is false).
        const wall = useClues
            ? new Solver(p, false).count_solutions(2, _budgetOf(payload, BUDGET_DETERMINE))
            : r;
        return {
            solutions: r.solutions, aborted: r.aborted,
            useClues: useClues,
            validClues: validClueCount(p),
            whiteCells: p.white_count(),
            adjacentPairs: adjacentWhitePairs(p),
            noClueMultiple: noClueMultiple(p),
            wallSolutions: wall.solutions, wallAborted: wall.aborted,
            elapsed: (_nowMs() - started) / 1000,
        };
    }
    if (op === "difficulty") {
        const p = _revivePuzzle(payload.puzzle);
        return new LogicSolver(p).difficulty(_budgetOf(payload, BUDGET_DIFFICULTY));
    }
    if (op === "dig") {
        const p = _revivePuzzle(payload.puzzle);
        return digForHardest(p, _digOptions(payload, id, progress));
    }
    throw new Error("Unknown operation: " + String(op));
}

self.onmessage = function (e) {
    const m = e.data || {};
    const op = (m.op !== undefined) ? m.op : m.type;
    const id = m.id;
    const legacy = (m.op === undefined && typeof m.type === "string");
    // The old flat request puts the fields straight on the message; the new one
    // nests them under `payload`. Both are accepted.
    const payload = (m.payload && typeof m.payload === "object") ? m.payload : m;

    if (op === "cancel") {
        const target = (payload && payload.id !== undefined) ? payload.id : id;
        _cancelled.add(target);
        return;
    }

    // One reply builder for both shapes.
    const post = (extra) => {
        const msg = { id: id, op: op };
        if (extra.progress !== undefined) {
            msg.progress = extra.progress;
            if (legacy) { msg.kind = "progress"; msg.text = extra.progress; }
        } else if (extra.ok) {
            msg.ok = true;
            msg.result = extra.result;
            if (legacy) {
                msg.kind = "done";
                msg.result = extra.result;
                if (op === "count" || op === "determine") {
                    msg.sols = extra.result.solutions;
                    msg.aborted = extra.result.aborted;
                }
            }
        } else {
            msg.ok = false;
            msg.error = extra.error;
            msg.result = null;
            if (extra.cancelled) msg.cancelled = true;
            if (legacy) { msg.kind = "error"; msg.error = extra.error; }
        }
        self.postMessage(msg);
    };

    try {
        const result = _run(op, payload, id, (text) => post({ progress: String(text) }));
        _cancelled.delete(id);
        post({ ok: true, result: result });
    } catch (err) {
        _cancelled.delete(id);
        // 「Cancel」 is not a failure of the computation: say so plainly.
        const isAbort = (typeof DigAbort === "function") && (err instanceof DigAbort);
        if (isAbort) post({ ok: false, cancelled: true, error: "Cancelled." });
        else post({ ok: false, error: String((err && err.message) || err) });
    }
};
