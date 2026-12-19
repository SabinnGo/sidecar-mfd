// Smoke test: starts the bridge against the fake game and checks frames and an action.
"use strict";
const { spawn } = require("child_process");
const path = require("path");
const WebSocket = require("ws");
const port = 8000 + Math.floor(Math.random() * 900);
const child = process.env.SIDECAR_URL ? null : spawn(process.execPath, [path.join(__dirname, "..", "bridge.js"), "--mock", "--port", String(port), "--bind", "127.0.0.1", "--scene-seconds", "2"], { stdio: "ignore" });
const url = process.env.SIDECAR_URL || `ws://127.0.0.1:${port}/ws`;
const fail = (m) => { console.error("FAIL: " + m); if (child) child.kill(); process.exit(1); };
setTimeout(() => fail("timeout"), 15000);
setTimeout(() => {
  const ws = new WebSocket(url);
  const seen = { frames: 0, scenes: new Set(), actions: 0, contract: null, results: [] };
  let triggered = false;
  ws.on("error", (e) => fail(e.message));
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.t === "actions" && m.actions) seen.actions = m.actions.length;
    if (m.t === "frame" && m.f) {
      seen.frames++;
      const s = m.f.actor.state;
      seen.scenes.add(s.locomotion + "/" + s.crew_role + (m.f.turret ? "/turret" : ""));
      if (s.tracked_contract && s.tracked_contract.details) seen.contract = s.tracked_contract.details.title;
      if (!triggered && seen.actions) { triggered = true; ws.send(JSON.stringify({ t: "trigger", id: 1, action: "v_lights" })); ws.send(JSON.stringify({ t: "trigger", id: 2, action: "v_lights" })); ws.send(JSON.stringify({ t: "trigger", id: 3, action: "not_a_real_action" })); }
    }
    if (m.t === "trigger_result") seen.results.push(m.id + ":" + m.status);
    if (seen.frames > 60 && seen.results.length === 3) {
      console.log(JSON.stringify({ ...seen, scenes: [...seen.scenes] }, null, 1));
      if (!seen.contract) fail("no contract details kept");
      if (!seen.results.includes("1:OK")) fail("first trigger not OK");
      if (!seen.results.includes("2:RATE_LIMITED")) fail("second trigger not rate limited");
      if (!seen.results.includes("3:NOT_LISTED")) fail("unknown action not refused");
      if (seen.scenes.size < 3) fail("modes did not change");
      console.log("PASS");
      if (child) child.kill();
      process.exit(0);
    }
  });
}, 1500);
