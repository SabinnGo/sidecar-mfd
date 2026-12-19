// Sidecar MFD page, part 3: layouts, which layout each screen shows in each game mode,
// and drawing a layout on the grid.
"use strict";

const MODES = ["combat", "quantum", "station", "turret", "foot", "standby"];
const MODE_NAMES = { combat: "Combat", quantum: "Quantum", station: "Mining / salvage", turret: "Turret", foot: "On foot", standby: "Menu / not connected" };
const COLS = 12;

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
  return {
    version: 2,
    profile: { combat: "combat", quantum: "quantum", station: "station", turret: "turret", foot: "foot", standby: "standby" },
    layouts: [
      L("combat", "Combat", 12, [
        wdg("buttons", 0, 0, 9, 3, A("combat", "flight", acts("v_flightready", "v_atc_request", "v_toggle_landing_system", "v_vtol_toggle", "v_lights", "v_toggle_all_doors", "v_toggle_all_doorlocks", "@master"), { cols: 8 }), "Flight"),
        wdg("buttons", 0, 3, 5, 7, A("combat", "assists", acts("v_ifcs_vector_decoupling_toggle", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_ifcs_toggle_gforce_safety", "v_ifcs_toggle_esp", "v_ifcs_proximity_assist_toggle", "v_ifcs_stability_toggle", "v_ifcs_gravity_compensation_toggle", "v_ifcs_wind_compensation_toggle", "v_ifcs_command_toggle", "v_ifcs_core_toggle", "v_ifcs_reset_gmeter_max"), { cols: 4 }), "Flight assists"),
        wdg("buttons", 5, 3, 4, 7, A("combat", "weapons", acts("v_weapon_gimbals_state_toggle", "v_weapon_staggered_fire_toggle", "v_weapon_pip_toggle_lead_lag", "v_weapon_pip_combination_type_toggle", "v_weapon_pip_fade_toggle", "v_weapon_pip_prec_line_toggle", "v_weapon_ui_scale_toggle", "v_invoke_ping", "v_light_amplification_toggle"), { cols: 3 }), "Weapons"),
        wdg("buttons", 0, 10, 9, 2, A("combat", "power", acts("v_power_toggle", "v_power_toggle_thrusters", "v_power_toggle_weapons", "v_power_toggle_shields"), { cols: 4, small: true }), "Power"),
        P("combat", "defence", wdg("defence", 9, 0, 3, 7)),
        P("combat", "ship", wdg("ship", 9, 7, 3, 5)),
      ]),
      L("quantum", "Quantum", 12, [
        wdg("qt", 0, 0, 4, 12),
        wdg("buttons", 4, 0, 5, 12, A("quantum", "controls", acts("v_flightready", "v_atc_request", "@master", "v_toggle_landing_system", "v_lights", "v_toggle_all_doors", "v_toggle_all_doorlocks", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_invoke_ping", "v_light_amplification_toggle", "v_power_toggle"), { cols: 3 }), "Controls"),
        P("quantum", "defence", wdg("defence", 9, 0, 3, 7)),
        P("quantum", "ship", wdg("ship", 9, 7, 3, 5)),
      ]),
      L("station", "Mining / salvage", 12, [
        wdg("op", 0, 0, 4, 4),
        wdg("buttons", 0, 4, 4, 8, A("station", "mode", acts("v_operator_mode_cycle_forward", "v_invoke_ping"), { cols: 2 }), "Operator"),
        wdg("buttons", 4, 0, 5, 12, A("station", "controls", acts("v_flightready", "v_atc_request", "v_toggle_landing_system", "v_lights", "v_light_amplification_toggle", "v_ifcs_vector_decoupling_toggle", "v_ifcs_throttle_swap_mode", "v_ifcs_speed_limiter_toggle", "v_ifcs_proximity_assist_toggle", "v_power_toggle_thrusters", "v_power_toggle_weapons", "v_power_toggle_shields"), { cols: 3 }), "Controls"),
        P("station", "defence", wdg("defence", 9, 0, 3, 7)),
        P("station", "ship", wdg("ship", 9, 7, 3, 5)),
      ]),
      L("turret", "Turret", 12, [
        wdg("buttons", 0, 0, 8, 12, A("turret", "main", acts("v_weapon_gimbals_state_toggle", "v_weapon_staggered_fire_toggle", "v_light_amplification_toggle", "v_operator_mode_cycle_forward", "v_invoke_ping", "v_weapon_pip_toggle_lead_lag"), { cols: 3 }), "Turret"),
        P("turret", "guns", wdg("guns", 8, 0, 4, 3)),
        P("turret", "defence", wdg("defence", 8, 3, 4, 6)),
        P("turret", "you", wdg("you", 8, 9, 4, 3)),
      ]),
      L("foot", "On foot", 12, [
        P("foot", "vitals", wdg("vitals", 0, 0, 4, 8)),
        P("foot", "where", wdg("where", 4, 0, 4, 8)),
        P("foot", "contract", wdg("contract", 8, 0, 4, 8)),
        wdg("buttons", 0, 8, 12, 4, A("foot", "mine", acts("v_invoke_ping"), { cols: 6 }), "My buttons"),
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

// Builds a layout into `host`. Returns tiles: [{ wd, card, upd }].
// opts: { width, height } of the area, editing, selected, onPointer(e, wd, card, resize)
function drawLayout(host, layout, opts = {}) {
  const tiles = [];
  const gap = opts.gap != null ? opts.gap : 10;
  const rows = Math.max(1, layout.rows || 12);
  const used = Math.max(rows, ...layout.widgets.map((w) => w.y + w.h));
  const narrow = !opts.editing && isNarrow(opts.width);
  const grid = h("div", { class: "lgrid" + (narrow ? " stack" : "") });
  const rowH = Math.max(opts.editing ? 8 : 30, (opts.height - gap * (rows - 1)) / rows);
  grid.style.setProperty("--gap", gap + "px");
  grid.style.setProperty("--row", rowH + "px");
  grid.style.gridTemplateColumns = `repeat(${COLS}, minmax(0, 1fr))`;
  grid.style.gridAutoRows = rowH + "px";
  grid.dataset.rows = used;
  if (opts.editing) grid.style.height = used * rowH + (used - 1) * gap + "px";
  const ordered = [...layout.widgets].filter((w) => W[w.type]).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const wd of ordered) {
    const def = W[wd.type];
    const c = cfgOf(wd);
    const sub = h("span", { class: "sub" });
    const body = h("div", { class: "pb" + (def.pf ? " pf" : "") });
    const card = h("section", { class: "panel wd wd-" + wd.type + (opts.selected === wd.id ? " sel" : "") }, h("div", { class: "h" }, h("span", { class: "ttl", text: widgetTitle(wd) }), sub), body);
    if (narrow) card.style.minHeight = Math.max(90, wd.h * 44) + "px";
    else { card.style.gridColumn = `${wd.x + 1} / span ${wd.w}`; card.style.gridRow = `${wd.y + 1} / span ${wd.h}`; }
    card._wd = wd;
    let upd = () => {};
    try { upd = def.make(body, c, card, sub) || upd; } catch (e) { console.error(e); add(body, h("div", { class: "empty", text: "Widget error: " + e.message })); }
    if (opts.editing) {
      const handle = h("div", { class: "handle" });
      card.append(handle);
      card.addEventListener("pointerdown", (e) => opts.onPointer && opts.onPointer(e, wd, card, e.target === handle));
    }
    tiles.push({ wd, card, upd });
    grid.append(card);
  }
  host.replaceChildren(grid);
  return { grid, tiles, rowH, gap };
}
