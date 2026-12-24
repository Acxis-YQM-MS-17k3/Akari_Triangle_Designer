/* theme.js —— Akari_Triangle Designer · Theme & Global Settings Layer
 * (Web port of aktri_theme.py, v1.1.0)
 * Theme colors, global display settings (persisted into localStorage),
 * program version, color tools.
 */
"use strict";

// Element color keys → Displayed names
// (Listed in the Settings dialog box, can be customized one by one)
const COLOR_KEYS = [
    ["bg",        "Canvas Background"],
    ["unlit",     "Unlighted Cell"],
    ["wall",      "Wall"],
    ["lit1",      "Lighted-Once Cell"],
    ["lit2",      "Lighted-Twice Cell"],
    ["lit3",      "Lighted-Thrice Cell"],
    ["outside",   "Hole"],
    ["outline",   "Puzzle Outline"],
    ["bulb",      "Light"],
    ["bulb_edge", "Light Edge"],
    ["grid",      "Grid Line"],
    ["clue",      "Clue"],
    ["clueoff",   "Clue(Paler)"],
    ["mark",      "\"×\" Mark"],
    ["bad",       "Warning"],
];

// Themes: DAY / NIGHT
const THEMES = {
    light: {
        bg: "#FFFFFF", unlit: "#FFFFFF",
        lit1: "#FFF3B0", lit2: "#FFE49A",
        lit3: "#FFEDAA",      // Lighted-thrice (triangular grid): slightly brighter than lighted-twice (v1.0.1)
        wall: "#263238", outside: "#9E9E9E", outline: "#111111",
        bulb: "#FFD600", bulb_edge: "#8D6E00",
        grid: "#424242", clue: "#FFFFFF", clueoff: "#757575",
        mark: "#546E7A", bad: "#FF5252",
        sb_trough: "#D9D9D9", sb_thumb: "#7F7F7F", sb_active: "#4A4A4A",
    },
    dark: {
        bg: "#161616", unlit: "#232323",
        lit1: "#8C7A2B", lit2: "#9B862E", lit3: "#AB9636",
        wall: "#E8E8E8", outside: "#4A4A4A", outline: "#F0F0F0",
        bulb: "#FFD600", bulb_edge: "#8D6E00",
        grid: "#9E9E9E", clue: "#1A1A1A", clueoff: "#7A7A7A",
        mark: "#90A4AE", bad: "#FF5252",
        sb_trough: "#2C2C2C", sb_thumb: "#9A9A9A", sb_active: "#D0D0D0",
    },
};

const FLASH_RED = "#FF8A80";      // Soft red for conflict flashing
const FLASH_GOOD = "#C8E6C9";     // Light green for completion celebration
const FLASH_GOLD = "#FFE082";     // Gold for completion celebration

const APP_VERSION = "2.0.0_WEB";  // Triangular-grid Web Edition revision 1.1.2, based on the v1.1.0_TRI_EXE desktop layer

// The settings live under their own key: the two web programmes of the series
// may sit on the same origin (that is exactly how they share accounts), and
// each keeps its own theme, colours and zoom that way.
const SETTINGS_KEY = "akari_tri_settings";

const S = {                       // Global settings (Shared by all canvases and graph output)
    theme: "light",
    hide_lit_marks: false,        // Hide 「×」 marks on lighted cells
    hide_inactive_clues: false,   // Hide clues not used as conditions (Instead of being fainter)
    red_unsatisfied: false,       // Mark unfulfilled clues (Not enough lights beside) in red in Test Mode
    clue_countdown: true,         // Clues show the remaining number in Test Mode (-1 when a light is put beside)
    ext_library_dir: "",          // (Web) name of the External Bank folder handle
    ext_graph_dir: "",            // (Web) name of the External Akari Graph Bank folder handle
    // Recounting strategy of clues under 「Lights First」:
    //   ask  = Ask first when manually set clues would be covered (Default, least surprising)
    //   auto = Always silently recount (Old behavior)
    //   keep = Never recount; manually set clues are always kept
    clue_recalc: "ask",
    // Whether determination ① / ② also counts fainter (Not displayed) clues as conditions
    judge_include_hidden: false,
    // ---- v1.1.0 additions ----
    // Whether adding beside the reference cell includes the reference cell's
    // own row/column (Default: no)
    anchor_inclusive: false,
    // Whether a 「×」 mark stays on a cell where a wall is put (Default: yes)
    lock_marks_under_wall: true,
    // Whether saving writes straight back into the opened file
    save_in_place: false,
    // The prefix of the default file name: full / name / none
    filename_attribution: "full",
    // Whether the date and the time are part of the default file name
    filename_with_time: true,
    // 0 = pick a zoom automatically on the first load (mobile rule), otherwise
    // the percentage the user last chose
    zoom: 0,
    shortcut_enabled: true,
    shortcut_keys: {},
    light_animation: true,
    guide_enabled: true,
    guide_position: null,
    toolbar_folds: {},
    online_mode: false,
    online_api_base: "http://127.0.0.1:8765",
    online_session: "",
    online_user: null,
    // The address of this web version, used to make share links complete:
    // 「<address>/#tri/<columns>/<rows>/<body>」. Empty (The default) means
    // 「use the address of the page itself」, so a copied link still opens this
    // very deployment.
    web_base_url: "",
    colors: JSON.parse(JSON.stringify(THEMES)),
};

function C(key) {                 // Get the color of an element under the current theme
    return S.colors[S.theme][key];
}

function load_settings() {
    let d;
    try { d = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null"); }
    catch (e) { return; }
    if (!d) return;
    if (d.theme in THEMES) S.theme = d.theme;
    for (const k of ["hide_lit_marks", "hide_inactive_clues", "red_unsatisfied",
                     "clue_countdown", "judge_include_hidden", "anchor_inclusive",
                     "lock_marks_under_wall", "save_in_place", "filename_with_time",
                     "shortcut_enabled", "light_animation", "guide_enabled", "online_mode"])
        if (typeof d[k] === "boolean") S[k] = d[k];
    if (typeof d.ext_library_dir === "string") S.ext_library_dir = d.ext_library_dir;
    if (typeof d.ext_graph_dir === "string") S.ext_graph_dir = d.ext_graph_dir;
    if (typeof d.web_base_url === "string") S.web_base_url = d.web_base_url;
    if (["ask", "auto", "keep"].includes(d.clue_recalc)) S.clue_recalc = d.clue_recalc;
    if (["full", "name", "none"].includes(d.filename_attribution))
        S.filename_attribution = d.filename_attribution;
    if (typeof d.zoom === "number" && d.zoom >= 0 && d.zoom <= 400) S.zoom = d.zoom;
    if (d.shortcut_keys && typeof d.shortcut_keys === "object") S.shortcut_keys = { ...d.shortcut_keys };
    if (d.toolbar_folds && typeof d.toolbar_folds === "object") S.toolbar_folds = { ...d.toolbar_folds };
    if (d.guide_position && typeof d.guide_position === "object") S.guide_position = d.guide_position;
    if (typeof d.online_api_base === "string") S.online_api_base = d.online_api_base;
    if (typeof d.online_session === "string") S.online_session = d.online_session;
    if (d.online_user && typeof d.online_user === "object") S.online_user = d.online_user;
    for (const [theme, colors] of Object.entries(d.colors || {}))
        if (theme in THEMES)
            for (const [k, v] of Object.entries(colors))
                if (k in THEMES[theme] && typeof v === "string"
                    && v.startsWith("#") && v.length === 7)
                    S.colors[theme][k] = v;
}

function save_settings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
}

function hex2rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }

function color_distance(h1, h2) {
    /* Weighted Euclidean distance of two #RRGGBB colors
     * (Approximating human perception; green weighs the most). */
    const [r1, g1, b1] = hex2rgb(h1), [r2, g2, b2] = hex2rgb(h2);
    return Math.sqrt(2 * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + 3 * (b1 - b2) ** 2);
}

// Color conflict check pairs: combinations of elements that adjoin on the
// screen and need to be distinguished
const COLOR_CONFLICT_PAIRS = [
    ["unlit", "lit1"], ["unlit", "lit2"], ["lit1", "lit2"], ["lit2", "lit3"],
    ["unlit", "wall"], ["lit1", "wall"], ["lit2", "wall"], ["lit3", "wall"],
    ["unlit", "outside"], ["wall", "outside"],
    ["wall", "clue"], ["wall", "clueoff"],
    ["lit1", "bulb"], ["lit2", "bulb"], ["lit3", "bulb"], ["unlit", "bulb"],
    ["unlit", "mark"], ["lit1", "mark"],
];
const COLOR_TOO_CLOSE = 55;       // A distance below this value is regarded as 「too close」

function color_conflicts(key, color) {
    /* Check which elements of the current theme are too close to color
     * when key is set to color. Return [[conflicting key, distance], …] */
    const theme = S.colors[S.theme];
    const out = [];
    for (const [a, b] of COLOR_CONFLICT_PAIRS) {
        let other = null;
        if (key === a) other = b;
        else if (key === b) other = a;
        else continue;
        const d = color_distance(color, theme[other]);
        if (d < COLOR_TOO_CLOSE) out.push([other, d]);
    }
    return out;
}
