// Builds dist/SidecarMFD.exe: one Windows file with Node.js, the bridge, the page, and the tray app
// and the game schemas inside. Run on any OS: node build/build.js
"use strict";
const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const NODE_VERSION = process.version; // the SEA blob must come from the same Node version
const CACHE = path.join(ROOT, ".cache");

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(get(res.headers.location));
      if (res.statusCode !== 200) return reject(new Error(url + " -> " + res.statusCode));
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    }).on("error", reject);
  });
}

async function windowsNode() {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `node-${NODE_VERSION}-win-x64.exe`);
  if (!fs.existsSync(file)) {
    console.log("Downloading Node.js " + NODE_VERSION + " for Windows…");
    const [exe, sums] = await Promise.all([
      get(`https://nodejs.org/dist/${NODE_VERSION}/win-x64/node.exe`),
      get(`https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt`),
    ]);
    const want = sums.toString().split("\n").find((l) => l.endsWith("win-x64/node.exe")).split(/\s+/)[0];
    const got = crypto.createHash("sha256").update(exe).digest("hex");
    if (want !== got) throw new Error("Checksum mismatch for node.exe");
    fs.writeFileSync(file, exe);
  }
  return file;
}

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Schemas and page files, embedded as data.
  const proto = require("../lib/proto");
  const { root, json } = proto.toJSON(process.argv[2]);
  const sdk = (root.match(/starcitizen-sdk-([^\\/]+)/) || [])[1] || "unknown";
  const assets = {};
  const pub = path.join(ROOT, "public");
  const walk = (dir, rel) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(dir, e.name), rel + e.name + "/"); else assets[rel + e.name] = fs.readFileSync(path.join(dir, e.name)).toString("base64"); } };
  walk(pub, "/");
  const prelude = path.join(DIST, "prelude.js");
  fs.writeFileSync(prelude,
    "global.__SIDECAR_PROTO_JSON = " + JSON.stringify(json) + ";\n" +
    "global.__SIDECAR_SDK = " + JSON.stringify(sdk) + ";\n" +
    "global.__SIDECAR_ASSETS = " + JSON.stringify(assets) + ";\n" +
    "global.__SIDECAR_VERSION = " + JSON.stringify((fs.readFileSync(path.join(ROOT, "host", "SidecarMFD.csproj"), "utf8").match(/<Version>([\d.]+)<\/Version>/) || [])[1] || "0.0.0") + ";\n" +
    "require('../bridge.js');\n");

  // 2. One JavaScript file with every dependency.
  const bundle = path.join(DIST, "bundle.js");
  await require("esbuild").build({
    entryPoints: [prelude], bundle: true, platform: "node", target: "node22", outfile: bundle,
    external: ["bufferutil", "utf-8-validate"], logLevel: "warning",
  });

  // 3. Node single executable application.
  const seaConfig = path.join(DIST, "sea-config.json");
  const blob = path.join(DIST, "sea-prep.blob");
  fs.writeFileSync(seaConfig, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false, useSnapshot: false }));
  execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });
  const exe = path.join(DIST, "sidecar-server.exe");
  fs.copyFileSync(await windowsNode(), exe);
  execFileSync(process.execPath, [require.resolve("postject/dist/cli.js"), exe, "NODE_SEA_BLOB", blob,
    "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"], { stdio: "inherit" });

  // Linux build of the same thing, used by the automated test.
  if (process.platform === "linux") {
    const lin = path.join(DIST, "sidecar-mfd-linux");
    fs.copyFileSync(process.execPath, lin);
    execFileSync(process.execPath, [require.resolve("postject/dist/cli.js"), lin, "NODE_SEA_BLOB", blob,
      "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"], { stdio: "inherit" });
    fs.chmodSync(lin, 0o755);
  }
  for (const f of [prelude, bundle, seaConfig, blob]) fs.rmSync(f);
  console.log("Built " + exe + " (" + (fs.statSync(exe).size / 1e6).toFixed(1) + " MB), schemas from SDK " + sdk);

  // 4. The Windows app (tray and touch windows) with the server packed inside: dist/SidecarMFD.exe.
  if (process.env.SKIP_HOST) return;
  const host = path.join(ROOT, "host");
  fs.writeFileSync(path.join(host, "server.exe.gz"), require("zlib").gzipSync(fs.readFileSync(exe), { level: 9 }));
  const dotnet = process.env.DOTNET || "dotnet";
  execFileSync(dotnet, ["publish", path.join(host, "SidecarMFD.csproj"), "-c", "Release", "-o", path.join(DIST, "host")], { stdio: "inherit" });
  const final = path.join(DIST, "SidecarMFD.exe");
  fs.copyFileSync(path.join(DIST, "host", "SidecarMFD.exe"), final);
  fs.rmSync(path.join(DIST, "host"), { recursive: true, force: true });
  fs.rmSync(path.join(host, "server.exe.gz"));
  fs.rmSync(exe);
  console.log("Built " + final + " (" + (fs.statSync(final).size / 1e6).toFixed(1) + " MB)");
}

main().catch((e) => { console.error(e); process.exit(1); });
