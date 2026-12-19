// Connection to the game's GameTelemetryService: streams frames, reconnects,
// keeps the tracked contract between revisions, and relays player-pressed actions.
"use strict";
const { EventEmitter } = require("events");
const grpc = require("@grpc/grpc-js");

const STALE_MS = 5000;
const ACTION_REFRESH_MS = 60000;

class GameLink extends EventEmitter {
  constructor({ Service, addr, passphrase }) {
    super();
    this.Service = Service;
    this.addr = addr;
    this.passphrase = passphrase || "";
    this.status = { state: "disconnected", error: null };
    this.frame = null;
    this.actions = null; // [{action_name, category, holdable}]
    this.actionsError = null;
    this.contract = { revision: null, details: null, tracked: false };
    this.contractHistory = []; // contracts tracked during this run, newest first
    this.client = null;
    this.call = null;
    this.retry = 0;
    this.timer = null;
    this.lastFrameAt = 0;
    this.stopped = false;
    this.staleTimer = setInterval(() => this._checkStale(), 1000);
  }

  _meta() {
    const md = new grpc.Metadata();
    md.set("authorization", "Bearer " + this.passphrase);
    return md;
  }

  _setStatus(state, error = null) {
    if (this.status.state === state && this.status.error === error) return;
    this.status = { state, error };
    this.emit("status", this.status);
  }

  setTarget(addr, passphrase) {
    this.addr = addr;
    this.frame = null;
    this.actions = null;
    this.contract = { revision: null, details: null, tracked: false };
    this.setPassphrase(passphrase);
  }

  setPassphrase(p) {
    this.passphrase = p;
    this.retry = 0;
    this.stopped = false;
    this._teardown();
    clearTimeout(this.timer);
    // The game can refuse all calls for up to 1 s after a wrong passphrase.
    this.timer = setTimeout(() => this.connect(), 1000);
  }

  _teardown() {
    if (this.call) { try { this.call.cancel(); } catch { /* ignore */ } }
    this.call = null;
    if (this.client) { try { this.client.close(); } catch { /* ignore */ } }
    this.client = null;
  }

  connect() {
    if (this.stopped) return;
    if (!this.passphrase) {
      this._setStatus("needs_passphrase", "No passphrase yet. Copy it from the game: Options > Comms, FOIP, VR & Head Tracking > Game Telemetry Passphrase.");
      return;
    }
    this._teardown();
    this._setStatus("connecting");
    this.client = new this.Service(this.addr, grpc.credentials.createInsecure());
    const call = this.client.TelemetryStream({}, this._meta());
    this.call = call;
    let gotFrame = false;
    call.on("data", (f) => {
      if (call !== this.call) return;
      if (!gotFrame) {
        gotFrame = true;
        this.retry = 0;
        this._setStatus("connected");
        this.refreshActions();
      }
      this._onFrame(f);
    });
    call.on("error", (err) => {
      if (call !== this.call) return;
      this._onStreamEnd(err);
    });
    call.on("end", () => {
      if (call !== this.call) return;
      this._onStreamEnd(null);
    });
  }

  _onStreamEnd(err) {
    this.call = null;
    this.frame = null;
    this.actions = null;
    this.emit("frame", null);
    if (err && err.code === grpc.status.UNAUTHENTICATED) {
      this.stopped = true;
      this._teardown();
      this._setStatus("unauthenticated", "The game rejected the passphrase. Copy it again from the game options and enter the new one.");
      return;
    }
    let delay;
    let msg;
    if (!err) { msg = "The game ended the stream."; delay = 1000; }
    else if (err.code === grpc.status.RESOURCE_EXHAUSTED) { msg = "Too many wrong passphrases. Waiting a second."; delay = 1200; }
    else if (err.code === grpc.status.UNAVAILABLE) {
      msg = "Can't reach the game at " + this.addr + ". Is it running with Game Telemetry turned on?";
      delay = Math.min(10000, 1000 * 2 ** this.retry++);
    } else if (err.code === grpc.status.CANCELLED) { return; }
    else { msg = err.details || err.message; delay = Math.min(10000, 1000 * 2 ** this.retry++); }
    this._setStatus("disconnected", msg);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(), delay);
  }

  _checkStale() {
    if (this.status.state === "connected" && Date.now() - this.lastFrameAt > STALE_MS) {
      this._setStatus("stale", "No frames from the game for 5 seconds.");
    }
    if (this.status.state === "connected" && Date.now() - (this.actionsAt || 0) > ACTION_REFRESH_MS) {
      this.refreshActions();
    }
  }

  _onFrame(f) {
    this.lastFrameAt = Date.now();
    if (this.status.state === "stale") this._setStatus("connected");
    // The game sends contract details once per revision: keep the last ones.
    const tc = f.actor && f.actor.state && f.actor.state.tracked_contract;
    if (tc) {
      if (tc.details) {
        const changed = this.detailsRevision !== tc.revision;
        this.detailsRevision = tc.revision;
        this.contract = { revision: tc.revision, details: tc.details, tracked: true };
        if (changed) this._remember(tc.details);
      } else {
        // Keep showing the last details until the new revision's details arrive.
        this.contract.tracked = true;
        this.contract.revision = tc.revision;
      }
    } else if (f.actor) {
      this.contract = { revision: null, details: null, tracked: false };
    }
    this.frame = f;
    this.emit("frame", f);
    if (f.events && f.events.events && f.events.events.length) {
      for (const e of f.events.events) this.emit("event", { type: e.type, at: Date.now() });
    }
  }

  _remember(d) {
    const key = d.contract_id || d.title;
    if (!key) return;
    const now = Date.now();
    const i = this.contractHistory.findIndex((c) => c.key === key);
    const entry = {
      key,
      title: d.title,
      giver: d.giver_name || "",
      objective: d.current_objective ? d.current_objective.text : "",
      done: d.objectives_completed,
      total: d.objectives_total,
      ends_at: d.ends_at_unix_ms || null,
      first_seen: i >= 0 ? this.contractHistory[i].first_seen : now,
      last_seen: now,
    };
    if (i >= 0) this.contractHistory.splice(i, 1);
    this.contractHistory.unshift(entry);
    this.contractHistory.length = Math.min(this.contractHistory.length, 30);
    this.emit("contracts", this.contractHistory);
  }

  refreshActions() {
    if (!this.client) return;
    this.actionsAt = Date.now();
    this.client.ListTriggerableActions({}, this._meta(), { deadline: Date.now() + 5000 }, (err, res) => {
      if (err) {
        this.actionsError = err.details || err.message;
        this.actions = null;
      } else {
        this.actionsError = null;
        this.actions = res.actions || [];
      }
      this.emit("actions", { actions: this.actions, error: this.actionsError });
    });
  }

  // Only called from a deliberate button press on a paired device.
  trigger(actionName, holdMs) {
    return new Promise((resolve) => {
      if (!this.client || this.status.state !== "connected") {
        return resolve({ status: "NOT_CONNECTED", message: "Not connected to the game." });
      }
      const known = this.actions && this.actions.find((a) => a.action_name === actionName);
      if (!known) return resolve({ status: "NOT_LISTED", message: "The game doesn't list this action as triggerable." });
      const req = { action_name: actionName };
      if (holdMs) {
        if (!known.holdable) return resolve({ status: "HOLD_NOT_ALLOWED", message: "This action can't be held." });
        req.hold_ms = Math.max(1, Math.min(10000, Math.round(holdMs)));
      }
      this.client.TriggerGameAction(req, this._meta(), { deadline: Date.now() + 3000 }, (err, res) => {
        if (err) {
          if (err.code === grpc.status.UNAUTHENTICATED) this._onStreamEnd(err);
          return resolve({ status: "ERROR", message: err.details || err.message });
        }
        resolve({ status: String(res.status).replace("TRIGGER_GAME_ACTION_STATUS_", ""), message: res.message || "" });
      });
    });
  }

  close() {
    this.stopped = true;
    clearInterval(this.staleTimer);
    clearTimeout(this.timer);
    this._teardown();
  }
}

module.exports = { GameLink };
