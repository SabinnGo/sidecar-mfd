// Sidecar MFD page, part 1: state, helpers, game modes and action buttons.
// Sends a game action only when you press a button. Unofficial fan tool, not made by CIG.
"use strict";

// ================================================================ state
const store = {
  get(k, d) { try { const v = localStorage.getItem("sidecar." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sidecar." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const S = {
  ws: null, wsOpen: false, local: false, mock: false,
  status: { state: "connecting", error: null },
  actions: null, actionsError: null, actionMap: new Map(),
  frame: null, contracts: [],
  layout: null, layoutRev: 0, history: [],
  tab: "main",
  lock: store.get("lock", "auto"),
  vibrate: store.get("vibrate", true),
  awake: store.get("awake", !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)),
  notices: store.get("notices", true),
  statbar: store.get("statbar", true),
  token: null, reqId: 0, pending: new Map(),
  me: null, devices: null, linkCode: null, host: false,
  addons: null,
};
// The Windows touch window opens the page with ?panel=<id>. It never takes focus, so it avoids
// anything that opens its own pop-up window (drop-down lists, the keyboard).
const PARAMS = new URLSearchParams(location.search);
const PANEL_ID = /^touch-[\w-]{4,40}$/.test(PARAMS.get("panel") || "") ? PARAMS.get("panel") : null;

// ================================================================ helpers
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "style" && typeof v === "object") { for (const [sk, sv] of Object.entries(v)) if (sv !== "" && sv != null) el.style.setProperty(sk.startsWith("--") ? sk : sk.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()), sv); }
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false && c !== "") el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const $ = (id) => document.getElementById(id);
function setText(el, t) { t = t == null ? NO_DATA : String(t); if (el.textContent !== t) el.textContent = t; }
function setHtml(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
const get = (o, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const ratio = (g) => (g && g.max ? g.current / g.max : null);
const clone = (o) => JSON.parse(JSON.stringify(o));
const add = (el, ...kids) => { el.append(...kids.flat().filter((k) => k != null && k !== false)); return el; };
const setCls = (el, c) => { if (el.className !== c) el.className = c; };
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v) || a));
const rate = (bps) => (bps == null ? NO_DATA : bps >= 1e6 ? fmt.num(bps / 1e6, 2) + " Mbit/s" : fmt.num(bps / 1e3, 0) + " kbit/s");
// Level of a value: "g" good, "y" warning, "r" bad, "d" unknown. high = true when bigger is better.
function level(v, good, warn, high) {
  if (v == null || !isFinite(v)) return "d";
  if (high) return v >= good ? "g" : v >= warn ? "y" : "r";
  return v <= good ? "g" : v <= warn ? "y" : "r";
}
const COLORS = { g: "#4be08a", y: "#ffb347", r: "#ff5a5a", d: "#7c93a3", blue: "#39d0ff" };

// ================================================================ screens
const SCREENS = { combat: "Combat", quantum: "Quantum", station: "Station", turret: "Turret", crew: "Crew seat", foot: "On foot", standby: "Standby" };
const STATION_MODES = { ACTOR_OPERATOR_MODE_MINING: "Mining", ACTOR_OPERATOR_MODE_SALVAGE: "Salvage", ACTOR_OPERATOR_MODE_SCANNING: "Scanning", ACTOR_OPERATOR_MODE_MISSILE: "Missiles", ACTOR_OPERATOR_MODE_REFUEL: "Refuel" };

function detectScreen(f) {
  if (!f || !f.game || f.game.state !== "GAME_STATE_IN_GAME" || !f.actor) return "standby";
  const st = f.actor.state || {};
  if (st.locomotion !== "ACTOR_LOCOMOTION_STATE_SEATED") return "foot";
  if (f.turret || st.crew_role === "ACTOR_CREW_ROLE_GUNNER" || st.operator_mode === "ACTOR_OPERATOR_MODE_TURRET") return "turret";
  if (STATION_MODES[st.operator_mode]) return "station";
  const kind = seatKind(st);
  if (kind === "turret") return "turret";
  // Every seat that isn't the pilot's (co-pilot, weapons, remote turrets, engineering…) gets the Crew seat page.
  if (kind !== "pilot" || !f.vehicle) return "crew";
  const qt = get(f, "vehicle.state.quantum_travel.state") || "";
  if (/ALIGNING|TRAVELING/.test(qt)) return "quantum";
  if (get(f, "vehicle.state.master_mode.mode") === "VEHICLE_MASTER_MODE_NAVIGATION") return "quantum";
  return "combat";
}
// What kind of seat this is, from its name first ("Co-Pilot Seat", "Turret"…), else the role the game gives it.
function seatKind(st) {
  const n = String(st.seat_name || "").toLowerCase().replace(/[_\-\s]+/g, "");
  if (/copilot|secondpilot/.test(n)) return "crew";
  if (/pilot|driver|helm/.test(n)) return "pilot";
  if (/turret|gunner|gun/.test(n)) return "turret";
  if (n) return st.crew_role === "ACTOR_CREW_ROLE_PILOT" && !/engineer|weapon|crew|station|operator|copilot/.test(n) ? "pilot" : "crew";
  return st.crew_role === "ACTOR_CREW_ROLE_PILOT" ? "pilot" : st.crew_role === "ACTOR_CREW_ROLE_GUNNER" ? "turret" : "crew";
}

// ================================================================ actions and button states
const LABELS = {
  v_toggle_landing_system: "Gear", v_vtol_toggle: "VTOL", v_lights: "Lights", v_toggle_all_doors: "Doors",
  v_toggle_all_doorlocks: "Locks", v_flight_advanced_hud_toggle: "Adv HUD", v_ifcs_vector_decoupling_toggle: "Decouple",
  v_ifcs_toggle_esp: "ESP", v_ifcs_toggle_gforce_safety: "G-Safe", v_ifcs_throttle_swap_mode: "Cruise",
  v_ifcs_speed_limiter_toggle: "Spd limit", v_ifcs_proximity_assist_toggle: "Prox", v_ifcs_stability_toggle: "Stability",
  v_ifcs_gravity_compensation_toggle: "Grav comp", v_ifcs_core_toggle: "IFCS core", v_ifcs_wind_compensation_toggle: "Wind comp",
  v_ifcs_command_toggle: "Surfaces", v_ifcs_reset_gmeter_max: "Reset G", v_power_toggle: "All power",
  v_power_toggle_thrusters: "Engines", v_power_toggle_weapons: "Weapons", v_power_toggle_shields: "Shields",
  v_weapon_gimbals_state_toggle: "Gimbals", v_weapon_staggered_fire_toggle: "Stagger", v_weapon_pip_toggle_lead_lag: "Lead / lag",
  v_weapon_pip_fade_toggle: "Pip fade", v_weapon_pip_prec_line_toggle: "Prec lines", v_weapon_pip_combination_type_toggle: "Pip mode",
  v_weapon_ui_scale_toggle: "Magnify", v_light_amplification_toggle: "Night vis", v_operator_mode_cycle_forward: "Next mode",
  v_invoke_ping: "Ping", v_master_mode_set_scm: "SCM", v_master_mode_set_nav: "NAV", v_master_mode_set_stealth: "Stealth",
  v_transform_deploy: "Deploy", v_transform_retract: "Retract", v_flightready: "Flight ready", v_atc_request: "ATC",
  "@master": "Master mode", "@missiles": "Missiles", "@scan": "Scan mode",
  toggleEquipHelmet: "Helmet", visor_wipe: "Visor wipe", toggle_flashlight: "Flashlight", mobiglas: "mobiGlas", v_starmap: "Star map",
  pc_pit_inventory: "Inventory", v_enter_remote_turret_1: "Turret 1", v_enter_remote_turret_2: "Turret 2", v_enter_remote_turret_3: "Turret 3",
  emote_atease: "At ease", emote_come: "Come here", emote_rude: "Rude", emote_blah: "Blah blah",
};
// Emotes in five groups. Each group has an icon: icons/emote_<group>.svg.
const EMOTE_GROUPS = [
  ["hello", "Hello", ["wave", "greet", "bow", "come", "whistle"], "emote_greet"],
  ["military", "Military", ["salute", "attention", "atease", "point", "wait"], "emote_military"],
  ["yesno", "Yes / no", ["agree", "disagree", "gasp", "failure", "blah"], "emote_reply"],
  ["celebrate", "Celebrate", ["cheer", "clap", "dance", "flex", "gloat", "laugh", "launch"], "emote_celebrate"],
  ["taunt", "Taunt", ["taunt", "rude", "threaten", "chicken", "burp", "smell"], "emote_taunt"],
  ["mood", "Mood", ["angry", "bored", "cry", "flirt", "sit", "sleep"], "emote_mood"],
];
const EMOTE_ICON = Object.fromEntries(EMOTE_GROUPS.map(([g, , , i]) => [g, i]));
const EMOTE_GROUP_OF = new Map(EMOTE_GROUPS.flatMap(([g, , l]) => l.map((e) => ["emote_" + e, g])));
function actionLabel(name) { return LABELS[name] || (/^emote_/.test(name) ? name.slice(6).replace(/^\w/, (c) => c.toUpperCase()) : null) || name.replace(/^v_/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); }

// On and off show only as the line under the button, so the text under the name is left out.
const onOff = (v) => (v == null ? {} : { cls: v ? "on" : "off" });
// A flight assist. In the game "enabled" follows the switch (it goes false when you turn the assist off)
// and "active" is whether it is acting right now, so the button stays and shows enabled as on or off.
const avail = (a) => (!a ? {} : { cls: a.enabled || a.active ? "on" : "off" });
const dep = (v) => {
  if (!v) return { hide: true };
  const w = fmt.word(v, "VEHICLE_COMPONENT_DEPLOYMENT_STATE_").toLowerCase();
  return { cls: v.endsWith("DEPLOYED") ? "on" : v.endsWith("RETRACTED") ? "off" : "alert", sub: w };
};
const fsx = (k) => (f) => avail(get(f, "vehicle.state.flight.settings." + k));
const pw = (k) => (f) => onOff(get(f, "vehicle.state.power." + k));
const wsx = (k) => (f) => onOff(get(f, "weapons.settings." + k));

// What each known action shows as its state. Other actions are plain push buttons.
const STATE = {
  v_toggle_landing_system: (f) => dep(get(f, "vehicle.state.flight.state.gear")),
  v_vtol_toggle: (f) => dep(get(f, "vehicle.state.flight.state.vtol")),
  v_transform_deploy: (f) => dep(get(f, "vehicle.state.flight.state.transformation")),
  v_transform_retract: (f) => dep(get(f, "vehicle.state.flight.state.transformation")),
  v_lights: (f) => onOff(get(f, "vehicle.state.lights_enabled")),
  v_toggle_all_doors: (f) => { const d = get(f, "vehicle.state.doors.open_state"); return d ? { cls: /OPENED/.test(d) ? "alert" : "off", sub: /OPENED/.test(d) ? "open" : "closed" } : {}; },
  v_toggle_all_doorlocks: (f) => { const d = get(f, "vehicle.state.doors.lock_state"); return d ? { cls: /UNLOCKED/.test(d) ? "alert" : "on", sub: /UNLOCKED/.test(d) ? "unlocked" : "locked" } : {}; },
  v_light_amplification_toggle: (f) => onOff(f && f.turret ? f.turret.light_amplification : get(f, "vehicle.state.flight.settings.flight_light_amplification")),
  v_ifcs_vector_decoupling_toggle: (f) => { const a = get(f, "vehicle.state.flight.settings.ifcs_coupled"); if (!a) return {}; const c = a.enabled && a.active; return { cls: c ? "off" : "alert", sub: c ? "coupled" : "decoupled" }; },
  v_ifcs_throttle_swap_mode: fsx("ifcs_cruise_mode"),
  v_ifcs_speed_limiter_toggle: fsx("ifcs_speed_limiter"),
  v_ifcs_toggle_gforce_safety: fsx("ifcs_g_safe"),
  v_ifcs_toggle_esp: fsx("ifcs_esp"),
  v_ifcs_proximity_assist_toggle: fsx("ifcs_proximity_assist"),
  v_ifcs_stability_toggle: fsx("ifcs_stability"),
  v_ifcs_gravity_compensation_toggle: fsx("ifcs_gravity_compensation"),
  v_ifcs_wind_compensation_toggle: fsx("ifcs_wind_compensation"),
  v_ifcs_command_toggle: fsx("ifcs_command_behaviour"),
  v_ifcs_core_toggle: fsx("ifcs_core"),
  v_ifcs_reset_gmeter_max: (f) => { const g = get(f, "vehicle.state.flight.instruments.g_meter"); return g ? { sub: "max " + fmt.num(g.max, 1) + " g" } : {}; },
  v_power_toggle: (f) => { const p = get(f, "vehicle.state.power"); if (!p) return {}; const all = ["powerplants", "engines", "weapons", "coolers", "life_support", "gravity_generators", "sensors", "shield_generators", "shield_emitters"].every((k) => p[k]); return { cls: all ? "on" : "alert", sub: all ? "all on" : "partial" }; },
  v_power_toggle_thrusters: pw("engines"),
  v_power_toggle_weapons: pw("weapons"),
  v_power_toggle_shields: pw("shield_generators"),
  v_weapon_gimbals_state_toggle: (f) => { const v = get(f, "weapons.settings.gimbals_locked"); return v == null ? {} : { cls: v ? "off" : "on", sub: v ? "locked" : "gimballed" }; },
  v_weapon_staggered_fire_toggle: wsx("staggered_fire"),
  v_weapon_pip_toggle_lead_lag: (f) => { const v = get(f, "weapons.settings.use_lag_pips"); return v == null ? {} : { cls: "on", sub: v ? "lag" : "lead" }; },
  v_weapon_pip_combination_type_toggle: (f) => { const v = get(f, "weapons.settings.use_single_pips"); return v == null ? {} : { cls: "on", sub: v ? "single" : "multi" }; },
  v_weapon_pip_fade_toggle: wsx("use_fading_pips"),
  v_weapon_pip_prec_line_toggle: wsx("precision_lines"),
  v_weapon_ui_scale_toggle: wsx("magnified_ui"),
  v_operator_mode_cycle_forward: (f) => { const op = get(f, "actor.state.operator_mode"); return op ? { cls: "on", sub: fmt.word(op, "ACTOR_OPERATOR_MODE_").toLowerCase() } : {}; },
};

// "@master": one button that flips between SCM and NAV with whatever the game offers.
function resolveAction(a, f) {
  if (a === "@missiles" || a === "@scan") return pickAction(a === "@missiles" ? /missile/ : /scan/);
  if (a !== "@master") return a;
  const nav = get(f, "vehicle.state.master_mode.mode") === "VEHICLE_MASTER_MODE_NAVIGATION";
  const offered = (n) => (S.actionMap.has(n) ? n : null);
  return (nav ? offered("v_master_mode_set_scm") : offered("v_master_mode_set_nav")) || offered("v_master_mode_cycle") || (nav ? "v_master_mode_set_scm" : "v_master_mode_set_nav");
}
// "@missiles" and "@scan": the game's own missile / scan mode action, whatever it is called in this seat.
// A toggle or mode switch is preferred over firing or locking actions.
function pickAction(re) {
  const names = [...S.actionMap.keys()].filter((n) => re.test(n) && !/fire|launch|lock|unlock|cycle_target|ping/.test(n));
  return names.find((n) => /toggle|mode/.test(n)) || names[0] || "";
}
function opModeState(f, mode) {
  const op = get(f, "actor.state.operator_mode");
  return op ? { cls: op === "ACTOR_OPERATOR_MODE_" + mode ? "on" : "off" } : {};
}
function masterState(f) {
  const m = get(f, "vehicle.state.master_mode");
  if (!m) return { hide: true };
  const nav = m.mode === "VEHICLE_MASTER_MODE_NAVIGATION";
  return { cls: m.spooled ? "on" : "alert", label: nav ? "SCM mode" : "NAV mode", sub: (nav ? "now NAV" : "now SCM") + (m.spooled ? "" : " · spooling") };
}

const RESULT_TEXT = {
  OK: null, RATE_LIMITED: "Too fast", MAP_INACTIVE: "Not active here", FILTERED: "Blocked by game",
  UNKNOWN_ACTION: "Not allowed", FAILED: "Failed", HOLD_NOT_ALLOWED: "Can't hold", NOT_LISTED: "Not available",
  NOT_CONNECTED: "Not connected", ERROR: "Error", UNSPECIFIED: "No answer",
};
function trigger(action, holdMs) {
  if (!S.wsOpen) return Promise.resolve({ status: "NOT_CONNECTED" });
  const id = ++S.reqId;
  S.ws.send(JSON.stringify({ t: "trigger", id, action, holdMs: holdMs || 0 }));
  if (S.vibrate && navigator.vibrate) navigator.vibrate(15);
  return new Promise((resolve) => {
    S.pending.set(id, resolve);
    setTimeout(() => { if (S.pending.delete(id)) resolve({ status: "ERROR", message: "No answer from the PC" }); }, 5000);
  });
}

// One touch button. spec = { a: action, l?: label, c?: colour, w?: 2 }
// opts.keepHidden shows buttons the game doesn't offer (used by the All actions tab).
// Icons are white SVGs used as a mask, so they take the theme colour (or the text colour with class "cur").
function actionIcon(a) {
  if (a === "@master") return "master_mode";
  if (a === "@missiles") return "missile_mode";
  if (a === "@scan") return "scan_mode";
  if (/^v_enter_remote_turret_\d/.test(a)) return "enter_remote_turret";
  if (/^emote_/.test(a)) return EMOTE_ICON[EMOTE_GROUP_OF.get(a)] || "emote_mood";
  return String(a).replace(/^v_/, "");
}
function iconEl(name, cls) {
  const url = "icons/" + encodeURIComponent(name) + ".svg";
  return h("span", { class: "ico" + (cls ? " " + cls : ""), "aria-hidden": "true", style: `-webkit-mask-image:url("${url}");mask-image:url("${url}")` });
}
function actionButton(spec, opts = {}) {
  const l = h("span", { class: "l" }), s = h("span", { class: "s" }), res = h("span", { class: "res" });
  // Icons: public/icons/<action>.svg. Until one is made, the server sends a placeholder square.
  let ico = opts.icon ? iconEl(actionIcon(spec.a)) : null;
  // Remote turrets share one icon, with the turret's number on it.
  const tn = /^v_enter_remote_turret_(\d)/.exec(spec.a);
  if (ico && tn) ico = h("span", { class: "ico-wrap" }, ico, h("b", { class: "ico-n", text: tn[1] }));
  const btn = h("button", { class: "b" + (ico ? " has-ico" : ""), type: "button" }, ico, l, s, res);
  if (spec.w === 2) btn.style.gridColumn = "span 2";
  if (spec.c) btn.style.setProperty("--accent", spec.c);
  let busy = false, downAt = 0, flash = "", holding = false;
  const target = () => resolveAction(spec.a, S.frame);
  const holdable = () => S.actionMap.get(target())?.holdable;
  btn.addEventListener("pointerdown", () => { downAt = performance.now(); holding = !!holdable(); });
  btn.addEventListener("pointerleave", () => { holding = false; });
  btn.addEventListener("click", async () => {
    holding = false;
    if (busy) return;
    const held = performance.now() - downAt;
    busy = true;
    // Holdable actions (like a charged ping) get the time you held the button.
    const r = await trigger(target(), holdable() && held > 350 ? Math.min(10000, held) : 0);
    busy = false;
    const text = RESULT_TEXT[r.status] === undefined ? r.status : RESULT_TEXT[r.status];
    flash = r.status === "OK" ? "flash-ok" : "flash-bad";
    setText(res, text || "");
    if (r.status !== "OK") toast(`${l.textContent}: ${text}${r.message ? " (" + r.message + ")" : ""}`, "warn", 2200);
    setTimeout(() => { flash = ""; setText(res, ""); }, 1100);
  });
  return {
    el: btn,
    update(f) {
      const listed = S.actionMap.has(target());
      const st = spec.a === "@master" ? masterState(f) : spec.a === "@missiles" ? opModeState(f, "MISSILE") : spec.a === "@scan" ? opModeState(f, "SCANNING") : (STATE[spec.a] ? STATE[spec.a](f) || {} : {});
      btn.hidden = !opts.keepHidden && (!listed || !!st.hide);
      setText(l, spec.l || st.label || actionLabel(spec.a));
      setText(s, !listed ? (S.actions ? "not offered" : "…") : st.sub || (holdable() ? "tap / hold" : ""));
      const cls = "b" + (ico ? " has-ico" : "") + (st.cls ? " " + st.cls : "") + (spec.c ? " tint" : "") + (flash ? " " + flash : "") + (holding ? " holding" : "");
      if (btn.className !== cls) btn.className = cls;
      btn.disabled = !listed || !S.wsOpen;
      btn.title = target();
    },
  };
}

// ================================================================ notices
function toast(text, kind = "", ms = 3500) {
  const t = h("div", { class: "toast " + kind, text });
  $("toasts").append(t);
  while ($("toasts").childElementCount > 3) $("toasts").firstChild.remove();
  setTimeout(() => t.remove(), ms);
}
function send(m) { if (S.wsOpen) S.ws.send(JSON.stringify(m)); }

// ================================================================ performance numbers (Game Telemetry Debug Info)
const dbg = () => get(S.frame, "game.debug") || null;
const hist = (sec) => { if (!sec) return S.history; const from = Date.now() - sec * 1000; let i = S.history.length; while (i > 0 && S.history[i - 1].t >= from) i--; return S.history.slice(i); };
// Fields that history graphs and "single value" widgets can show.
const FIELDS = {
  fps: { label: "Client FPS", unit: "fps", dec: 0, live: (d) => d && d.fps, high: true, good: 60, warn: 30, color: "#39d0ff" },
  ft: { label: "Frame time", unit: "ms", dec: 1, live: (d) => d && d.frame_time_ms, good: 16.7, warn: 33.3, color: "#7fd8ff" },
  main: { label: "Main thread", unit: "ms", dec: 1, live: (d) => d && d.main_thread_ms, good: 16.7, warn: 33.3, color: "#b48cff" },
  render: { label: "Render thread", unit: "ms", dec: 1, live: (d) => d && d.render_thread_ms, good: 16.7, warn: 33.3, color: "#ff9f5a" },
  gpu: { label: "GPU time", unit: "ms", dec: 1, live: (d) => d && d.gpu_ms, good: 16.7, warn: 33.3, color: "#ffe066" },
  vram: { label: "VRAM used", unit: "MiB", dec: 0, live: (d) => d && d.vram && d.vram.used_mb, color: "#4be08a" },
  vramPct: { label: "VRAM used %", unit: "%", dec: 0, live: (d) => (d && d.vram && d.vram.budget_mb ? (100 * d.vram.used_mb) / d.vram.budget_mb : null), hist: (s) => (s.vram != null && s.vramB ? (100 * s.vram) / s.vramB : null), good: 85, warn: 95, color: "#4be08a" },
  ping: { label: "Ping", unit: "ms", dec: 0, live: (d) => d && d.network && d.network.ping_ms, good: 80, warn: 150, color: "#4be08a" },
  loss: { label: "Packet loss", unit: "%", dec: 1, live: (d) => d && d.network && d.network.packet_loss_percent, good: 0.5, warn: 2, color: "#ff5a5a" },
  bin: { label: "Download", unit: "kbit/s", dec: 0, live: (d) => d && d.network && d.network.bits_per_second_in / 1000, hist: (s) => (s.bin == null ? null : s.bin / 1000), color: "#39d0ff" },
  bout: { label: "Upload", unit: "kbit/s", dec: 0, live: (d) => d && d.network && d.network.bits_per_second_out / 1000, hist: (s) => (s.bout == null ? null : s.bout / 1000), color: "#7fd8ff" },
  sfps: { label: "Server FPS", unit: "fps", dec: 1, live: (d) => d && d.server && d.server.fps, high: true, good: 25, warn: 10, color: "#ffb347" },
  smaxft: { label: "Server max frame", unit: "ms", dec: 0, live: (d) => d && d.server && d.server.max_frame_time_ms, good: 100, warn: 250, color: "#ff9f5a" },
  sminft: { label: "Server min frame", unit: "ms", dec: 0, live: (d) => d && d.server && d.server.min_frame_time_ms, color: "#b48cff" },
  hitch: { label: "Server hitches (total)", unit: "", dec: 0, live: (d) => d && d.server && d.server.hitch_count, color: "#ff5a5a" },
  dh: { label: "New server hitches", unit: "/s", dec: 0, live: () => { const l = S.history[S.history.length - 1]; return l ? l.dh : null; }, color: "#ff5a5a" },
};
const histVal = (key, s) => (FIELDS[key].hist ? FIELDS[key].hist(s) : s[key]);
const series = (key, sec) => hist(sec).map((s) => ({ t: s.t, v: histVal(key, s) }));

// Everything that is wrong right now, red before amber. { t: text, c: "r" | "a", v: value text }
function warnings(f) {
  const out = [];
  if (!f) return out;
  const pct = (r) => Math.round(r * 100) + "%";
  const a = get(f, "vehicle.state.annunciators") || {};
  if (/MAJOR/.test(a.misl || "")) out.push({ t: "Missile incoming", c: "r" });
  if (/MAJOR/.test(a.hit || "")) out.push({ t: "Taking hits", c: "r" });
  if (f.vehicle) {
    const fuel = get(f, "vehicle.state.flight.instruments.hydrogen_fuel"), hull = get(f, "vehicle.state.health");
    if (hull != null && hull < 0.3) out.push({ t: "Hull critical", c: "r", v: pct(hull) });
    if (fuel != null && fuel < 0.15) out.push({ t: "Low hydrogen fuel", c: "a", v: pct(fuel) });
  }
  const v = get(f, "actor.vitals") || {};
  if (ratio(v.health) != null && ratio(v.health) < 0.3) out.push({ t: "Low health", c: "r", v: pct(ratio(v.health)) });
  if (ratio(v.oxygen) != null && ratio(v.oxygen) < 0.25) out.push({ t: "Low oxygen", c: "r", v: pct(ratio(v.oxygen)) });
  if (v.intoxication_level >= 3) out.push({ t: "Overdose", c: "r" });
  if (ratio(v.thirst) != null && ratio(v.thirst) < 0.15) out.push({ t: "Thirsty · drink soon", c: "a" });
  if (ratio(v.hunger) != null && ratio(v.hunger) < 0.15) out.push({ t: "Hungry · eat soon", c: "a" });
  return out.sort((x, y) => (x.c === y.c ? 0 : x.c === "r" ? -1 : 1));
}
function trackedDetails() { const tc = get(S.frame, "actor.state.tracked_contract"); return tc && tc.tracked && tc.details ? tc.details : null; }

function fitCanvas(c) {
  const r = c.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(10, Math.round(r.width * dpr)), hh = Math.max(10, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
  const ctx = c.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  return { ctx, w: r.width, h: r.height };
}
// One line on a canvas. pts: [{t, v}]. Returns the range shown.
function drawLine(c, pts, color, opts = {}) {
  if (!c.isConnected || !c.offsetParent) return null;
  const { ctx, w, h: H } = fitCanvas(c);
  const vals = pts.map((p) => p.v).filter((v) => v != null && isFinite(v));
  if (vals.length < 2) return null;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (opts.zero) lo = Math.min(0, lo);
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const pad = 3;
  // Short histories stretch across the width until the full span is there.
  const t1 = Date.now(), first = pts.find((p) => p.v != null);
  const t0 = Math.max(t1 - opts.span * 1000, Math.min(first ? first.t : t1, t1 - 30000));
  const x = (t) => ((t - t0) / (t1 - t0)) * w;
  const y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (H - 2 * pad);
  if (opts.guides) {
    ctx.strokeStyle = (typeof THEME_GRID === "string" && THEME_GRID) || "#16283a"; ctx.lineWidth = 1;
    for (const g of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(0, Math.round(H * g) + 0.5); ctx.lineTo(w, Math.round(H * g) + 0.5); ctx.stroke(); }
  }
  for (const th of opts.marks || []) {
    if (th == null || th < lo || th > hi) continue;
    ctx.strokeStyle = "#ffffff22"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(0, y(th)); ctx.lineTo(w, y(th)); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = "round";
  ctx.beginPath();
  let pen = false, prevT = 0;
  for (const p of pts) {
    if (p.v == null || !isFinite(p.v) || p.t - prevT > 3000) pen = false;
    if (p.v == null || !isFinite(p.v)) continue;
    if (pen) ctx.lineTo(x(p.t), y(p.v)); else ctx.moveTo(x(p.t), y(p.v));
    pen = true; prevT = p.t;
  }
  ctx.stroke();
  if (opts.fill && first) {
    ctx.lineTo(x(prevT), H); ctx.lineTo(x(first.t), H); ctx.closePath();
    ctx.fillStyle = color + "18"; ctx.fill();
  }
  return { lo, hi };
}
