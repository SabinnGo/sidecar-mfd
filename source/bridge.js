#!/usr/bin/env node
// Sidecar MFD server: runs on the gaming PC, talks to the game's telemetry service,
// and serves the page to the PC's browser, touch windows, phones and tablets.
// Unofficial fan tool. Not made or endorsed by Cloud Imperium Games.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { exec } = require("child_process");
const { WebSocketServer } = require("ws");
const proto = require("./lib/proto");
const { GameLink } = require("./lib/game");
const { Addons } = require("./lib/addons");

// ---------- options ----------
function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const [k, inline] = a.slice(2).split("=");
    if (inline !== undefined) o[k] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) o[k] = argv[++i];
    else o[k] = true;
  }
  return o;
}
const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(`Sidecar MFD server

  node bridge.js [options]

  --game <host:port>   Game telemetry service (default 127.0.0.1:2942)
  --port <n>           Port for the page (default 8090)
  --bind <addr>        Address to listen on (default 0.0.0.0 = your whole LAN; 127.0.0.1 = this PC only)
  --passphrase <text>  Game telemetry passphrase (or set SC_TELEMETRY_PASSPHRASE; otherwise you are asked)
  --sdk <path>         Path to the Star Citizen SDK folder, if it is not next to this folder
  --data-dir <path>    Where to keep layouts and linked devices (default: next to the app)
  --mock               Start in demo mode (a built-in fake game)
  --no-browser         Don't open the page on this PC at start
  --rate <hz>          Updates per second sent to devices (default 10)
  --no-addon-updates   Don't check the addons repo for updates
  --share-demo         Let addons treat the demo game as real (for testing)
`);
  process.exit(0);
}

const HTTP_PORT = Number(args.port || process.env.SIDECAR_PORT || 8090);
const BIND = args.bind || process.env.SIDECAR_BIND || "0.0.0.0";
const RATE_HZ = Math.max(1, Math.min(20, Number(args.rate || 10)));
const PUBLIC = path.join(__dirname, "public");
const EMBEDDED = global.__SIDECAR_ASSETS || null; // set in the .exe build
const APP_DIR = args["data-dir"] ? path.resolve(String(args["data-dir"])) : EMBEDDED ? path.dirname(process.execPath) : __dirname;
try { fs.mkdirSync(APP_DIR, { recursive: true }); } catch { /* reported when saving */ }

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === "IPv4" && !n.internal) out.push(n.address);
  }
  return out;
}
function validPassphrase(p) {
  return typeof p === "string" && p.length > 0 && p.length <= 128 && /^[\x20-\x7e]+$/.test(p) && p === p.trim();
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

// ---------- devices ----------
// Phones and tablets (linked with a code), touch windows and PC browser tabs.
const DEVICES_FILE = path.join(APP_DIR, "sidecar-devices.json");
const DB = (() => { const d = readJson(DEVICES_FILE); return d && d.devices && typeof d.devices === "object" ? d : { devices: {} }; })();
let saveTimer = null;
function saveDevices() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.writeFileSync(DEVICES_FILE, JSON.stringify(DB, null, 1), { mode: 0o600 }); } catch (e) { console.log("Couldn't save devices: " + e.message); } }, 300);
}
const tokenHash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
function deviceByToken(t) {
  if (!t || typeof t !== "string" || t.length < 20 || t.length > 100) return null;
  const want = Buffer.from(tokenHash(t));
  for (const d of Object.values(DB.devices)) {
    if (d.kind === "remote" && d.tokenHash && crypto.timingSafeEqual(Buffer.from(d.tokenHash), want)) return d;
  }
  return null;
}
const cleanName = (s, dflt) => String(s || "").replace(/[^\w .,'()+&#-]/g, "").trim().slice(0, 40) || dflt;
const validProfile = (p) => p === null || (p && typeof p === "object" && JSON.stringify(p).length < 2000);

// The 4-digit code a phone or tablet types to link. It changes after each use and every
// 10 minutes. 5 wrong codes in a row lock linking for a minute.
const PAIR = { code: null, made: 0, fails: 0, lockedUntil: 0 };
function newCode() { PAIR.code = String(crypto.randomInt(0, 10000)).padStart(4, "0"); PAIR.made = Date.now(); return PAIR.code; }
function currentCode() { if (!PAIR.code || Date.now() - PAIR.made > 10 * 60e3) newCode(); return PAIR.code; }

// ---------- main ----------
async function main() {
  if (process.platform === "win32") process.title = "Sidecar MFD";
  const { root, Service } = proto.load(args.sdk);
  console.log("Sidecar MFD (unofficial fan tool, not made by Cloud Imperium Games)");
  console.log("Schemas: " + root);
  console.log("Data folder: " + APP_DIR);

  const realAddr = args.game || process.env.SC_TELEMETRY_ADDR || "127.0.0.1:2942";
  let realPassphrase = String(args.passphrase || process.env.SC_TELEMETRY_PASSPHRASE || "").trim();
  if (realPassphrase && !validPassphrase(realPassphrase)) realPassphrase = "";
  let demo = null;
  let demoOn = false;
  const startDemo = async () => {
    if (!demo) {
      const { startMock } = require("./lib/mock");
      demo = await startMock({ Service, sceneMs: Number(args["scene-seconds"] || 20) * 1000 });
    }
    demoOn = true;
    link.setTarget("127.0.0.1:" + demo.port, demo.passphrase);
    console.log("DEMO: showing a fake game (on foot, flight, quantum, turret, mining, EVA).");
  };
  const stopDemo = () => {
    demoOn = false;
    link.setTarget(realAddr, realPassphrase);
    console.log("Demo off. Back to the real game at " + realAddr + ".");
  };

  const link = new GameLink({ Service, addr: realAddr, passphrase: realPassphrase });

  // Layouts from Customise (version 2: grid layouts and which one shows in each game mode).
  // The first version's button lists are kept so the page can carry them over.
  const LAYOUT_FILE = path.join(APP_DIR, "sidecar-layout.json");
  let layouts = readJson(LAYOUT_FILE);
  // Colours: { mode: "ship" | "fixed", color: "#rrggbb", makers: { "<maker id>": { a, a2, bg, panel, line, text: "#rrggbb" } } }.
  const THEME_FILE = path.join(APP_DIR, "sidecar-theme.json");
  let theme = readJson(THEME_FILE);
  const HEX = /^#[0-9a-f]{6}$/i;
  const PAL_KEYS = ["a", "a2", "bg", "panel", "line", "text"];
  function validTheme(t) {
    return !!t && typeof t === "object" && (t.mode === "ship" || t.mode === "fixed") && HEX.test(t.color || "") &&
      (!t.makers || (typeof t.makers === "object" && Object.keys(t.makers).length <= 60 && Object.entries(t.makers).every(([k, v]) => /^[a-z0-9_]{1,30}$/.test(k) &&
        (typeof v === "string" ? HEX.test(v) : !!v && typeof v === "object" && Object.entries(v).every(([pk, pv]) => PAL_KEYS.includes(pk) && HEX.test(pv))))));
  }

  // History: one sample per second of the debug numbers, last hour kept.
  const HISTORY_MAX = 3600;
  const history = [];
  let vramPeak = 0, lastHitch = null;
  function sample() {
    const f = link.frame;
    const d = f && f.game && f.game.debug;
    if (!d || link.status.state !== "connected") return null;
    const r = (v, n = 1) => (v == null || !isFinite(v) ? null : Math.round(v * 10 ** n) / 10 ** n);
    const s = { t: Date.now(), fps: r(d.fps), ft: r(d.frame_time_ms, 2), main: r(d.main_thread_ms, 2), render: r(d.render_thread_ms, 2), gpu: r(d.gpu_ms, 2) };
    if (d.vram) { s.vram = d.vram.used_mb; s.vramB = d.vram.budget_mb; vramPeak = Math.max(vramPeak, d.vram.used_mb || 0); }
    if (d.network) { s.ping = r(d.network.ping_ms); s.loss = r(d.network.packet_loss_percent, 2); s.bin = d.network.bits_per_second_in; s.bout = d.network.bits_per_second_out; }
    if (d.server) {
      s.sfps = r(d.server.fps); s.sminft = r(d.server.min_frame_time_ms); s.smaxft = r(d.server.max_frame_time_ms); s.hitch = d.server.hitch_count;
      // New hitches since the last sample (the counter can reset when you change server).
      s.dh = lastHitch == null || s.hitch < lastHitch ? 0 : s.hitch - lastHitch;
      lastHitch = s.hitch;
    }
    s.vramPeak = vramPeak;
    history.push(s);
    if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
    return s;
  }

  const isLocal = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  const hosts = () => (BIND === "0.0.0.0" ? lanAddresses() : BIND === "127.0.0.1" ? [] : [BIND]);
  const linkUrls = () => hosts().map((h) => "http://" + h + ":" + HTTP_PORT + "/");

  function pairAttempt(code, name, reply) {
    const now = Date.now();
    if (now < PAIR.lockedUntil) return reply(429, { ok: false, message: "Too many wrong codes. Try again in " + Math.ceil((PAIR.lockedUntil - now) / 1000) + " seconds." });
    currentCode();
    const ok = typeof code === "string" && /^\d{4}$/.test(code) && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(PAIR.code));
    if (!ok) {
      if (++PAIR.fails >= 5) { PAIR.fails = 0; PAIR.lockedUntil = now + 60e3; newCode(); sendDevices(); }
      return reply(401, { ok: false, message: "Wrong code. Use the code shown on the PC, in Settings or Customise." });
    }
    PAIR.fails = 0;
    newCode();
    const token = crypto.randomBytes(24).toString("base64url");
    const id = "dev-" + crypto.randomBytes(4).toString("hex");
    const nm = cleanName(name, "Phone or tablet");
    DB.devices[id] = { id, kind: "remote", name: nm, tokenHash: tokenHash(token), profile: null, w: 0, h: 0, linkedAt: now, lastSeen: now };
    saveDevices();
    console.log("Linked a new device: " + nm);
    sendDevices();
    reply(200, { ok: true, token, id });
  }

  // ---------- layouts (pages per screen) ----------
  function validPages(p) {
    return Array.isArray(p) && p.length > 0 && p.length <= 40 && p.every((x) => x && typeof x === "object" && typeof x.id === "string" && typeof x.name === "string" && typeof x.show === "string" && Array.isArray(x.widgets) && x.widgets.length <= 80);
  }
  function validDoc(L) {
    if (!L || typeof L !== "object" || L.version !== 3 || !L.template || !validPages(L.template.pages) || !L.screens || typeof L.screens !== "object") return false;
    if (!Object.values(L.screens).every((sc) => sc && validPages(sc.pages))) return false;
    return JSON.stringify(L).length <= 2000000;
  }
  function writeLayouts(ws, L) {
    layouts = L;
    try { fs.writeFileSync(LAYOUT_FILE, JSON.stringify(layouts, null, 1)); send(ws, { t: "layout_result", ok: true }); }
    catch (e) { send(ws, { t: "layout_result", ok: false, message: "Couldn't write " + LAYOUT_FILE + ": " + e.message }); }
    broadcast({ t: "layout", layout: layouts });
    console.log("Layouts saved and sent to every screen.");
  }

  // ---------- HTTP ----------
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".mp4": "video/mp4", ".webm": "video/webm" };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const json = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };
    if (url.pathname === "/api/check") {
      const ok = isLocal(req) || !!deviceByToken(url.searchParams.get("token"));
      return json(ok ? 200 : 401, { ok, local: isLocal(req) });
    }
    if (url.pathname === "/api/link") {
      if (req.method !== "POST") return json(405, { ok: false });
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 2000) req.destroy(); });
      req.on("end", () => { let m = {}; try { m = JSON.parse(body); } catch { /* bad body */ } pairAttempt(m.code, m.name, json); });
      return;
    }
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
    if (p === "/") p = "/index.html";
    if (p.startsWith("/addons/")) {
      const data = addons.file(p);
      if (!data) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" });
      return res.end(data);
    }
    if (p === "/index.html") {
      // The page, with each running addon's scripts and styles added after Sidecar's own.
      const html = EMBEDDED ? Buffer.from(EMBEDDED[p], "base64").toString("utf8") : fs.readFileSync(path.join(PUBLIC, p), "utf8");
      const files = addons.pageFiles();
      const tags = files.filter((f) => /\.css\?/.test(f)).map((f) => `<link rel="stylesheet" href="${f}">`).join("\n") + "\n" +
        files.filter((f) => /\.js\?/.test(f)).map((f) => `<script src="${f}"></script>`).join("\n");
      res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-cache" });
      return res.end(html.replace("<!--ADDONS-->", tags));
    }
    // Icons not made yet show the placeholder square.
    if (/^\/icons\/[\w.-]+\.svg$/.test(p) && !(EMBEDDED ? EMBEDDED[p] : fs.existsSync(path.join(PUBLIC, p)))) p = "/icons/placeholder.svg";
    if (EMBEDDED) {
      const data = EMBEDDED[p];
      if (data == null) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" });
      return res.end(Buffer.from(data, "base64"));
    }
    const file = path.normalize(path.join(PUBLIC, p));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const helperWss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/addon") {
      // An addon's helper program, on this PC only, with the token Sidecar gave it.
      if (!isLocal(req)) return socket.destroy();
      return helperWss.handleUpgrade(req, socket, head, (ws) => { if (!addons.helperConnected(url.searchParams.get("token") || "", ws)) ws.close(4001, "bad token"); });
    }
    if (url.pathname !== "/ws") return socket.destroy();
    const local = isLocal(req);
    const dev = local ? null : deviceByToken(url.searchParams.get("token"));
    if (!local && !dev) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => { ws.local = local; ws.deviceId = dev ? dev.id : null; wss.emit("connection", ws, req); });
  });

  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const broadcast = (msg) => { const s = JSON.stringify(msg); for (const ws of wss.clients) if (ws.readyState === 1 && !ws.isHost) ws.send(s); };
  const toHost = (msg) => { let n = 0; for (const ws of wss.clients) if (ws.isHost && ws.readyState === 1) { ws.send(JSON.stringify(msg)); n++; } return n; };
  const online = () => { const o = {}; for (const ws of wss.clients) if (ws.deviceId && ws.readyState === 1) o[ws.deviceId] = true; return o; };
  const publicDevice = (d) => ({ id: d.id, kind: d.kind, name: d.name, profile: d.profile || null, w: d.w || 0, h: d.h || 0, lastSeen: d.lastSeen || 0 });
  // The device list and the linking code go to this PC only.
  function devicesMsg() {
    const on = online();
    const hostUp = [...wss.clients].some((ws) => ws.isHost && ws.readyState === 1);
    return { t: "devices", list: Object.values(DB.devices).map((d) => ({ ...publicDevice(d), online: !!on[d.id] })), code: currentCode(),
      lockedFor: Math.max(0, Math.ceil((PAIR.lockedUntil - Date.now()) / 1000)), urls: linkUrls(), host: hostUp, update: hostUp ? hostUpdate : null };
  }
  // Updates are done by the Windows app; the PC page shows its state and sends its buttons on.
  let hostUpdate = null;
  function sendDevices() { const m = devicesMsg(); const s = JSON.stringify(m); for (const ws of wss.clients) if (ws.local && !ws.isHost && ws.readyState === 1) ws.send(s); }
  function sendYou(id) { const d = DB.devices[id]; if (!d) return; for (const ws of wss.clients) if (ws.deviceId === id) send(ws, { t: "you", device: publicDevice(d) }); }
  // The linking code changes every 10 minutes: keep the PC page current.
  let shownCode = null;
  setInterval(() => { if (currentCode() !== shownCode) { shownCode = PAIR.code; sendDevices(); } }, 5000);

  function slim(f) {
    if (!f) return null;
    const out = { ...f };
    delete out.force_feedback; // not shown, and it is the noisiest part of a frame
    if (out.events) delete out.events; // sent separately
    if (out.actor && out.actor.state) {
      out.actor = { ...out.actor, state: { ...out.actor.state } };
      out.actor.state.tracked_contract = link.contract.tracked ? link.contract : null;
    }
    return out;
  }

  const actionsMsg = () => ({ t: "actions", actions: link.actions, error: link.actionsError });
  const statusMsg = () => ({ t: "status", ...link.status, game: link.addr, mock: demoOn });

  // Addons: optional parts next to the app, in addons/<id>/.
  const addons = new Addons({ appDir: APP_DIR, port: HTTP_PORT, game: link, isDemo: () => demoOn && !args["share-demo"], broadcast, log: (t) => console.log(t), bundled: { ws: require("ws") } });
  addons.startAll();
  if (!args["no-addon-updates"]) addons.autoUpdate();

  wss.on("connection", (ws) => {
    send(ws, { t: "hello", local: ws.local, mock: demoOn });
    send(ws, statusMsg());
    send(ws, actionsMsg());
    send(ws, { t: "contracts", list: link.contractHistory });
    send(ws, { t: "layout", layout: layouts });
    send(ws, { t: "theme", theme: validTheme(theme) ? theme : null });
    send(ws, { t: "history", list: history });
    send(ws, { t: "addons", ...addons.summary() });
    for (const [name, value] of addons.topics) send(ws, { t: "topic", name, value });
    if (ws.local) send(ws, devicesMsg());
    if (ws.deviceId) { const d = DB.devices[ws.deviceId]; d.lastSeen = Date.now(); saveDevices(); send(ws, { t: "you", device: publicDevice(d) }); sendDevices(); }
    if (link.frame) send(ws, { t: "frame", f: slim(link.frame) });
    ws.on("close", () => { if (ws.deviceId || ws.isHost) sendDevices(); });
    ws.on("message", async (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.t === "trigger" && typeof m.action === "string") {
        // A player pressed a button.
        const r = await link.trigger(m.action, Number(m.holdMs) || 0);
        send(ws, { t: "trigger_result", id: m.id, action: m.action, ...r });
        console.log(`[action] ${m.action}${m.holdMs ? " (hold " + m.holdMs + " ms)" : ""} -> ${r.status}`);
      } else if (m.t === "register") {
        // Which screen this is, and its size, for the screens strip in Customise.
        const w = Math.max(0, Math.min(10000, Math.round(Number(m.w) || 0))), hh = Math.max(0, Math.min(10000, Math.round(Number(m.h) || 0)));
        let id = ws.deviceId;
        if (ws.local && typeof m.id === "string" && /^(pc|touch)-[\w-]{4,40}$/.test(m.id)) {
          id = m.id;
          const kind = id.startsWith("touch-") ? "touch" : "pc";
          if (!DB.devices[id]) DB.devices[id] = { id, kind, name: kind === "touch" ? "Touch window " + (Object.values(DB.devices).filter((d) => d.kind === "touch").length + 1) : "This PC browser" + (Object.values(DB.devices).some((d) => d.kind === "pc") ? " " + (Object.values(DB.devices).filter((d) => d.kind === "pc").length + 1) : ""), profile: null };
          ws.deviceId = id;
        }
        const d = id && DB.devices[id];
        if (!d) return;
        const changed = d.w !== w || d.h !== hh;
        d.w = w; d.h = hh; d.lastSeen = Date.now();
        saveDevices();
        send(ws, { t: "you", device: publicDevice(d) });
        if (changed || m.first) sendDevices();
      } else if (m.t === "set_device" && ws.local && DB.devices[m.id]) {
        const d = DB.devices[m.id];
        if (m.name !== undefined) d.name = cleanName(m.name, d.name);
        if (m.profile !== undefined && validProfile(m.profile)) d.profile = m.profile;
        saveDevices(); sendDevices(); sendYou(d.id);
      } else if (m.t === "forget_device" && ws.local && DB.devices[m.id]) {
        const d = DB.devices[m.id];
        delete DB.devices[m.id];
        if (validDoc(layouts) && layouts.screens[m.id]) {
          const L = { ...layouts, screens: { ...layouts.screens } };
          delete L.screens[m.id];
          layouts = L;
          try { fs.writeFileSync(LAYOUT_FILE, JSON.stringify(layouts, null, 1)); } catch { /* kept in memory */ }
          broadcast({ t: "layout", layout: layouts });
        }
        saveDevices();
        if (d.kind === "touch") toHost({ t: "close", id: d.id });
        for (const c of wss.clients) if (c.deviceId === d.id && !c.local) c.close();
        sendDevices();
      } else if (m.t === "open_window" && ws.local) {
        let id = typeof m.id === "string" && DB.devices[m.id] && DB.devices[m.id].kind === "touch" ? m.id : null;
        if (!id) {
          id = "touch-" + crypto.randomBytes(4).toString("hex");
          DB.devices[id] = { id, kind: "touch", name: "Touch window " + (Object.values(DB.devices).filter((d) => d.kind === "touch").length + 1), profile: null, w: 0, h: 0 };
          saveDevices();
        }
        if (!toHost({ t: "open", id, name: DB.devices[id].name })) send(ws, { t: "notice", kind: "warn", text: "Touch windows need the Sidecar MFD app on Windows. Start SidecarMFD.exe and try again." });
        sendDevices();
      } else if (m.t === "close_window" && ws.local && typeof m.id === "string") {
        toHost({ t: "close", id: m.id });
      } else if (m.t === "host" && ws.local) {
        // The Windows app that shows touch windows.
        ws.isHost = true;
        sendDevices();
      } else if (m.t === "host_closed" && ws.isHost) {
        sendDevices();
      } else if (m.t === "update_info" && ws.isHost) {
        const u = m.info && typeof m.info === "object" ? m.info : null;
        if (u && JSON.stringify(u).length < 4000) { hostUpdate = u; sendDevices(); }
      } else if (["update_check", "update_install", "update_rollback", "update_auto"].includes(m.t) && ws.local && !ws.isHost) {
        if (!toHost({ t: m.t, on: !!m.on })) send(ws, { t: "notice", kind: "warn", text: "Updates need SidecarMFD.exe running on this PC." });
      } else if (m.t === "refresh_actions") {
        link.refreshActions();
      } else if (m.t === "set_passphrase" && ws.local && typeof m.passphrase === "string") {
        const p = m.passphrase.trim();
        if (!validPassphrase(p)) return send(ws, { t: "passphrase_result", ok: false, message: "Up to 128 printable characters, no spaces at the ends." });
        realPassphrase = p;
        demoOn = false;
        link.setTarget(realAddr, p);
        send(ws, { t: "passphrase_result", ok: true });
      } else if (m.t === "save_layout" && ws.local) {
        // The whole file: version 3 (pages per screen).
        const L = m.layout;
        if (!validDoc(L)) return send(ws, { t: "layout_result", ok: false, message: "Layout is not valid." });
        writeLayouts(ws, L);
      } else if (m.t === "save_screen" && ws.local) {
        // One screen's pages ("template" = what new screens start with). Other screens stay as they are.
        if (!validDoc(layouts)) return send(ws, { t: "layout_result", ok: false, message: "Save the whole layout first." });
        const id = String(m.id || "");
        if (!validPages(m.pages) || !(id === "template" || DB.devices[id])) return send(ws, { t: "layout_result", ok: false, message: "Pages are not valid." });
        const L = { ...layouts, screens: { ...layouts.screens } };
        if (id === "template") L.template = { pages: m.pages }; else L.screens[id] = { pages: m.pages };
        if (!validDoc(L)) return send(ws, { t: "layout_result", ok: false, message: "Layout is too big." });
        writeLayouts(ws, L);
      } else if (m.t === "save_theme" && ws.local) {
        if (!validTheme(m.theme)) return send(ws, { t: "notice", text: "Those colours aren't valid." });
        theme = { mode: m.theme.mode, color: m.theme.color.toLowerCase(), makers: m.theme.makers || {} };
        try { fs.mkdirSync(APP_DIR, { recursive: true }); fs.writeFileSync(THEME_FILE, JSON.stringify(theme, null, 1)); } catch { /* kept in memory */ }
        broadcast({ t: "theme", theme });
      } else if (m.t === "clear_history" && ws.local) {
        history.length = 0; vramPeak = 0; lastHitch = null;
        broadcast({ t: "history", list: history });
      } else if (m.t === "demo" && ws.local) {
        if (m.on) await startDemo(); else stopDemo();
        broadcast(statusMsg());
      } else if (m.t === "addon_msg" && typeof m.id === "string" && m.msg && typeof m.msg === "object") {
        // A screen talks to an addon. Linked phones count: they're this player's own devices.
        addons.fromPage(m.id, m.msg, { local: ws.local, device: ws.deviceId, reply: (r) => send(ws, { t: "addon", id: m.id, m: r }) });
      } else if (m.t === "addons_refresh" && ws.local) {
        addons.refreshAvailable();
      } else if (m.t === "addon_install" && ws.local && typeof m.id === "string") {
        addons.install(m.id).then((x) => send(ws, { t: "notice", kind: "good", text: (x.name || m.id) + " " + x.version + " is installed." }), (e) => send(ws, { t: "notice", kind: "warn", text: e.message }));
      } else if (m.t === "addon_remove" && ws.local && typeof m.id === "string") {
        addons.remove(m.id, !!m.keepData);
      } else if (m.t === "addon_on" && ws.local && typeof m.id === "string") {
        addons.setOn(m.id, !!m.on);
      } else if (m.t === "addons_auto" && ws.local) {
        addons.cfg.autoUpdate = !!m.on; addons.saveCfg(); addons.changed();
      } else if (m.t === "ping") {
        send(ws, { t: "pong", id: m.id });
      }
    });
  });

  link.on("status", (s) => { broadcast(statusMsg()); console.log("[game] " + s.state + (s.error ? ": " + s.error : "")); });
  link.on("actions", () => broadcast(actionsMsg()));
  link.on("contracts", (list) => broadcast({ t: "contracts", list }));
  link.on("event", (e) => broadcast({ t: "event", ...e }));
  addons.on("changed", () => broadcast({ t: "addons", ...addons.summary() }));
  setInterval(() => { const s = sample(); if (s) broadcast({ t: "sample", s }); }, 1000);

  let lastSent = -1;
  setInterval(() => {
    const f = link.frame;
    const seq = f && f.header ? f.header.sequence : -2;
    if (seq === lastSent) return;
    lastSent = seq;
    broadcast({ t: "frame", f: slim(f) });
  }, Math.round(1000 / RATE_HZ));

  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") fatal("Port " + HTTP_PORT + " is already in use. Is Sidecar MFD already running? Close the other one and try again.");
    else fatal(e.message);
  });
  server.listen(HTTP_PORT, BIND, async () => {
    const local = "http://localhost:" + HTTP_PORT;
    console.log("\nSidecar MFD is running.\n");
    console.log("  On this PC:       " + local);
    for (const u of linkUrls()) console.log("  On phone/tablet:  " + u + "  (then type the 4-digit code from Customise)");
    console.log("");
    if (args.mock) await startDemo(); else link.connect();
    if (!args["no-browser"] && process.platform === "win32") exec('start "" "' + local + '"');
  });

  const stop = () => { addons.stopAll(); link.close(); server.close(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

// When started by double-click, keep the window open long enough to read an error.
function fatal(msg) {
  console.error("\nERROR: " + msg);
  if (process.platform === "win32" && process.stdin.isTTY) {
    console.error("\nPress Enter to close.");
    process.stdin.resume();
    process.stdin.once("data", () => process.exit(1));
  } else process.exit(1);
}

main().catch((e) => fatal(e.message || String(e)));
