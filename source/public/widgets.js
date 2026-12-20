// Sidecar MFD page, part 2: widgets. Each widget is a box on a layout's grid.
// make(body, cfg, card, sub) builds it and returns update(frame).
"use strict";
const fmtN = (v, n = 0) => fmt.num(v, n);
const W = {};

// ================================================================ Sidecar panels
function bar(k) {
  const fill = h("div", { class: "f" }), v = h("span", { class: "v" });
  const el = h("div", { class: "bar" }, h("span", { class: "k", text: k }), h("div", { class: "tr" }, fill), v);
  return { el, set(r, text, state) {
    const x = r == null || !isFinite(r) ? 0 : Math.max(0, Math.min(1, r));
    fill.style.width = (x * 100).toFixed(1) + "%";
    setText(v, r == null ? NO_DATA : text != null ? text : Math.round(x * 100) + "%");
    const c = "f" + (state ? " " + state : "");
    if (fill.className !== c) fill.className = c;
  } };
}
const low = (r, warn = 0.3, bad = 0.15) => (r == null ? "" : r <= bad ? "r" : r <= warn ? "a" : "");

const PANELS = {
  defence(P) {
    const p = P;
    const faces = { F: h("div"), L: h("div"), R: h("div"), B: h("div") };
    const hull = bar("HULL");
    p.body.append(h("div", { class: "sh" }, h("i"), faces.F, h("i"), faces.L, h("div", { class: "ship", text: "▲" }), faces.R, h("i"), faces.B, h("i")), h("div", { class: "bars" }, hull.el));
    return { el: p.el, update(f) {
      const v = get(f, "vehicle.state") || {};
      const sh = v.shields, a = (sh && sh.faces) || [];
      // Face order from the game: Front, Back, Left, Right. One face is a bubble shield.
      const val = a.length === 1 ? { F: a[0], B: a[0], L: a[0], R: a[0] } : { F: a[0], B: a[1], L: a[2], R: a[3] };
      for (const [k, el] of Object.entries(faces)) {
        setText(el, k + " " + (val[k] == null ? "—" : fmt.pct(val[k])));
        const c = val[k] == null ? "none" : low(val[k], 0.5, 0.2);
        if (el.className !== c) el.className = c;
      }
      hull.set(v.health, null, low(v.health, 0.6, 0.3) || "g");
      setText(p.sub, (sh ? "Shields " + fmt.pct(sh.level) : "No shields") + (v.health != null ? " · Hull " + fmt.pct(v.health) : ""));
    } };
  },
  ship(P) {
    const p = P;
    const h2 = bar("H2 FUEL"), qt = bar("QT FUEL"), boost = bar("BOOST");
    p.body.append(h("div", { class: "bars" }, h2.el, qt.el, boost.el));
    return { el: p.el, update(f) {
      const i = get(f, "vehicle.state.flight.instruments") || {};
      h2.set(i.hydrogen_fuel, null, low(i.hydrogen_fuel));
      qt.set(i.quantum_fuel, null, low(i.quantum_fuel));
      qt.el.hidden = i.quantum_fuel == null;
      boost.set(i.boost ? i.boost.reserves : null, null, i.boost && i.boost.critical ? "r" : "");
    } };
  },
  qt(P) {
    const p = P; P.card.classList.add("qtp");
    const dest = h("div", { class: "dest" }), eta = h("b"), dist = h("b");
    const spool = bar("SPOOL"), cal = bar("CALIBRATE"), fuel = bar("QT FUEL");
    p.body.append(h("div", { class: "k2", text: "DESTINATION" }), dest,
      h("div", { class: "pair" }, h("div", null, h("span", { class: "k2", text: "ETA" }), eta), h("div", null, h("span", { class: "k2", text: "REMAINING" }), dist)),
      h("div", { class: "bars" }, spool.el, cal.el, fuel.el));
    return { el: p.el, update(f) {
      const q = get(f, "vehicle.state.quantum_travel");
      setText(p.sub, q ? fmt.word(q.state, "QUANTUM_TRAVEL_STATE_") : "No quantum drive");
      p.sub.className = "sub" + (q && /TRAVELING|ALIGNING/.test(q.state) ? " ok" : "");
      setText(dest, q && q.destination ? q.destination.display_name : "Pick a destination on the star map");
      dest.classList.toggle("dim", !(q && q.destination));
      setText(eta, q ? fmt.duration(q.eta_seconds) : NO_DATA);
      setText(dist, q ? fmt.distance(q.remaining_distance_m) : NO_DATA);
      spool.set(q ? q.spool_ratio : null, null, q && q.spool_ratio >= 1 ? "g" : "");
      cal.set(q ? q.calibration_ratio : null, null, q && q.calibration_ratio >= 1 ? "g" : "");
      const qf = get(f, "vehicle.state.flight.instruments.quantum_fuel");
      fuel.set(qf, null, low(qf));
    } };
  },
  op(P) {
    const p = P; P.card.classList.add("opp");
    const big = h("div", { class: "opmode" }), seat = h("div", { class: "muted" });
    p.body.append(big, seat);
    return { el: p.el, body: p.body, update(f) {
      const st = get(f, "actor.state") || {};
      setText(big, st.operator_mode ? fmt.word(st.operator_mode, "ACTOR_OPERATOR_MODE_") : "—");
      setText(seat, [st.seat_name, get(f, "vehicle.state.name")].filter(Boolean).join(" · "));
    } };
  },
  guns(P) {
    const p = P;
    const ready = h("b"), decoy = h("b"), noise = h("b");
    p.body.append(h("div", { class: "trio" }, h("div", null, ready, h("span", { text: "READY" })), h("div", null, decoy, h("span", { text: "DECOYS" })), h("div", null, noise, h("span", { text: "NOISE" }))));
    return { el: p.el, update(f) {
      const w = f && f.weapons, l = (w && w.weapons) || [];
      const r = l.filter((x) => x.ready_to_fire).length;
      setText(ready, w ? `${r}/${l.length}` : NO_DATA);
      ready.className = w && r < l.length ? "a" : "";
      const cm = (t) => { const c = ((w && w.countermeasures) || []).find((x) => x.type === t); return c ? c.amount : NO_DATA; };
      setText(decoy, cm("COUNTERMEASURE_TYPE_DECOY")); setText(noise, cm("COUNTERMEASURE_TYPE_NOISE"));
      setText(p.sub, w ? w.preset_name || "" : "");
    } };
  },
  you(P) {
    const p = P;
    const hp = bar("HEALTH"), o2 = bar("OXYGEN");
    p.body.append(h("div", { class: "bars" }, hp.el, o2.el));
    return { el: p.el, update(f) {
      const v = get(f, "actor.vitals") || {};
      hp.set(ratio(v.health), null, low(ratio(v.health), 0.5, 0.25) || "g");
      o2.set(ratio(v.oxygen), null, low(ratio(v.oxygen), 0.4, 0.2));
    } };
  },
  vitals(P) {
    const p = P; P.card.classList.add("vit");
    const b = { hp: bar("HEALTH"), o2: bar("OXYGEN"), food: bar("HUNGER"), water: bar("THIRST") };
    p.body.append(h("div", { class: "bars big" }, Object.values(b).map((x) => x.el)));
    return { el: p.el, update(f) {
      const v = get(f, "actor.vitals") || {};
      b.hp.set(ratio(v.health), null, low(ratio(v.health), 0.5, 0.25) || "g");
      b.o2.set(ratio(v.oxygen), null, low(ratio(v.oxygen), 0.4, 0.2));
      // Hunger and thirst count how full you are: low means eat or drink.
      b.food.set(ratio(v.hunger), null, low(ratio(v.hunger), 0.3, 0.15));
      b.water.set(ratio(v.thirst), null, low(ratio(v.thirst), 0.3, 0.15));
      const bt = get(v, "body_temperature.current");
      setText(p.sub, [v.heart_rate ? "♥ " + fmt.num(v.heart_rate, 0) + " bpm" : null, bt ? fmt.num(bt, 1) + " °C" : null, v.intoxication_level ? ["", "mildly intoxicated", "intoxicated", "OVERDOSE"][v.intoxication_level] : null].filter(Boolean).join(" · "));
    } };
  },
  where(P) {
    const p = P;
    const place = h("div", { class: "place" }), path = h("div", { class: "muted" }), chips = h("div", { class: "chips" }), bal = h("b"), law = h("b");
    p.body.append(place, path, chips, h("div", { class: "pair" }, h("div", null, h("span", { class: "k2", text: "BALANCE" }), bal), h("div", null, h("span", { class: "k2", text: "JURISDICTION" }), law)));
    return { el: p.el, update(f) {
      const st = get(f, "actor.state") || {}, loc = st.location || {};
      const hier = (loc.hierarchy || []).map((x) => x.display_name || x.id);
      setText(place, hier.length ? hier[hier.length - 1] : "Location unknown");
      setText(path, hier.slice(0, -1).join(" › "));
      const c = [];
      if (loc.armistice_zone) c.push(`<span class="chip g">Armistice zone</span>`);
      c.push(st.crime_stat ? `<span class="chip r">CrimeStat ${st.crime_stat}</span>` : `<span class="chip g">CrimeStat clear</span>`);
      if (st.locomotion === "ACTOR_LOCOMOTION_STATE_EVA") c.push(`<span class="chip a">EVA</span>`);
      setHtml(chips, c.join(""));
      setText(bal, fmt.uec(st.uec_balance) + " aUEC");
      setText(law, loc.jurisdiction ? loc.jurisdiction.display_name || loc.jurisdiction.id : "None");
      setText(p.sub, st.player_name || "");
    } };
  },
  contract(P) {
    const p = P;
    const title = h("div", { class: "ctitle" }), obj = h("div", { class: "obj" }), meta = h("div", { class: "muted" });
    p.body.append(title, obj, meta);
    return { el: p.el, update() {
      const c = trackedDetails();
      setText(title, c ? c.title : "No contract tracked");
      setText(obj, c && c.current_objective ? c.current_objective.text : "");
      setText(meta, c ? `Objective ${Math.min(c.objectives_completed + 1, c.objectives_total)} of ${c.objectives_total}${c.giver_name ? " · " + c.giver_name : ""}` : "Track a contract in your mobiGlas to see it here.");
      setText(p.sub, c && c.ends_at_unix_ms ? "⏱ " + fmt.duration((c.ends_at_unix_ms - Date.now()) / 1000) : "");
    } };
  },
};

PANELS.status = function (P) {
  const p = P;
  const title = h("div", { class: "place" }), help = h("div", { class: "muted lh" }), extra = h("div", { class: "mt" });
  p.body.append(title, help, extra);
  let built = null;
  return { el: p.el, update(f) {
    const st = S.status.state;
    let t, d = "";
    if (!S.wsOpen) { t = "Waiting for the PC"; d = "Sidecar MFD on your gaming PC isn't reachable. Check that it's running and that this device is on the same Wi-Fi."; }
    else if (st === "connected") {
      const gs = get(f, "game.state");
      t = gs === "GAME_STATE_LOADING" ? "Loading…" : gs === "GAME_STATE_FRONT_END" ? "Main menu" : "In game";
      d = "This screen changes by itself when you sit in a seat, walk, or man a turret.";
    } else if (st === "needs_passphrase" || st === "unauthenticated") {
      t = st === "unauthenticated" ? "Passphrase rejected" : "Passphrase needed";
      d = "In the game: Options > Comms, FOIP, VR & Head Tracking. Set Game Telemetry and Game Telemetry Actions to Yes, then click Game Telemetry Passphrase to copy it.";
    } else {
      t = st === "connecting" ? "Connecting to the game…" : "Game not connected";
      d = (S.status.error ? S.status.error + " " : "") + "Turn on Game Telemetry in Options > Comms, FOIP, VR & Head Tracking.";
    }
    setText(title, t); setText(help, d);
    const wantPass = S.wsOpen && (st === "needs_passphrase" || st === "unauthenticated");
    const key = wantPass + ":" + S.local + ":" + S.mock;
    if (key !== built) {
      built = key;
      extra.replaceChildren(...[wantPass ? passphraseForm() : null, S.local && S.wsOpen && !PANEL_ID ? h("div", { class: "mt" }, demoButton().el) : null].filter(Boolean));
    }
  } };
};

// Simple versions: the one value that matters most. Returns { k: label, v: value, u: unit, s: small line,
// cls: g / y / r / a / d colour, word: true for text instead of a number, alert }.
const lowC = (r, w, b) => { const l = low(r, w, b); return l === "r" ? "r" : l === "a" ? "y" : "g"; };
const PANEL_SIMPLE = {
  defence(f) { const v = get(f, "vehicle.state"); const sh = v && v.shields; return { k: "Shields", v: sh ? Math.round(sh.level * 100) : null, u: "%", s: v && v.health != null ? "Hull " + fmt.pct(v.health) : "", cls: sh ? lowC(sh.level, 0.5, 0.2) : "d" }; },
  ship(f) { const i = get(f, "vehicle.state.flight.instruments") || {}; return { k: "Hydrogen", v: i.hydrogen_fuel != null ? Math.round(i.hydrogen_fuel * 100) : null, u: "%", s: i.quantum_fuel != null ? "QT " + fmt.pct(i.quantum_fuel) : "", cls: i.hydrogen_fuel != null ? lowC(i.hydrogen_fuel) : "d" }; },
  qt(f) { const q = get(f, "vehicle.state.quantum_travel"); const go = q && /TRAVELING/.test(q.state); return { k: "Quantum", v: !q ? "—" : go ? fmt.duration(q.eta_seconds) : fmt.word(q.state, "QUANTUM_TRAVEL_STATE_"), word: !go, s: q && q.destination ? q.destination.display_name : "", cls: go ? "g" : "" }; },
  op(f) { const st = get(f, "actor.state") || {}; return { k: "Mode", v: st.operator_mode ? fmt.word(st.operator_mode, "ACTOR_OPERATOR_MODE_") : "—", word: true, s: st.seat_name || "" }; },
  guns(f) { const w = f && f.weapons, l = (w && w.weapons) || [], r = l.filter((x) => x.ready_to_fire).length; return { k: "Guns ready", v: w ? r + "/" + l.length : null, cls: w && r < l.length ? "y" : "g" }; },
  you(f) { const v = get(f, "actor.vitals") || {}, r = ratio(v.health); return { k: "Health", v: r != null ? Math.round(r * 100) : null, u: "%", s: ratio(v.oxygen) != null ? "O₂ " + fmt.pct(ratio(v.oxygen)) : "", cls: r != null ? lowC(r, 0.5, 0.25) : "d" }; },
  vitals(f) { return PANEL_SIMPLE.you(f); },
  where(f) { const st = get(f, "actor.state") || {}, hier = ((st.location || {}).hierarchy || []).map((x) => x.display_name || x.id); return { k: "Location", v: hier.length ? hier[hier.length - 1] : "Unknown", word: true, s: st.crime_stat ? "CrimeStat " + st.crime_stat : "", cls: st.crime_stat ? "r" : "" }; },
  contract() { const c = trackedDetails(); return { k: "Contract", v: c ? c.title : "None tracked", word: true, s: c && c.current_objective ? c.current_objective.text : "" }; },
  status() { const st = S.status.state; return { k: "Game", v: !S.wsOpen ? "No PC" : st === "connected" ? "Connected" : st === "connecting" ? "Connecting" : st === "needs_passphrase" || st === "unauthenticated" ? "Passphrase" : "Not connected", word: true, cls: S.wsOpen && st === "connected" ? "g" : "y" }; },
};

// Sidecar panels as widgets. P = { body, sub, card }.
const PANEL_WIDGETS = {
  defence: ["Defence", "Shield faces and hull", 3, 6],
  ship: ["Ship", "Hydrogen and quantum fuel, boost", 3, 4],
  qt: ["Quantum travel", "Destination, ETA, spool and calibration", 4, 8],
  op: ["Operator mode", "Mining, salvage, scanning… and your seat", 4, 4],
  guns: ["Guns", "Weapons ready and countermeasures", 4, 3],
  you: ["You", "Your health and oxygen", 4, 3],
  vitals: ["Vitals", "Health, oxygen, hunger, thirst, heart rate", 4, 8],
  where: ["Where you are", "Location, armistice, CrimeStat, balance", 4, 6],
  contract: ["Contract", "The tracked contract and its objective", 4, 5],
  status: ["Connection & status", "Game connection, passphrase and help", 6, 6],
};
for (const [k, [name, about, w, hh]] of Object.entries(PANEL_WIDGETS)) {
  W[k] = { name, about, w, h: hh, opts: [], simple: PANEL_SIMPLE[k], make: (body, c, card, sub) => { const p = PANELS[k]({ body, sub, card }); return (f) => p.update(f); } };
}

// ================================================================ warnings
// Every active warning in one place, instead of banners over the page. Red before amber.
W.warnings = {
  name: "Warnings", about: "Missile, hits, hull, fuel, health, oxygen… red first", w: 4, h: 4,
  opts: [{ k: "clear", label: "Show “All clear” when there are none", type: "bool", def: true }],
  simple(f) {
    const l = warnings(f), top = l[0];
    return { k: "Warnings", v: top ? top.t : "All clear", word: true, cls: !top ? "g" : top.c === "r" ? "r" : "y", s: l.length > 1 ? "+" + (l.length - 1) + " more" : "", alert: !!top && top.c === "r" };
  },
  make(body, c, card, sub) {
    const list = h("div", { class: "warns" }), clear = h("div", { class: "wclear" }, h("i"), h("span", { text: "All clear" }));
    add(body, list, clear);
    let sig = null;
    return (f) => {
      const l = warnings(f), k = l.map((w) => w.t + w.c + (w.v || "")).join("|");
      clear.hidden = !!l.length || !c.clear;
      setText(sub, l.length > 1 ? String(l.length) : "");
      if (k === sig) return;
      sig = k;
      list.replaceChildren(...l.map((w) => h("div", { class: "warn " + w.c }, h("span", { class: "dot" }), h("span", { class: "wt", text: w.t }), w.v ? h("span", { class: "wv", text: w.v }) : null)));
    };
  },
};

// ================================================================ buttons
// Button styles: box (tile, icon above the name), line (a list, icon beside the name), compact (small, tight).
const BTN_STYLES = ["box", "line", "compact"];
const BTN_STYLE_LABELS = ["Box", "Line", "Compact"];
// Smallest width of one button in each style. A thin widget shows fewer columns, down to one.
const BTN_MIN = { box: 92, line: 150, compact: 76 };
const BTN_ROW = { box: 70, line: 50, compact: 42 };
function btnStyle(wd, c) { const st = c._style || (wd && wd.opts && wd.opts.style); return BTN_STYLES.includes(st) ? st : c.small ? "compact" : "box"; }
// Columns for the widget's shape: one for a vertical strip, all in one row for a horizontal strip.
function btnCols(wd, c, n) { const sh = shapeOf(wd); return sh === "v" ? 1 : sh === "h" ? Math.max(1, Math.min(12, n)) : c.cols; }
const BTN_SIMPLE = { _style: "compact", icons: false };
// Fewer columns when the card itself is thin. This uses the card's width on screen, which the text size
// does not change, so it can't flip back and forth.
function btnFitCols(card, grid, style, cols) {
  card._preFit = () => {
    const w = card.clientWidth - 24;
    const n = Math.max(1, Math.min(cols, Math.floor((w + 8) / (BTN_MIN[style] + 8))));
    const v = `repeat(${n}, minmax(0, 1fr))`;
    if (grid.style.gridTemplateColumns !== v) grid.style.gridTemplateColumns = v;
  };
}
function btnGrid(style, cols) {
  cols = clamp(cols, 1, 12);
  // A fixed number of columns: the fit-to-box sizing makes the buttons smaller in a thin widget instead.
  return h("div", { class: "g " + style + (style === "compact" ? " small" : ""), style: `grid-template-columns:repeat(${cols}, minmax(0, 1fr))` });
}
const styleOpt = { k: "style", label: "Style", type: "select", options: BTN_STYLES, labels: BTN_STYLE_LABELS, def: "box" };

// opts.actions: [{ a: action, l?: label, c?: colour, w?: 2 }]
W.buttons = {
  name: "Buttons", about: "Any game actions as touch buttons", w: 6, h: 4,
  opts: [
    styleOpt,
    { k: "cols", label: "Columns (fewer when the widget is thin)", type: "num", def: 4 },
    { k: "icons", label: "Show icons", type: "bool", def: true },
  ],
  title: () => "Buttons",
  simpleCfg: BTN_SIMPLE,
  make(body, c, card, sub) {
    const specs = (card._wd && card._wd.opts && card._wd.opts.actions) || [];
    const bcols = clamp(btnCols(card._wd, c, specs.reduce((a, s) => a + (s.w === 2 ? 2 : 1), 0)), 1, 12);
    const grid = btnGrid(btnStyle(card._wd, c), bcols);
    btnFitCols(card, grid, btnStyle(card._wd, c), bcols);
    const empty = h("div", { class: "empty" });
    const btns = specs.map((sp) => actionButton(sp, { icon: c.icons }));
    add(grid, btns.map((b) => b.el));
    add(body, grid, empty);
    return (f) => {
      btns.forEach((b) => b.update(f));
      const shown = btns.some((b) => !b.el.hidden);
      empty.hidden = shown; grid.hidden = !shown;
      if (!shown) setText(empty, !S.actions ? (S.actionsError ? "Buttons are off. Set Game Telemetry Actions to Yes in the game options." : "Waiting for the game's buttons…") : specs.length ? "The game offers none of these here." : "No buttons yet. Add some in Customise on the PC.");
      if (specs.some((s) => /^v_weapon/.test(s.a))) { const w = f && f.weapons; const l = (w && w.weapons) || []; setText(sub, w ? `${w.preset_name || ""} · ${l.filter((x) => x.ready_to_fire).length}/${l.length} ready` : ""); }
    };
  },
};

// ================================================================ emotes
// All 34 emotes in five groups. "tabs" shows one group at a time with tabs on top; "all" shows every emote;
// a group name pins that group, so several small emote widgets can sit on one page.
const EMOTE_SHOW = ["tabs", "all", ...EMOTE_GROUPS.map(([g]) => g)];
const EMOTE_SHOW_LABELS = ["Groups as tabs", "All emotes", ...EMOTE_GROUPS.map(([, n]) => "Only " + n)];
W.emotes = {
  name: "Emotes", about: "Emotes in six groups, with tabs", w: 6, h: 5,
  simpleCfg: BTN_SIMPLE,
  opts: [
    { k: "show", label: "Show", type: "select", options: EMOTE_SHOW, labels: EMOTE_SHOW_LABELS, def: "tabs" },
    styleOpt,
    { k: "cols", label: "Columns (fewer when the widget is thin)", type: "num", def: 4 },
    { k: "icons", label: "Show icons", type: "bool", def: true },
  ],
  title: (c) => { const g = EMOTE_GROUPS.find(([k]) => k === c.show); return g ? "Emotes · " + g[1] : c.show === "all" ? "Emotes · all" : "Emotes"; },
  make(body, c, card) {
    const style = btnStyle(card._wd, c);
    const groups = c.show === "tabs" || c.show === "all" ? EMOTE_GROUPS : EMOTE_GROUPS.filter(([k]) => k === c.show);
    const key = "emoteTab:" + ((card._wd && card._wd.id) || "");
    let cur = store.get(key, groups[0][0]);
    if (!groups.some(([k]) => k === cur)) cur = groups[0][0];
    const nMax = Math.max(...groups.map(([, , l]) => l.length));
    const ecols = clamp(btnCols(card._wd, c, c.show === "all" ? 34 : nMax), 1, 12);
    const grid = btnGrid(style, ecols);
    btnFitCols(card, grid, style, ecols);
    const empty = h("div", { class: "empty" });
    let btns = [];
    const fill = () => {
      const list = c.show === "tabs" ? groups.filter(([k]) => k === cur) : groups;
      btns = list.flatMap(([, , l]) => l).map((e) => actionButton({ a: "emote_" + e }, { icon: c.icons }));
      grid.replaceChildren(...btns.map((b) => b.el));
      btns.forEach((b) => b.update(S.frame));
    };
    let tabs = null;
    if (c.show === "tabs") {
      tabs = h("div", { class: "etabs" });
      const draw = () => tabs.replaceChildren(...groups.map(([k, n]) => {
        const b = h("button", { type: "button", class: k === cur ? "on" : "" }, c.icons ? iconEl(EMOTE_ICON[k], "cur") : null, h("span", { text: n }));
        b.addEventListener("click", () => { cur = k; store.set(key, k); draw(); fill(); });
        return b;
      }));
      draw();
    }
    fill();
    add(body, tabs, grid, empty);
    return (f) => {
      btns.forEach((b) => b.update(f));
      const shown = btns.some((b) => !b.el.hidden);
      empty.hidden = shown; grid.hidden = !shown;
      if (!shown) setText(empty, !S.actions ? (S.actionsError ? "Buttons are off. Set Game Telemetry Actions to Yes in the game options." : "Waiting for the game's buttons…") : "Emotes work on foot. The game offers none right now.");
    };
  },
};

// ================================================================ performance and components widgets
// Each widget: name, about, w/h defaults, opts (settings shown in Customise), make(card, cfg) -> update().
const NEED_DEBUG = "Turn on Game Telemetry Debug Info in the game options (Comms, FOIP, VR & Head Tracking).";
function emptyMsg(state) {
  if (S.status.state !== "connected") return "Game not connected";
  return state;
}


W.client = {
  pf: true,
  name: "Client FPS & frame times", about: "FPS, frame time, main, render and GPU time", w: 3, h: 5,
  opts: [
    { k: "fpsGood", label: "FPS good at or above", type: "num", def: 60 },
    { k: "fpsWarn", label: "FPS warning at or above", type: "num", def: 30 },
    { k: "bottleneck", label: "Show CPU / GPU bound hint", type: "bool", def: true },
    { k: "spark", label: "Show FPS graph", type: "bool", def: true },
    { k: "span", label: "Graph length (seconds)", type: "num", def: 120 },
    { k: "flash", label: "Flash when FPS is below warning", type: "bool", def: false },
  ],
  make(body, c, card, sub) {
    const big = h("div", { class: "big" }), num = h("span"), ft = h("span", { class: "ftsub" });
    big.append(num, h("small", { text: "fps" }), ft);
    const bars = {};
    const rows = ["main", "render", "gpu"].map((k) => {
      const i = h("i"), b = h("b");
      bars[k] = { i, b };
      return h("div", { class: "thr" }, h("span", { text: { main: "Main", render: "Render", gpu: "GPU" }[k] }), h("div", { class: "meter" }, i), b);
    });
    const bn = h("span", { class: "st" }), bnRow = h("div", { class: "h", style: "margin-top:6px" }, h("span", { text: "Bottleneck" }), bn);
    const spark = h("canvas", { class: "spark" });
    const empty = h("div", { class: "empty" });
    add(body, big, ...rows, c.bottleneck ? bnRow : null, c.spark ? spark : null, empty);
    return (f) => {
      const d = dbg();
      empty.hidden = !!d; big.hidden = !d; rows.forEach((r) => (r.hidden = !d)); bnRow.hidden = !d;
      if (!d) { setText(empty, emptyMsg(NEED_DEBUG)); card.classList.remove("alert"); if (c.spark) drawLine(spark, [], COLORS.blue, { span: c.span }); return; }
      const lv = level(d.fps, c.fpsGood, c.fpsWarn, true);
      setText(num, fmtN(d.fps)); setCls(num, lv); setText(ft, fmtN(d.frame_time_ms, 1) + " ms");
      const scale = Math.max(d.frame_time_ms || 0, d.main_thread_ms || 0, d.render_thread_ms || 0, d.gpu_ms || 0, 1);
      for (const k of ["main", "render", "gpu"]) {
        const v = { main: d.main_thread_ms, render: d.render_thread_ms, gpu: d.gpu_ms }[k];
        bars[k].i.style.width = v == null ? "0" : Math.min(100, (100 * v) / scale) + "%";
        bars[k].i.style.background = v != null && v >= 0.85 * d.frame_time_ms ? COLORS.y : COLORS.blue;
        setText(bars[k].b, v == null ? "n/a" : fmtN(v, 1) + " ms");
      }
      // The thread that takes most of the frame time is the one holding the frame rate back.
      const parts = [["GPU-bound", d.gpu_ms], ["CPU-bound (main)", d.main_thread_ms], ["CPU-bound (render)", d.render_thread_ms]].filter((p) => p[1] != null);
      parts.sort((a, b) => b[1] - a[1]);
      const top = parts[0];
      if (top && top[1] >= 0.8 * d.frame_time_ms) { setText(bn, top[0]); setCls(bn, "st y"); } else { setText(bn, "Balanced / frame-capped"); setCls(bn, "st g"); }
      if (c.spark) drawLine(spark, series("fps", c.span), COLORS[lv === "d" ? "blue" : lv] || COLORS.blue, { span: c.span, fill: true, marks: [c.fpsWarn] });
      card.classList.toggle("alert", !!c.flash && lv === "r");
    };
  },
};

W.vram = {
  pf: true,
  name: "Video memory", about: "VRAM used, budget, headroom and peak", w: 3, h: 5,
  opts: [
    { k: "warn", label: "Warning at % of budget", type: "num", def: 85 },
    { k: "crit", label: "Critical at % of budget", type: "num", def: 95 },
    { k: "unit", label: "Big number in", type: "select", def: "GB", options: ["GB", "MiB", "%"] },
    { k: "spark", label: "Show graph", type: "bool", def: false },
    { k: "span", label: "Graph length (seconds)", type: "num", def: 300 },
    { k: "flash", label: "Flash when critical", type: "bool", def: false },
  ],
  make(body, c, card, sub) {
    const big = h("div", { class: "big" }), num = h("span"), unit = h("small");
    big.append(num, unit);
    const bi = h("i"), bar = h("div", { class: "meter", style: "height:20px;margin:14px 0 6px" }, bi);
    const vals = {};
    const rows = [["used", "Used"], ["budget", "Budget"], ["head", "Headroom"], ["peak", "Peak this session"]].map(([k, l]) => { vals[k] = h("b"); return h("div", { class: "row" }, h("span", { text: l }), vals[k]); });
    const spark = h("canvas", { class: "spark" });
    const empty = h("div", { class: "empty" });
    add(body, big, bar, ...rows, c.spark ? spark : null, empty);
    return (f) => {
      const d = dbg(), v = d && d.vram;
      empty.hidden = !!v; [big, bar, ...rows].forEach((e) => (e.hidden = !v));
      if (!v) { setText(empty, emptyMsg(d ? "The renderer reports no video memory statistics." : NEED_DEBUG)); card.classList.remove("alert"); return; }
      const pct = v.budget_mb ? (100 * v.used_mb) / v.budget_mb : 0;
      const lv = pct >= c.crit ? "r" : pct >= c.warn ? "y" : "g";
      if (c.unit === "MiB") { setText(num, fmtN(v.used_mb)); setText(unit, "/ " + fmtN(v.budget_mb) + " MiB"); }
      else if (c.unit === "%") { setText(num, fmtN(pct)); setText(unit, "% of budget"); }
      else { setText(num, fmtN(v.used_mb / 1024, 1)); setText(unit, "/ " + fmtN(v.budget_mb / 1024, 1) + " GB"); }
      setCls(num, lv);
      bi.style.width = Math.min(100, pct) + "%";
      bi.style.background = lv === "g" ? "linear-gradient(90deg,#3fc6ff,#5fe39a)" : COLORS[lv];
      setText(vals.used, fmtN(v.used_mb) + " MiB"); setText(vals.budget, fmtN(v.budget_mb) + " MiB");
      const head = v.budget_mb - v.used_mb;
      setText(vals.head, fmtN(head) + " MiB (" + fmtN(100 - pct) + "%)"); setCls(vals.head, lv);
      const last = S.history[S.history.length - 1];
      setText(vals.peak, fmtN(Math.max(last ? last.vramPeak || 0 : 0, v.used_mb)) + " MiB");
      if (c.spark) drawLine(spark, series("vram", c.span), COLORS.g, { span: c.span, fill: true });
      card.classList.toggle("alert", !!c.flash && lv === "r");
    };
  },
};

W.network = {
  pf: true,
  name: "Network", about: "Ping, packet loss, download and upload", w: 3, h: 5,
  opts: [
    { k: "pingGood", label: "Ping good up to (ms)", type: "num", def: 80 },
    { k: "pingWarn", label: "Ping warning up to (ms)", type: "num", def: 150 },
    { k: "lossWarn", label: "Packet loss warning from (%)", type: "num", def: 0.5 },
    { k: "lossBad", label: "Packet loss bad from (%)", type: "num", def: 2 },
    { k: "spark", label: "Show ping graph", type: "bool", def: true },
    { k: "span", label: "Graph length (seconds)", type: "num", def: 120 },
    { k: "flash", label: "Flash when ping or loss is bad", type: "bool", def: false },
  ],
  make(body, c, card, sub) {
    const big = h("div", { class: "big" }), num = h("span");
    big.append(num, h("small", { text: "ms ping" }));
    const spark = h("canvas", { class: "spark", style: "margin:8px 0" });
    const vals = {};
    const rows = [["loss", "Packet loss"], ["in", "Download"], ["out", "Upload"]].map(([k, l]) => { vals[k] = h("b"); return h("div", { class: "row" }, h("span", { text: l }), vals[k]); });
    const empty = h("div", { class: "empty" });
    add(body, big, c.spark ? spark : null, ...rows, empty);
    return (f) => {
      const head = sub;
      const d = dbg(), n = d && d.network;
      empty.hidden = !!n; [big, spark, ...rows].forEach((e) => (e.hidden = !n));
      if (!n) { setText(empty, emptyMsg(d ? "Not connected to a game server." : NEED_DEBUG)); setText(head, ""); card.classList.remove("alert"); return; }
      const lp = level(n.ping_ms, c.pingGood, c.pingWarn, false);
      const ll = n.packet_loss_percent >= c.lossBad ? "r" : n.packet_loss_percent >= c.lossWarn ? "y" : "g";
      const worst = [lp, ll].includes("r") ? "r" : [lp, ll].includes("y") ? "y" : "g";
      setText(num, fmtN(n.ping_ms)); setCls(num, lp);
      setText(vals.loss, fmtN(n.packet_loss_percent, 1) + " %"); setCls(vals.loss, ll);
      setText(vals.in, rate(n.bits_per_second_in)); setText(vals.out, rate(n.bits_per_second_out));
      setText(head, "● " + { g: "good", y: "fair", r: "poor" }[worst]); setCls(head, "st " + worst);
      if (c.spark) drawLine(spark, series("ping", c.span), COLORS[lp], { span: c.span, marks: [c.pingWarn] });
      card.classList.toggle("alert", !!c.flash && worst === "r");
    };
  },
};

W.server = {
  pf: true,
  name: "Game server performance", about: "Server FPS, frame times and hitches", w: 3, h: 5,
  opts: [
    { k: "fpsGood", label: "Server FPS good at or above", type: "num", def: 25 },
    { k: "fpsWarn", label: "Server FPS warning at or above", type: "num", def: 10 },
    { k: "hitchMin", label: "Count new hitches over (minutes)", type: "num", def: 5 },
    { k: "spark", label: "Show server FPS graph", type: "bool", def: true },
    { k: "span", label: "Graph length (seconds)", type: "num", def: 300 },
    { k: "alertBelow", label: "Flash when server FPS is below (0 = off)", type: "num", def: 5 },
  ],
  make(body, c, card, sub) {
    const big = h("div", { class: "big" }), num = h("span");
    big.append(num, h("small", { text: "server fps" }));
    const spark = h("canvas", { class: "spark", style: "margin:8px 0" });
    const vals = {};
    const rows = [["ft", "Frame time min / max"], ["hitch", "Hitches (reported)"], ["recent", "New hitches, last " + c.hitchMin + " min"]].map(([k, l]) => { vals[k] = h("b"); return h("div", { class: "row" }, h("span", { text: l }), vals[k]); });
    const empty = h("div", { class: "empty" });
    add(body, big, c.spark ? spark : null, ...rows, empty);
    return (f) => {
      const head = sub;
      const d = dbg(), s = d && d.server;
      empty.hidden = !!s; [big, spark, ...rows].forEach((e) => (e.hidden = !s));
      if (!s) { setText(empty, emptyMsg(!d ? NEED_DEBUG : !d.network ? "Not connected to a game server." : "Waiting for the server to report its statistics.")); setText(head, ""); card.classList.remove("alert"); return; }
      const lv = level(s.fps, c.fpsGood, c.fpsWarn, true);
      setText(num, fmtN(s.fps, s.fps < 10 ? 1 : 0)); setCls(num, lv);
      setText(head, "● " + { g: "healthy", y: "strained", r: "struggling" }[lv]); setCls(head, "st " + lv);
      setText(vals.ft, fmtN(s.min_frame_time_ms) + " / " + fmtN(s.max_frame_time_ms) + " ms"); setCls(vals.ft, level(s.max_frame_time_ms, 100, 250, false));
      setText(vals.hitch, fmtN(s.hitch_count));
      const recent = hist(c.hitchMin * 60).reduce((a, x) => a + (x.dh || 0), 0);
      setText(vals.recent, "+" + recent); setCls(vals.recent, recent === 0 ? "g" : recent < 5 ? "y" : "r");
      if (c.spark) drawLine(spark, series("sfps", c.span), COLORS[lv], { span: c.span, fill: true, zero: true, marks: [c.fpsWarn] });
      card.classList.toggle("alert", c.alertBelow > 0 && s.fps < c.alertBelow);
    };
  },
};

W.history = {
  pf: true,
  name: "History graph", about: "Stacked graphs of any numbers over time", w: 6, h: 6,
  opts: [
    { k: "series", label: "Show", type: "multi", def: ["fps", "sfps", "ping"], options: Object.keys(FIELDS) },
    { k: "span", label: "Length (minutes)", type: "select", def: 15, options: [5, 15, 30, 60] },
  ],
  make(body, c, card, sub) {
    const lanes = h("div", { class: "lanes" });
    const items = (c.series || []).filter((k) => FIELDS[k]).map((k) => {
      const F = FIELDS[k], cv = h("canvas", { class: "chart" }), now = h("b", { class: "mono" }), rng = h("span");
      lanes.append(h("div", { class: "lane" }, h("div", { class: "lh" }, h("span", { style: "color:" + F.color, text: F.label }), h("span", {}, rng, "  ", now)), cv));
      return { k, F, cv, now, rng };
    });
    const empty = h("div", { class: "empty" });
    add(body, items.length ? lanes : null, empty);
    let lastDraw = 0;
    return (f) => {
      const head = sub;
      setText(head, "last " + c.span + " min");
      const has = S.history.length > 1;
      empty.hidden = has && items.length; lanes.hidden = !has;
      if (!items.length) return setText(empty, "Pick what to show in Customise.");
      if (!has) return setText(empty, emptyMsg(NEED_DEBUG));
      if (Date.now() - lastDraw < 900) return;
      lastDraw = Date.now();
      for (const it of items) {
        const r = drawLine(it.cv, series(it.k, c.span * 60), it.F.color, { span: c.span * 60, guides: true, marks: [it.F.warn] });
        const v = it.F.live(dbg());
        setText(it.now, v == null ? "—" : fmtN(v, it.F.dec) + " " + it.F.unit);
        setText(it.rng, r ? fmtN(r.lo, it.F.dec) + "–" + fmtN(r.hi, it.F.dec) : "");
      }
    };
  },
};

const SYSTEMS = [
  ["powerplants", "Power plant", "pwr"], ["engines", "Engines / thrusters", "thr"], ["weapons", "Weapons", "wpn"],
  ["shield_generators", "Shield generators", "shld"], ["shield_emitters", "Shield emitters", null], ["coolers", "Coolers", "cool"],
  ["sensors", "Sensors / radar", "radr"], ["life_support", "Life support", null], ["gravity_generators", "Gravity generators", null],
];
const ANN = {
  ANNUNCIATOR_STATE_NOMINAL: ["ok", "g"], ANNUNCIATOR_STATE_OFF: ["off", "d"], ANNUNCIATOR_STATE_MINOR_FLASHING: ["minor (flashing)", "y"],
  ANNUNCIATOR_STATE_MINOR_ON: ["minor", "y"], ANNUNCIATOR_STATE_MAJOR_FLASHING: ["MAJOR (flashing)", "r"], ANNUNCIATOR_STATE_MAJOR_ON: ["MAJOR", "r"],
};
const QT = { QUANTUM_TRAVEL_STATE_OFF: "Off", QUANTUM_TRAVEL_STATE_IDLE: "Idle", QUANTUM_TRAVEL_STATE_ALIGNING: "Spooling", QUANTUM_TRAVEL_STATE_TRAVELING: "Travelling", QUANTUM_TRAVEL_STATE_COOLDOWN: "Cooldown" };
const POWER_BTNS = [["v_power_toggle"], ["v_power_toggle_thrusters"], ["v_power_toggle_weapons"], ["v_power_toggle_shields"]];

function powerButtons() {
  const btns = POWER_BTNS.map(([a]) => actionButton({ a }));
  const el = h("div", { class: "g small", style: "grid-template-columns:repeat(4,minmax(0,1fr));flex:none;margin-top:8px" }, btns.map((b) => b.el));
  return { el, upd: (f) => btns.forEach((b) => b.update(f)) };
}

W.components = {
  pf: true, stack: 280,
  name: "Components & power", about: "Each weapon, system power, warnings, quantum, countermeasures", w: 6, h: 7,
  opts: [
    { k: "systems", label: "Show systems", type: "bool", def: true },
    { k: "weapons", label: "Show weapons", type: "bool", def: true },
    { k: "cm", label: "Show countermeasures", type: "bool", def: true },
    { k: "buttons", label: "Show power buttons", type: "bool", def: true },
  ],
  make(body, c, card, sub) {
    const grid = h("div", { class: "comp" });
    const sysT = h("table"), wpnT = h("table"), cmT = h("table");
    const wpnHead = h("div", { class: "subh" });
    const left = h("div", {}, h("div", { class: "subh", text: "Systems" }), sysT);
    const right = h("div", {}, wpnHead, wpnT, !c.cm ? null : h("div", { class: "subh", style: "margin-top:10px", text: "Countermeasures" }), !c.cm ? null : cmT);
    if (c.systems) grid.append(left);
    if (c.weapons || c.cm) grid.append(right);
    if (!c.weapons) { wpnHead.hidden = true; wpnT.hidden = true; }
    const pb = powerButtons();
    const empty = h("div", { class: "empty" });
    add(body, empty, grid, c.buttons ? pb.el : null);
    // Rows are rebuilt only when the list of things changes.
    let sysKey = "", wpnKey = "", cmKey = "";
    const sysCells = [];
    for (const [k, label] of SYSTEMS) { const st = h("td"), inf = h("td", { class: "d" }); sysCells.push({ k, st, inf }); sysT.append(h("tr", {}, h("td", { class: "n", text: label }), st, inf)); }
    const qSt = h("td"), qInf = h("td", { class: "d" });
    sysT.append(h("tr", {}, h("td", { class: "n", text: "Quantum drive" }), qSt, qInf));
    let wpnCells = [];
    return (f) => {
      const head = sub;
      const v = get(S.frame, "vehicle.state"), wp = S.frame && S.frame.weapons;
      const show = !!v;
      empty.hidden = show; grid.hidden = !show; pb.el.hidden = !show;
      pb.upd(S.frame);
      if (!v) { setText(empty, emptyMsg("Not in a vehicle seat. Sit in a ship to see its components.")); setText(head, ""); return; }
      setText(head, v.name || "");
      const p = v.power || {}, a = v.annunciators || {};
      for (const s of sysCells) {
        const on = p[s.k];
        setText(s.st, !v.power ? "● unknown" : on ? "● On" : "● Off"); setCls(s.st, !v.power ? "d" : on ? "g" : "r");
        const ak = SYSTEMS.find((x) => x[0] === s.k)[2];
        const an = ak && ANN[a[ak]];
        let info = an ? ak.toUpperCase() + " " + an[0] : "";
        if (s.k === "shield_generators" && v.shields) info += (info ? " · " : "") + fmtN(v.shields.level * 100) + "%";
        setText(s.inf, info); setCls(s.inf, an ? an[1] : "d");
      }
      const q = v.quantum_travel;
      const qOff = q && q.state === "QUANTUM_TRAVEL_STATE_OFF";
      setText(qSt, !q ? "● unknown" : qOff ? "● Off" : "● On"); setCls(qSt, !q ? "d" : qOff ? "r" : "g");
      const qa = ANN[a.qdrv];
      setText(qInf, [q ? QT[q.state] || "" : "", get(v, "flight.instruments.quantum_fuel") != null ? "fuel " + fmtN(get(v, "flight.instruments.quantum_fuel") * 100) + "%" : "", qa && qa[1] !== "g" ? "QDRV " + qa[0] : ""].filter(Boolean).join(" · "));
      setCls(qInf, qa ? (qa[1] === "g" ? "d" : qa[1]) : "d");
      // weapons
      const list = (wp && wp.weapons) || [];
      setText(wpnHead, "Weapons" + (wp && wp.preset_name ? " · preset “" + wp.preset_name + "”" : "") + " (" + list.length + ")");
      const key = list.map((w) => w.name).join("|");
      if (key !== wpnKey) {
        wpnKey = key;
        wpnT.replaceChildren(h("tr", {}, h("th", { text: "Name" }), h("th", { text: "Power" }), h("th", { text: "Ready" }), h("th", { text: "In preset" })));
        wpnCells = list.map((w) => { const pw = h("td"), rd = h("td"), pr = h("td"); wpnT.append(h("tr", {}, h("td", { class: "n", text: w.name || "(unnamed)" }), pw, rd, pr)); return { pw, rd, pr }; });
        if (!list.length) wpnT.append(h("tr", {}, h("td", { class: "d", colspan: 4, text: "This seat reports no weapons." })));
      }
      list.forEach((w, i) => {
        const cl = wpnCells[i]; if (!cl) return;
        setText(cl.pw, w.is_powered ? "● Powered" : "● No power"); setCls(cl.pw, w.is_powered ? "g" : "r");
        setText(cl.rd, w.ready_to_fire ? "Ready" : w.is_powered ? "Not ready" : "—"); setCls(cl.rd, w.ready_to_fire ? "" : "y");
        setText(cl.pr, w.contained_in_preset ? "✓" : "");
      });
      const cms = (wp && wp.countermeasures) || [];
      const ck = cms.map((x) => x.type + ":" + x.amount).join("|");
      if (ck !== cmKey) {
        cmKey = ck;
        cmT.replaceChildren(...(cms.length ? cms.map((x) => h("tr", {}, h("td", { class: "n", text: { COUNTERMEASURE_TYPE_DECOY: "Decoys (flares)", COUNTERMEASURE_TYPE_NOISE: "Noise (chaff)" }[x.type] || x.type }), h("td", { class: "mono", text: x.amount }))) : [h("tr", {}, h("td", { class: "d", text: "None reported." }))]));
      }
    };
  },
};

W.shard = {
  pf: true,
  name: "Shard & universe clock", about: "Shard name, game state and in-game time", w: 3, h: 3, opts: [],
  make(body, c, card, sub) {
    const vals = {};
    const rows = [["shard", "Shard"], ["clock", "Universe time"], ["state", "Game"]].map(([k, l]) => { vals[k] = h("b"); return h("div", { class: "row" }, h("span", { text: l }), vals[k]); });
    add(body, ...rows);
    return (f) => {
      const d = dbg(), g = S.frame && S.frame.game;
      setText(vals.shard, d ? d.shard_name || d.shard_id || "none" : "—");
      setText(vals.clock, d && d.universe_time_unix_ms ? new Date(d.universe_time_unix_ms).toISOString().replace("T", " ").slice(0, 16) : "—");
      setText(vals.state, !g ? "—" : g.menu_open ? "Menu open" : { GAME_STATE_FRONT_END: "Main menu", GAME_STATE_LOADING: "Loading", GAME_STATE_IN_GAME: "In game" }[g.state] || g.state);
    };
  },
};

W.value = {
  pf: true,
  name: "Single value", about: "One big number, any field", w: 2, h: 3,
  opts: [
    { k: "field", label: "Field", type: "select", def: "sfps", options: Object.keys(FIELDS) },
    { k: "label", label: "Label (blank = field name)", type: "text", def: "" },
    { k: "good", label: "Good threshold (blank = field default)", type: "text", def: "" },
    { k: "warn", label: "Warning threshold (blank = field default)", type: "text", def: "" },
    { k: "spark", label: "Show graph", type: "bool", def: true },
    { k: "span", label: "Graph length (seconds)", type: "num", def: 120 },
    { k: "flash", label: "Flash when bad", type: "bool", def: false },
  ],
  make(body, c, card, sub) {
    const F = FIELDS[c.field] || FIELDS.fps;
    const big = h("div", { class: "big" }), num = h("span");
    big.append(num, h("small", { text: F.unit }));
    const spark = h("canvas", { class: "spark", style: "margin-top:8px" });
    add(body, big, c.spark ? spark : null);
    const good = c.good === "" ? F.good : Number(c.good), warn = c.warn === "" ? F.warn : Number(c.warn);
    return (f) => {
      const head = sub;
      setText(head, "");
      const v = F.live(dbg());
      const lv = good == null || warn == null ? "" : level(v, good, warn, !!F.high);
      setText(num, fmtN(v, F.dec)); setCls(num, lv);
      if (c.spark) drawLine(spark, series(c.field, c.span), COLORS[lv] || F.color, { span: c.span, fill: true });
      card.classList.toggle("alert", !!c.flash && lv === "r");
    };
  },
  title: (c) => c.label || (FIELDS[c.field] || FIELDS.fps).label,
};


// Simple versions of the performance widgets.
const dbgNeed = (d, x) => (!d ? { k: "", v: "—", s: "Debug info off", cls: "d" } : !x ? { v: "—", cls: "d" } : null);
W.client.simple = (f, c) => { const d = dbg(); return dbgNeed(d, d && d.fps != null) || { k: "Client FPS", v: fmtN(d.fps), u: "fps", s: fmtN(d.frame_time_ms, 1) + " ms", cls: level(d.fps, c.fpsGood, c.fpsWarn, true) }; };
W.vram.simple = (f, c) => { const d = dbg(), v = d && d.vram; if (dbgNeed(d, v)) return Object.assign(dbgNeed(d, v), { k: "VRAM" }); const p = v.budget_mb ? (100 * v.used_mb) / v.budget_mb : 0; return { k: "VRAM", v: fmtN(p), u: "%", s: fmtN(v.used_mb / 1024, 1) + " / " + fmtN(v.budget_mb / 1024, 1) + " GB", cls: p >= c.crit ? "r" : p >= c.warn ? "y" : "g" }; };
W.network.simple = (f, c) => { const d = dbg(), n = d && d.network; if (dbgNeed(d, n)) return Object.assign(dbgNeed(d, n), { k: "Ping" }); return { k: "Ping", v: fmtN(n.ping_ms), u: "ms", s: n.packet_loss_percent != null ? "loss " + fmtN(n.packet_loss_percent, 1) + "%" : "", cls: level(n.ping_ms, c.pingGood, c.pingWarn, false) }; };
W.server.simple = (f, c) => { const d = dbg(), s = d && d.server; if (dbgNeed(d, s)) return Object.assign(dbgNeed(d, s), { k: "Server" }); const lv = level(s.fps, c.fpsGood, c.fpsWarn, true); return { k: "Server FPS", v: fmtN(s.fps, s.fps < 10 ? 1 : 0), u: "fps", s: lv === "g" ? "smooth" : lv === "y" ? "slow" : "struggling", cls: lv, alert: c.alertBelow > 0 && s.fps < c.alertBelow }; };
W.shard.simple = () => { const d = dbg(); return { k: "Universe time", v: d && d.universe_time_unix_ms ? new Date(d.universe_time_unix_ms).toISOString().slice(11, 16) : "—", s: d ? d.shard_name || "" : "" }; };
W.components.simple = () => { const v = get(S.frame, "vehicle.state"); if (!v || !v.power) return { k: "Power", v: "—", s: v ? "" : "Not in a seat", cls: "d" }; const off = SYSTEMS.filter(([k]) => v.power[k] === false).map(([, n]) => n); return { k: "Power", v: off.length ? off.length + " off" : "All on", word: true, s: off.join(", "), cls: off.length ? "y" : "g" }; };

// ================================================================ emote wheels
// One wheel per emote group, or all groups (tap the centre to switch group). Tap a slice to emote.
W.wheel = {
  round: true,
  name: "Emote wheel", about: "Emotes as a reaction wheel", w: 3, h: 4,
  opts: [{ k: "group", label: "Group", type: "select", options: ["all", ...EMOTE_GROUPS.map(([g]) => g)], labels: ["All groups (tap the centre to switch)", ...EMOTE_GROUPS.map(([, n]) => n)], def: "all" }],
  title: (c) => { const g = EMOTE_GROUPS.find(([k]) => k === c.group); return g ? g[1] : "Emotes"; },
  make(body, c, card) {
    const NS = "http://www.w3.org/2000/svg", mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const key = "wheel:" + ((card._wd && card._wd.id) || "");
    let gi = Math.max(0, EMOTE_GROUPS.findIndex(([k]) => k === (c.group === "all" ? store.get(key, "hello") : c.group)));
    const svg = mk("svg", { viewBox: "0 0 240 240", class: "wheel" });
    const empty = h("div", { class: "empty" });
    add(body, svg, empty);
    let slices = [];
    const draw = () => {
      const [, name, list] = EMOTE_GROUPS[gi];
      svg.replaceChildren();
      const R = 116, r = 46, cx = 120, cy = 120, N = list.length, pt = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
      slices = list.map((e, i) => {
        const a0 = (i / N) * 2 * Math.PI - Math.PI / 2 - Math.PI / N, a1 = a0 + (2 * Math.PI) / N, [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r), [x3, y3] = pt(a0, r), [tx, ty] = pt(a0 + Math.PI / N, (R + r) / 2);
        const a = "emote_" + e;
        const g = mk("g", { class: "sl" });
        g.append(mk("path", { d: `M${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 0 0 ${x3} ${y3}Z` }));
        const t = mk("text", { x: tx, y: ty + 4, "text-anchor": "middle" }); t.textContent = actionLabel(a); g.append(t);
        g.addEventListener("click", async () => {
          if (g.classList.contains("off")) return;
          g.classList.add("busy");
          const res = await trigger(a, 0);
          g.classList.remove("busy"); g.classList.add(res.status === "OK" ? "ok" : "bad");
          if (res.status !== "OK") toast(actionLabel(a) + ": " + (RESULT_TEXT[res.status] || res.status), "warn", 2200);
          setTimeout(() => g.classList.remove("ok", "bad"), 900);
        });
        svg.append(g);
        return { g, a };
      });
      const mid = mk("g", { class: "mid" + (c.group === "all" ? " sw" : "") });
      mid.append(mk("circle", { cx, cy, r: r - 6 }));
      const t = mk("text", { x: cx, y: cy + (c.group === "all" ? 0 : 5), "text-anchor": "middle" }); t.textContent = name; mid.append(t);
      if (c.group === "all") { const t2 = mk("text", { x: cx, y: cy + 16, "text-anchor": "middle", class: "hint" }); t2.textContent = (gi + 1) + " / " + EMOTE_GROUPS.length + " ›"; mid.append(t2); }
      if (c.group === "all") mid.addEventListener("click", () => { gi = (gi + 1) % EMOTE_GROUPS.length; store.set(key, EMOTE_GROUPS[gi][0]); draw(); upd(); });
      svg.append(mid);
    };
    const upd = () => {
      let any = false;
      for (const s of slices) { const on = S.actionMap.has(s.a) && S.wsOpen; any = any || on; s.g.classList.toggle("off", !on); }
      empty.hidden = any || !S.actions; svg.classList.toggle("dimmed", !any);
      if (!any) setText(empty, "Emotes work on foot. The game offers none right now.");
    };
    draw();
    return upd;
  },
};
