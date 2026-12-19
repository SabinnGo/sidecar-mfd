// Loads the game telemetry schemas from the Star Citizen SDK folder.
"use strict";
const path = require("path");
const fs = require("fs");
const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");

const API_FILE = "sc/game/telemetry/v1/api.proto";

// Where to look for the SDK's proto folder, first match wins.
function candidateRoots(explicit) {
  const sdkRel = path.join("crates", "sc-telemetry-proto", "proto");
  const list = [];
  if (explicit) list.push(explicit, path.join(explicit, sdkRel));
  if (process.env.SC_PROTO_DIR) list.push(process.env.SC_PROTO_DIR);
  if (process.env.SC_SDK_DIR) list.push(path.join(process.env.SC_SDK_DIR, sdkRel));
  const here = path.join(__dirname, "..");
  list.push(path.join(here, "proto"));
  // Sibling SDK folders, e.g. ../starcitizen-sdk-sc-5.0.4
  for (const parent of [path.join(here, ".."), path.join(here, "..", "..")]) {
    try {
      for (const name of fs.readdirSync(parent).sort().reverse()) {
        if (name.startsWith("starcitizen-sdk")) list.push(path.join(parent, name, sdkRel));
      }
    } catch { /* ignore */ }
  }
  return list;
}

function findProtoRoot(explicit) {
  for (const root of candidateRoots(explicit)) {
    if (fs.existsSync(path.join(root, API_FILE))) return root;
  }
  throw new Error(
    "Could not find the SDK's telemetry schemas (" + API_FILE + ").\n" +
    "Keep this folder next to the starcitizen-sdk-* folder, or pass --sdk <path to the SDK>.",
  );
}

const OPTIONS = { keepCase: true, longs: Number, enums: String, defaults: true, oneofs: true };

function fromDefinition(def, root) {
  const pkg = grpc.loadPackageDefinition(def).sc.game.telemetry.v1;
  return { root, pkg, Service: pkg.GameTelemetryService };
}

function load(explicit) {
  // The .exe build carries the schemas inside it, so it needs no SDK folder.
  if (!explicit && global.__SIDECAR_PROTO_JSON) {
    return fromDefinition(protoLoader.fromJSON(global.__SIDECAR_PROTO_JSON, OPTIONS), "(built in, SDK " + (global.__SIDECAR_SDK || "?") + ")");
  }
  const root = findProtoRoot(explicit);
  return fromDefinition(protoLoader.loadSync(API_FILE, { includeDirs: [root], ...OPTIONS }), root);
}

// Used by the build script: the schemas as protobufjs JSON.
function toJSON(explicit) {
  const protobuf = require("protobufjs");
  const root = findProtoRoot(explicit);
  const pbRoot = new protobuf.Root();
  pbRoot.resolvePath = (_origin, target) => path.join(root, target);
  pbRoot.loadSync(API_FILE, { keepCase: true });
  return { root, json: pbRoot.toJSON() };
}

module.exports = { load, toJSON };
