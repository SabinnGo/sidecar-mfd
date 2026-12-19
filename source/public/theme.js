// Colours: the whole page (backgrounds, panels, lines, text, accents and icons) follows a palette.
// "Match my ship" uses the palette of the ship's manufacturer; "One colour" builds one from a colour you pick.
"use strict";

// Six colours per maker, read from in-game cockpit screenshots where clear ones exist (approximate, not official).
// a = accent, a2 = second accent, bg = background, panel, line, text. Each can be changed in Settings > Colours.
const MAKERS = [
  { id: "drake", name: "Drake Interplanetary", re: /^drak_|drake/i, p: { a: "#c8e26a", a2: "#ffb020", bg: "#0b0c06", panel: "#171a0f", line: "#333a20", text: "#eef2d8" } },
  { id: "aegis", name: "Aegis Dynamics", re: /^aegs_|aegis/i, p: { a: "#2cc6d0", a2: "#e89a6a", bg: "#060b0e", panel: "#0f181d", line: "#22343c", text: "#dcecef" } },
  { id: "anvil", name: "Anvil Aerospace", re: /^anvl_|anvil/i, p: { a: "#66d36e", a2: "#5ec4b4", bg: "#060c07", panel: "#0f1a11", line: "#213a26", text: "#dcefdd" } },
  { id: "rsi", name: "Roberts Space Industries", re: /^rsi_|roberts space/i, p: { a: "#5baef0", a2: "#4fd6b0", bg: "#050a14", panel: "#0d1626", line: "#1e3050", text: "#dfe9f7" } },
  { id: "origin", name: "Origin Jumpworks", re: /^orig_|origin/i, p: { a: "#6fd6c8", a2: "#e8d3a2", bg: "#080d0d", panel: "#121c1b", line: "#26393a", text: "#e6f3f1" } },
  { id: "misc", name: "MISC", re: /^misc_|musashi|\bmisc\b/i, p: { a: "#f0b44c", a2: "#62afdd", bg: "#0e0b06", panel: "#1c160d", line: "#3b2e1a", text: "#f5ead3" } },
  { id: "crusader", name: "Crusader Industries", re: /^crus_|crusader/i, p: { a: "#7fb3e0", a2: "#b8e0ff", bg: "#070c12", panel: "#101a24", line: "#233548", text: "#e2ecf6" } },
  { id: "cnou", name: "Consolidated Outland", re: /^cnou_|consolidated outland/i, p: { a: "#ff7a3d", a2: "#e8c070", bg: "#0f0a07", panel: "#1c140e", line: "#3b2a1d", text: "#f7e7da" } },
  { id: "argo", name: "Argo Astronautics", re: /^argo_|\bargo\b/i, p: { a: "#f2b705", a2: "#6c8fb3", bg: "#0c0c08", panel: "#191912", line: "#36362a", text: "#f2f0dc" } },
  { id: "greycat", name: "Greycat Industrial", re: /^grin_|greycat/i, p: { a: "#ffdf3a", a2: "#ff6b2c", bg: "#0d0c06", panel: "#1a1810", line: "#38331f", text: "#f5f0d8" } },
  { id: "aopoa", name: "Aopoa", re: /^xnaa_|aopoa/i, p: { a: "#ff7b5c", a2: "#8be04e", bg: "#0e0807", panel: "#1b120f", line: "#3a2520", text: "#f6e2dc" } },
  { id: "gatac", name: "Gatac Manufacture", re: /^gama_|gatac/i, p: { a: "#b67fe4", a2: "#7a86d8", bg: "#0b0812", panel: "#161124", line: "#2f2650", text: "#ece4fb" } },
  { id: "banu", name: "Banu Souli", re: /^banu_|banu/i, p: { a: "#4ceab7", a2: "#e8b887", bg: "#060e0b", panel: "#0e1c17", line: "#1f3a30", text: "#dff4ec" } },
  { id: "esperia", name: "Esperia", re: /^espr_|esperia/i, p: { a: "#ff6a4a", a2: "#e0a060", bg: "#0e0807", panel: "#1b110e", line: "#3a231d", text: "#f7e3dc" } },
  { id: "kruger", name: "Kruger Intergalactic", re: /^krig_|kruger/i, p: { a: "#e8eef4", a2: "#ff4a4a", bg: "#0a0b0d", panel: "#15171a", line: "#2d3137", text: "#eef1f4" } },
  { id: "mirai", name: "Mirai", re: /^mrai_|mirai/i, p: { a: "#3d7ff0", a2: "#3ae0ff", bg: "#060a14", panel: "#0e1526", line: "#1f2f52", text: "#e0e9fb" } },
  { id: "tumbril", name: "Tumbril Land Systems", re: /^tmbl_|tumbril/i, p: { a: "#c9a85a", a2: "#8fa35a", bg: "#0c0b07", panel: "#18160f", line: "#353022", text: "#efe8d6" } },
  { id: "greys", name: "Grey's Market", re: /^glsn_|grey's market|greys market/i, p: { a: "#c87a4a", a2: "#9aa0a6", bg: "#0c0a09", panel: "#181513", line: "#352e29", text: "#eee4dc" } },
  { id: "vanduul", name: "Vanduul", re: /^vncl_|vanduul/i, p: { a: "#ff2d2d", a2: "#8a8f96", bg: "#0b0606", panel: "#170d0d", line: "#3a1a1a", text: "#f3dede" } },
  { id: "other", name: "Other ships, or before your first ship", re: null, p: { a: "#39d0ff", a2: "#7fd8ff", bg: "#05090d", panel: "#0b141c", line: "#1d3242", text: "#d8e6ef" } },
];
const PAL_KEYS = ["a", "a2", "bg", "panel", "line", "text"];
const PAL_NAMES = { a: "Accent", a2: "Second", bg: "Background", panel: "Panels", line: "Lines", text: "Text" };
let lastMaker = null;
const DEFAULT_THEME = { mode: "ship", color: "#39d0ff", makers: {} };

function themeOf() { return S.theme || DEFAULT_THEME; }
// A maker's palette with your changes on top (an old saved single colour counts as the accent).
function makerPalette(id) {
  const m = MAKERS.find((x) => x.id === id) || MAKERS[MAKERS.length - 1];
  const o = (themeOf().makers || {})[id];
  return { ...m.p, ...(typeof o === "string" ? { a: o } : o || {}) };
}
function makerColor(id) { return makerPalette(id).a; }
function makerOf(v) {
  if (v && v.state) v = v.state;
  if (!v) return null;
  const keys = [v.class_name || "", v.manufacturer || "", v.name || ""];
  for (const m of MAKERS) if (m.re && keys.some((k) => m.re.test(k))) return m;
  return null;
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
function hslHex(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
  return "#" + f(0) + f(8) + f(4);
}
function mix(x, y, t) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const a = p(x), b = p(y);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
// "One colour": a whole palette from one accent.
function paletteFrom(color) {
  const { h, s } = hexHsl(color);
  return { a: color, a2: hslHex(h, Math.min(1, s), 0.75), bg: hslHex(h, s * 0.44, 0.035), panel: hslHex(h, s * 0.44, 0.076), line: hslHex(h, s * 0.39, 0.186), text: hslHex(h, s * 0.42, 0.89) };
}

// The palette to use now, and why.
function themeNow() {
  const t = themeOf();
  if (t.mode === "fixed") return { pal: paletteFrom(t.color), color: t.color, maker: null };
  // On foot or in a menu, keep the colours of the last ship you were in.
  let m = makerOf(S.frame && S.frame.vehicle), last = false;
  if (m) lastMaker = m; else if (lastMaker) { m = lastMaker; last = true; }
  const pal = makerPalette(m ? m.id : "other");
  return { pal, color: pal.a, maker: m, last };
}

let themeApplied = "", THEME_GRID = "";
function applyTheme() {
  const { pal } = themeNow();
  const key = JSON.stringify(pal);
  if (key === themeApplied) return;
  themeApplied = key;
  const { h, s, l } = hexHsl(pal.a);
  const root = document.documentElement.style;
  // Shades that style.css builds from a hue follow the accent's hue.
  root.setProperty("--h", h.toFixed(1));
  root.setProperty("--s", Math.min(1, s).toFixed(3));
  const set = { "--cyan": pal.a, "--cyan2": pal.a2, "--bg": pal.bg, "--panel": pal.panel, "--p2": mix(pal.panel, pal.line, 0.3), "--line": pal.line, "--text": pal.text, "--dim": mix(pal.text, pal.bg, 0.45) };
  for (const [k, v] of Object.entries(set)) root.setProperty(k, v);
  // Light accents (Origin teal, Kruger silver) get dark text on top.
  root.setProperty("--on-accent", l > 0.62 ? "#10161b" : pal.bg);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = pal.bg;
  // Graphs and bars drawn in script.
  THEME_GRID = mix(pal.panel, pal.line, 0.6);
  COLORS.blue = pal.a;
  for (const f of Object.values(FIELDS)) {
    if (f._c0 === undefined) f._c0 = f.color;
    if (f._c0 === "#39d0ff") f.color = pal.a;
    else if (f._c0 === "#7fd8ff") f.color = pal.a2;
  }
}
