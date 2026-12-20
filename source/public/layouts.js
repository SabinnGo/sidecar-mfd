// Sidecar MFD page, part 3: layouts, which layout each screen shows in each game mode,
// and drawing a layout on the grid.
"use strict";

const MODES = ["combat", "quantum", "station", "turret", "crew", "foot", "standby"];
const MODE_NAMES = { combat: "Combat", quantum: "Quantum", station: "Mining / salvage", turret: "Turret", crew: "Crew seat", foot: "On foot", standby: "Menu / not connected" };
const COLS = 24; // grid columns; layouts from before v2.2 used 12 and are doubled when read

const acts = (...a) => ({ actions: a.map((x) => ({ a: x })) });
const wdg = (type, x, y, w, hh, opts, title) => ({ id: uid(), type, x, y, w, h: hh, opts: opts || {}, title: title || "" });

// The first version of Sidecar kept button lists per screen. Carry them over if they exist.
function legacyActions(legacy, screen, group, fallback) {
  const l = legacy && legacy.screens && legacy.screens[screen] && legacy.screens[screen].groups && legacy.screens[screen].groups[group];
  return Array.isArray(l) ? { actions: clone(l) } : fallback;
}
function legacyPanel(legacy, screen, name) {
  const p = legacy && legacy.screens && legacy.screens[screen] && legacy.screens[screen].panels;
  return !p || p[name] !== false;
}

function defaultLayouts(legacy) {
  const A = (screen, group, fallback, extra) => ({ ...legacyActions(legacy, screen, group, fallback), ...(extra || {}) });
  const P = (screen, name, w) => (legacyPanel(legacy, screen, name) ? w : null);
  const L = (id, name, rows, widgets) => ({ id, name, rows, widgets: widgets.filter(Boolean) });
  const footMine = legacyActions(legacy, "foot", "mine", null);
  return {
    version: 2,
    profile: { combat: "combat", quantum: "quantum", station: "station", turret: "turret", crew: "crew", foot: "foot", standby: "standby" },
    layouts: [
      L("combat", "Combat", 12, [
        wdg("buttons", 0, 0, 9, 3, A("combat", "flight", acts("v_flightready", "v_atc_request", "v_toggle_landing_system", "v_vtol_toggle", "v_lights", "v_toggle_all_doors", "v_toggle_all_doorlocks", "@master"), { cols: 8 }), "Flight"),
        wdg("buttons", 0, 3, 5, 7, A("combat", "assists", acts("v_ifcs_vector_decoupling_toggle", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_ifcs_toggle_gforce_safety", "v_ifcs_toggle_esp", "v_ifcs_proximity_assist_toggle", "v_ifcs_stability_toggle", "v_ifcs_gravity_compensation_toggle", "v_ifcs_wind_compensation_toggle", "v_ifcs_command_toggle", "v_ifcs_core_toggle", "v_ifcs_reset_gmeter_max"), { cols: 4 }), "Flight assists"),
        wdg("buttons", 5, 3, 4, 7, A("combat", "weapons", acts("v_weapon_gimbals_state_toggle", "v_weapon_staggered_fire_toggle", "v_weapon_pip_toggle_lead_lag", "v_weapon_pip_combination_type_toggle", "v_weapon_pip_fade_toggle", "v_weapon_pip_prec_line_toggle", "v_weapon_ui_scale_toggle", "v_invoke_ping", "v_light_amplification_toggle"), { cols: 3 }), "Weapons"),
        wdg("buttons", 0, 10, 9, 2, A("combat", "power", acts("v_power_toggle", "v_power_toggle_thrusters", "v_power_toggle_weapons", "v_power_toggle_shields"), { cols: 4, small: true }), "Power"),
        P("combat", "defence", wdg("defence", 9, 0, 3, 5)),
        wdg("warnings", 9, 5, 3, 3),
        P("combat", "ship", wdg("ship", 9, 8, 3, 4)),
      ]),
      L("quantum", "Quantum", 12, [
        wdg("qt", 0, 0, 4, 12),
        wdg("buttons", 4, 0, 5, 12, A("quantum", "controls", acts("v_flightready", "v_atc_request", "@master", "v_toggle_landing_system", "v_lights", "v_toggle_all_doors", "v_toggle_all_doorlocks", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_invoke_ping", "v_light_amplification_toggle", "v_power_toggle"), { cols: 3 }), "Controls"),
        P("quantum", "defence", wdg("defence", 9, 0, 3, 5)),
        wdg("warnings", 9, 5, 3, 3),
        P("quantum", "ship", wdg("ship", 9, 8, 3, 4)),
      ]),
      L("station", "Mining / salvage", 12, [
        wdg("op", 0, 0, 4, 4),
        wdg("buttons", 0, 4, 4, 8, A("station", "mode", acts("v_operator_mode_cycle_forward", "v_invoke_ping"), { cols: 2 }), "Operator"),
        wdg("buttons", 4, 0, 5, 12, A("station", "controls", acts("v_flightready", "v_atc_request", "v_toggle_landing_system", "v_lights", "v_light_amplification_toggle", "v_ifcs_vector_decoupling_toggle", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_ifcs_proximity_assist_toggle", "v_power_toggle_thrusters", "v_power_toggle_weapons", "v_power_toggle_shields"), { cols: 3 }), "Controls"),
        P("station", "defence", wdg("defence", 9, 0, 3, 5)),
        wdg("warnings", 9, 5, 3, 3),
        P("station", "ship", wdg("ship", 9, 8, 3, 4)),
      ]),
      L("turret", "Turret", 12, [
        wdg("buttons", 0, 0, 8, 9, { ...acts("v_weapon_gimbals_state_toggle", "v_weapon_staggered_fire_toggle", "v_light_amplification_toggle", "v_invoke_ping", "@missiles", "@scan", "v_weapon_pip_toggle_lead_lag"), cols: 4 }, "Turret"),
        wdg("buttons", 0, 9, 8, 3, { ...acts("v_enter_remote_turret_1", "v_enter_remote_turret_2", "v_enter_remote_turret_3"), cols: 3, shape: "h", style: "line" }, "Remote turrets"),
        P("turret", "guns", wdg("guns", 8, 0, 4, 3)),
        P("turret", "defence", wdg("defence", 8, 3, 4, 4)),
        wdg("warnings", 8, 7, 4, 2, { shape: "h" }),
        P("turret", "you", wdg("you", 8, 9, 4, 3)),
      ]),
      L("crew", "Crew seat", 12, [
        wdg("buttons", 0, 0, 6, 5, acts("v_enter_remote_turret_1", "v_enter_remote_turret_2", "v_enter_remote_turret_3"), "Remote turrets"),
        wdg("buttons", 0, 5, 6, 7, { ...acts("v_power_toggle_shields", "v_power_toggle_weapons", "v_power_toggle_thrusters", "v_power_toggle", "v_invoke_ping", "v_light_amplification_toggle"), cols: 3 }, "Power & systems"),
        wdg("guns", 6, 0, 3, 4), wdg("defence", 6, 4, 3, 8),
        wdg("warnings", 9, 0, 3, 6), wdg("ship", 9, 6, 3, 6),
      ]),
      L("foot", "On foot", 12, [
        // The emote wheel (tap its centre for the next group), the suit buttons, vitals, warnings, and the fleet
        // (shown when the Fleet addon is on).
        wdg("wheel", 0, 0, 4, 12, { group: "all" }, ""),
        wdg("buttons", 4, 0, 4, 3, { ...acts("toggleEquipHelmet", "visor_wipe"), cols: 2, style: "line" }, "Suit"),
        P("foot", "vitals", wdg("vitals", 4, 3, 4, 6)), wdg("warnings", 4, 9, 4, 3),
        wdg("fleet", 8, 0, 4, 12, { style: "line", fallback: "contract" }),
      ]),
      L("standby", "Menu / standby", 12, [
        wdg("status", 0, 0, 6, 7),
        wdg("shard", 0, 7, 6, 5),
        wdg("client", 6, 0, 3, 6), wdg("server", 9, 0, 3, 6),
        wdg("network", 6, 6, 3, 6), wdg("vram", 9, 6, 3, 6),
      ]),
      L("perf", "Performance", 12, [
        wdg("client", 0, 0, 3, 5), wdg("vram", 3, 0, 3, 5), wdg("network", 6, 0, 3, 5), wdg("server", 9, 0, 3, 5),
        wdg("history", 0, 5, 6, 7), wdg("components", 6, 5, 6, 7),
      ]),
      L("ship", "Ship systems", 12, [
        wdg("components", 0, 0, 8, 12), wdg("value", 8, 0, 2, 3, { field: "sfps" }), wdg("value", 10, 0, 2, 3, { field: "fps" }),
        wdg("defence", 8, 3, 4, 5), wdg("server", 8, 8, 4, 4),
      ]),
    ],
  };
}

function layoutsValid(L) {
  return L && L.version === 2 && Array.isArray(L.layouts) && L.layouts.length && L.layouts.every((l) => l && typeof l.name === "string" && Array.isArray(l.widgets));
}
// The saved layouts, or the defaults (with any first-version buttons carried over).
let defaultsCache = null;
function savedLayouts() {
  if (layoutsValid(S.layout)) return S.layout;
  if (!defaultsCache || defaultsCache.src !== S.layout) defaultsCache = { src: S.layout, L: defaultLayouts(S.layout) };
  return defaultsCache.L;
}
const findLayout = (L, id) => L.layouts.find((l) => l.id === id) || null;
// Which layout a screen shows in a game mode. A screen's own choice wins over the default.
function layoutFor(L, device, mode) {
  const p = (device && device.profile) || null;
  const id = (p && p[mode]) || L.profile[mode] || mode;
  return findLayout(L, id) || findLayout(L, mode) || L.layouts[0];
}

// ---------------------------------------------------------------- pages per screen (v2.2)
// The saved file: { version: 3, template: { pages }, screens: { <screen id>: { pages } } }.
// A page: { id, name, show: <game mode> | "manual", rows, widgets }. Each screen has one page per game
// mode, plus any pages of its own that show only when picked. New screens start from the template.
const isV3 = (L) => !!(L && L.version === 3 && L.template && Array.isArray(L.template.pages) && L.screens && typeof L.screens === "object");
// A v2 layout as a v3 page: twice the columns and rows. Ids stay stable so pages don't rebuild.
function pageFrom(layout, mode) {
  return { id: "p-" + mode, name: MODE_NAMES[mode], show: mode, rows: (layout.rows || 12) * 2,
    widgets: clone(layout.widgets).map((w) => ({ ...w, x: w.x * 2, y: w.y * 2, w: w.w * 2, h: w.h * 2 })) };
}
function pagesFromV2(L2, device) { return MODES.map((m) => pageFrom(layoutFor(L2, device, m), m)); }
// The whole saved file as v3, made from older files if needed. `devices` gives screens their own pages.
function docV3(devices) {
  if (isV3(S.layout)) return S.layout;
  const L2 = savedLayouts();
  const doc = { version: 3, template: { pages: pagesFromV2(L2, null) }, screens: {} };
  for (const d of devices || []) if (d.profile) doc.screens[d.id] = { pages: pagesFromV2(L2, d) };
  return doc;
}
// A screen's pages (a device from the screens list, or S.me; null = the template).
function pagesOf(doc, device) {
  if (!isV3(doc)) { const L2 = savedLayouts(); return pagesFromV2(L2, device); }
  const s = device && doc.screens[device.id];
  return s && Array.isArray(s.pages) && s.pages.length ? s.pages : doc.template.pages;
}
function myPages() { return isV3(S.layout) ? pagesOf(S.layout, S.me) : pagesFromV2(savedLayouts(), S.me); }
// Which page shows: a page picked by hand, else the page for the game mode.
function pageFor(pages, mode, lock) {
  if (lock && lock.startsWith("page:")) { const p = pages.find((x) => x.id === lock.slice(5)); if (p) return p; }
  return pages.find((p) => p.show === mode) || builtinPage(mode) || pages.find((p) => p.show === "standby") || pages[0] || { id: "none", name: "Empty", show: mode, rows: 24, widgets: [] };
}
// The built-in page for a game mode, for screens saved before that mode existed (the Crew seat page in 2.7.6).
const BUILTIN = {};
// 2.7.7 rebuilt the Turret and On foot pages as asked: saved screens get the new ones once.
function migrate277(L) {
  if (!isV3(L) || L.m277) return null;
  const d = clone(L), def = defaultLayouts(null);
  const fix = (ps) => { for (const p of ps || []) if (p.show === "turret" || p.show === "foot") { const np = pageFrom(findLayout(def, p.show), p.show); p.widgets = np.widgets.map((w) => ({ ...w, id: uid() })); p.rows = np.rows; } };
  fix(d.template.pages);
  for (const sc of Object.values(d.screens)) fix(sc && sc.pages);
  d.m277 = true;
  return d;
}
function builtinPage(mode) {
  if (!BUILTIN[mode]) { const l = findLayout(defaultLayouts(null), mode); BUILTIN[mode] = l ? pageFrom(l, mode) : null; }
  return BUILTIN[mode];
}
// Every game mode has a page; add empty ones for any that are missing.
function completePages(pages) {
  for (const m of MODES) if (!pages.some((p) => p.show === m)) { const b = builtinPage(m); pages.push(b ? { ...clone(b), id: uid() } : { id: uid(), name: MODE_NAMES[m], show: m, rows: 24, widgets: [] }); }
  return pages;
}

// ---------------------------------------------------------------- drawing a layout
function cfgOf(wd) {
  const def = W[wd.type];
  const c = {};
  for (const o of def.opts) c[o.k] = wd.opts && wd.opts[o.k] !== undefined ? wd.opts[o.k] : clone(o.def);
  return c;
}
function widgetTitle(wd) {
  const def = W[wd.type];
  return wd.title || (def.title ? def.title(cfgOf(wd)) : def.name);
}
// Narrow screens (phones held upright) show the widgets one under the other.
const isNarrow = (w) => w > 0 && w < 600;

// How big a widget's contents are drawn: 1 at its usual size, more when its card is bigger in both
// directions, less when smaller. A card made only wider or only taller gets more room, not bigger text.
// Size of a card spanning n columns / rows on a 1600 × 900 screen (24 × 24 grid, 12 px gaps).
const refW = (n) => 66 * n - 12, refH = (n) => 35 * n - 12;
// Per-widget text size, set in Customise: 0.5 to 2.5 times, on top of the automatic scaling.
function textSize(wd) { const t = wd && wd.opts && +wd.opts.text; return t > 0 ? Math.max(0.5, Math.min(2.5, t)) : 1; }
// Every widget comes in two versions (Full, Simple) and three shapes (v = vertical strip, h = horizontal
// strip, sq = square). wd.opts.shape and wd.opts.simple; older widgets are Full and Square.
const SHAPES = [["v", "Vertical"], ["h", "Horizontal"], ["sq", "Square"]];
const shapeOf = (wd) => (wd && wd.opts && ["v", "h", "sq"].includes(wd.opts.shape) ? wd.opts.shape : "sq");
const isSimple = (wd) => !!(wd && wd.opts && wd.opts.simple && W[wd.type] && hasSimple(W[wd.type]));
const hasSimple = (def) => !!(def.simple || def.simpleCfg);
// Size, in grid cells, a new widget of this shape starts at.
function shapeSize(def, shape, simple) {
  if (def.round) return [Math.max(5, def.w * 2), Math.max(8, def.h * 2)];
  if (simple) return shape === "v" ? [3, 8] : shape === "h" ? [8, 3] : [4, 5];
  const w = def.w * 2, hh = def.h * 2;
  return shape === "v" ? [Math.max(3, Math.ceil(w / 2)), Math.min(24, Math.ceil(hh * 1.6))] : shape === "h" ? [Math.min(24, w * 2), Math.max(3, Math.ceil(hh / 2))] : [w, hh];
}
// Contents fill their card: the largest size (zoom) at which everything still fits the card, up to 1.4×,
// times the card's own text size. Simple versions and wheels size themselves to the box instead.
// Last size per widget, kept across redraws (page switches, banners, the browser bar showing or hiding)
// so a redrawn card starts at the size it had instead of jumping to 1 and back.
const ZOOMS = new Map();
// What a card shows, as a short signature: which of its parts are on screen.
function shownSig(pb) { let n = 0, v = 0; for (const e of pb.querySelectorAll("*")) { n++; if (e.offsetParent !== null) v++; } return n + ":" + v; }
function zoomCard(card) {
  const wd = card._wd, def = wd && W[wd.type], zin = card._zin;
  if (!def || !zin) return;
  if (card._preFit) card._preFit();
  const t = textSize(wd);
  let k = 1;
  const own = def.round || (isSimple(wd) && !!def.simple);
  if (!own) {
    const ch = card.clientHeight, cw = card.clientWidth;
    if (!cw || !ch) return;
    // Heights are compared as drawn on screen (getBoundingClientRect), so the result is the same whatever
    // way the browser reports sizes inside zoomed content, and in Customise's scaled-down preview.
    const cs = getComputedStyle(card), cr = card.getBoundingClientRect();
    const availH = (ch - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) * (cr.height / card.offsetHeight);
    const before = zin.style.zoom;
    zin.classList.add("measure");
    // Fits: not taller than the card, and no text spills out of its box (sideways) anywhere inside.
    const boxes = [...card.querySelectorAll(".pb, .pb *")].filter((e) => !(e instanceof SVGElement) && e.tagName !== "CANVAS" && !e.classList.contains("ico-wrap") && getComputedStyle(e).display !== "inline");
    const fits = (z) => {
      zin.style.zoom = String(z);
      if (zin.getBoundingClientRect().height > availH * 0.92 || zin.scrollWidth > zin.clientWidth + 1) return false;
      for (const e of boxes) if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) return false;
      return true;
    };
    // Keep the size it has while it still fits and the best size is only a little bigger: numbers that
    // change as you play must not make the text jump up and down.
    const cur = card._k || ZOOMS.get(wd.id);
    // Up to 1.4× normal size, filling at most 92% of the card, so text is not oversized and a small change in
    // the contents does not tip it over.
    let lo = 0.5, hi = 1.4;
    if (cur && fits(cur)) lo = cur;
    if (fits(hi)) lo = hi;
    else for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
    zin.classList.remove("measure");
    k = cur && lo >= cur && lo - cur < 0.15 ? cur : lo;
    zin.style.zoom = before;
  }
  card._k = k; ZOOMS.set(wd.id, k);
  const pb0 = zin.querySelector(".pb"); if (pb0) card._sig = shownSig(pb0);
  const z = Math.round(k * t * 20) / 20;
  if (own && isSimple(wd)) { if (zin.style.zoom) zin.style.zoom = ""; return; }
  if (card._z !== z) { card._z = z; zin.style.zoom = z === 1 ? "" : String(z); }
}

// The Simple version: the widget's main number or word, as big as the box allows.
function makeSimple(body, def, c, card, sub) {
  const k = h("div", { class: "sk" }), v = h("div", { class: "sv" }), num = h("span"), unit = h("small"), s2 = h("div", { class: "ss" });
  v.append(num, unit);
  body.classList.add("simp");
  add(body, k, v, s2);
  return (f) => {
    let r = null;
    try { r = def.simple(f, c, card) || null; } catch (e) { console.error(e); }
    setText(k, (r && r.k) || "");
    setText(num, r && r.v != null && r.v !== "" ? String(r.v) : "—"); setCls(num, r && r.cls ? "c" + r.cls : "");
    setText(unit, r && r.v != null && r.v !== "" && r.v !== "—" ? r.u || "" : ""); setText(s2, (r && r.s) || "");
    v.classList.toggle("word", !!(r && r.word));
    card.classList.toggle("alert", !!(r && r.alert));
  };
}

// Builds a layout into `host`. Returns tiles: [{ wd, card, upd }].
// opts: { width, height } of the area, editing, selected, onPointer(e, wd, card, resize)
function drawLayout(host, layout, opts = {}) {
  const tiles = [];
  const rows = Math.max(1, layout.rows || 24);
  // Smaller gaps on a short screen, so every row still fits (rows are at least 12 px tall).
  let gap = opts.gap != null ? opts.gap : 10;
  if (!opts.editing && opts.height > 0 && rows > 1) gap = Math.max(3, Math.min(gap, Math.floor((opts.height - 14 * rows) / (rows - 1))));
  const used = Math.max(rows, ...layout.widgets.map((w) => w.y + w.h));
  const narrow = !opts.editing && isNarrow(opts.width);
  const grid = h("div", { class: "lgrid" + (narrow ? " stack" : "") });
  const rowH = Math.max(opts.editing ? 4 : 12, (opts.height - gap * (rows - 1)) / rows);
  grid.style.setProperty("--gap", gap + "px");
  grid.style.setProperty("--row", rowH + "px");
  grid.style.gridTemplateColumns = `repeat(${COLS}, minmax(0, 1fr))`;
  grid.style.gridAutoRows = rowH + "px";
  grid.dataset.rows = used;
  if (opts.editing) grid.style.height = used * rowH + (used - 1) * gap + "px";
  // A widget from an addon that isn't on shows its stand-in instead (the Fleet card on foot shows the contract).
  const ordered = [...layout.widgets].map((w) => (W[w.type] || opts.editing || !w.opts || !W[w.opts.fallback] ? w : { ...w, type: w.opts.fallback, opts: {} })).filter((w) => W[w.type]).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const wd of ordered) {
    const def = W[wd.type];
    const c = cfgOf(wd);
    const sub = h("span", { class: "sub" });
    const shape = shapeOf(wd), simple = isSimple(wd);
    const body = h("div", { class: "pb" + (def.pf ? " pf" : "") });
    const zin = h("div", { class: "zin" }, h("div", { class: "h" }, h("span", { class: "ttl", text: widgetTitle(wd) }), sub), body);
    const card = h("section", { class: "panel wd wd-" + wd.type + " shape-" + shape + (simple ? " simple" : "") + (def.round ? " round" : "") + (opts.selected === wd.id ? " sel" : "") }, zin);
    card._zin = zin;
    // Start at the size this widget had last time; it is checked again once the card is on screen.
    const z0 = !simple && !def.round && ZOOMS.get(wd.id);
    if (z0 && !narrow) { card._k = z0; const z = Math.round(z0 * textSize(wd) * 20) / 20; card._z = z; if (z !== 1) zin.style.zoom = String(z); }
    if (narrow) card.style.minHeight = Math.max(90, wd.h * 44) + "px";
    else { card.style.gridColumn = `${wd.x + 1} / span ${wd.w}`; card.style.gridRow = `${wd.y + 1} / span ${wd.h}`; }
    card._wd = wd;
    let upd = () => {};
    if (simple && def.simpleCfg) Object.assign(c, def.simpleCfg);
    try { upd = (simple && def.simple ? makeSimple(body, def, c, card, sub) : def.make(body, c, card, sub)) || upd; } catch (e) { console.error(e); add(body, h("div", { class: "empty", text: "Widget error: " + e.message })); }
    if (opts.editing) {
      // Drag the right edge (wider), the bottom edge (taller) or the corner (both).
      if (opts.selected === wd.id && opts.onText) {
        // Text size buttons on the selected card: A− smaller, A+ bigger.
        const pct = h("span", { class: "tz-v", text: Math.round(textSize(wd) * 100) + "%" });
        const tb = (label, d, tip) => { const b = h("button", { type: "button", class: "tz-b", title: tip, text: label }); b.addEventListener("pointerdown", (e) => e.stopPropagation()); b.addEventListener("click", (e) => { e.stopPropagation(); opts.onText(wd, d); }); return b; };
        card.append(h("div", { class: "tz" }, tb("A−", -0.1, "Smaller text"), pct, tb("A+", 0.1, "Bigger text")));
      }
      card.append(h("div", { class: "hdl hr", "data-h": "r" }), h("div", { class: "hdl hb", "data-h": "b" }), h("div", { class: "handle", "data-h": "c" }));
      card.addEventListener("pointerdown", (e) => opts.onPointer && opts.onPointer(e, wd, card, e.target.dataset ? e.target.dataset.h || "" : ""));
    }
    tiles.push({ wd, card, upd });
    grid.append(card);
  }
  if (host.firstChild && host.firstChild._ro) { host.firstChild._ro.disconnect(); clearInterval(host.firstChild._fit); }
  host.replaceChildren(grid);
  // Contents grow and shrink with their card: text, numbers, bars and buttons, not just the box.
  if (narrow) { for (const t of tiles) { const z = textSize(t.wd); if (z !== 1) t.card._zin.style.zoom = String(z); } }
  if (!narrow) {
    grid._ro = new ResizeObserver((entries) => { for (const e of entries) zoomCard(e.target); });
    for (const t of tiles) grid._ro.observe(t.card);
    // Contents change as the game sends data. A card is fitted again only when what it shows changes
    // (parts appear or disappear), or it no longer fits; never just because a number changed.
    grid._fit = setInterval(() => {
      if (!grid.isConnected) return clearInterval(grid._fit);
      if (document.visibilityState !== "visible") return;
      for (const t of tiles) {
        const c = t.card, pb = c._zin && c._zin.querySelector(".pb");
        if (!pb || c.classList.contains("simple") || c.classList.contains("round")) continue;
        const sig = shownSig(pb);
        const over = pb.scrollHeight > pb.clientHeight + 2 || pb.scrollWidth > pb.clientWidth + 2;
        if (over || sig !== c._sig) zoomCard(c);
      }
    }, 1500);
  }
  // Fits every card now. Call it once the layout is on the page and has its data, before it is drawn,
  // so a new page never shows its cards at the wrong size first.
  const fit = () => { if (!narrow) for (const t of tiles) zoomCard(t.card); };
  return { grid, tiles, rowH, gap, fit };
}
