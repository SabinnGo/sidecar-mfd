// Sidecar MFD page, part 5: the top bar, tabs, linking with a 4-digit code, and the connection.
"use strict";

// ================================================================ building blocks for the tabs
function panel(title, cls = "") {
  const sub = h("span", { class: "sub" }), body = h("div", { class: "pb" });
  const el = h("section", { class: "panel " + cls }, h("div", { class: "h" }, title, sub), body);
  return { el, body, sub };
}
const rows = (l) => l.map(([k, v]) => `<div class="row"><span>${k}</span><b>${esc(v)}</b></div>`).join("");
const webview = window.chrome && window.chrome.webview;
let HOSTWIN = null; // state of this touch window, from SidecarMFD.exe
function hostCmd(cmd) { if (webview) webview.postMessage({ cmd }); }

// This screen's id: touch windows get theirs from the app, the PC browser makes one up once.
function localId() {
  if (PANEL_ID) return PANEL_ID;
  let id = store.get("pcId", null);
  if (!id || !/^pc-[\w-]{4,40}$/.test(id)) { id = "pc-" + uid() + uid(); store.set("pcId", id); }
  return id;
}

// ================================================================ main tab: this screen's layout for the game mode
function mainTab(page) {
  const m = $("main");
  const wrap = h("div", { class: "lay" });
  const cs = getComputedStyle(m);
  const w = m.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), hh = m.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const r = drawLayout(wrap, page, { width: w, height: hh, gap: w < 900 ? 8 : 12 });
  if (!page.widgets.length) wrap.append(h("div", { class: "empty", text: "This page is empty. Add widgets in Customise ✎ on the PC." }));
  return { el: wrap, fit: r.fit, parts: r.tiles.map((t) => ({ update: (f) => { try { t.upd(f); } catch (e) { console.error(e); } } })) };
}

// ================================================================ all widgets
// Every widget in every version and shape, live, on one scrolling page, to see which ones earn their place.
const GALLERY_TYPES = [
  ["Buttons & emotes", ["buttons", "emotes", "wheel"]],
  ["Game info", ["warnings", "defence", "ship", "qt", "op", "guns", "you", "vitals", "where", "contract", "status"]],
  ["Performance", ["client", "vram", "network", "server", "history", "components", "shard", "value"]],
];
// Where each version sits in a 24-column band, 9 rows high: Full on the left, Simple on the right.
const GALLERY_SLOTS = [
  ["Full", "sq", 0, 0, 5, 9], ["Full", "v", 5, 0, 3, 9], ["Full", "h", 8, 0, 9, 4],
  ["Simple", "h", 8, 5, 9, 4], ["Simple", "sq", 17, 0, 4, 5], ["Simple", "v", 21, 0, 3, 9],
];
const SHAPE_NAME = { sq: "Square", v: "Vertical", h: "Horizontal" };
function galleryTab() {
  const m = $("main");
  const w = m.clientWidth - 2 * parseFloat(getComputedStyle(m).paddingLeft || 0) - 14;
  const rows = 9, gap = 8, rowH = w < 900 ? 24 : 32, hh = rows * rowH + (rows - 1) * gap;
  const el = h("div", { class: "scr scroll gal" }, h("p", { class: "muted", text: "Every widget in every version and shape, with live data. Full versions are on the left, Simple versions on the right. Tell Claude which ones to drop." }));
  const tiles = [], fits = [];
  let n = 0;
  const groups = [...GALLERY_TYPES, ...ADDON.groups];
  for (const [g, types] of groups) {
    el.append(h("h2", { class: "gal-g", text: g }));
    for (const t of types) {
      const def = W[t];
      if (!def) continue;
      n++;
      const opts = t === "buttons" ? { ...acts("v_ifcs_vector_decoupling_toggle", "v_ifcs_speed_limiter_toggle", "v_ifcs_proximity_assist_toggle", "v_lights", "v_power_toggle", "v_invoke_ping"), cols: 3 } : t === "wheel" ? { group: "all" } : {};
      const slots = def.round ? [["Full", "sq", 0, 0, 5, 9]] : GALLERY_SLOTS.filter(([v]) => v === "Full" || hasSimple(def));
      const widgets = slots.map(([v, sh, x, y, ww, h2], i) => ({ id: "gal:" + t + ":" + i, type: t, x, y, w: ww, h: h2, opts: { ...opts, shape: sh, simple: v === "Simple" }, title: def.round ? def.name : v + " · " + SHAPE_NAME[sh] }));
      const host = h("div", { class: "gal-band", style: `height:${hh}px` });
      el.append(h("div", { class: "gal-h" }, h("b", { text: n + ". " + def.name }), h("span", { class: "muted small", text: " " + (def.about || "") })), host);
      const r = drawLayout(host, { rows, widgets }, { width: w, height: hh, gap });
      tiles.push(...r.tiles); if (r.fit) fits.push(r.fit);
    }
  }
  return { el, fit: () => fits.forEach((f) => f()), parts: tiles.map((t) => ({ update: (f) => { try { t.upd(f); } catch (e) { console.error(e); } } })) };
}

// ================================================================ top bar
function screenName(screen) {
  if (screen === "station") return STATION_MODES[get(S.frame, "actor.state.operator_mode")] || "Station";
  return SCREENS[screen];
}
function renderTop(screen, detected) {
  const f = S.frame;
  const pages = myPages(), manual = pages.filter((p) => p.show === "manual");
  const picked = S.lock.startsWith("page:") ? pages.find((p) => p.id === S.lock.slice(5)) : null;
  setText($("scr"), (S.tab === "main" ? (picked ? picked.name : screenName(screen)) : { settings: "Settings", customise: "Customise", gallery: "All widgets" }[S.tab]).toUpperCase());
  const lockBtn = $("lock");
  lockBtn.hidden = S.tab !== "main";
  const lockKey = S.lock === "auto" ? "a" : "l";
  if (lockBtn.dataset.k !== lockKey) {
    lockBtn.dataset.k = lockKey;
    lockBtn.replaceChildren(...(lockKey === "a" ? ["AUTO ▾"] : [iconEl("ui_lock", "cur"), "LOCKED ▾"]));
  }
  lockBtn.classList.toggle("locked", S.lock !== "auto");
  const v = get(f, "vehicle.state"), st = get(f, "actor.state") || {};
  setText($("ship"), v ? [v.name || v.class_name, st.seat_name].filter(Boolean).join(" · ") : st.player_name || "");
  // Your own pages show as buttons when you tap them; tap the lit one again to go back to following the game.
  // The Combat / Quantum / Mining switch was taken out: those pages follow the ship's mode by themselves.
  const seg = $("seg");
  const ids = manual.map((p) => "page:" + p.id);
  seg.hidden = !(S.tab === "main" && ids.length);
  if (!seg.hidden) {
    if (seg.dataset.ids !== ids.join()) {
      seg.dataset.ids = ids.join();
      seg.replaceChildren(...ids.map((id) => h("button", { "data-s": id, onclick: () => setLock(S.lock === id ? "auto" : id) },
        id.startsWith("page:") ? iconEl("ui_page", "cur") : null, h("span", { class: "t" }))));
    }
    for (const b of seg.children) {
      const id = b.dataset.s, pg = id.startsWith("page:") ? manual.find((p) => "page:" + p.id === id) : null;
      setText(b.querySelector(".t"), (pg ? pg.name : id === "station" ? STATION_MODES[st.operator_mode] || "Mining" : SCREENS[id]).toUpperCase());
      const on = pg ? S.lock === id : !picked && id === screen;
      const c = (on ? "on" : "") + (S.lock !== "auto" && id === detected ? " det" : "");
      if (b.className !== c) b.className = c;
    }
  }
  const pills = [];
  if (S.mock) pills.push(["DEMO", "a"]);
  if (S.me && S.me.name && (S.local || PANEL_ID)) pills.push([S.me.name, "d"]);
  if (v && v.master_mode) pills.push([fmt.word(v.master_mode.mode, "VEHICLE_MASTER_MODE_") + (v.master_mode.spooled ? " · spooled" : " · spooling"), "i"]);
  addonTop();
  setHtml($("pills"), pills.map(([t, c]) => `<span class="pill ${c}">${esc(t)}</span>`).join(""));
}
// ================================================================ stats bar (on top of every page)
// The game reports the shard but not its region; the region is read from the shard's name when it says.
const REGIONS = [[/\buse\d|us-?east/i, "US East"], [/\busw\d|us-?west/i, "US West"], [/\beuw\d|eu-?west/i, "EU West"], [/\beuc\d|eu-?central/i, "EU Central"],
  [/\beun\d|eu-?north/i, "EU North"], [/\bapse2|sydney|australia/i, "Australia"], [/\bapse1|singapore/i, "Asia"], [/\bapne\d|tokyo/i, "Japan"], [/\bsae\d|sa-?east/i, "South America"], [/\bcac\d|canada/i, "Canada"]];
function shardRegion(...names) {
  const t = names.filter(Boolean).join(" ").replace(/_/g, " ");
  const r = REGIONS.find(([re]) => re.test(t));
  return r ? r[1] : "";
}
// Fleet, from the Fleet addon's own messages (nothing shows without it): a rescue call comes first,
// then an event you're in, then how many of your org are visible.
const FLEET = { status: null, roster: null, org: null };
Sidecar.onAddon("fleet", (m) => {
  if (m.k === "all") { FLEET.status = m.status; FLEET.roster = m.roster; FLEET.org = m.org; }
  else if (m.k === "status") { FLEET.status = m.status; if (m.status.state !== "connected") { FLEET.roster = null; FLEET.org = null; } }
  else if (m.k === "roster") FLEET.roster = m.roster;
  else if (m.k === "org") FLEET.org = m.org;
});
function fleetChips() {
  const st = FLEET.status;
  if (!st || !st.joined || st.state !== "connected") return [];
  const out = [], me = st.you, org = FLEET.org || {};
  const sos = (org.beacons || []).filter((b) => b.mid !== me);
  if (sos.length) { const b = sos[0], loc = b.loc && b.loc.length ? b.loc[b.loc.length - 1].n || b.loc[b.loc.length - 1].id : ""; out.push(["⚑ Rescue: " + b.name + (loc ? " · " + loc : "") + (sos.length > 1 ? "  +" + (sos.length - 1) : ""), "r"]); }
  const ev = (org.events || []).find((e) => !e.closed && e.att && e.att[me] && !e.att[me].left);
  if (ev) out.push([ev.name + (ev.ready ? " · ready check" : ev.rally ? " · rally" : ""), ev.ready ? "a" : ""]);
  out.push(["Fleet " + ((FLEET.roster && FLEET.roster.count) || 0) + " online" + (st.visible ? "" : " · you're hidden"), ""]);
  return out.slice(0, 2);
}
const SB = {};
function statBar(f) {
  const el = $("statbar");
  const show = S.tab === "main" && S.statbar && !document.body.classList.contains("editing");
  if (el.hidden === show) { el.hidden = !show; }
  if (!show) return;
  if (!SB.fps) {
    const item = (k, label) => { SB[k] = h("b"); return h("span", { class: "sbi" }, h("span", { class: "k", text: label }), SB[k]); };
    SB.extra = h("span", { class: "sbx" }); SB.fleet = h("span", { class: "sbf" });
    el.replaceChildren(item("fps", "FPS"), item("sfps", "SERVER FPS"), item("ping", "PING"), item("shard", "SHARD"), item("region", "REGION"), SB.extra, SB.fleet);
  }
  const d = dbg();
  const num = (k, v, good, warn, high, dec) => { setText(SB[k], v == null ? "—" : fmt.num(v, dec)); setCls(SB[k], v == null ? "" : (high ? v >= good : v <= good) ? "cg" : (high ? v >= warn : v <= warn) ? "cy" : "cr"); };
  num("fps", d && d.fps, 60, 30, true, 0);
  num("sfps", d && d.server && d.server.fps, 25, 10, true, 1);
  num("ping", d && d.network && d.network.ping_ms, 80, 150, false, 0);
  setText(SB.shard, (d && (d.shard_name || d.shard_id)) || "—");
  const reg = d ? shardRegion(d.shard_id, d.shard_name) : "";
  SB.region.parentNode.hidden = !reg; setText(SB.region, reg);
  // The space left over: the most serious warning, else quantum travel, else the tracked contract's objective.
  const w = warnings(f), q = get(f, "vehicle.state.quantum_travel"), c = trackedDetails();
  let x = "", xc = "";
  if (w.length) { x = w[0].t + (w[0].v ? " " + w[0].v : "") + (w.length > 1 ? "  +" + (w.length - 1) : ""); xc = w[0].c === "r" ? "sbw r" : "sbw a"; }
  else if (q && /TRAVELING/.test(q.state)) x = "Quantum" + (q.destination ? " → " + q.destination.display_name : "") + " · " + fmt.duration(q.eta_seconds);
  else if (c) x = c.current_objective ? c.current_objective.text : c.title;
  setText(SB.extra, x); setCls(SB.extra, "sbx" + (xc ? " " + xc : ""));
  const fc = fleetChips(), fk = JSON.stringify(fc);
  if (SB.fleet.dataset.k !== fk) { SB.fleet.dataset.k = fk; SB.fleet.replaceChildren(...fc.map(([t, c]) => h("span", { class: "fchip" + (c ? " " + c : ""), text: t }))); }
}
function setLock(v) { S.lock = v; store.set("lock", v); render(); }
function openLockMenu() {
  const o = $("overlay");
  const close = () => o.classList.add("hidden");
  o.replaceChildren(h("div", { class: "card" }, h("h1", { text: "Which screen?" }),
    h("p", { text: "Auto follows what you're doing in the game. Pick one to keep it fixed." }),
    h("div", { class: "menu" }, ["auto", ...MODES, ...myPages().filter((p) => p.show === "manual").map((p) => "page:" + p.id)].map((id) =>
      h("button", { class: "btn" + (S.lock === id ? " primary" : ""), text: id === "auto" ? "Auto" : id.startsWith("page:") ? (myPages().find((p) => "page:" + p.id === id) || {}).name : MODE_NAMES[id], onclick: () => { close(); setLock(id); } }))),
    h("button", { class: "btn", text: "Close", onclick: close })));
  o.classList.remove("hidden");
}

// ================================================================ other tabs
function settingsTab() {
  const parts = [];
  const push = (x) => { parts.push(x); return x.el; };
  const conn = panel("Connection"), crow = h("div", { class: "list" }), pass = h("div", { class: "mt" }), demo = demoButton();
  add(conn.body, crow, pass, S.local && !PANEL_ID ? h("div", { class: "mt" }, demo.el) : null);
  let passBuilt = null;
  parts.push({ update() {
    setHtml(crow, rows([["PC", S.wsOpen ? "Connected" : "Not reachable"], ["Game", statusText()], ["Game address", S.status.game || NO_DATA],
      ["Buttons", S.actions ? S.actions.length + " actions offered" : S.actionsError ? "Off (" + S.actionsError + ")" : NO_DATA],
      ["This screen", (S.me && S.me.name) || (PANEL_ID ? "Touch window" : S.local ? "The gaming PC" : "Linked over Wi-Fi")]]));
    demo.upd();
    const want = S.local && S.wsOpen && !PANEL_ID;
    if (want !== passBuilt) { passBuilt = want; pass.replaceChildren(...(want ? [h("div", { class: "muted", text: "Game passphrase:" }), passphraseForm()] : [])); }
  } });
  const prefs = panel(PANEL_ID ? "This touch window" : "This device");
  const toggle = (label, key) => { const b = h("button", { class: "btn wide" }); const upd = () => setText(b, label + ": " + (S[key] ? "On" : "Off")); b.addEventListener("click", () => { S[key] = !S[key]; store.set(key, S[key]); upd(); }); upd(); return b; };
  const hostBtns = h("div", { class: "list" });
  const drawHost = () => hostBtns.replaceChildren(...(PANEL_ID && webview ? [
    h("button", { class: "btn wide", text: "Full screen: " + (HOSTWIN && HOSTWIN.fullscreen ? "On" : "Off"), onclick: () => hostCmd("fullscreen") }),
    h("button", { class: "btn wide", text: "Always on top: " + (HOSTWIN && HOSTWIN.ontop ? "On" : "Off"), onclick: () => hostCmd("ontop") }),
    h("button", { class: "btn wide", text: "Close this touch window", onclick: () => hostCmd("close") })] : []));
  drawHost();
  let hostSeen = HOSTWIN;
  parts.push({ update() { if (hostSeen !== HOSTWIN) { hostSeen = HOSTWIN; drawHost(); } } });
  const awakeBtn = toggle("Keep the screen awake", "awake");
  awakeBtn.addEventListener("click", () => { if (S.awake) wakeOn(); else wakeOff(); });
  const awakeNote = h("div", { class: "muted small" });
  parts.push({ update() { const w = wakeState(); setText(awakeNote, w === "on" ? "The screen stays on while this page is open." : w === "waiting" ? "Tap anywhere once to start keeping the screen on." : "The screen sleeps as usual."); } });
  prefs.body.append(h("div", { class: "list" }, awakeBtn, awakeNote, toggle("Vibrate on press", "vibrate"), toggle("Pop-ups (deaths, contract updates)", "notices"), toggle("Stats bar on top of every page", "statbar"),
    PANEL_ID ? null : h("button", { class: "btn wide", text: "Full screen", onclick: fullScreen }),
    S.local ? null : h("button", { class: "btn wide", text: "Unlink this device", onclick: () => { if (confirm("Unlink this device? You'll need a new code from the PC to link it again.")) { store.set("token", null); location.reload(); } } })), hostBtns);
  const dp = panel("Game performance"), drows = h("div", { class: "list" });
  dp.body.append(drows);
  parts.push({ update(f) {
    const d = get(f, "game.debug");
    setHtml(drows, d ? rows([["FPS", fmt.num(d.fps, 0)], ["Ping", d.network ? fmt.num(d.network.ping_ms, 0) + " ms" : NO_DATA], ["Server FPS", d.server ? fmt.num(d.server.fps, 0) : NO_DATA], ["Shard", d.shard_name || d.shard_id || NO_DATA]])
      : `<div class="muted">Turn on Game Telemetry Debug Info in the game options to see FPS, ping and shard.</div>`);
  } });
  const addonPanels = ADDON.settings.map(([title, fn]) => { const p = panel(title); let r = null; try { r = fn(p.body) || null; } catch (e) { console.error(e); } if (r && r.update) parts.push(r); return p.el; });
  const about = panel("About");
  about.body.append(h("div", { class: "muted lh", text: "Sidecar MFD reads telemetry from your own game through the app on your PC and keeps it on your home network. It sends a game action only when you press a button. Unofficial fan tool, not made or endorsed by Cloud Imperium Games." }));
  const pcOnly = S.local && !PANEL_ID;
  return { el: h("div", { class: "scr scroll" }, pcOnly ? push(linkPanel()) : null, h("div", { class: "cols" }, conn.el, pcOnly ? push(coloursPanel()) : null, pcOnly ? push(updatePanel()) : null, ...addonPanels, pcOnly ? push(addonsPanel()) : null, prefs.el, dp.el, about.el)), parts };
}

// Shown on the PC: the 4-digit code that links a phone or tablet, and the touch window button.
function linkPanel() {
  const p = panel("Screens", "wide");
  const box = h("div", { class: "link-box" });
  p.body.append(box);
  let seen = null;
  const draw = () => {
    const url = S.linkUrls && S.linkUrls[0];
    box.replaceChildren(
      h("div", { class: "link-step" },
        h("div", { class: "h2", text: "Link a phone or tablet" }),
        h("p", {}, "1. Put it on the same Wi-Fi as this PC and open ", url ? h("b", { class: "url", text: url }) : h("b", { text: "(no network found, connect this PC to your router)" }), " in its browser."),
        h("p", { text: "2. Type this code:" }),
        S.linkLocked ? h("div", { class: "muted", text: "Too many wrong codes. Try again in " + S.linkLocked + " s." }) : h("div", { class: "code big", text: S.linkCode || "····" }),
        h("p", { class: "muted", text: "The code changes after each use and every 10 minutes. If the phone can't load the page, allow Sidecar MFD on Private networks in Windows Firewall." }),
        S.linkUrls && S.linkUrls.length > 1 ? h("p", { class: "muted", text: "Other addresses: " + S.linkUrls.slice(1).join("  ") }) : null),
      h("div", { class: "link-step" },
        h("div", { class: "h2", text: "Touch screen on this PC" }),
        h("p", { text: "A touch window shows Sidecar on a second screen of this PC without taking focus from the game. You can open as many as you like." }),
        h("button", { class: "btn primary", disabled: !S.host, onclick: () => send({ t: "open_window" }) }, iconEl("ui_touch_window", "cur"), " Open a touch window"),
        S.host ? null : h("p", { class: "muted", text: "Needs SidecarMFD.exe running on this PC." }),
        h("p", { class: "muted", text: "Choose what each screen shows in Customise." })));
  };
  return { el: p.el, update() { const k = [S.linkCode, S.linkLocked, S.host, (S.linkUrls || []).join()].join("|"); if (k !== seen) { seen = k; draw(); } } };
}
// Shown on the PC: this version, a newer one on GitHub, and the buttons to update or go back.
// Settings > Colours (PC only): match the ship's manufacturer, or one colour. Applies to every screen.
function coloursPanel() {
  const p = panel("Colours");
  const box = h("div");
  p.body.append(box);
  let seen = null;
  const save = (t) => send({ t: "save_theme", theme: t });
  const cur = () => { const t = themeOf(); return { mode: t.mode, color: t.color, makers: { ...(t.makers || {}) } }; };
  const picker = (value, onPick) => {
    const i = h("input", { type: "color", value, class: "cpick" });
    i.addEventListener("change", () => onPick(i.value));
    return i;
  };
  const draw = () => {
    const t = themeOf(), now = themeNow();
    const seg = h("div", { class: "seg mt" },
      h("button", { class: t.mode === "ship" ? "on" : "", text: "Match my ship", onclick: () => { const c = cur(); c.mode = "ship"; save(c); } }),
      h("button", { class: t.mode === "fixed" ? "on" : "", text: "One colour", onclick: () => { const c = cur(); c.mode = "fixed"; save(c); } }));
    const v = get(S.frame, "vehicle.state");
    const why = t.mode === "fixed" ? "The same colour everywhere, whatever you fly."
      : now.maker && !now.last ? `Now: ${now.maker.name}${v && v.name ? " (" + v.name + ")" : ""}.` : now.maker ? `Now: ${now.maker.name}, the last ship you were in.` : "Now: no ship yet, so the Other colour.";
    const parts = [h("div", { class: "muted lh", text: "Colours the whole page on every screen: backgrounds, panels, buttons, icons and highlights. Maker colours follow each maker's look; they are not official CIG colours. Green, amber and red keep meaning on, caution and warning." }), seg,
      h("div", { class: "muted lh mt", text: why })];
    if (t.mode === "fixed") {
      parts.push(h("label", { class: "crow mt" }, picker(t.color, (c) => { const x = cur(); x.color = c; save(x); }), h("span", { text: "Colour" }), h("span", { class: "muted", text: t.color })));
      parts.push(h("div", { class: "swatches" }, ...MAKERS.map((m) => h("button", { class: "sw" + (makerColor(m.id) === t.color ? " on" : ""), title: m.name, style: { background: makerColor(m.id) }, onclick: () => { const x = cur(); x.color = makerColor(m.id); save(x); } }))));
    } else {
      parts.push(h("div", { class: "muted small mt", text: "Each maker's colours: accent, second, background, panels, lines, text. Tap a colour to change it." }));
      for (const m of MAKERS) {
        const pal = makerPalette(m.id), changed = !!(t.makers && t.makers[m.id]);
        const isNow = now.maker === m || (!now.maker && m.id === "other");
        parts.push(h("div", { class: "prow" + (isNow ? " now" : "") },
          h("span", { class: "pname", text: m.name }),
          h("span", { class: "pchips" }, ...PAL_KEYS.map((k) => h("label", { class: "pchip", title: PAL_NAMES[k] + " " + pal[k], style: { background: pal[k] } },
            picker(pal[k], (c) => { const x = cur(); const o = x.makers[m.id]; x.makers[m.id] = { ...(typeof o === "string" ? { a: o } : o || {}), [k]: c }; save(x); })))),
          changed ? h("button", { class: "mini-btn", text: "Reset", onclick: () => { const x = cur(); delete x.makers[m.id]; save(x); } }) : null));
      }
    }
    box.replaceChildren(...parts);
  };
  return { el: p.el, update() { const k = JSON.stringify(themeOf()) + themeNow().color; if (k !== seen) { seen = k; draw(); } } };
}
function updatePanel() {
  const p = panel("Updates");
  const box = h("div");
  p.body.append(box);
  let seen = null;
  const draw = () => {
    const u = S.update;
    if (!S.host || !u) { box.replaceChildren(h("div", { class: "muted lh", text: "Updates are done by SidecarMFD.exe. Start it on this PC to check for a new version." })); return; }
    const latest = u.latest ? (u.available ? "v" + u.latest + " is available" : "v" + u.latest + " · up to date") : u.checked ? "No release found yet" : "Not checked yet";
    box.replaceChildren(
            h("div", { class: "row" }, h("span", { text: "This version" }), h("b", { text: "v" + u.current })),
      h("div", { class: "row" }, h("span", { text: "Latest on GitHub" }), h("b", { text: latest })),
      u.status ? h("div", { class: "muted lh mt", text: u.status }) : null,
      h("div", { class: "toolbar mt" },
        u.available ? h("button", { class: "btn primary", text: "Update to v" + u.latest, disabled: !!u.busy, onclick: () => send({ t: "update_install" }) }) : null,
        h("button", { class: "btn", text: "Check now", disabled: !!u.busy, onclick: () => send({ t: "update_check" }) }),
        u.previous ? h("button", { class: "btn", text: "Go back to v" + u.previous, disabled: !!u.busy, onclick: () => { if (confirm("Go back to v" + u.previous + "? Sidecar restarts. Your layouts and linked screens stay.")) send({ t: "update_rollback" }); } }) : null),
      h("button", { class: "btn wide mt", text: "Check for updates by itself: " + (u.auto ? "On" : "Off"), onclick: () => send({ t: "update_auto", on: !u.auto }) }),
      h("div", { class: "muted small mt", text: "Updating keeps your layouts, linked phones and touch windows. Sidecar restarts by itself, and screens reconnect." }));
  };
  return { el: p.el, update() { const k = S.host + JSON.stringify(S.update); if (k !== seen) { seen = k; draw(); } } };
}
function demoButton() {
  const b = h("button", { class: "btn" });
  const upd = () => setText(b, S.mock ? "Stop demo, use the real game" : "Try a demo (fake game)");
  b.addEventListener("click", () => send({ t: "demo", on: !S.mock }));
  upd();
  return { el: b, upd };
}
function passphraseForm() {
  const input = h("input", { type: "password", placeholder: "Paste passphrase", autocomplete: "off" }), msg = h("div", { class: "muted" });
  const go = h("button", { class: "btn primary", text: "Connect", onclick: () => { send({ t: "set_passphrase", passphrase: input.value }); setText(msg, "Connecting…"); } });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
  S.onPassResult = (r) => setText(msg, r.ok ? "Connecting…" : r.message);
  return h("div", { class: "toolbar" }, input, go, msg);
}

// ================================================================ notices
const EVENT_TEXT = { GAME_EVENT_TYPE_ACTOR_DEAD: ["You died", "bad"], GAME_EVENT_TYPE_ACTOR_DOWNED: ["You are downed", "bad"], GAME_EVENT_TYPE_ACTOR_RESPAWN: ["Respawned", "good"] };
const watch = { contract: undefined, done: null, objective: null, cs: null };
function watchFrame(f) {
  if (!S.notices || !f || !f.actor) return;
  const c = trackedDetails(), id = c ? c.contract_id || c.title : null;
  const shape = (x) => (x && x.current_objective ? x.current_objective.text.replace(/\d+/g, "#") : null);
  if (watch.contract !== undefined && c && id !== watch.contract) toast("New contract tracked: " + c.title, "", 4000);
  if (c && id === watch.contract) {
    if (watch.done != null && c.objectives_completed > watch.done) toast("Objective complete (" + c.objectives_completed + "/" + c.objectives_total + ")", "good", 4000);
    if (watch.objective !== null && shape(c) && shape(c) !== watch.objective) toast("New objective: " + c.current_objective.text, "warn", 5000);
  }
  if (c || watch.contract === undefined || !get(f, "actor.state.tracked_contract")) { watch.contract = id; watch.done = c ? c.objectives_completed : null; watch.objective = shape(c); }
  const cs = get(f, "actor.state.crime_stat");
  if (watch.cs != null && cs > watch.cs) toast("CrimeStat " + cs, "bad", 5000);
  watch.cs = cs;
}

// ================================================================ render
let current = { key: null, parts: [] };
function render() {
  const detected = detectScreen(S.frame);
  const lockPage = S.lock.startsWith("page:");
  const screen = S.lock === "auto" || lockPage || detected === "standby" ? detected : S.lock;
  renderTop(screen, detected);
  statBar(S.frame);
  if (S.tab === "customise" && (!S.local || PANEL_ID)) S.tab = "main";
  $("edit").hidden = !S.local || !!PANEL_ID;
  $("edit").classList.toggle("on", S.tab === "customise");
  $("set").classList.toggle("on", S.tab === "settings");
  $("gal").classList.toggle("on", S.tab === "gallery");
  document.body.classList.toggle("pc", S.local && !PANEL_ID);
  document.body.classList.toggle("touchwin", !!PANEL_ID);
  document.body.classList.toggle("editing", S.tab === "customise");
  const m = $("main");
  let key = S.tab;
  let page = null;
  if (S.tab === "main") {
    page = pageFor(myPages(), screen, S.lock);
    key = ["main", screen, page.id, S.layoutRev, JSON.stringify(S.me && S.me.id), m.clientWidth, m.clientHeight, S.local].join(":");
  } else if (S.tab === "gallery") key = "gallery:" + m.clientWidth;
  let fresh = false;
  if (key !== current.key) {
    const obj = S.tab === "main" ? mainTab(page) : S.tab === "customise" ? customiseTab() : S.tab === "gallery" ? galleryTab() : settingsTab();
    current = { key, parts: obj.parts, fit: obj.fit };
    m.replaceChildren(obj.el);
    fresh = true;
  }
  current.parts.forEach((p) => p.update(S.frame));
  // A new page is fitted to its cards with its data in, before the browser draws it.
  if (fresh && current.fit) current.fit();
}

// ================================================================ screen size (for the screens strip in Customise)
let sentSize = "";
function register(first) {
  if (!S.wsOpen) return;
  const m = $("main");
  const w = Math.round(m.clientWidth), hh = Math.round(m.clientHeight);
  const k = w + "x" + hh;
  if (!first && k === sentSize) return;
  sentSize = k;
  send({ t: "register", id: S.local ? localId() : undefined, w, h: hh, first: !!first });
}
let resizeT = null;
window.addEventListener("resize", () => { render(); clearTimeout(resizeT); resizeT = setTimeout(() => register(false), 400); });

// ================================================================ linking a phone or tablet with a code
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  return "Tablet or phone";
}
function showLink(msg) {
  const o = $("overlay");
  const input = h("input", { class: "codein", type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: 4, autocomplete: "one-time-code", placeholder: "····", "aria-label": "4-digit code" });
  const name = h("input", { type: "text", value: store.get("deviceName", deviceName()), maxlength: 40, "aria-label": "Name for this screen" });
  const note = h("div", { class: "muted", text: msg || "" });
  let busy = false;
  const go = async () => {
    const code = input.value.replace(/\D/g, "");
    if (code.length !== 4 || busy) return;
    busy = true; setText(note, "Linking…");
    try {
      const r = await fetch("/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name: name.value }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.token) { store.set("token", j.token); store.set("deviceName", name.value); S.token = j.token; o.classList.add("hidden"); connect(); return; }
      setText(note, j.message || "That code didn't work. Check the code on the PC and try again.");
      input.value = ""; input.focus();
    } catch { setText(note, "Can't reach the PC. Check this device is on the same Wi-Fi."); }
    busy = false;
  };
  input.addEventListener("input", () => { input.value = input.value.replace(/\D/g, "").slice(0, 4); if (input.value.length === 4) go(); });
  o.replaceChildren(h("div", { class: "card link-card" }, h("h1", { text: "Link this screen" }),
    h("p", { text: "On the PC, open Sidecar MFD and look in Settings (or Customise) for the 4-digit code. Type it here:" }),
    input, note,
    h("label", { class: "f", text: "Name for this screen" }), name,
    h("button", { class: "btn primary wide", text: "Link", onclick: go })));
  o.classList.remove("hidden");
  setTimeout(() => input.focus(), 50);
}

// ================================================================ connection
function statusText() {
  if (!S.wsOpen) return "PC offline";
  return { connected: S.mock ? "Live (demo)" : "Live", connecting: "Connecting to game…", disconnected: "Game not connected", stale: "No data from game", needs_passphrase: "Passphrase needed", unauthenticated: "Passphrase rejected" }[S.status.state] || S.status.state;
}
function renderConn() {
  const s = S.status.state;
  $("dot").className = "dot " + (!S.wsOpen ? "bad" : s === "connected" ? "ok" : s === "connecting" || s === "stale" ? "warn" : "bad");
  setText($("conn-text"), statusText());
}
async function checkToken() {
  try { const r = await fetch("/api/check?token=" + encodeURIComponent(S.token || ""), { cache: "no-store" }); return r.status === 401 ? false : true; }
  catch { return null; } // PC not reachable: keep trying
}
let retryMs = 1000;
async function connect() {
  const ok = await checkToken();
  if (ok === false) { S.wsOpen = false; renderConn(); return showLink(S.token ? "This device was unlinked. Type a new code to link it again." : ""); }
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws${S.token ? "?token=" + encodeURIComponent(S.token) : ""}`);
  S.ws = ws;
  ws.onopen = () => { S.wsOpen = true; retryMs = 1000; renderConn(); render(); };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.wsOpen = false; S.frame = null; S.host = false; renderConn(); render();
    setTimeout(connect, retryMs); retryMs = Math.min(8000, retryMs * 2);
  };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    switch (m.t) {
      case "hello": S.local = m.local; S.mock = m.mock; current.key = null; render(); register(true); for (const fn of ADDON.connect) { try { fn(); } catch (e) { console.error(e); } } break;
      case "status": if (S.mock !== !!m.mock) { S.mock = !!m.mock; current.key = null; } S.status = m; if (m.state !== "connected") S.frame = null; renderConn(); render(); break;
      case "actions": S.actions = m.actions; S.actionsError = m.error; S.actionMap = new Map((m.actions || []).map((a) => [a.action_name, a])); render(); break;
      case "layout": {
        S.layout = m.layout || null; S.layoutRev++; render();
        const mg = S.local && migrate277(S.layout);
        if (mg) send({ t: "save_layout", layout: mg });
        break;
      }
      case "contracts": S.contracts = m.list || []; break;
      case "history": S.history = m.list || []; break;
      case "sample": S.history.push(m.s); if (S.history.length > 3600) S.history.splice(0, S.history.length - 3600); break;
      case "frame": S.frame = m.f; watchFrame(m.f); applyTheme(); break;
      case "theme": S.theme = m.theme || null; applyTheme(); render(); break;
      case "you": S.me = m.device; render(); break;
      case "devices": S.devices = m.list; S.linkCode = m.code; S.linkLocked = m.lockedFor; S.linkUrls = m.urls; S.host = m.host; S.update = m.update || null; render(); break;
      case "topic": ADDON.topics.set(m.name, m.value); ADDON.rev++; break;
      case "addon": addonMessage(m.id, m.m || {}); break;
      case "addons": S.addons = m; render(); break;
      case "addons_reload": setTimeout(() => location.reload(), 300); break;
      case "notice": toast(m.text, m.kind || "", 6000); break;
      case "event": { const e = EVENT_TEXT[m.type]; if (e && S.notices) toast(e[0], e[1]); break; }
      case "trigger_result": { const r = S.pending.get(m.id); if (r) { S.pending.delete(m.id); r(m); } break; }
      case "passphrase_result": if (S.onPassResult) S.onPassResult(m); break;
      case "layout_result": { const cb = S.onLayoutResult; if (cb) cb(m); if (!m.ok) toast("Couldn't save: " + m.message, "bad"); else if (cb) toast("Saved.", "good"); break; }
    }
  };
}
function fullScreen() {
  if (PANEL_ID && webview) return hostCmd("fullscreen");
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => toast("Full screen isn't available here. Add the page to your home screen instead."));
  else toast("Full screen isn't available here. Add the page to your home screen instead.");
}

// Keep the screen awake while Sidecar is open. Phones and tablets open the page over plain http on
// the home network, where the Wake Lock API isn't offered, so a silent, invisible video loops instead
// (some browsers need one tap first, like any media). Off on the PC itself unless you turn it on.
let wakeLock = null, wakeVideo = null;
async function wakeOn() {
  if (!S.awake || document.visibilityState !== "visible") return;
  if (navigator.wakeLock && window.isSecureContext) {
    try { if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock.request("screen"); return; } catch { /* fall back to the video */ }
  }
  if (!wakeVideo) {
    wakeVideo = h("video", { muted: true, loop: true, playsinline: true, "webkit-playsinline": true, "aria-hidden": "true",
      // Chrome keeps the screen on for a playing video only if it covers at least 20% of the view and
      // is mostly on screen, so it fills the screen behind the page (hidden under the page's background).
      style: "position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover;z-index:-1;opacity:0;pointer-events:none" },
      h("source", { src: "awake.webm", type: "video/webm" }), h("source", { src: "awake.mp4", type: "video/mp4" }));
    wakeVideo.muted = true;
    document.body.append(wakeVideo);
  }
  if (wakeVideo.paused) wakeVideo.play().catch(() => { /* waits for the next tap */ });
}
function wakeOff() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  if (wakeVideo) wakeVideo.pause();
}
function wakeState() {
  if (!S.awake) return "off";
  if (wakeLock && !wakeLock.released) return "on";
  return wakeVideo && !wakeVideo.paused ? "on" : "waiting";
}
function keepAwake() {
  document.addEventListener("visibilitychange", wakeOn);
  setInterval(wakeOn, 15000); // restart it if the browser paused it
  for (const ev of ["pointerdown", "touchend", "click"]) document.addEventListener(ev, wakeOn, { capture: true, passive: true });
  wakeOn();
}

let lastSeq = null;
function loop() {
  const seq = S.frame && S.frame.header ? S.frame.header.sequence : null;
  if (seq !== lastSeq) { lastSeq = seq; render(); }
  requestAnimationFrame(loop);
}
setInterval(render, 1000); // timers keep moving when frames stop

(function boot() {
  S.token = store.get("token", null);
  if (PANEL_ID) S.tab = "main";
  $("edit").addEventListener("click", () => { S.tab = S.tab === "customise" ? "main" : "customise"; render(); });
  $("set").addEventListener("click", () => { S.tab = S.tab === "settings" ? "main" : "settings"; render(); });
  $("gal").addEventListener("click", () => { S.tab = S.tab === "gallery" ? "main" : "gallery"; render(); });
  $("lock").addEventListener("click", openLockMenu);
  $("scr").addEventListener("click", () => { if (S.tab === "main") openLockMenu(); });
  $("fs").addEventListener("click", fullScreen);
  if (webview) {
    webview.addEventListener("message", (e) => { if (e.data && e.data.host) { HOSTWIN = e.data.host; render(); } });
    hostCmd("hello");
  }
  keepAwake();
  renderConn(); render(); connect();
  requestAnimationFrame(loop);
})();
