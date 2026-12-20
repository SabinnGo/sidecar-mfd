// Sidecar MFD addons: finds addons/<id>/addon.json next to the app, starts their server part,
// starts and stops their helper exe, passes topics and services between them, serves their
// page files, and installs and updates them from the addons repo's GitHub releases.
// See ADDON-API.md in the addons repo.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const https = require("https");
const http = require("http");
const { spawn } = require("child_process");
const { createRequire } = require("module");
const { EventEmitter } = require("events");

const REPO = process.env.SIDECAR_ADDONS_REPO || "SabinnGo/sidecar-addons";
const API = process.env.SIDECAR_ADDONS_API || "https://api.github.com"; // another address only for tests
const ID_RE = /^[a-z][a-z0-9-]{1,30}$/;
const SIDECAR_VERSION = global.__SIDECAR_VERSION || "2.6.0";

const cmpVer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
const satisfies = (v, range) => { const m = /^>=\s*([\d.]+)$/.exec(String(range || "").trim()); return !m || cmpVer(v, m[1]) >= 0; };

// ---------- a small zip reader (stored and deflated entries) ----------
function unzip(buf, dest) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  let count = buf.readUInt16LE(eocd + 10), cd = buf.readUInt32LE(eocd + 16);
  if (cd === 0xffffffff || count === 0xffff) { // zip64
    const loc = buf.readUInt32LE(eocd - 20) === 0x07064b50 ? Number(buf.readBigUInt64LE(eocd - 12)) : -1;
    if (loc < 0) throw new Error("zip64 without a locator");
    count = Number(buf.readBigUInt64LE(loc + 32)); cd = Number(buf.readBigUInt64LE(loc + 48));
  }
  const root = path.resolve(dest);
  for (let n = 0, p = cd; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip directory");
    const method = buf.readUInt16LE(p + 10);
    let csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), off = buf.readUInt32LE(p + 42);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen).replace(/\\/g, "/");
    // zip64 extra field
    for (let e = p + 46 + nlen; e < p + 46 + nlen + xlen;) {
      const id = buf.readUInt16LE(e), sz = buf.readUInt16LE(e + 2);
      if (id === 1) { let q = e + 4; if (usize === 0xffffffff) { usize = Number(buf.readBigUInt64LE(q)); q += 8; } if (csize === 0xffffffff) { csize = Number(buf.readBigUInt64LE(q)); q += 8; } if (off === 0xffffffff) off = Number(buf.readBigUInt64LE(q)); }
      e += 4 + sz;
    }
    p += 46 + nlen + xlen + clen;
    const out = path.resolve(root, name);
    if (out !== root && !out.startsWith(root + path.sep)) throw new Error("unsafe path in zip: " + name);
    if (name.endsWith("/")) { fs.mkdirSync(out, { recursive: true }); continue; }
    const lh = off, data = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
    const raw = buf.subarray(data, data + csize);
    const content = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!content) throw new Error("unsupported zip method " + method);
    if (content.length !== usize) throw new Error("size mismatch in zip: " + name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, content);
  }
}

function get(url, { json = false, max = 400e6 } = {}) {
  return new Promise((resolve, reject) => {
    const req = (url.startsWith("http:") ? http : https).get(url, { headers: { "User-Agent": "SidecarMFD/" + SIDECAR_VERSION, Accept: json ? "application/vnd.github+json" : "*/*" }, timeout: 30000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(get(res.headers.location, { json, max })); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(url.replace(/\?.*/, "") + " answered " + res.statusCode)); }
      const chunks = []; let n = 0;
      res.on("data", (c) => { n += c.length; if (n > max) { req.destroy(); reject(new Error("download too big")); } else chunks.push(c); });
      res.on("end", () => { const b = Buffer.concat(chunks); try { resolve(json ? JSON.parse(b.toString("utf8")) : b); } catch (e) { reject(e); } });
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
  });
}

class Addons extends EventEmitter {
  // ctx: { appDir, game: GameLink, broadcast(msg), sendTo(ws, msg), log(text), bundled: { ws } }
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.dir = path.join(ctx.appDir, "addons");
    this.cfgFile = path.join(ctx.appDir, "sidecar-addons.json");
    this.cfg = Object.assign({ disabled: [], autoUpdate: true }, readJson(this.cfgFile) || {});
    this.list = new Map(); // id -> { manifest, dir, state, error, mod, helper }
    this.topics = new Map(); // topic -> value
    this.subs = new Map(); // topic -> Set(fn)
    this.services = new Map(); // "addon.name" -> fn
    this.pageHandlers = new Map(); // id -> Map(type -> fn)
    this.helperSockets = new Map(); // id -> ws
    this.tokens = new Map(); // token -> id
    this.available = null; // from GitHub
    this.busy = null;
  }

  saveCfg() { try { fs.writeFileSync(this.cfgFile, JSON.stringify(this.cfg, null, 1)); } catch { /* kept in memory */ } }
  log(id, text) { this.ctx.log("[" + id + "] " + text); }

  scan() {
    const found = [];
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return found; }
    for (const name of names) {
      const dir = path.join(this.dir, name);
      const m = readJson(path.join(dir, "addon.json"));
      if (!m || m.id !== name || !ID_RE.test(m.id)) continue;
      found.push({ manifest: m, dir });
    }
    return found;
  }

  startAll() {
    const found = this.scan();
    for (const a of found) this.list.set(a.manifest.id, { ...a, state: "stopped", error: null });
    // Start in order: addons before the ones that require them.
    const started = new Set();
    const tryStart = (id, depth = 0) => {
      if (started.has(id) || depth > 10) return;
      const a = this.list.get(id);
      if (!a) return;
      for (const r of a.manifest.requires || []) tryStart(r, depth + 1);
      started.add(id);
      this.start(id);
    };
    for (const id of this.list.keys()) tryStart(id);
    this.changed();
  }

  missing(a) { return (a.manifest.requires || []).filter((r) => { const x = this.list.get(r); return !x || this.cfg.disabled.includes(r); }); }

  start(id) {
    const a = this.list.get(id);
    if (!a || a.state === "running") return;
    a.error = null;
    if (this.cfg.disabled.includes(id)) { a.state = "off"; return; }
    if (!satisfies(SIDECAR_VERSION, a.manifest.sidecar)) { a.state = "error"; a.error = "Needs Sidecar " + a.manifest.sidecar + ". Update Sidecar first."; return; }
    const miss = this.missing(a);
    if (miss.length) { a.state = "waiting"; a.error = "Needs the " + miss.join(" and ") + " addon" + (miss.length > 1 ? "s" : "") + "."; return; }
    try {
      const api = this.makeApi(a);
      a.api = api;
      if (a.manifest.server) {
        const file = path.join(a.dir, a.manifest.server);
        const req = createRequire(file);
        delete req.cache[req.resolve(file)];
        const mod = req(file);
        a.mod = mod && typeof mod.start === "function" ? mod.start(api) || null : null;
      }
      if (a.manifest.helper && a.manifest.helper.autostart && !a.helper) api.helper.start();
      a.state = "running";
      this.log(id, "started (" + a.manifest.version + ")");
    } catch (e) {
      a.state = "error"; a.error = e.message;
      this.log(id, "couldn't start: " + (e.stack || e.message));
    }
  }

  stop(id) {
    const a = this.list.get(id);
    if (!a) return;
    try { if (a.mod && a.mod.stop) a.mod.stop(); } catch (e) { this.log(id, "stop: " + e.message); }
    a.mod = null;
    if (a.api) a.api.helper.stop();
    this.pageHandlers.delete(id);
    for (const k of [...this.services.keys()]) if (k.startsWith(id + ".")) this.services.delete(k);
    for (const set of this.subs.values()) for (const fn of [...set]) if (fn.__addon === id) set.delete(fn);
    a.state = this.cfg.disabled.includes(id) ? "off" : "stopped";
  }

  stopAll() { for (const id of [...this.list.keys()].reverse()) this.stop(id); }

  makeApi(a) {
    const id = a.manifest.id, self = this;
    const dataDir = path.join(a.dir, "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const settingsFile = path.join(dataDir, "settings.json");
    const game = this.ctx.game;
    const helper = {
      proc: null, restarts: [], url: null,
      start() {
        if (!a.manifest.helper || helper.proc) return;
        const exe = path.join(a.dir, a.manifest.helper.exe);
        if (!exe.startsWith(a.dir + path.sep) || !fs.existsSync(exe)) { self.log(id, "helper not found: " + a.manifest.helper.exe); return; }
        const token = crypto.randomBytes(18).toString("base64url");
        for (const [t, x] of self.tokens) if (x === id) self.tokens.delete(t);
        self.tokens.set(token, id);
        helper.url = "ws://127.0.0.1:" + self.ctx.port + "/addon?token=" + token;
        const p = spawn(exe, (a.manifest.helper.args || []).map(String), { cwd: path.dirname(exe), windowsHide: false, stdio: ["ignore", "pipe", "pipe"],
          env: { ...process.env, SIDECAR_ADDON_PORT: String(self.ctx.port), SIDECAR_ADDON_TOKEN: token, SIDECAR_ADDON_DATA: dataDir, SIDECAR_ADDON_ID: id } });
        helper.proc = p;
        const out = (d) => String(d).split(/\r?\n/).filter(Boolean).slice(0, 20).forEach((l) => self.log(id, l.slice(0, 300)));
        p.stdout.on("data", out); p.stderr.on("data", out);
        p.on("error", (e) => self.log(id, "helper: " + e.message));
        p.on("exit", (code) => {
          if (helper.proc !== p) return;
          helper.proc = null;
          self.log(id, "helper stopped (" + code + ")");
          // Restart a crashed helper, at most 3 times a minute.
          if (a.state === "running" && a.manifest.helper.autostart && !helper.stopping) {
            const now = Date.now(); helper.restarts = helper.restarts.filter((t) => now - t < 60e3);
            if (helper.restarts.length < 3) { helper.restarts.push(now); setTimeout(() => helper.start(), 2000); }
          }
          helper.stopping = false;
          self.changed();
        });
        self.changed();
      },
      stop() {
        const p = helper.proc;
        if (!p) return;
        helper.stopping = true; helper.proc = null;
        try { const ws = self.helperSockets.get(id); if (ws) ws.close(); } catch { /* ignore */ }
        try { if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/t", "/f"], { windowsHide: true }); else p.kill(); } catch { /* ignore */ }
      },
      send(msg) { const ws = self.helperSockets.get(id); if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "page", msg, local: true })); },
      get running() { return !!helper.proc; },
    };
    a.helper = helper;
    return {
      id, version: a.manifest.version, dataDir,
      log: (t) => self.log(id, String(t)),
      require: (name) => { if (self.ctx.bundled[name]) return self.ctx.bundled[name]; throw new Error("Sidecar doesn't bundle " + name); },
      game: {
        frame: () => game.frame,
        status: () => game.status,
        demo: () => !!(self.ctx.isDemo && self.ctx.isDemo()),
        contract: () => (game.contract && game.contract.tracked ? game.contract.details : null),
        on: (ev, fn) => { game.on(ev, fn); },
        trigger: (action, holdMs) => game.trigger(action, holdMs || 0),
      },
      page: {
        broadcast: (msg) => self.ctx.broadcast({ ...msg, t: "addon", id, m: msg }),
        on: (type, fn) => { if (!self.pageHandlers.has(id)) self.pageHandlers.set(id, new Map()); self.pageHandlers.get(id).set(type, fn); },
      },
      publish: (topic, value) => self.publish(topic, value),
      subscribe: (topic, fn) => { fn.__addon = id; if (!self.subs.has(topic)) self.subs.set(topic, new Set()); self.subs.get(topic).add(fn); if (self.topics.has(topic)) { try { fn(self.topics.get(topic)); } catch (e) { self.log(id, e.message); } } },
      serve: (name, fn) => { self.services.set(id + "." + name, fn); },
      call: async (addon, name, args) => { const fn = self.services.get(addon + "." + name); if (!fn) throw new Error("No service " + addon + "." + name); return fn(args); },
      helper,
      settings: {
        get: () => readJson(settingsFile) || {},
        set: (o) => { try { fs.writeFileSync(settingsFile, JSON.stringify(o, null, 1)); } catch (e) { self.log(id, "settings: " + e.message); } },
      },
    };
  }

  publish(topic, value) {
    if (typeof topic !== "string" || topic.length > 60) return;
    this.topics.set(topic, value);
    for (const fn of this.subs.get(topic) || []) { try { fn(value); } catch (e) { this.ctx.log("[topic " + topic + "] " + e.message); } }
    this.ctx.broadcast({ t: "topic", name: topic, value });
  }

  // A message from a Sidecar screen to an addon.
  fromPage(id, msg, from) {
    const h = this.pageHandlers.get(id);
    const fn = h && (h.get(msg && msg.t) || h.get("*"));
    if (fn) { try { fn(msg, from); } catch (e) { this.log(id, e.message); } }
    // The helper gets screens' messages too.
    const ws = this.helperSockets.get(id);
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: "page", msg, local: !!from.local }));
  }

  // The helper's WebSocket: /addon?token=… (127.0.0.1 only).
  helperConnected(token, ws) {
    const id = this.tokens.get(token);
    if (!id) return false;
    const old = this.helperSockets.get(id);
    if (old && old !== ws) try { old.close(); } catch { /* ignore */ }
    this.helperSockets.set(id, ws);
    const a = this.list.get(id);
    const frames = a && a.manifest.helper && a.manifest.helper.frames;
    let ft = null;
    if (frames) ft = setInterval(() => { const f = this.ctx.game.frame; if (f && ws.readyState === 1) ws.send(JSON.stringify({ t: "frame", f })); }, 500);
    ws.on("message", (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === "publish") this.publish(m.topic, m.value);
      else if (m.t === "log") this.log(id, String(m.text).slice(0, 500));
      else if (m.t === "page" && m.msg && typeof m.msg === "object") this.ctx.broadcast({ ...m.msg, t: "addon", id, m: m.msg });
    });
    ws.on("close", () => { clearInterval(ft); if (this.helperSockets.get(id) === ws) this.helperSockets.delete(id); });
    for (const [topic, value] of this.topics) ws.send(JSON.stringify({ t: "topic", name: topic, value }));
    return true;
  }

  // ---------- for the page ----------
  pageFiles() {
    const out = [];
    for (const a of this.list.values()) {
      if (a.state !== "running") continue;
      for (const f of [].concat(a.manifest.page || [])) if (/^[\w./-]+\.(js|css)$/.test(f) && !f.includes("..")) out.push("/addons/" + a.manifest.id + "/" + f + "?v=" + encodeURIComponent(a.manifest.version));
    }
    return out;
  }
  // Serves /addons/<id>/<file> for page files only.
  file(urlPath) {
    const m = /^\/addons\/([a-z][a-z0-9-]{1,30})\/([\w./-]+)$/.exec(urlPath);
    if (!m || m[2].includes("..")) return null;
    const a = this.list.get(m[1]);
    if (!a || a.state !== "running") return null;
    const allowed = [].concat(a.manifest.page || []).concat(a.manifest.assets || []);
    if (!allowed.some((f) => f === m[2] || (f.endsWith("/") && m[2].startsWith(f)))) return null;
    const file = path.join(a.dir, m[2]);
    if (!file.startsWith(a.dir + path.sep)) return null;
    try { return fs.readFileSync(file); } catch { return null; }
  }

  summary() {
    return {
      repo: REPO, autoUpdate: this.cfg.autoUpdate, busy: this.busy,
      installed: [...this.list.values()].map((a) => ({ id: a.manifest.id, name: a.manifest.name || a.manifest.id, version: a.manifest.version, description: a.manifest.description || "",
        requires: a.manifest.requires || [], state: a.state, error: a.error, helper: !!(a.helper && a.helper.running), on: !this.cfg.disabled.includes(a.manifest.id) })),
      available: this.available,
    };
  }
  changed() { this.emit("changed"); }

  // ---------- install and update from GitHub releases ----------
  // Assets: addon-<id>-<version>.zip and addon-<id>-<version>.zip.sha256
  async refreshAvailable() {
    try {
      const rels = await get(API + "/repos/" + REPO + "/releases?per_page=30", { json: true });
      const best = new Map();
      for (const r of rels) {
        if (r.draft || r.prerelease) continue;
        for (const as of r.assets || []) {
          const m = /^addon-([a-z][a-z0-9-]{1,30})-(\d+\.\d+\.\d+)\.zip$/.exec(as.name);
          if (!m) continue;
          const sum = (r.assets || []).find((x) => x.name === as.name + ".sha256");
          if (!sum) continue;
          const cur = best.get(m[1]);
          if (!cur || cmpVer(m[2], cur.version) > 0) best.set(m[1], { id: m[1], version: m[2], url: as.browser_download_url, sha: sum.browser_download_url, size: as.size, notes: r.name || "" });
        }
      }
      this.available = [...best.values()];
      this.availableError = null;
    } catch (e) { this.availableError = e.message; this.available = this.available || []; }
    this.changed();
    return this.available;
  }

  async install(id) {
    if (this.busy) throw new Error("Busy with " + this.busy.id + ".");
    const av = (this.available || []).find((x) => x.id === id) || (await this.refreshAvailable()).find((x) => x.id === id);
    if (!av) throw new Error("No release of the " + id + " addon.");
    this.busy = { id, step: "Downloading" }; this.changed();
    try {
      const [zip, sumTxt] = await Promise.all([get(av.url), get(av.sha)]);
      const want = String(sumTxt).trim().split(/\s+/)[0].toLowerCase();
      const got = crypto.createHash("sha256").update(zip).digest("hex");
      if (!/^[0-9a-f]{64}$/.test(want) || want !== got) throw new Error("The download didn't match its SHA-256 fingerprint. Nothing was changed.");
      this.busy.step = "Installing"; this.changed();
      const tmp = path.join(this.dir, "." + id + "-new");
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      unzip(zip, tmp);
      const m = readJson(path.join(tmp, "addon.json"));
      if (!m || m.id !== id) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error("That zip isn't the " + id + " addon."); }
      this.replace(id, tmp);
      return m;
    } finally { this.busy = null; this.changed(); }
  }

  // Puts a new copy in place, keeping the addon's data folder.
  replace(id, newDir) {
    const dest = path.join(this.dir, id);
    const was = this.list.get(id);
    if (was) this.stop(id);
    const keep = path.join(dest, "data"), old = path.join(this.dir, "." + id + "-old");
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(dest)) {
      if (fs.existsSync(keep)) { fs.rmSync(path.join(newDir, "data"), { recursive: true, force: true }); fs.renameSync(keep, path.join(newDir, "data")); }
      // The helper may take a moment to let go of its exe on Windows.
      for (let i = 0; ; i++) { try { fs.renameSync(dest, old); break; } catch (e) { if (i > 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); } }
    }
    fs.renameSync(newDir, dest);
    fs.rm(old, { recursive: true, force: true }, () => {});
    const m = readJson(path.join(dest, "addon.json"));
    this.list.set(id, { manifest: m, dir: dest, state: "stopped", error: null });
    this.start(id);
    // Addons that were waiting for this one can start now.
    for (const [oid, a] of this.list) if (a.state === "waiting") this.start(oid);
    this.changed();
    this.ctx.broadcast({ t: "addons_reload" });
  }

  async remove(id, keepData) {
    const a = this.list.get(id);
    if (!a) return;
    this.stop(id);
    const dest = path.join(this.dir, id);
    if (keepData && fs.existsSync(path.join(dest, "data"))) {
      for (const f of fs.readdirSync(dest)) if (f !== "data") fs.rmSync(path.join(dest, f), { recursive: true, force: true });
    } else fs.rmSync(dest, { recursive: true, force: true });
    this.list.delete(id);
    for (const [oid, x] of this.list) if ((x.manifest.requires || []).includes(id)) { this.stop(oid); x.state = "waiting"; x.error = "Needs the " + id + " addon."; }
    this.changed();
    this.ctx.broadcast({ t: "addons_reload" });
  }

  setOn(id, on) {
    this.cfg.disabled = this.cfg.disabled.filter((x) => x !== id);
    if (!on) this.cfg.disabled.push(id);
    this.saveCfg();
    if (on) { const a = this.list.get(id); if (a) { a.state = "stopped"; this.start(id); } for (const [oid, x] of this.list) if (x.state === "waiting") this.start(oid); }
    else { this.stop(id); for (const [oid, x] of this.list) if ((x.manifest.requires || []).includes(id)) { this.stop(oid); x.state = "waiting"; x.error = "Needs the " + id + " addon."; } }
    this.changed();
    this.ctx.broadcast({ t: "addons_reload" });
  }

  // Checks for updates at start and every 6 hours; installs them when automatic updates are on.
  autoUpdate() {
    const run = async () => {
      await this.refreshAvailable();
      if (!this.cfg.autoUpdate) return;
      for (const av of this.available || []) {
        const a = this.list.get(av.id);
        if (a && cmpVer(av.version, a.manifest.version) > 0) {
          try { this.log(av.id, "updating to " + av.version); await this.install(av.id); } catch (e) { this.log(av.id, "update failed: " + e.message); }
        }
      }
    };
    setTimeout(run, 15000);
    setInterval(run, 6 * 3600e3);
  }
}

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } }

module.exports = { Addons, unzip, cmpVer };
