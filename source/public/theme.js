// Colours: the whole page (backgrounds, panels, lines, text tints, accent and icons) follows one colour.
// "Match my ship" takes it from the manufacturer of the ship you're in; "One colour" keeps one.
"use strict";

// Best-guess brand colours. Each can be changed in Settings > Colours.
const MAKERS = [
  { id: "drake", name: "Drake Interplanetary", re: /^drak_|drake/i, c: "#ff9f1c" },
  { id: "aegis", name: "Aegis Dynamics", re: /^aegs_|aegis/i, c: "#e0453a" },
  { id: "anvil", name: "Anvil Aerospace", re: /^anvl_|anvil/i, c: "#6fa8dc" },
  { id: "misc", name: "MISC", re: /^misc_|musashi|\bmisc\b/i, c: "#3fbf9b" },
  { id: "rsi", name: "Roberts Space Industries", re: /^rsi_|roberts space/i, c: "#4f8dff" },
  { id: "origin", name: "Origin Jumpworks", re: /^orig_|origin/i, c: "#e9d8a6" },
  { id: "crusader", name: "Crusader Industries", re: /^crus_|crusader/i, c: "#5aa9ff" },
  { id: "cnou", name: "Consolidated Outland", re: /^cnou_|consolidated outland/i, c: "#ff7a3d" },
  { id: "argo", name: "Argo Astronautics", re: /^argo_|argo/i, c: "#f2c230" },
  { id: "aopoa", name: "Aopoa", re: /^xnaa_|aopoa/i, c: "#9be15d" },
  { id: "banu", name: "Banu", re: /^banu_|banu/i, c: "#d9a441" },
  { id: "esperia", name: "Esperia", re: /^espr_|esperia/i, c: "#c86bff" },
  { id: "gatac", name: "Gatac Manufacture", re: /^gama_|gatac/i, c: "#7ee0c3" },
  { id: "greycat", name: "Greycat Industrial", re: /^grin_|greycat/i, c: "#ffd23f" },
  { id: "kruger", name: "Kruger Intergalactic", re: /^krig_|kruger/i, c: "#d8dde3" },
  { id: "mirai", name: "Mirai", re: /^mrai_|mirai/i, c: "#ff4fa3" },
  { id: "tumbril", name: "Tumbril Land Systems", re: /^tmbl_|tumbril/i, c: "#b5a26a" },
  { id: "other", name: "Other ships, or before your first ship", re: null, c: "#39d0ff" },
];
let lastMaker = null;
const DEFAULT_THEME = { mode: "ship", color: "#39d0ff", makers: {} };

function themeOf() { return S.theme || DEFAULT_THEME; }
function makerColor(id) { const t = themeOf(), m = MAKERS.find((x) => x.id === id); return (t.makers && t.makers[id]) || (m ? m.c : "#39d0ff"); }
function makerOf(v) {
  if (v && v.state) v = v.state;
  if (!v) return null;
  const keys = [v.class_name || "", v.manufacturer || "", v.name || ""];
  for (const m of MAKERS) if (m.re && keys.some((k) => m.re.test(k))) return m;
  return null;
}
// The colour to use now, and why.
function themeNow() {
  const t = themeOf();
  if (t.mode === "fixed") return { color: t.color, maker: null };
  // On foot or in a menu, keep the colours of the last ship you were in.
  let m = makerOf(S.frame && S.frame.vehicle), last = false;
  if (m) lastMaker = m; else if (lastMaker) { m = lastMaker; last = true; }
  return { color: makerColor(m ? m.id : "other"), maker: m, last };
}

function hexHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s, l };
}

let themeApplied = "", THEME_GRID = "";
function applyTheme() {
  const { color } = themeNow();
  if (color === themeApplied) return;
  themeApplied = color;
  const { h, s, l } = hexHsl(color);
  const root = document.documentElement.style;
  // style.css builds every background, panel, line and tint from --h and --s.
  root.setProperty("--h", h.toFixed(1));
  root.setProperty("--s", Math.min(1, s).toFixed(3));
  root.setProperty("--cyan", color);
  // Very light accents (Origin, Kruger) would vanish as text on a light button: use dark text on them.
  root.setProperty("--on-accent", l > 0.72 ? "#10161b" : `hsl(${h.toFixed(1)} ${Math.round(s * 40)}% 4%)`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = `hsl(${h.toFixed(1)} ${Math.round(s * 44)}% 3.5%)`;
  // Graphs and bars drawn in script.
  THEME_GRID = `hsl(${h.toFixed(1)}, ${Math.round(s * 45)}%, 16%)`;
  COLORS.blue = color;
  for (const f of Object.values(FIELDS)) {
    if (f._c0 === undefined) f._c0 = f.color;
    if (f._c0 === "#39d0ff") f.color = color;
    else if (f._c0 === "#7fd8ff") f.color = `hsl(${h.toFixed(1)} ${Math.round(s * 100)}% 75%)`;
  }
}
