// Test: linking with the 4-digit code, screens, touch window requests, layouts and perf history.
"use strict";
const { spawn } = require("child_process");
const path = require("path");
const os = require("os");
const fs = require("fs");
const WebSocket = require("ws");
const port = 9000 + Math.floor(Math.random() * 900);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sidecar-test-"));
const bin = process.env.SIDECAR_BIN;
const child = spawn(bin || process.execPath, [...(bin ? [] : [path.join(__dirname, "..", "bridge.js")]), "--mock", "--port", String(port), "--bind", "0.0.0.0", "--no-browser", "--data-dir", dataDir], { stdio: "ignore" });
const lan = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === "IPv4" && !a.internal);
const fail = (m) => { console.error("FAIL: " + m); child.kill(); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok - " + m); };
setTimeout(() => fail("timeout"), 25000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function open(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const box = { ws, msgs: [], wait(t, pred = () => true, ms = 5000) {
      return new Promise((res, rej) => {
        const f = box.msgs.find((m) => m.t === t && pred(m)); if (f) return res(f);
        const to = setTimeout(() => rej(new Error("no " + t)), ms);
        box.waiters.push((m) => { if (m.t === t && pred(m)) { clearTimeout(to); res(m); return true; } return false; });
      });
    }, waiters: [] };
    ws.on("message", (raw) => { const m = JSON.parse(raw); box.msgs.push(m); box.waiters = box.waiters.filter((w) => !w(m)); });
    ws.on("open", () => resolve(box));
    ws.on("unexpected-response", (req, res) => reject(new Error("HTTP " + res.statusCode)));
    ws.on("error", reject);
  });
}
const post = (base, body) => fetch(base + "/api/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, j: await r.json() }));
const send = (b, m) => b.ws.send(JSON.stringify(m));

(async () => {
  const local = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i++) { try { if ((await fetch(local + "/api/check")).ok) break; } catch { /* starting */ } await sleep(250); }
  const pc = await open(`ws://127.0.0.1:${port}/ws`);
  const hello = await pc.wait("hello");
  ok(hello.local === true, "PC page is local");
  send(pc, { t: "register", id: "pc-testtest", w: 1600, h: 780, first: true });
  let dev = await pc.wait("devices", (m) => m.list.some((d) => d.id === "pc-testtest"));
  ok(/^\d{4}$/.test(dev.code), "4-digit code shown on the PC: " + dev.code);
  ok(dev.list.find((d) => d.id === "pc-testtest").w === 1600, "PC screen size stored");

  // Wrong code, then the right one.
  const bad = await post(local, { code: dev.code === "0000" ? "1111" : "0000", name: "x" });
  ok(bad.status === 401 && !bad.j.token, "wrong code refused");
  const good = await post(local, { code: dev.code, name: "Test tablet" });
  ok(good.status === 200 && good.j.token && good.j.id, "right code gives a token");
  const again = await post(local, { code: dev.code, name: "Again" });
  ok(again.status === 401, "a code works only once");
  dev = await pc.wait("devices", (m) => m.list.some((d) => d.name === "Test tablet"));
  ok(dev.code !== null, "new code after linking");

  if (lan) {
    const remote = `http://${lan.address}:${port}`;
    const c1 = await fetch(remote + "/api/check").then((r) => r.status);
    ok(c1 === 401, "remote without token is refused");
    const c2 = await fetch(remote + "/api/check?token=" + good.j.token).then((r) => r.status);
    ok(c2 === 200, "remote with token is accepted");
    let refused = false;
    try { await open(`ws://${lan.address}:${port}/ws`); } catch { refused = true; }
    ok(refused, "remote WebSocket without token is refused");
    const tab = await open(`ws://${lan.address}:${port}/ws?token=${good.j.token}`);
    const h2 = await tab.wait("hello");
    ok(h2.local === false, "tablet connects with its token");
    ok(!tab.msgs.some((m) => m.t === "devices"), "tablet doesn't get the device list or code");
    send(tab, { t: "register", w: 820, h: 1100 });
    const you = await tab.wait("you", (m) => m.device.w === 820);
    ok(you.device.name === "Test tablet", "tablet knows its own name and size");
    const fr = await tab.wait("frame", (m) => m.f && m.f.game && m.f.game.debug);
    ok(fr.f.game.debug.fps > 0 && fr.f.game.debug.network, "frames carry performance data");
    send(tab, { t: "save_layout", layout: { version: 3, template: { pages: [{ id: "x", name: "x", show: "combat", widgets: [] }] }, screens: {} } });
    await sleep(300);
    ok(!tab.msgs.some((m) => m.t === "layout_result" && m.ok), "tablet can't change layouts");
    // Profile for the tablet, then forget it: its connection closes.
    send(pc, { t: "set_device", id: good.j.id, profile: { combat: "perf" } });
    const y2 = await tab.wait("you", (m) => m.device.profile && m.device.profile.combat === "perf");
    ok(!!y2, "the PC can set what the tablet shows");
    const closed = new Promise((r) => tab.ws.on("close", r));
    send(pc, { t: "forget_device", id: good.j.id });
    await closed;
    ok(true, "forgetting the tablet disconnects it");
    const c3 = await fetch(remote + "/api/check?token=" + good.j.token).then((r) => r.status);
    ok(c3 === 401, "forgotten token no longer works");
  } else console.log("skip - no LAN address for remote tests");

  // Touch windows: without the Windows app, then with a fake one.
  send(pc, { t: "open_window" });
  const note = await pc.wait("notice");
  ok(/SidecarMFD\.exe/.test(note.text), "asks for the Windows app when it isn't running");
  const host = await open(`ws://127.0.0.1:${port}/ws`);
  send(host, { t: "host" });
  dev = await pc.wait("devices", (m) => m.host === true);
  host.msgs = [];
  ok(true, "PC page sees the Windows app");
  send(pc, { t: "open_window" });
  const req = await host.wait("open", (m) => /^touch-/.test(m.id) && m.id !== "touch-old");
  ok(/^Touch window \d+$/.test(req.name), "Windows app is asked to open " + req.id);
  const panel = await open(`ws://127.0.0.1:${port}/ws`);
  send(panel, { t: "register", id: req.id, w: 1024, h: 520, first: true });
  dev = await pc.wait("devices", (m) => m.list.some((d) => d.id === req.id && d.online && d.w === 1024));
  ok(true, "touch window shows up as a connected screen");
  send(pc, { t: "close_window", id: req.id });
  const cl = await host.wait("close", (m) => m.id === req.id);
  ok(!!cl, "closing a touch window goes to the Windows app");
  ok(!host.msgs.some((m) => m.t === "frame"), "the Windows app gets no game data once it says it is the app");

  // Updates: the Windows app reports its state, the PC page's buttons go to it.
  send(host, { t: "update_info", info: { current: "2.1.0", latest: "2.2.0", available: true, busy: false, status: "ready", previous: "2.0.0", auto: true } });
  const du = await pc.wait("devices", (m) => m.update && m.update.latest === "2.2.0");
  ok(du.update.available === true, "PC page sees that an update is available");
  send(pc, { t: "update_install" });
  ok(!!(await host.wait("update_install")), "Update button goes to the Windows app");
  send(pc, { t: "update_auto", on: false });
  ok((await host.wait("update_auto")).on === false, "auto-check switch goes to the Windows app");

  // Layouts: old shapes refused, v3 pages saved per screen and sent to everyone.
  send(pc, { t: "save_layout", layout: { screens: {} } });
  const r1 = await pc.wait("layout_result");
  ok(r1.ok === false, "old layout shape refused");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  send(pc, { t: "save_layout", layout: { version: 2, profile: {}, layouts: [{ id: "a", name: "A", rows: 12, widgets: [] }] } });
  ok((await pc.wait("layout_result")).ok === false, "v2 layout refused");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  const pg = (id, name, show) => ({ id, name, show, rows: 24, widgets: [{ id: "w1", type: "client", x: 0, y: 0, w: 8, h: 6, opts: {}, title: "" }] });
  const L = { version: 3, template: { pages: [pg("p-combat", "Combat", "combat")] }, screens: {} };
  send(pc, { t: "save_layout", layout: L });
  ok((await pc.wait("layout_result")).ok === true, "v3 layout saved");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  const lb = await panel.wait("layout", (m) => m.layout && m.layout.version === 3);
  ok(lb.layout.template.pages[0].name === "Combat", "layout sent to the touch window");
  send(pc, { t: "save_screen", id: req.id, pages: [pg("p-combat", "Window combat", "combat"), pg("trade", "Trading", "manual")] });
  ok((await pc.wait("layout_result")).ok === true, "one screen's pages saved");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  const ls = await panel.wait("layout", (m) => m.layout && m.layout.screens && m.layout.screens[req.id]);
  ok(ls.layout.screens[req.id].pages[1].show === "manual" && ls.layout.template.pages[0].name === "Combat", "screen pages saved without changing the others");
  send(pc, { t: "save_screen", id: "template", pages: [pg("p-quantum", "Quantum", "quantum")] });
  ok((await pc.wait("layout_result")).ok === true, "new-screen pages saved");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  send(pc, { t: "save_screen", id: "nope", pages: [pg("a", "a", "combat")] });
  ok((await pc.wait("layout_result")).ok === false, "unknown screen refused");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, "sidecar-layout.json"), "utf8"));
  ok(onDisk.screens[req.id] && onDisk.template.pages[0].id === "p-quantum", "per-screen pages written to disk");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout");
  send(pc, { t: "forget_device", id: req.id });
  const lf = await pc.wait("layout", (m) => m.layout && m.layout.screens && !m.layout.screens[req.id]);
  ok(!!lf, "forgetting a screen removes its pages");
  // Colours: saved by the PC, sent to every screen, bad ones refused.
  send(pc, { t: "save_theme", theme: { mode: "ship", color: "#39d0ff", makers: { drake: "#ff9f1c" } } });
  const th = await panel.wait("theme", (m) => m.theme && m.theme.makers && m.theme.makers.drake === "#ff9f1c");
  ok(th.theme.mode === "ship", "colours sent to the touch window");
  ok(JSON.parse(fs.readFileSync(path.join(dataDir, "sidecar-theme.json"), "utf8")).makers.drake === "#ff9f1c", "colours saved in the data folder");
  send(pc, { t: "save_theme", theme: { mode: "ship", color: "#39d0ff", makers: { aegis: { a: "#112233", bg: "#000000" } } } });
  ok(!!(await panel.wait("theme", (m) => m.theme && m.theme.makers.aegis && m.theme.makers.aegis.bg === "#000000")), "a maker's full palette can be changed");
  send(pc, { t: "save_theme", theme: { mode: "ship", color: "#39d0ff", makers: { aegis: { nope: "#112233" } } } });
  ok(!!(await pc.wait("notice", (m) => /colours/.test(m.text))), "unknown palette keys refused");
  pc.msgs = pc.msgs.filter((m) => m.t !== "notice");
  send(pc, { t: "save_theme", theme: { mode: "fixed", color: "red" } });
  ok(!!(await pc.wait("notice", (m) => /colours/.test(m.text))), "bad colours refused");
  const ok2 = await fetch(local + "/icons/lights.svg").then((r) => r.text());
  ok(/stroke="#ffffff"/.test(ok2) && !/script/i.test(ok2), "icons are built in and plain white");
  for (const n of ["toggleEquipHelmet", "visor_wipe", "enter_remote_turret", "emote_greet", "emote_reply", "emote_celebrate", "emote_taunt", "emote_mood", "emote_military"]) {
    const t = await fetch(local + "/icons/" + n + ".svg").then((r) => r.text());
    ok(/#ffffff/.test(t) && !/c2pa|metadata|script/i.test(t) && !/placeholder/i.test(t), "v2.5 icon " + n + " built in and clean");
  }
  const ic = await fetch(local + "/icons/not_made_yet.svg");
  ok(ic.status === 200 && /svg/.test(ic.headers.get("content-type") || "") && /<svg/.test(await ic.text()), "missing icons show the placeholder");
  ok(fs.existsSync(path.join(dataDir, "sidecar-layout.json")) && fs.existsSync(path.join(dataDir, "sidecar-devices.json")), "layouts and devices saved in the data folder");
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, "sidecar-devices.json"), "utf8"));
  ok(!JSON.stringify(saved).includes(good.j.token), "tokens are stored only as hashes");

  // Perf history.
  const smp = await pc.wait("sample", () => true, 4000);
  ok(smp.s && typeof smp.s.fps === "number", "1-second performance samples");

  // Too many wrong codes lock linking for a while.
  for (let i = 0; i < 5; i++) await post(local, { code: "abcd", name: "x" });
  const locked = await post(local, { code: "0000", name: "x" });
  ok(locked.status === 429, "linking locks after 5 wrong codes");

  console.log("PASS");
  child.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => fail(e.stack || e.message));
