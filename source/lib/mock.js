// A fake game for trying the companion without Star Citizen running.
// It serves GameTelemetryService on a local port and cycles through
// on foot, flight, quantum travel, turret, mining and EVA.
"use strict";
const grpc = require("@grpc/grpc-js");

const ACTIONS = [
  ["v_toggle_landing_system", "spaceship_general"], ["v_vtol_toggle", "spaceship_general"],
  ["v_lights", "spaceship_general"], ["v_toggle_all_doors", "spaceship_general"],
  ["v_toggle_all_doorlocks", "spaceship_general"], ["v_flight_advanced_hud_toggle", "spaceship_hud"],
  ["v_master_mode_set_scm", "spaceship_general"], ["v_master_mode_set_nav", "spaceship_general"],
  ["v_master_mode_set_stealth", "spaceship_general"],
  ["v_ifcs_vector_decoupling_toggle", "spaceship_movement"], ["v_ifcs_toggle_esp", "spaceship_movement"],
  ["v_ifcs_toggle_gforce_safety", "spaceship_movement"], ["v_ifcs_throttle_swap_mode", "spaceship_movement"],
  ["v_ifcs_speed_limiter_toggle", "spaceship_movement"], ["v_ifcs_proximity_assist_toggle", "spaceship_movement"],
  ["v_ifcs_stability_toggle", "spaceship_movement"], ["v_ifcs_gravity_compensation_toggle", "spaceship_movement"],
  ["v_ifcs_core_toggle", "spaceship_movement"], ["v_ifcs_reset_gmeter_max", "spaceship_movement"],
  ["v_power_toggle", "spaceship_power"], ["v_power_toggle_thrusters", "spaceship_power"],
  ["v_power_toggle_weapons", "spaceship_power"], ["v_power_toggle_shields", "spaceship_power"],
  ["v_weapon_gimbals_state_toggle", "spaceship_weapons"], ["v_weapon_staggered_fire_toggle", "spaceship_weapons"],
  ["v_weapon_pip_toggle_lead_lag", "spaceship_weapons"], ["v_weapon_pip_fade_toggle", "spaceship_weapons"],
  ["v_light_amplification_toggle", "seat_general"], ["v_operator_mode_cycle_forward", "seat_general"],
  ["v_invoke_ping", "spaceship_radar", true],
  ["v_flightready", "spaceship_general"], ["v_atc_request", "spaceship_movement"],
  ["v_ifcs_wind_compensation_toggle", "spaceship_movement"], ["v_weapon_pip_combination_type_toggle", "spaceship_weapons"],
  ["v_weapon_pip_prec_line_toggle", "spaceship_weapons"], ["v_weapon_ui_scale_toggle", "spaceship_weapons"],
  ["v_enter_remote_turret_1", "seat_general"], ["v_enter_remote_turret_2", "seat_general"], ["v_enter_remote_turret_3", "seat_general"],
  ["v_weapon_toggle_missile_mode", "spaceship_weapons"], ["v_toggle_scan_mode", "spaceship_radar"],
  ["toggleEquipHelmet", "player"], ["visor_wipe", "player"],
];

const SCENES = ["on_foot", "flight", "quantum", "turret", "copilot", "mining", "eva"];

function createMockState() {
  return {
    gear: true, lights: false, doorsOpen: false, doorsLocked: true, decoupled: false, esp: true,
    gsafe: true, cruise: false, limiter: false, prox: true, stab: true, grav: true, core: true,
    pwrEng: true, pwrWpn: true, pwrShld: true, gimbals: false, stagger: false, lag: false, fade: true,
    lamp: false, wind: false, prec: true, magnify: false, single: false, master: "VEHICLE_MASTER_MODE_SCM", opIdx: 0, gmax: 3.1, revision: 1, objDone: 0,
  };
}

const TOGGLES = {
  v_toggle_landing_system: "gear", v_lights: "lights", v_toggle_all_doors: "doorsOpen",
  v_toggle_all_doorlocks: "doorsLocked", v_ifcs_vector_decoupling_toggle: "decoupled",
  v_ifcs_toggle_esp: "esp", v_ifcs_toggle_gforce_safety: "gsafe", v_ifcs_throttle_swap_mode: "cruise",
  v_ifcs_speed_limiter_toggle: "limiter", v_ifcs_proximity_assist_toggle: "prox",
  v_ifcs_stability_toggle: "stab", v_ifcs_gravity_compensation_toggle: "grav", v_ifcs_core_toggle: "core",
  v_power_toggle_thrusters: "pwrEng", v_power_toggle_weapons: "pwrWpn", v_power_toggle_shields: "pwrShld",
  v_weapon_gimbals_state_toggle: "gimbals", v_weapon_staggered_fire_toggle: "stagger",
  v_weapon_pip_toggle_lead_lag: "lag", v_weapon_pip_fade_toggle: "fade", v_light_amplification_toggle: "lamp", v_ifcs_wind_compensation_toggle: "wind",
  v_weapon_pip_prec_line_toggle: "prec", v_weapon_ui_scale_toggle: "magnify", v_weapon_pip_combination_type_toggle: "single",
};

const OP_MODES = ["ACTOR_OPERATOR_MODE_MINING", "ACTOR_OPERATOR_MODE_SCANNING", "ACTOR_OPERATOR_MODE_SALVAGE"];

const av = (enabled, active) => ({ enabled, active });
const DEP = (b) => (b ? "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" : "VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED");

// Client, VRAM, network and server numbers, with a server lag spike every minute.
function mockDebug(t, now, S) {
  const w = (a, p) => a * Math.sin(t / p);
  const n = () => Math.random() - 0.5;
  const lag = (t / 1000) % 60 > 45;
  const fps = Math.max(20, 78 + w(12, 4000) + n() * 6);
  const ft = 1000 / fps;
  if (Math.random() < (lag ? 0.03 : 0.002)) S.hitches = (S.hitches || 3) + 1;
  return {
    fps, frame_time_ms: ft, main_thread_ms: ft * 0.72 + n(), render_thread_ms: ft * 0.55 + n(), gpu_ms: ft * 0.9 + n(),
    vram: { used_mb: Math.round(7100 + w(500, 9000)), budget_mb: 11673 },
    network: { ping_ms: (lag ? 130 : 42) + w(6, 2000) + Math.abs(n() * 8), packet_loss_percent: lag && Math.random() < 0.3 ? 1 + Math.random() * 3 : 0,
      bits_per_second_in: Math.round(380000 + w(90000, 1800)), bits_per_second_out: Math.round(90000 + w(20000, 2100)) },
    server: { fps: Math.max(1, (lag ? 6 : 24) + w(3, 5000) + n() * 2), min_frame_time_ms: lag ? 95 : 33, max_frame_time_ms: lag ? 420 + Math.random() * 200 : 70 + Math.random() * 40, hitch_count: S.hitches || 3 },
    universe_time_unix_ms: now, shard_id: "use1-mock-042", shard_name: "USE1-MOCK-042",
  };
}

function buildFrame(seq, t, scene, S, sceneT) {
  const now = Date.now();
  const wobble = (a, p) => a * Math.sin(t / p);
  const location = scene === "on_foot"
    ? [["Stanton", "Stanton"], ["Stanton2", "Crusader"], ["Orison", "Orison"], ["Orison_AugustDunlow", "August Dunlow Spaceport"]]
    : scene === "eva" ? [["Stanton", "Stanton"], ["Stanton1", "Hurston"]]
    : [["Stanton", "Stanton"], ["Stanton2", "Crusader"]];
  const seated = !["on_foot", "eva"].includes(scene);
  const crewRole = scene === "turret" ? "ACTOR_CREW_ROLE_GUNNER" : scene === "mining" || scene === "copilot" ? "ACTOR_CREW_ROLE_CREW" : seated ? "ACTOR_CREW_ROLE_PILOT" : "ACTOR_CREW_ROLE_UNSPECIFIED";
  const f = {
    header: { sequence: seq, game_time_unix_ms: now },
    game: { state: "GAME_STATE_IN_GAME", menu_open: false, game_mode: "SC_Default",
      debug: mockDebug(t, now, S) },
    actor: {
      vitals: {
        health: { current: 92, max: 100 }, oxygen: { current: scene === "eva" ? 61 - sceneT / 2000 : 100, max: 100 },
        hunger: { current: 64, max: 100 }, thirst: { current: 38, max: 100 },
        body_temperature: { current: 36.9, max: 42 }, heart_rate: 72 + wobble(8, 1500) + (scene === "turret" ? 30 : 0),
        gravity: scene === "eva" ? 0 : 1, pressure: scene === "eva" ? 0 : 1, intoxication_level: 0,
      },
      state: {
        locomotion: scene === "on_foot" ? "ACTOR_LOCOMOTION_STATE_ON_FOOT" : scene === "eva" ? "ACTOR_LOCOMOTION_STATE_EVA" : "ACTOR_LOCOMOTION_STATE_SEATED",
        crew_role: crewRole,
        seat_name: seated ? (scene === "turret" ? "Top Turret" : scene === "mining" ? "Mining Operator" : scene === "copilot" ? "Co-Pilot Seat" : "Pilot Seat") : "",
        uec_balance: 1284550, crime_stat: 0, player_name: "MockPilot",
        location: { hierarchy: location.map(([id, display_name]) => ({ id, display_name })),
          jurisdiction: { id: "crusader", display_name: "Crusader Industries" }, armistice_zone: scene === "on_foot" },
        tracked_contract: {
          revision: S.revision,
          // Details only on the first frames of a revision, like the game.
          details: seq % 40 < 2 ? {
            contract_id: "mock_haul_01", title: "Cargo Haul: Orison to Port Tressler", giver_name: "Covalex Shipping",
            current_objective: { text: `Deliver ${S.objDone}/6 SCU of Medical Supplies to Port Tressler` },
            objectives_completed: S.objDone, objectives_total: 3, ends_at_unix_ms: now + 3600e3 - (t % 3600e3),
          } : undefined,
        },
      },
      environment: { external_temperature: scene === "eva" ? -180 : 21, ambient_radiation_rate: scene === "eva" ? 0.4 : 0.01, breathable_atmosphere: scene === "on_foot" },
    },
  };
  if (seated) f.actor.state.operator_mode = scene === "turret" ? "ACTOR_OPERATOR_MODE_TURRET" : scene === "mining" ? OP_MODES[S.opIdx] : "ACTOR_OPERATOR_MODE_FLIGHT";
  if (seated) {
    const qt = scene === "quantum";
    const prog = (sceneT % 20000) / 20000;
    f.vehicle = { state: {
      name: scene === "mining" ? "MISC Prospector" : "Drake Cutlass Black", class_name: scene === "mining" ? "MISC_Prospector" : "DRAK_Cutlass_Black",
      manufacturer: scene === "mining" ? "Musashi Industrial & Starflight Concern" : "Drake Interplanetary", type: "VEHICLE_TYPE_SPACESHIP",
      lights_enabled: S.lights,
      doors: { open_state: S.doorsOpen ? "DOOR_OPEN_STATE_OPENED" : "DOOR_OPEN_STATE_CLOSED", lock_state: S.doorsLocked ? "DOOR_LOCK_STATE_LOCKED" : "DOOR_LOCK_STATE_UNLOCKED" },
      annunciators: { pwr: "ANNUNCIATOR_STATE_NOMINAL", wpn: S.pwrWpn ? "ANNUNCIATOR_STATE_NOMINAL" : "ANNUNCIATOR_STATE_OFF", thr: "ANNUNCIATOR_STATE_NOMINAL",
        shld: S.pwrShld ? "ANNUNCIATOR_STATE_NOMINAL" : "ANNUNCIATOR_STATE_OFF", cool: "ANNUNCIATOR_STATE_MINOR_ON", qdrv: "ANNUNCIATOR_STATE_NOMINAL",
        radr: "ANNUNCIATOR_STATE_NOMINAL", prox: "ANNUNCIATOR_STATE_NOMINAL", hit: scene === "turret" && (t / 700 | 0) % 6 === 0 ? "ANNUNCIATOR_STATE_MAJOR_FLASHING" : "ANNUNCIATOR_STATE_NOMINAL",
        misl: scene === "flight" && (sceneT % 20000) > 14000 ? "ANNUNCIATOR_STATE_MAJOR_FLASHING" : "ANNUNCIATOR_STATE_NOMINAL" },
      flight: {
        state: { is_landed: false, gear: DEP(S.gear), vtol: DEP(false) },
        settings: { ifcs_coupled: av(true, !S.decoupled), ifcs_esp: av(true, S.esp), ifcs_gravity_compensation: av(true, S.grav), ifcs_g_safe: av(true, S.gsafe),
          ifcs_cruise_mode: av(true, S.cruise), ifcs_speed_limiter: av(true, S.limiter), ifcs_proximity_assist: av(true, S.prox), ifcs_proximity_assist_landing: av(true, true),
          ifcs_stability: av(true, S.stab), ifcs_core: av(true, S.core), ifcs_wind_compensation: av(true, S.wind), ifcs_command_behaviour: av(false, false),
          advanced_hud_enabled_scm: true, flight_light_amplification: S.lamp },
        instruments: { speed: qt ? 0 : 180 + wobble(40, 2500), hydrogen_fuel: 0.72, quantum_fuel: 0.55, g_meter: { current: 1.2 + wobble(0.8, 900), max: S.gmax },
          boost: { engaged: false, output: 0, reserves: 0.9, critical: false }, altitude: scene === "flight" ? 2400 + wobble(300, 4000) : undefined,
          radar_altitude: scene === "flight" ? 800 + wobble(200, 3000) : 0, vertical_speed_indicator: wobble(12, 2500), atmospheric_density: scene === "flight" ? 0.9 : 0, heading: (t / 100) % 360 },
      },
      power: { powerplants: true, engines: S.pwrEng, weapons: S.pwrWpn, coolers: true, life_support: true, gravity_generators: true, sensors: true, shield_generators: S.pwrShld, shield_emitters: S.pwrShld },
      shields: { level: 0.84, faces: [0.9, 0.7, 0.86, 0.8] },
      health: 0.93,
      master_mode: { mode: qt ? "VEHICLE_MASTER_MODE_NAVIGATION" : S.master, spooled: true },
      quantum_travel: qt ? {
        state: prog < 0.2 ? "QUANTUM_TRAVEL_STATE_ALIGNING" : prog < 0.9 ? "QUANTUM_TRAVEL_STATE_TRAVELING" : "QUANTUM_TRAVEL_STATE_COOLDOWN",
        spool_ratio: Math.min(1, prog * 5), calibration_ratio: Math.min(1, prog * 5),
        destination: { id: "port_tressler", display_name: "Port Tressler" },
        eta_seconds: prog >= 0.2 && prog < 0.9 ? (0.9 - prog) * 20 : undefined,
        remaining_distance_m: prog >= 0.2 && prog < 0.9 ? (0.9 - prog) * 5.2e9 : undefined,
      } : { state: "QUANTUM_TRAVEL_STATE_IDLE", spool_ratio: 0, calibration_ratio: 0 },
    } };
    f.weapons = {
      settings: { gimbals_locked: S.gimbals, staggered_fire: S.stagger, use_lag_pips: S.lag, use_fading_pips: S.fade, precision_lines: S.prec, magnified_ui: S.magnify, use_single_pips: S.single },
      preset_index: 0, preset_name: scene === "turret" ? "Turret Guns" : "All Weapons",
      weapons: [
        { name: "CF-337 Panther Repeater", is_powered: S.pwrWpn, ready_to_fire: S.pwrWpn, contained_in_preset: true },
        { name: "CF-337 Panther Repeater", is_powered: S.pwrWpn, ready_to_fire: S.pwrWpn, contained_in_preset: true },
        { name: "M5A Cannon", is_powered: S.pwrWpn, ready_to_fire: false, contained_in_preset: true },
      ],
      countermeasures: [{ type: "COUNTERMEASURE_TYPE_DECOY", amount: 24 }, { type: "COUNTERMEASURE_TYPE_NOISE", amount: 8 }],
    };
  }
  if (scene === "turret") f.turret = { light_amplification: S.lamp };
  return f;
}

function startMock({ Service, port = 0, passphrase = "mock", sceneMs = 20000, intervalMs = 50 }) {
  const S = createMockState();
  const server = new grpc.Server();
  const t0 = Date.now();
  let seq = 0;
  let lastScene = null;
  const recent = new Map();
  let forced = null;

  const authed = (call) => {
    const v = call.metadata.get("authorization")[0];
    return v === "Bearer " + passphrase;
  };
  const deny = (cb) => cb({ code: grpc.status.UNAUTHENTICATED, details: "Wrong passphrase" });

  const sceneAt = (t) => forced || SCENES[Math.floor(t / sceneMs) % SCENES.length];

  server.addService(Service.service, {
    TelemetryStream(call) {
      if (!authed(call)) { call.emit("error", { code: grpc.status.UNAUTHENTICATED, details: "Wrong passphrase" }); return; }
      const timer = setInterval(() => {
        const t = Date.now() - t0;
        const scene = sceneAt(t);
        const events = [];
        if (scene !== lastScene) {
          const wasSeated = lastScene && !["on_foot", "eva"].includes(lastScene);
          const isSeated = !["on_foot", "eva"].includes(scene);
          if (wasSeated) events.push({ type: "GAME_EVENT_TYPE_ACTOR_LEAVE_SEAT" });
          if (isSeated) events.push({ type: "GAME_EVENT_TYPE_ACTOR_ENTER_SEAT" });
          if (scene === "on_foot" && lastScene) { S.objDone = Math.min(3, S.objDone + 1); S.revision++; }
          lastScene = scene;
        }
        const f = buildFrame(++seq, t, scene, S, t % sceneMs);
        if (events.length) f.events = { events };
        call.write(f);
      }, intervalMs);
      call.on("cancelled", () => clearInterval(timer));
      call.on("close", () => clearInterval(timer));
    },
    ListTriggerableActions(call, cb) {
      if (!authed(call)) return deny(cb);
      cb(null, { actions: ACTIONS.map(([action_name, category, holdable]) => ({ action_name, category, holdable: !!holdable })) });
    },
    TriggerGameAction(call, cb) {
      if (!authed(call)) return deny(cb);
      const name = call.request.action_name;
      const known = ACTIONS.find((a) => a[0] === name);
      if (!known) return cb(null, { status: "TRIGGER_GAME_ACTION_STATUS_UNKNOWN_ACTION" });
      if (call.request.hold_ms && !known[2]) return cb(null, { status: "TRIGGER_GAME_ACTION_STATUS_HOLD_NOT_ALLOWED" });
      const last = recent.get(name) || 0;
      if (Date.now() - last < 200) return cb(null, { status: "TRIGGER_GAME_ACTION_STATUS_RATE_LIMITED" });
      recent.set(name, Date.now());
      if (TOGGLES[name]) S[TOGGLES[name]] = !S[TOGGLES[name]];
      if (name === "v_power_toggle") { const on = !(S.pwrEng && S.pwrWpn && S.pwrShld); S.pwrEng = S.pwrWpn = S.pwrShld = on; }
      if (name === "v_master_mode_set_scm") S.master = "VEHICLE_MASTER_MODE_SCM";
      if (name === "v_master_mode_set_nav") S.master = "VEHICLE_MASTER_MODE_NAVIGATION";
      if (name === "v_master_mode_set_stealth") S.master = "VEHICLE_MASTER_MODE_STEALTH";
      if (name === "v_ifcs_reset_gmeter_max") S.gmax = 0;
      if (name === "v_operator_mode_cycle_forward") S.opIdx = (S.opIdx + 1) % OP_MODES.length;
      cb(null, { status: "TRIGGER_GAME_ACTION_STATUS_OK", message: "" });
    },
  });

  return new Promise((resolve, reject) => {
    server.bindAsync("127.0.0.1:" + port, grpc.ServerCredentials.createInsecure(), (err, boundPort) => {
      if (err) return reject(err);
      resolve({ port: boundPort, passphrase, server, setScene: (s) => { forced = s; } });
    });
  });
}

module.exports = { startMock, SCENES };
