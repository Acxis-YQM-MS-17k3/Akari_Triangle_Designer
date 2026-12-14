/* imageio.js —— Akari_Triangle Designer · Puzzle Graph I/O Layer (Web port of aktri_pngio.py)
 * Graph output in PNG/BMP (following the current theme and display settings)
 * and graph recognition & import in PNG/BMP (fully supports graphs output by
 * this software: walls/holes/clues with their valid states/lights are
 * restored; graphs from other sources are recognized on a best-effort basis).
 *
 * Triangular-grid edition: every cell is an equilateral triangle. Output uses
 * a pixel buffer with the pixel-center scanline rule (adjacent triangle fills
 * never overlap nor leave gaps) and 1px Bresenham grid lines drawn on top, so
 * the graphs stay exactly re-importable.
 */
"use strict";

const FONT5x7 = {   // 5×7 dot-matrix digit font
    '0': ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    '1': ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    '2': ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    '3': ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
    '4': ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
};

// ============================================================
// Graph Output (pixel buffer → PNG via canvas / BMP via manual encoder)
// ============================================================

class _Pixbuf {
    constructor(w, h, bg) {
        this.w = w; this.h = h;
        this.px = new Uint8Array(w * h * 3);
        for (let i = 0; i < w * h; i++) {
            this.px[3 * i] = bg[0]; this.px[3 * i + 1] = bg[1]; this.px[3 * i + 2] = bg[2];
        }
    }
    rect(x0, y0, x1, y1, color) {
        x0 = Math.max(0, x0); y0 = Math.max(0, y0);
        x1 = Math.min(this.w, x1); y1 = Math.min(this.h, y1);
        for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) {
                const i = (y * this.w + x) * 3;
                this.px[i] = color[0]; this.px[i + 1] = color[1]; this.px[i + 2] = color[2];
            }
    }
    tri(pts, color) {
        /* Scanline fill of a triangle. Pixel-center rule (a pixel is filled
         * iff its center is inside), so adjacent triangle fills never overlap
         * nor leave gaps; the grid lines are drawn afterwards on the seams. */
        const [x0, y0] = pts[0], [x1, y1] = pts[1], [x2, y2] = pts[2];
        const ymin = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
        const ymax = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1, y2)));
        const edges = [[[x0, y0], [x1, y1]], [[x1, y1], [x2, y2]], [[x2, y2], [x0, y0]]];
        for (let y = ymin; y <= ymax; y++) {
            const yy = y + 0.5, xs = [];
            for (const [[ax, ay], [bx, by]] of edges)
                if ((ay <= yy && yy < by) || (by <= yy && yy < ay))
                    xs.push(ax + (yy - ay) * (bx - ax) / (by - ay));
            if (xs.length < 2) continue;
            const xa = Math.max(0, Math.ceil(Math.min(...xs) - 0.5));
            const xb = Math.min(this.w, Math.ceil(Math.max(...xs) - 0.5));
            for (let x = xa; x < xb; x++) {
                const i = (y * this.w + x) * 3;
                this.px[i] = color[0]; this.px[i + 1] = color[1]; this.px[i + 2] = color[2];
            }
        }
    }
    line(x0, y0, x1, y1, color) {
        /* 1px-wide line (Bresenham; used for the triangle grid lines). */
        x0 = Math.round(x0); y0 = Math.round(y0);
        x1 = Math.round(x1); y1 = Math.round(y1);
        const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
            if (x0 >= 0 && x0 < this.w && y0 >= 0 && y0 < this.h) {
                const i = (y0 * this.w + x0) * 3;
                this.px[i] = color[0]; this.px[i + 1] = color[1]; this.px[i + 2] = color[2];
            }
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= dy) { err += dy; x0 += sx; }
            if (e2 <= dx) { err += dx; y0 += sy; }
        }
    }
    thickLine(x0, y0, x1, y1, color, width) {
        /* Line with real width (used for the thick puzzle outline, v1.0.1):
         * a filled quad = two triangles offset by width/2 perpendicular to
         * the direction, extended by width/2 at both ends (projecting caps)
         * so boundary edges meeting at a vertex join cleanly. */
        const dx = x1 - x0, dy = y1 - y0;
        const ln = Math.hypot(dx, dy);
        if (ln < 1e-9) return;
        const half = Math.max(1, width) / 2;
        const ux = dx / ln, uy = dy / ln;
        const px = -uy * half, py = ux * half;   // perpendicular offset
        const ex = ux * half, ey = uy * half;    // projecting-cap extension
        const ax = x0 - ex, ay = y0 - ey, bx = x1 + ex, by = y1 + ey;
        this.tri([[ax + px, ay + py], [bx + px, by + py], [bx - px, by - py]], color);
        this.tri([[ax + px, ay + py], [bx - px, by - py], [ax - px, ay - py]], color);
    }
    digit(ch, cx, cy, scale, color) {
        const glyph = FONT5x7[ch];
        if (!glyph) return;
        const w = 5 * scale, h = 7 * scale;
        const x0 = cx - Math.floor(w / 2), y0 = cy - Math.floor(h / 2);
        for (let gy = 0; gy < 7; gy++)
            for (let gx = 0; gx < 5; gx++)
                if (glyph[gy][gx] === '1')
                    this.rect(x0 + gx * scale, y0 + gy * scale,
                              x0 + (gx + 1) * scale, y0 + (gy + 1) * scale, color);
    }
    toCanvas() {
        const cv = document.createElement("canvas");
        cv.width = this.w; cv.height = this.h;
        const ctx = cv.getContext("2d");
        const img = ctx.createImageData(this.w, this.h);
        for (let i = 0; i < this.w * this.h; i++) {
            img.data[4 * i] = this.px[3 * i];
            img.data[4 * i + 1] = this.px[3 * i + 1];
            img.data[4 * i + 2] = this.px[3 * i + 2];
            img.data[4 * i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        return cv;
    }
}

function _tri_verts(r, c, hs, hh) {
    /* The three vertices of cell (r, c) in pixel coordinates. */
    if (triIsUp(r, c))
        return [[c * hs, (r + 1) * hh], [(c + 2) * hs, (r + 1) * hh],
                [(c + 1) * hs, r * hh]];
    return [[c * hs, r * hh], [(c + 2) * hs, r * hh],
            [(c + 1) * hs, (r + 1) * hh]];
}

function _tri_centroid(r, c, hs, hh) {
    return [(c + 1) * hs,
            r * hh + hh * (triIsUp(r, c) ? 2 / 3 : 1 / 3)];
}

function _bulb_verts(r, c, hs, hh, cell) {
    /* The lamp as a TRIANGLE that points the same way as its cell, shrunk
     * toward the centroid exactly like the desktop reference does
     * (aktri_pngio.py / aktri_widgets.py `_bulb_poly`). */
    const pts = _tri_verts(r, c, hs, hh);
    const [cx, cy] = _tri_centroid(r, c, hs, hh);
    const inset = Math.min(0.37, Math.max(0.0, 1.0 - 5.0 / Math.max(cell, 1)));
    return pts.map(([x, y]) => [x + (cx - x) * inset, y + (cy - y) * inset]);
}

function export_puzzle_image(puzzle, { cell = 40, show_lights = false, format = "png" } = {}) {
    /* Render the puzzle area into a pixel buffer. show_lights=false outputs
     * the pure puzzle (no lights); true outputs the current board (lights and
     * lighted ranges included). Follows the current theme colors and the
     * 「Hide clues not used as conditions」 setting. Return a Blob. */
    const hs = cell / 2, hh = cell * Math.sqrt(3) / 2;
    const w = Math.ceil((puzzle.cols + 1) * hs) + 1;
    const h = Math.ceil(puzzle.rows * hh) + 1;
    const img = new _Pixbuf(w, h, hex2rgb(C("bg")));
    const lit = show_lights ? puzzle.lit_info() : new Map();
    for (let r = 0; r < puzzle.rows; r++) {
        for (let c = 0; c < puzzle.cols; c++) {
            const t = puzzle.grid[r][c];
            let color;
            if (t === OUTSIDE) color = hex2rgb(C("outside"));
            else if (t === WALL) color = hex2rgb(C("wall"));
            else {
                const n = lit.get(RC(r, c)) || 0;
                color = hex2rgb(n >= 3 ? C("lit3") : n === 2 ? C("lit2")
                              : (n === 1 ? C("lit1") : C("unlit")));
            }
            img.tri(_tri_verts(r, c, hs, hh), color);
            if (t === WALL && puzzle.clues.has(RC(r, c))) {
                const active = puzzle.clue_active.get(RC(r, c)) !== false;
                if (!active && S.hide_inactive_clues) continue;
                const cc = hex2rgb(active ? C("clue") : C("clueoff"));
                const [cx, cy] = _tri_centroid(r, c, hs, hh);
                img.digit(String(puzzle.clues.get(RC(r, c))), Math.round(cx),
                          Math.round(cy), Math.max(1, Math.floor(cell / 14)), cc);
            }
        }
    }
    if (show_lights) {
        for (const key of puzzle.lights) {
            const [r, c] = unRC(key);
            // Every lamp — outline included — is a TRIANGLE that points the
            // same way as its cell (v1.1.0, quest item 1.(2)).
            const pts = _bulb_verts(r, c, hs, hh, cell);
            img.tri(pts, hex2rgb(C("bulb")));
            const edge = hex2rgb(C("bulb_edge"));
            const bw = Math.max(1, Math.floor(cell / 14));
            for (let i = 0; i < 3; i++)
                img.thickLine(pts[i][0], pts[i][1],
                              pts[(i + 1) % 3][0], pts[(i + 1) % 3][1], edge, bw);
        }
    }
    const grid = hex2rgb(C("grid"));    // Grid lines (the 3 edges of every triangle)
    for (let r = 0; r < puzzle.rows; r++)
        for (let c = 0; c < puzzle.cols; c++) {
            const pts = _tri_verts(r, c, hs, hh);
            for (let i = 0; i < 3; i++)
                img.line(pts[i][0], pts[i][1], pts[(i + 1) % 3][0], pts[(i + 1) % 3][1], grid);
        }
    // Thick outline of the puzzle scope (v1.0.1): edges between an
    // in-puzzle cell and a Hole / the board border
    let hasOutside = false;
    for (let r = 0; r < puzzle.rows && !hasOutside; r++)
        for (let c = 0; c < puzzle.cols; c++)
            if (puzzle.grid[r][c] === OUTSIDE) { hasOutside = true; break; }
    if (hasOutside) {
        const outl = hex2rgb(C("outline"));
        const bw = Math.max(2, Math.floor(cell / 16));
        for (let r = 0; r < puzzle.rows; r++)
            for (let c = 0; c < puzzle.cols; c++) {
                if (puzzle.grid[r][c] === OUTSIDE) continue;
                const pts = _tri_verts(r, c, hs, hh);
                const nbrs = edgeNeighbors(r, c);       // [W, E, horiz]
                for (const [[i1, i2], [nr, nc]] of [
                        [[0, 1], nbrs[2]], [[1, 2], nbrs[1]], [[2, 0], nbrs[0]]]) {
                    if (nr < 0 || nr >= puzzle.rows || nc < 0 || nc >= puzzle.cols
                            || puzzle.grid[nr][nc] === OUTSIDE)
                        img.thickLine(pts[i1][0], pts[i1][1], pts[i2][0], pts[i2][1], outl, bw);
                }
            }
    }
    const cv = img.toCanvas();
    if (format === "bmp") return _canvas_to_bmp(cv);
    return new Promise((resolve) => cv.toBlob((b) => resolve(b), "image/png"));
}

function _canvas_to_bmp(cv) {
    /* Encode an uncompressed 24-bit BMP (bottom-up row order,
     * each row padded to a multiple of 4 bytes). */
    const w = cv.width, h = cv.height;
    const data = cv.getContext("2d").getImageData(0, 0, w, h).data;
    const stride = Math.floor((w * 3 + 3) / 4) * 4;
    const imgSize = stride * h;
    const buf = new ArrayBuffer(54 + imgSize);
    const dv = new DataView(buf);
    dv.setUint8(0, 0x42); dv.setUint8(1, 0x4D);            // "BM"
    dv.setUint32(2, 54 + imgSize, true);
    dv.setUint32(10, 54, true);                            // pixel data offset
    dv.setUint32(14, 40, true);                            // header size
    dv.setInt32(18, w, true); dv.setInt32(22, h, true);
    dv.setUint16(26, 1, true);                             // planes
    dv.setUint16(28, 24, true);                            // bpp
    dv.setUint32(34, imgSize, true);
    dv.setInt32(38, 2835, true); dv.setInt32(42, 2835, true);
    const out = new Uint8Array(buf);
    for (let y = 0; y < h; y++) {
        const srcY = h - 1 - y;
        let i = 54 + y * stride;
        for (let x = 0; x < w; x++) {
            const j = (srcY * w + x) * 4;
            out[i] = data[j + 2]; out[i + 1] = data[j + 1]; out[i + 2] = data[j]; // BGR
            i += 3;
        }
    }
    return Promise.resolve(new Blob([buf], { type: "image/bmp" }));
}

// ============================================================
// Graph Reading & Puzzle Graph Recognition/Import
// ============================================================

async function read_image(file) {
    /* Read a graph file into {w, h, rgb(Uint8Array)}. PNG/JPG etc. are decoded
     * by the browser; BMP additionally falls back to a manual decoder
     * (uncompressed 24/32-bit) for browsers without BMP support. */
    const buf = new Uint8Array(await file.arrayBuffer());
    const isBmp = buf[0] === 0x42 && buf[1] === 0x4D;
    if (!isBmp) {
        try {
            const bmp = await createImageBitmap(new Blob([buf]));
            const cv = document.createElement("canvas");
            cv.width = bmp.width; cv.height = bmp.height;
            const ctx = cv.getContext("2d");
            ctx.fillStyle = "#FFFFFF";                     // composite alpha onto white
            ctx.fillRect(0, 0, cv.width, cv.height);
            ctx.drawImage(bmp, 0, 0);
            const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
            const rgb = new Uint8Array(cv.width * cv.height * 3);
            for (let i = 0; i < cv.width * cv.height; i++) {
                rgb[3 * i] = d[4 * i]; rgb[3 * i + 1] = d[4 * i + 1]; rgb[3 * i + 2] = d[4 * i + 2];
            }
            return { w: cv.width, h: cv.height, rgb };
        } catch (e) {
            throw new Error("This graph cannot be decoded (Supported: PNG / BMP).");
        }
    }
    return read_bmp(buf);
}

function read_bmp(data) {
    /* Read a BMP into {w, h, rgb}. Supports uncompressed (BI_RGB) 24-bit /
     * 32-bit BMP, both bottom-up and top-down row orders. */
    if (data.length < 54 || data[0] !== 0x42 || data[1] !== 0x4D)
        throw new Error("This is not a BMP graph.");
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = dv.getUint32(10, true);
    const headerSize = dv.getUint32(14, true);
    if (headerSize < 40) throw new Error("Unsupported BMP header (Too old version).");
    const w = dv.getInt32(18, true);
    let h = dv.getInt32(22, true);
    const planes = dv.getUint16(26, true), bpp = dv.getUint16(28, true);
    const comp = dv.getUint32(30, true);
    if (planes !== 1 || comp !== 0 || ![24, 32].includes(bpp))
        throw new Error("Only uncompressed 24-bit / 32-bit BMP is supported.");
    const topDown = h < 0;
    h = Math.abs(h);
    if (w <= 0 || h <= 0) throw new Error("Illegal BMP size.");
    const stride = Math.floor((w * bpp / 8 + 3) / 4) * 4;
    if (offset + stride * h > data.length)
        throw new Error("The BMP data is too short; the file may be broken.");
    const rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
        const srcY = topDown ? y : h - 1 - y;
        const base = offset + srcY * stride;
        for (let x = 0; x < w; x++) {
            const i = base + x * (bpp / 8);
            const j = (y * w + x) * 3;
            rgb[j] = data[i + 2]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i];
        }
    }
    return { w, h, rgb };
}

function _dist2(c1, c2) {
    return (c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2;
}

function _import_palettes() {
    /* Collect the color tables for recognition: (current customized values ∪
     * default values) of both themes. */
    const cellColors = [], clueColors = [], bulbColors = [];
    const seenCell = new Set(), seenClue = new Set();
    for (const theme of ["light", "dark"]) {
        for (const source of [S.colors[theme], THEMES[theme]]) {
            for (const [key, sem] of [["unlit", WHITE], ["lit1", WHITE], ["lit2", WHITE],
                                      ["lit3", WHITE],
                                      ["wall", WALL], ["outside", OUTSIDE], ["bg", "BG"]]) {
                const rgb = hex2rgb(source[key]);
                const sig = rgb.join(",") + "|" + sem;
                if (!seenCell.has(sig)) { seenCell.add(sig); cellColors.push([rgb, sem]); }
            }
            for (const [key, off] of [["clue", false], ["clueoff", true]]) {
                const rgb = hex2rgb(source[key]);
                const sig = rgb.join(",") + "|" + off;
                if (!seenClue.has(sig)) { seenClue.add(sig); clueColors.push([rgb, off]); }
            }
            const rgb = hex2rgb(source.bulb);
            if (!bulbColors.some(b => b.join() === rgb.join())) bulbColors.push(rgb);
        }
    }
    return [cellColors, clueColors, bulbColors];
}

function _glyph_bitmap(ch, s) {
    /* Magnify a 5×7 dot-matrix character by s times, return a boolean matrix. */
    const rows = FONT5x7[ch];
    const out = [];
    for (let y = 0; y < 7 * s; y++) {
        const row = [];
        for (let x = 0; x < 5 * s; x++) row.push(rows[Math.floor(y / s)][Math.floor(x / s)] === "1");
        out.push(row);
    }
    return out;
}

function _bbox(bmp) {
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = 0; y < bmp.length; y++)
        for (let x = 0; x < bmp[0].length; x++)
            if (bmp[y][x]) {
                x0 = Math.min(x0, x); y0 = Math.min(y0, y);
                x1 = Math.max(x1, x); y1 = Math.max(y1, y);
            }
    if (x1 < 0) return null;
    return [x0, y0, x1 + 1, y1 + 1];
}

function _crop(bmp, [x0, y0, x1, y1]) {
    return bmp.slice(y0, y1).map(row => row.slice(x0, x1));
}

function _resize_bool(bmp, tw, th) {
    /* Nearest-neighbor scaling of a boolean matrix to tw×th. */
    const h = bmp.length, w = bmp[0].length;
    const out = [];
    for (let y = 0; y < th; y++) {
        const row = [];
        for (let x = 0; x < tw; x++)
            row.push(bmp[Math.min(h - 1, Math.floor(y * h / th))][Math.min(w - 1, Math.floor(x * w / tw))]);
        out.push(row);
    }
    return out;
}

function _match_score(a, b) {
    let same = 0;
    for (let y = 0; y < a.length; y++)
        for (let x = 0; x < a[0].length; x++)
            if (a[y][x] === b[y][x]) same++;
    return same / (a.length * a[0].length);
}

async function import_puzzle_image(file, max_dim = 100) {
    /* Restore a puzzle from a graph (PNG or BMP).
     * Return [Puzzle, recognition statistics]. */
    const { w, h, rgb } = await read_image(file);
    const px = (x, y) => {
        const i = (y * w + x) * 3;
        return [rgb[i], rgb[i + 1], rgb[i + 2]];
    };

    // ---- 1. Find the horizontal grid lines (row boundaries) ----
    // The row boundaries are the only THROUGH horizontal lines of a
    // triangular board. The top-left pixel is OUTSIDE the board here (the
    // corner of a triangular array is a notch), so the grid color cannot be
    // read there; instead, try the frequent colors until one forms ≥3 thin
    // equidistant lines.
    // v1.0.1: the thick puzzle outline is drawn ON TOP of the grid lines
    // along the shape boundary (the base of a triangular board covers
    // nearly the whole bottom border), so accept the outline colors as
    // grid-line pixels too, or a mostly-covered through line is missed.
    const lineExtra = [];
    for (const theme of ["light", "dark"])
        for (const source of [S.colors[theme], THEMES[theme]]) {
            const v = hex2rgb(source.outline);
            if (!lineExtra.some(e => e.join() === v.join())) lineExtra.push(v);
        }
    const _is_line = (x, y, color) => {
        const pv = px(x, y);
        if (_dist2(pv, color) < 30) return true;
        return lineExtra.some(oc => _dist2(pv, oc) < 30);
    };
    const _lines_h = (color, thresh) => {
        const pos = [];
        let runStart = null;
        for (let i = 0; i < h; i++) {
            let hits = 0;
            for (let j = 0; j < w; j += 4)
                if (_is_line(j, i, color)) hits++;
            if (hits * 4 >= w * thresh) {
                if (runStart === null) runStart = i;
            } else if (runStart !== null) {
                pos.push([runStart, i - runStart]);
                runStart = null;
            }
        }
        if (runStart !== null) pos.push([runStart, h - runStart]);
        return pos;
    };
    const cnt = new Map();
    for (let y = 0; y < h; y += 3)
        for (let x = 0; x < w; x += 3) {
            const key = px(x, y).join(",");
            cnt.set(key, (cnt.get(key) || 0) + 1);
        }
    const frequent = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24);
    let ys = null, lineColor = null;
    for (const [key] of frequent) {
        const color = key.split(",").map(Number);
        const cand = _lines_h(color, 0.45);
        if (cand.length >= 3) {
            const thicks = cand.map(([, t]) => t).sort((a, b) => a - b);
            if (thicks[Math.floor(cand.length / 2)] > 3) continue;  // Thick bands: a fill color
            // Line position = run CENTER: the thick outline (v1.0.1)
            // widens the run where it covers a grid line, and the run
            // start alone would shift the position by up to width/2;
            // the equidistance tolerance is correspondingly ±2px.
            const pos = cand.map(([s, t]) => (2 * s + t - 1) / 2);
            const dys = pos.slice(1).map((b, i) => b - pos[i]);
            const med = [...dys].sort((a, b) => a - b)[Math.floor(dys.length / 2)];
            if (med >= 6 && dys.every(d => Math.abs(d - med) <= 2)) {
                ys = pos; lineColor = color;
                break;
            }
        }
    }
    if (ys === null)
        throw new Error("No board grid can be recognized in the graph (No through grid lines found). " +
                        "Please confirm that the imported graph is output by this software.");
    const dys0 = ys.slice(1).map((b, i) => b - ys[i]);
    const hh = [...dys0].sort((a, b) => a - b)[Math.floor(dys0.length / 2)];
    const rows = ys.length - 1;
    let hs = hh / Math.sqrt(3);               // Half side length = hh / √3

    // ---- 2. Find the column geometry: at the mid-height of a row, the
    // diagonal grid edges cross the scanline once per half side length ----
    const yMid = Math.round(ys[0] + Math.floor(hh / 2));
    const xs = [];
    let runStart = null;
    for (let x = 0; x < w; x++) {
        if (_is_line(x, yMid, lineColor)) {
            if (runStart === null) runStart = x;
        } else if (runStart !== null) {
            xs.push((runStart + x - 1) / 2);
            runStart = null;
        }
    }
    if (runStart !== null) xs.push((runStart + w - 1) / 2);
    if (xs.length < 3)
        throw new Error("No triangle columns can be recognized in the graph.");
    const dxs = xs.slice(1).map((b, i) => b - xs[i]);
    const hsImg = [...dxs].sort((a, b) => a - b)[Math.floor(dxs.length / 2)];
    if (Math.abs(hsImg - hs) > 1.5 || dxs.some(d => Math.abs(d - hsImg) > 1.5))
        throw new Error("The grid spacing is uneven; " +
                        "cannot be recognized as an Akari_Triangle puzzle graph.");
    hs = hsImg;
    const xoff = xs[0] - hs / 2;              // The leftmost point of the board
    const cols = xs.length - 1;
    if (!(rows >= 2 && rows <= max_dim && cols >= 2 && cols <= max_dim))
        throw new Error(`The recognized board is ${rows} × ${cols}, out of the allowed range.`);

    const [cellColors, clueColors, bulbColors] = _import_palettes();
    const nearest = (rgbv, table) => {
        let best = table[0], bd = Infinity;
        for (const t of table) {
            const d = _dist2(rgbv, t[0]);
            if (d < bd) { bd = d; best = t; }
        }
        return best;
    };

    const cellSamples = (r, c) => {
        /* Interior sampling points of cell (r, c) (pixel coordinates).
         * An up triangle (apex at the top) satisfies |Δu| ≤ v;
         * a down triangle (base at the top) satisfies |Δu| ≤ 1 − v. */
        const pts = [];
        for (const v of [0.16, 0.33, 0.50, 0.67, 0.84]) {
            const half = triIsUp(r, c) ? v : 1 - v;
            for (const du of [-0.5, -0.25, 0.0, 0.25, 0.5])
                if (Math.abs(du) <= half * 0.72)
                    pts.push([xoff + (c + 1 + du) * hs, ys[r] + v * hh]);
        }
        return pts.map(([x, y]) => [Math.min(w - 1, Math.max(0, Math.floor(x))),
                                    Math.min(h - 1, Math.max(0, Math.floor(y)))]);
    };

    // ---- 3. Recognize the type of each cell (Majority vote of the samples) ----
    const p = new Puzzle(rows, cols);
    let uncertain = 0;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const votes = new Map();
            for (const [sx, sy] of cellSamples(r, c)) {
                const sv = px(sx, sy);
                const [rgbv, sem] = nearest(sv, cellColors);
                votes.set(sem, (votes.get(sem) || 0) + 1);
                if (_dist2(sv, rgbv) > 120 * 120) uncertain++;
            }
            let sem = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
            if (sem === "BG") sem = WHITE;
            p.grid[r][c] = sem;
        }
    }

    const mu = 2.0 / hs, mv = 2.0 / hh;   // Pixel-center margins against the grid lines
    const insideTri = (r, c, x, y) => {
        /* Whether pixel (x, y) belongs to the interior of cell (r, c):
         * the pixel CENTER must satisfy the triangle inequality with a
         * 2px margin against all the three edges (grid lines excluded;
         * consistent with the pixel-center fill used at output). */
        const u = (x + 0.5 - xoff) / hs - (c + 1);
        const v = (y + 0.5 - ys[r]) / hh;
        if (!(mv < v && v < 1 - mv)) return false;
        const half = triIsUp(r, c) ? v : 1 - v;
        return Math.abs(u) <= half - mu;
    };

    // ---- 4. Recognize the lights (Bulb-colored TRIANGLES in Not Wall cells) ----
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if (p.grid[r][c] !== WHITE) continue;
            const x0 = Math.floor(xoff + c * hs) + 1, x1 = Math.floor(xoff + (c + 2) * hs);
            const y0 = Math.floor(ys[r] + 1), y1 = Math.floor(ys[r] + hh);
            let hits = 0, total = 0;
            for (let yy = y0; yy < y1; yy += 2) {
                for (let xx = x0; xx < x1; xx += 2) {
                    if (!insideTri(r, c, xx, yy)) continue;
                    total++;
                    if (Math.min(...bulbColors.map(bc => _dist2(px(xx, yy), bc))) < 70 * 70) hits++;
                }
            }
            if (total && hits / total > 0.12) p.lights.add(RC(r, c));
        }
    }

    // ---- 5. Recognize the clues (Dot-matrix digits in wall cells; clues are 0~3) ----
    let clueFound = 0, clueDim = 0;
    const scale = Math.max(1, Math.round(hh / 12));
    const templates = {};
    for (const ch of "0123") {
        const bmp = _glyph_bitmap(ch, scale);
        templates[ch] = _crop(bmp, _bbox(bmp));
    }
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if (p.grid[r][c] !== WALL) continue;
            // The reference color of the wall: the majority of several
            // interior samples classified as WALL (Away from the digit
            // at the centroid; robust against landing on a grid line)
            const wallVotes = new Map();
            for (const [vR, duR] of [[0.08, 0.0], [0.92, 0.0], [0.5, 0.45], [0.5, -0.45]]) {
                const half = triIsUp(r, c) ? vR : 1 - vR;
                if (Math.abs(duR) > half * 0.8) continue;
                const sx = Math.min(w - 1, Math.max(0, Math.floor(xoff + (c + 1 + duR) * hs)));
                const sy = Math.min(h - 1, Math.max(0, Math.floor(ys[r] + vR * hh)));
                const [rgbv, sem] = nearest(px(sx, sy), cellColors);
                if (sem === WALL) {
                    const wk = rgbv.join(",");
                    const cur = wallVotes.get(wk);
                    wallVotes.set(wk, [(cur ? cur[0] : 0) + 1, rgbv]);
                }
            }
            let wallRgb;
            if (wallVotes.size) {
                wallRgb = [...wallVotes.values()].sort((a, b) => b[0] - a[0])[0][1];
            } else {
                wallRgb = nearest(px(Math.floor(xoff + (c + 1) * hs),
                                     Math.floor(ys[r] + 0.5 * hh)), cellColors)[0];
            }
            const x0 = Math.floor(xoff + c * hs) + 1, x1 = Math.floor(xoff + (c + 2) * hs);
            const y0 = Math.floor(ys[r] + 1), y1 = Math.floor(ys[r] + hh);
            const mask = [];
            const cluePix = [];
            for (let yy = y0; yy < y1; yy++) {
                const row = [];
                for (let xx = x0; xx < x1; xx++) {
                    let isClue = false;
                    if (insideTri(r, c, xx, yy)) {
                        const v = px(xx, yy);
                        let dClue = Infinity;
                        for (const [crgb] of clueColors) {
                            const d = _dist2(v, crgb);
                            if (d < dClue) dClue = d;
                        }
                        isClue = dClue < 80 * 80 && dClue < _dist2(v, wallRgb);
                        if (isClue) cluePix.push(v);
                    }
                    row.push(isClue);
                }
                mask.push(row);
            }
            if (cluePix.length < 5) continue;        // a wall without a clue
            const box = _bbox(mask);
            if (box === null) continue;
            const crop = _crop(mask, box);
            const bh = crop.length, bw = crop[0].length;
            let best = null, bestScore = 0;
            for (const [ch, tbmp] of Object.entries(templates)) {
                const th = tbmp.length, tw = tbmp[0].length;
                if (Math.abs(bw / tw - bh / th) > 0.6) continue;  // aspect ratio mismatched
                const score = _match_score(_resize_bool(crop, tw, th), tbmp);
                if (score > bestScore) { best = ch; bestScore = score; }
            }
            if (best === null || bestScore < 0.72) {
                clueDim++;
                continue;   // traces exist but cannot be recognized → treated as a clueless wall
            }
            p.clues.set(RC(r, c), parseInt(best));
            // Valid state: compare the average color of the digit pixels
            const n = cluePix.length;
            const avg = [0, 1, 2].map(i => Math.floor(cluePix.reduce((s, v) => s + v[i], 0) / n));
            const dOn = Math.min(...clueColors.filter(([, off]) => !off).map(([crgb]) => _dist2(avg, crgb)));
            const dOff = Math.min(...clueColors.filter(([, off]) => off).map(([crgb]) => _dist2(avg, crgb)));
            p.clue_active.set(RC(r, c), dOn <= dOff);
            clueFound++;
        }
    }

    const stats = { rows, cols, cell: Math.round(hh), clues: clueFound, lights: p.lights.size,
                    uncertain, dim: clueDim };
    return [p, stats];
}
