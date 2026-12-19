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
    send(tab, { t: "save_layout", layout: { version: 2, layouts: [{ id: "x", name: "x", widgets: [] }], profile: {} } });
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

  // Layouts: old shape refused, new one saved and sent to everyone.
  send(pc, { t: "save_layout", layout: { screens: {} } });
  const r1 = await pc.wait("layout_result");
  ok(r1.ok === false, "old layout shape refused");
  pc.msgs = pc.msgs.filter((m) => m.t !== "layout_result");
  const L = { version: 2, profile: { combat: "a" }, layouts: [{ id: "a", name: "A", rows: 12, widgets: [{ id: "w1", type: "client", x: 0, y: 0, w: 4, h: 3, opts: {}, title: "" }] }] };
  send(pc, { t: "save_layout", layout: L });
  const r2 = await pc.wait("layout_result");
  ok(r2.ok === true, "new layout saved");
  const lb = await panel.wait("layout", (m) => m.layout && m.layout.version === 2);
  ok(lb.layout.layouts[0].name === "A", "layout sent to the touch window");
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
