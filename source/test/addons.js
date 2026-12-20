// Test: addons. Two addons in the data folder (one waiting for a missing one), topics, services,
// messages between a screen and an addon, which files are served, and installing, updating and
// removing an addon from a pretend GitHub release, with the SHA-256 check.
"use strict";
const { spawn, execFileSync } = require("child_process");
const http = require("http");
const path = require("path");
const os = require("os");
const fs = require("fs");
const crypto = require("crypto");
const WebSocket = require("ws");

const port = 9100 + Math.floor(Math.random() * 600);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sidecar-addons-"));
const kids = [];
const fail = (m) => { console.error("FAIL: " + m); kids.forEach((k) => k.kill()); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log("ok - " + m); };
setTimeout(() => fail("timeout"), 40000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bin = process.env.SIDECAR_BIN;

function addon(dir, manifest, files) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "addon.json"), JSON.stringify(manifest));
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
}
const HELLO_SERVER = (v) => `module.exports.start = (api) => {
  api.publish("hello.topic", { v: "${v}", demo: api.game.demo() });
  api.serve("ping", (x) => ({ pong: x }));
  api.page.on("hi", (m, from) => from.reply({ k: "hi", back: m.n + 1, local: from.local }));
  const s = api.settings.get(); s.starts = (s.starts || 0) + 1; api.settings.set(s);
  return { stop() {} };
};`;
addon(path.join(dataDir, "addons", "hello"), { id: "hello", name: "Hello", version: "1.0.0", sidecar: ">=2.6.0", server: "server.js", page: ["page.js"] },
  { "server.js": HELLO_SERVER("one"), "page.js": "window.__hello = 1;", "secret.txt": "not for screens" });
addon(path.join(dataDir, "addons", "needy"), { id: "needy", name: "Needy", version: "1.0.0", requires: ["missing"], page: ["page.js"] }, { "page.js": "" });
addon(path.join(dataDir, "addons", "future"), { id: "future", name: "Future", version: "1.0.0", sidecar: ">=99.0.0" }, {});

// A pretend GitHub: the releases list, and the zips with their fingerprints.
const zipDir = fs.mkdtempSync(path.join(os.tmpdir(), "addon-zip-"));
function makeZip(id, ver, serverText) {
  const src = path.join(zipDir, id + "-" + ver);
  addon(src, { id, name: id, version: ver, sidecar: ">=2.6.0", server: "server.js", page: ["page.js"] }, { "server.js": serverText, "page.js": "" });
  const out = path.join(zipDir, "addon-" + id + "-" + ver + ".zip");
  execFileSync("zip", ["-qr", out, "."], { cwd: src });
  return out;
}
const files = {};
const serve = (name, buf) => { files["/dl/" + name] = buf; };
const z1 = makeZip("hello", "1.1.0", HELLO_SERVER("two"));
serve("addon-hello-1.1.0.zip", fs.readFileSync(z1));
serve("addon-hello-1.1.0.zip.sha256", crypto.createHash("sha256").update(fs.readFileSync(z1)).digest("hex") + "  addon-hello-1.1.0.zip\n");
const z2 = makeZip("bad", "1.0.0", "module.exports.start = () => {};");
serve("addon-bad-1.0.0.zip", fs.readFileSync(z2));
serve("addon-bad-1.0.0.zip.sha256", "0".repeat(64));
let gh;
const ghUrl = () => "http://127.0.0.1:" + gh.address().port;
gh = http.createServer((req, res) => {
  if (req.url.startsWith("/repos/test/addons/releases")) {
    res.setHeader("Content-Type", "application/json");
    const as = (n) => ({ name: n, size: files["/dl/" + n].length, browser_download_url: ghUrl() + "/dl/" + n });
    return res.end(JSON.stringify([{ name: "v1", draft: false, prerelease: false, assets: Object.keys(files).map((k) => as(k.slice(4))) }]));
  }
  if (files[req.url]) return res.end(files[req.url]);
  res.statusCode = 404; res.end();
});

function open() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const box = { ws, msgs: [], waiters: [], wait(pred, ms = 8000) {
      return new Promise((res, rej) => {
        const f = box.msgs.find((m) => { try { return pred(m); } catch { return false; } }); if (f) return res(f);
        const to = setTimeout(() => rej(new Error("waited too long")), ms);
        box.waiters.push((m) => { let y = false; try { y = pred(m); } catch { /* no */ } if (y) { clearTimeout(to); res(m); } return y; });
      });
    } };
    ws.on("message", (raw) => { const m = JSON.parse(raw); box.msgs.push(m); box.waiters = box.waiters.filter((w) => !w(m)); });
    ws.on("open", () => resolve(box));
    ws.on("error", reject);
  });
}
const send = (b, m) => b.ws.send(JSON.stringify(m));

gh.listen(0, async () => {
  const env = { ...process.env, SIDECAR_ADDONS_API: ghUrl(), SIDECAR_ADDONS_REPO: "test/addons" };
  const pc = spawn(bin || process.execPath, [...(bin ? [] : [path.join(__dirname, "..", "bridge.js")]), "--mock", "--port", String(port), "--bind", "127.0.0.1", "--no-browser", "--no-addon-updates", "--data-dir", dataDir], { env, stdio: "ignore" });
  kids.push(pc);
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/check`)).ok) break; } catch { /* starting */ } await sleep(250); }
    const b = await open();
    const sum = await b.wait((m) => m.t === "addons");
    const st = (id, s = sum) => (s.installed.find((a) => a.id === id) || {}).state;
    ok(st("hello") === "running", "an addon in the data folder starts");
    ok(st("needy") === "waiting" && /missing/.test(sum.installed.find((a) => a.id === "needy").error), "an addon that needs a missing one waits, and says why");
    ok(st("future") === "error" && /Update Sidecar/.test(sum.installed.find((a) => a.id === "future").error), "an addon for a newer Sidecar doesn't start");
    const tp = await b.wait((m) => m.t === "topic" && m.name === "hello.topic");
    ok(tp.value.v === "one", "its topic reaches the screen");
    send(b, { t: "addon_msg", id: "hello", msg: { t: "hi", n: 41 } });
    const rep = await b.wait((m) => m.t === "addon" && m.id === "hello" && m.m.k === "hi");
    ok(rep.m.back === 42 && rep.m.local === true, "a screen's message reaches the addon, and it answers that screen");
    const page = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.text());
    ok(page.includes("/addons/hello/page.js?v=1.0.0") && !page.includes("/addons/needy/"), "the page loads running addons' scripts only");
    ok((await fetch(`http://127.0.0.1:${port}/addons/hello/page.js`)).status === 200, "page files are served");
    ok((await fetch(`http://127.0.0.1:${port}/addons/hello/server.js`)).status === 404 && (await fetch(`http://127.0.0.1:${port}/addons/hello/secret.txt`)).status === 404, "other files aren't");
    ok((await fetch(`http://127.0.0.1:${port}/addons/hello/..%2Faddon.json`)).status === 404, "no way out of the addon's folder");

    send(b, { t: "addons_refresh" });
    const av = await b.wait((m) => m.t === "addons" && m.available && m.available.length === 2);
    ok(av.available.find((a) => a.id === "hello").version === "1.1.0", "releases on GitHub are listed");
    send(b, { t: "addon_install", id: "bad" });
    const bad = await b.wait((m) => m.t === "notice" && /SHA-256/.test(m.text));
    ok(bad && !fs.existsSync(path.join(dataDir, "addons", "bad")), "a download that doesn't match its fingerprint is refused, nothing installed");
    b.msgs.length = 0;
    send(b, { t: "addon_install", id: "hello" });
    await b.wait((m) => m.t === "notice" && /1\.1\.0 is installed/.test(m.text));
    const tp2 = await b.wait((m) => m.t === "topic" && m.name === "hello.topic" && m.value.v === "two");
    ok(!!tp2, "update installed and started");
    ok(JSON.parse(fs.readFileSync(path.join(dataDir, "addons", "hello", "data", "settings.json"), "utf8")).starts === 2, "the addon's data folder is kept through the update");
    ok(!!(await b.wait((m) => m.t === "addons_reload")), "screens are told to reload");
    send(b, { t: "addon_on", id: "hello", on: false });
    const off = await b.wait((m) => m.t === "addons" && st("hello", m) === "off");
    ok(!!off && JSON.parse(fs.readFileSync(path.join(dataDir, "sidecar-addons.json"), "utf8")).disabled.includes("hello"), "turned off, and remembered");
    send(b, { t: "addon_remove", id: "hello", keepData: true });
    await b.wait((m) => m.t === "addons" && !m.installed.some((a) => a.id === "hello"));
    ok(fs.existsSync(path.join(dataDir, "addons", "hello", "data", "settings.json")) && !fs.existsSync(path.join(dataDir, "addons", "hello", "server.js")), "removed, keeping its data when asked");
    console.log("All addon tests passed.");
    kids.forEach((k) => k.kill()); gh.close();
    process.exit(0);
  } catch (e) { fail(e.stack || e.message); }
});
