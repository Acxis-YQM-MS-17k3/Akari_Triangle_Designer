/* urls.js —— Akari_Triangle Designer · Shareable Puzzle URL Layer
 * (Web port of aktri_urls.py, v1.1.0)
 * =====================================================================
 * 「A puzzle as a link」: turn the triangular board into one short address,
 * and read such an address back into a puzzle.
 *
 * A triangular board cannot use the square programme's puzz.link
 * `akari/<cols>/<rows>/<body>` address (that format describes a square grid,
 * and its 4-cell run-length encoding has no way to say 「triangle」). This
 * module therefore defines a self-describing address of its own:
 *
 *     <base>/#tri/<columns>/<rows>/<body>     (a complete link)
 *     #tri/<columns>/<rows>/<body>            (the fragment part)
 *
 * In the browser the base is known: `location.origin + location.pathname` is
 * the address of this very deployment, so a copied link opens here directly
 * (quest item 1). When the page is somewhere a link cannot come back to — a
 * `file://` page, or a context without `location`, such as a test harness —
 * `puzzleUrl()` falls back to the host-less fragment 「#tri/…」, which the
 * user appends to the web version's address. The `web_base_url` setting
 * (⚙ Settings → Files & Banks → Share links) overrides the automatic base
 * when the user wants the links to point at another copy.
 *
 * The part after the 「#」 is what identifies the puzzle:
 *
 *     tri/<columns>/<rows>/<body>
 *
 * `<body>` is a run-length encoding of tokens `<count><symbol>`. The symbols are
 *
 *     .   a Not Wall cell
 *     #   a Wall without any clue
 *     0…3 a Wall carrying that clue number (0~3 on a triangular board)
 *     o   a Hole
 *
 * `<count>` is written in base 36 (0-9, a-z) and is omitted when it is 1.
 * Cells are written in reading order.
 *
 * One detail is worth stating honestly, because the symbol set is richer than
 * the square programme's: 「0」～「3」 and 「o」 are themselves base-36 characters,
 * so a count attached directly in front of them could not be told apart from
 * the previous token. Counts are therefore only written in front of 「.」 and
 * 「#」, which are not base-36 characters; a run of clues or holes is written
 * symbol by symbol. The result is still a compact RLE for the two symbols that
 * actually repeat a lot (the white cells and the plain walls), and it is
 * unambiguous and exactly reversible.
 *
 * Two notes, both worth telling the user:
 *   · A link carries the puzzle, not the answer, so the lights are not sent.
 *   · Holes ARE carried by this format (unlike the square one), because the
 *     symbol 「o」 exists; they come back as holes.
 *
 * This file is a plain browser script (no modules, no bundler): it attaches
 * `AkariUrls` and the bare function names to the global scope, so it keeps
 * working from a static host such as GitHub Pages and inside a Web Worker.
 */
(function (_g) {
    "use strict";

    // ============================================================
    // Block 1: Constants
    // ============================================================

    const WEB_BASE_SETTING = "web_base_url";  // The key of S; NOT a host and not a default
    const PUZZLE_ID = "tri";                  // The self-describing identifier of the triangle format
    const B36 = "0123456789abcdefghijklmnopqrstuvwxyz";
    const SYMBOLS = ".#o01234";
    const COUNT_START_EXCLUDED = new Set(SYMBOLS);  // A count may not start with one of these

    const URL_RE = /(?:https?:\/\/[^\s#]*)?(?:#|%23)?(?:p\?)?tri\/(\d+)\/(\d+)\/([0-9a-z.#o%]+)/i;
    const BODY_ONLY_RE = /^(?:(?:#|%23)?tri\/)?(\d+)\/(\d+)\/([0-9a-z.#o%]+)$/i;

    const MAX_DIM = (typeof _g.MAX_DIM === "number") ? _g.MAX_DIM : 100;

    /* A wrong piece of text given to readUrl() is shown to the user as-is. */
    class UrlError extends Error {
        constructor(message) { super(message); this.name = "UrlError"; }
    }

    // ============================================================
    // Block 2: A tiny synchronous SHA-1 (only used by puzzleCode)
    // ============================================================
    //   The file name needs the code immediately (no await), and crypto.subtle
    //   is asynchronous, so the 40 lines below are the cheapest correct way to
    //   get the same digest as the desktop implementation.

    function sha1(bytes) {
        const ml = bytes.length;
        const total = (((ml + 9) + 63) >> 6) << 6;
        const buf = new Uint8Array(total);
        buf.set(bytes);
        buf[ml] = 0x80;
        const dv = new DataView(buf.buffer);
        const bitLen = ml * 8;
        dv.setUint32(total - 8, Math.floor(bitLen / 4294967296));
        dv.setUint32(total - 4, bitLen >>> 0);
        let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE,
            h3 = 0x10325476, h4 = 0xC3D2E1F0;
        const w = new Int32Array(80);
        for (let off = 0; off < total; off += 64) {
            for (let i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4);
            for (let i = 16; i < 80; i++) {
                const n = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
                w[i] = (n << 1) | (n >>> 31);
            }
            let a = h0, b = h1, c = h2, d = h3, e = h4;
            for (let i = 0; i < 80; i++) {
                let f, k;
                if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
                else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
                else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
                else { f = b ^ c ^ d; k = 0xCA62C1D6; }
                const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
                e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
            }
            h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0;
            h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
        }
        const out = new Uint8Array(20);
        const odv = new DataView(out.buffer);
        odv.setInt32(0, h0); odv.setInt32(4, h1); odv.setInt32(8, h2);
        odv.setInt32(12, h3); odv.setInt32(16, h4);
        return out;
    }

    function textBytes(text) {
        /* ASCII only in practice (the link body), but stay correct anyway. */
        if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
        const out = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xFF;
        return out;
    }

    // ============================================================
    // Block 3: Run-length encoding of the triangular board
    // ============================================================

    function _b36(n) {
        /* Base-36 text of a positive integer. */
        if (n <= 0) return "0";
        let out = "";
        while (n > 0) { out = B36[n % 36] + out; n = Math.floor(n / 36); }
        return out;
    }

    function _countText(n) {
        /* The count text of a run, or null when it cannot be written directly:
         * its first character would be read back as a symbol. */
        const text = _b36(n);
        if (COUNT_START_EXCLUDED.has(text[0])) return null;
        return text;
    }

    function _emitRun(out, sym, n) {
        /* Append a run of `n` identical symbols.
         *
         * Whites and plain walls take a count when one can be written
         * unambiguously; clues and holes are always written one by one (see
         * the module docstring). A length of 2～4, or one whose base-36 text
         * would start with a symbol character, is split into representable
         * pieces, so decoding always gives the very same board back. */
        if (sym !== "." && sym !== "#") {
            out.push(sym.repeat(n));
            return;
        }
        while (n > 0) {
            if (n === 1) { out.push(sym); return; }
            let k = n;
            let text = _countText(k);
            while (text === null && k > 1) { k -= 1; text = _countText(k); }
            if (text === null || k <= 1) {  // Only 2～4 can end up here: write them out
                out.push(sym.repeat(n));
                return;
            }
            out.push(text + sym);
            n -= k;
        }
    }

    function encodeBody(puzzle) {
        /* Turn a board into the body string of a shareable URL. */
        const syms = [];
        for (let r = 0; r < puzzle.rows; r++) {
            for (let c = 0; c < puzzle.cols; c++) {
                const t = puzzle.grid[r][c];
                if (t === _g.WHITE) syms.push(".");
                else if (t === _g.WALL) {
                    const key = r + "," + c;
                    if (puzzle.clues.has(key)) {
                        // A fainter clue is still a clue number on the wall;
                        // the link carries the board, not the display state.
                        syms.push(String(puzzle.clues.get(key)));
                    } else syms.push("#");
                } else syms.push("o");
            }
        }
        const out = [];
        let i = 0;
        const n = syms.length;
        while (i < n) {
            let j = i + 1;
            while (j < n && syms[j] === syms[i]) j++;
            _emitRun(out, syms[i], j - i);
            i = j;
        }
        return out.join("");
    }

    function _tokens(body) {
        /* Split a body into (count, symbol) tokens; throw UrlError when the
         * text is not a legal body. */
        const out = [];
        let i = 0;
        const n = body.length;
        while (i < n) {
            const ch = body[i];
            if (SYMBOLS.includes(ch)) {
                out.push([1, ch]);
                i += 1;
                continue;
            }
            if (B36.includes(ch)) {                  // The start of a count
                let j = i;
                while (j < n && B36.includes(body[j])) j++;
                if (j >= n || (body[j] !== "." && body[j] !== "#"))
                    throw new UrlError("A run length must be followed by 「.」 or " +
                                       "「#」 (A clue and a hole are not counted).");
                let count;
                try { count = parseInt(body.slice(i, j), 36); }
                catch (e) { throw new UrlError("The run length is not a base-36 number."); }
                if (!(count >= 1)) throw new UrlError("A run length must be at least 1.");
                out.push([count, body[j]]);
                i = j + 1;
                continue;
            }
            throw new UrlError(`The character 「${ch}」 cannot appear in a ` +
                               "triangular puzzle body.");
        }
        return out;
    }

    function decodeBody(body, rows, cols) {
        /* Turn the body of a shareable URL back into a board. */
        const cells = [];
        const total = rows * cols;
        for (const [count, sym] of _tokens(body)) {
            if (count > total - cells.length)
                throw new UrlError("The body describes more cells than the " +
                                   `${rows} × ${cols} board has.`);
            for (let i = 0; i < count; i++) cells.push(sym);
        }
        if (cells.length < total)
            throw new UrlError("The body describes fewer cells than the " +
                               `${rows} × ${cols} board has.`);
        const p = new _g.Puzzle(rows, cols);
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const sym = cells[r * cols + c];
                if (sym === ".") continue;
                if (sym === "o") p.grid[r][c] = _g.OUTSIDE;
                else {
                    p.grid[r][c] = _g.WALL;
                    if (sym !== "#") {
                        const key = r + "," + c;
                        p.clues.set(key, parseInt(sym, 10));
                        p.clue_active.set(key, true);
                    }
                }
            }
        }
        return p;
    }

    // ============================================================
    // Block 4: Building and reading the URL
    // ============================================================

    function _cleanBase(base) {
        /* Normalise a configured web address: drop a fragment and a trailing 「/」.
         * An empty result means 「no address is configured」. */
        let b = (base === undefined || base === null) ? "" : String(base).trim();
        if (!b) return "";
        b = b.split("#", 1)[0].trim();
        while (b.endsWith("/")) b = b.slice(0, -1);
        return b;
    }

    function _configuredBase() {
        /* The `web_base_url` setting, if the settings layer is available.
         * Kept lazy so this module can be imported and tested on its own.
         * (`S` is a top-level `const` of theme.js, i.e. a global lexical
         * binding rather than a property of `window`, so it is reached with a
         * guarded name reference instead of through `_g`.) */
        try {
            if (typeof S !== "undefined" && S)
                return _cleanBase(S[WEB_BASE_SETTING] || "");
        } catch (e) { /* no settings layer */ }
        return "";
    }

    function pageBase() {
        /* The address of this very deployment: `location.origin +
         * location.pathname`, which is what a copied link must point at so
         * that it opens this page again. An empty string means 「a link cannot
         * come back here」 (a `file://` page, or no `location` at all), and the
         * caller then uses the host-less fragment form.
         *
         * One refinement, so that the stated purpose actually holds: when the
         * path ends with a document name such as "index.html", that last
         * segment is dropped. 「…/index.html/#tri/…」 asks a static host for a
         * directory called "index.html" and would come back as a 404, while
         * the directory itself serves exactly this page. */
        let loc = null;
        try { loc = _g.location || null; } catch (e) { loc = null; }
        if (!loc) return "";
        const origin = String(loc.origin || "");
        let path = String(loc.pathname || "");
        if (!path) return "";
        // A file:// page is only reachable on the machine that holds the file,
        // so a link to it would be a lie for everybody else.
        if (!origin || origin === "null" || /^file:/i.test(origin)) return "";
        const m = path.match(/^(.*\/)(?:index|default)\.html?$/i);
        if (m) path = m[1];
        return _cleanBase(origin + path);
    }

    function puzzleUrl(puzzle, base) {
        /* The shareable address of the current board.
         *
         * `base` is the address of the Akari_Triangle Designer web version.
         * When it is omitted, the `web_base_url` setting is used, and when
         * that is empty too the address of this page (`pageBase()`). When
         * neither is usable, the host-less fragment 「#tri/columns/rows/body」
         * is returned. An existing fragment on the base is dropped, and a
         * trailing 「/」 is not doubled. */
        let b;
        if (base === undefined || base === null) {
            b = _configuredBase() || pageBase();
        } else {
            b = _cleanBase(base);
        }
        const fragment = `#${PUZZLE_ID}/${puzzle.cols}/${puzzle.rows}/${encodeBody(puzzle)}`;
        return b ? `${b}/${fragment}` : fragment;
    }

    function unquote(text) {
        /* A tiny stand-in for urllib.parse.unquote. */
        if (typeof decodeURIComponent !== "undefined") {
            try { return decodeURIComponent(text); } catch (e) { /* keep as-is */ }
        }
        return text;
    }

    function isUrl(text) {
        /* Whether a piece of text looks like a puzzle link (or a bare body). */
        const t = String(text || "").trim();
        return URL_RE.test(t) || BODY_ONLY_RE.test(t);
    }

    function readUrl(text) {
        /* Read a shareable address and return {puzzle, info} (also
         * destructurable as [puzzle, info], like the Python tuple).
         * Accepted, in this order:
         *   · a full URL on any host whose fragment or path tail is
         *     「tri/<columns>/<rows>/<body>」;
         *   · a 「#tri/…」 or 「%23tri/…」 fragment;
         *   · a bare 「tri/<columns>/<rows>/<body>」;
         *   · only 「<columns>/<rows>/<body>」.
         * `info` reports what was recognised, so the interface can tell the
         * user exactly what happened. */
        const t = String(text || "").trim();
        if (!t) throw new UrlError("Nothing was given to open.");
        let cols, rows, body;
        let m = URL_RE.exec(t);
        if (m) {
            cols = parseInt(m[1], 10); rows = parseInt(m[2], 10); body = m[3];
        } else {
            m = BODY_ONLY_RE.exec(t);
            if (!m) {
                throw new UrlError(
                    "The text is not an Akari_Triangle link.\n" +
                    "A link looks like:\n" +
                    "    <the web version's address>/#tri/11/7/…\n" +
                    "or its fragment part 「#tri/11/7/…」.\n" +
                    "You can also paste only the 「tri/11/7/…」 part, or even the " +
                    "「11/7/…」 part.");
            }
            cols = parseInt(m[1], 10); rows = parseInt(m[2], 10); body = m[3];
        }
        body = unquote(body);
        if (!(rows >= 1 && rows <= MAX_DIM && cols >= 1 && cols <= MAX_DIM)) {
            throw new UrlError(`The board of this link is ${rows} × ${cols}, which ` +
                               "is outside the size this software supports " +
                               `(Up to ${MAX_DIM} × ${MAX_DIM}).`);
        }
        const puzzle = decodeBody(body, rows, cols);
        let walls = 0, holes = 0;
        for (let r = 0; r < rows; r++)
            for (let c = 0; c < cols; c++) {
                if (puzzle.grid[r][c] === _g.WALL) walls++;
                else if (puzzle.grid[r][c] === _g.OUTSIDE) holes++;
            }
        const info = { cols: cols, rows: rows, body: body,
                       clues: puzzle.clues.size, walls: walls, holes: holes };
        const result = { puzzle: puzzle, info: info };
        result[Symbol.iterator] = function* () { yield puzzle; yield info; };
        return result;
    }

    // ============================================================
    // Block 5: The short code that ties a file name to its link
    // ============================================================

    function puzzleCode(puzzle, length) {
        /* A short, stable code for the board, used in file names so that a
         * puzzle can be found again from its file alone, without the long link.
         * It is not a hash of the file but of the canonical link body, so the
         * same puzzle always gets the same code, whatever the account, the
         * time or the folder is. */
        if (length === undefined || length === null) length = 6;
        const body = PUZZLE_ID + "/" + puzzle.cols + "x" + puzzle.rows + "/"
                   + encodeBody(puzzle);
        const h = sha1(textBytes(body));
        let n = 0n;                                  // the first 8 bytes, big-endian
        for (let i = 0; i < 8; i++) n = (n << 8n) | BigInt(h[i]);
        let out = "";
        while (out.length < length) {
            out += B36[Number(n % 36n)];
            n /= 36n;
        }
        return out.slice(0, length);
    }

    function shortUrl(puzzle) {
        /* A compact form of the link for the status bar and tooltips. */
        const body = encodeBody(puzzle);
        const head = `${PUZZLE_ID}/${puzzle.cols}/${puzzle.rows}/`;
        if (body.length <= 24) return head + body;
        return head + body.slice(0, 20) + "…";
    }

    // ============================================================
    // Block 6: Export (bare globals + one namespace)
    // ============================================================

    const AkariUrls = { WEB_BASE_SETTING: WEB_BASE_SETTING, PUZZLE_ID: PUZZLE_ID,
                        B36: B36, SYMBOLS: SYMBOLS,
                        UrlError: UrlError, MAX_DIM: MAX_DIM,
                        encodeBody: encodeBody, decodeBody: decodeBody,
                        puzzleUrl: puzzleUrl, pageBase: pageBase,
                        isUrl: isUrl, readUrl: readUrl,
                        puzzleCode: puzzleCode, shortUrl: shortUrl,
                        sha1: sha1 };
    // The documented API is also available as bare globals (the UI may use
    // either form); `sha1` and the small constants stay on the namespace only.
    Object.assign(_g, { PUZZLE_ID: PUZZLE_ID, UrlError: UrlError,
                        encodeBody: encodeBody, decodeBody: decodeBody,
                        puzzleUrl: puzzleUrl, isUrl: isUrl, readUrl: readUrl,
                        puzzleCode: puzzleCode, shortUrl: shortUrl });
    _g.AkariUrls = AkariUrls;
    if (typeof window !== "undefined" && window !== _g) window.AkariUrls = AkariUrls;
})(typeof self !== "undefined" ? self : window);
