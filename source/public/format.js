// Display helpers. Units follow the SDK field catalog (fields.toml).
"use strict";
const NO_DATA = "—";
const fmt = {
  num(v, d = 0) { return v == null || !isFinite(v) ? NO_DATA : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }); },
  pct(r) { return r == null || !isFinite(r) ? NO_DATA : Math.round(r * 100) + "%"; },
  gaugePct(g) { return !g || !g.max ? NO_DATA : Math.round((g.current / g.max) * 100) + "%"; },
  speedKmh(ms) { return ms == null ? NO_DATA : fmt.num(ms * 3.6, 0); },
  alt(m) { if (m == null || !isFinite(m) || Math.abs(m) >= 1e6) return NO_DATA; return Math.abs(m) >= 10000 ? (m / 1000).toFixed(1) + "k" : fmt.num(m, 0); },
  distance(m) {
    if (m == null || !isFinite(m)) return NO_DATA;
    m = Math.max(0, m);
    if (m < 1000) return Math.round(m) + " m";
    if (m < 1e6) return (m / 1e3).toFixed(1) + " km";
    if (m < 1e9) return (m / 1e6).toFixed(2) + " Mm";
    return (m / 1e9).toFixed(2) + " Gm";
  },
  duration(s) {
    if (s == null || !isFinite(s)) return NO_DATA;
    s = Math.max(0, Math.ceil(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  },
  uec(v) { return v == null ? NO_DATA : fmt.num(v, 0); },
  word(enumName, prefix) { if (!enumName) return NO_DATA; const w = String(enumName).replace(prefix, "").replace(/_/g, " "); return w === "UNSPECIFIED" ? NO_DATA : w; },
  clock(ms) { const d = new Date(ms); return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); },
};
