// Sidecar MFD page, part 4b: addons. The `Sidecar` object addons use to add widgets, settings and
// top-bar items, talk to their server part, and read shared topics; and the Addons panel in Settings.
"use strict";
const ADDON = { groups: [], settings: [], handlers: new Map(), topics: new Map(), tops: [], connect: [], rev: 0 };

function addonMessage(id, m) {
  for (const fn of ADDON.handlers.get(id) || []) { try { fn(m); } catch (e) { console.error(e); } }
}
// Items addons put in the top bar, next to the full screen button.
function addonTop() {
  const box = $("addon-top");
  if (!box) return;
  for (const t of ADDON.tops) { if (!t.el.parentNode) box.append(t.el); try { t.update(); } catch (e) { console.error(e); } }
}

const Sidecar = {
  // widgets: { type: { name, about, w, h, opts, make, ... } } — the same shape as Sidecar's own widgets.
  addWidgets(group, widgets) {
    const types = [];
    for (const [k, def] of Object.entries(widgets || {})) {
      if (W[k]) { console.warn("Widget type already taken: " + k); continue; }
      W[k] = Object.assign({ opts: [] }, def);
      types.push(k);
    }
    const g = ADDON.groups.find(([n]) => n === group);
    if (g) g[1].push(...types); else ADDON.groups.push([group, types]);
  },
  // fn(panelBody) may return { update(frame) }.
  addSettings(title, fn) { ADDON.settings.push([title, fn]); },
  // A small item in the top bar: el, and update() called on every redraw.
  addTop(el, update) { ADDON.tops.push({ el, update: update || (() => {}) }); },
  // Called each time this screen (re)connects to Sidecar, and right away if it already is.
  onConnect(fn) { ADDON.connect.push(fn); if (S.wsOpen) { try { fn(); } catch (e) { console.error(e); } } },
  onAddon(id, fn) { if (!ADDON.handlers.has(id)) ADDON.handlers.set(id, []); ADDON.handlers.get(id).push(fn); },
  addonSend(id, msg) { send({ t: "addon_msg", id, msg }); },
  topic(name) { return ADDON.topics.has(name) ? ADDON.topics.get(name) : null; },
  // Changes whenever any topic changes: widgets can redraw when it does.
  get rev() { return ADDON.rev; },
  installed(id) { return !!(S.addons && S.addons.installed.some((a) => a.id === id && a.state === "running")); },
  get local() { return !!S.local; },
  get touchWindow() { return !!PANEL_ID; },
};
window.Sidecar = Sidecar;

// Settings > Addons (on the gaming PC).
function addonsPanel() {
  const p = panel("Addons", "wide");
  const box = h("div", { class: "list" });
  p.body.append(box);
  let key = null;
  const STATE = { running: "On", off: "Off", waiting: "Waiting", error: "Problem", stopped: "Stopped" };
  return { el: p.el, update() {
    const A = S.addons;
    const k = JSON.stringify(A);
    if (k === key) return;
    key = k;
    if (!A) { box.replaceChildren(h("div", { class: "muted", text: "Loading…" })); return; }
    const inst = new Map(A.installed.map((a) => [a.id, a]));
    const avail = A.available || [];
    const rows = [];
    for (const a of A.installed) {
      const up = avail.find((x) => x.id === a.id && cmpVersion(x.version, a.version) > 0);
      rows.push(h("div", { class: "addon-row" },
        h("div", { class: "grow" }, h("b", { text: a.name + " " }), h("span", { class: "muted small", text: a.version + " · " + (STATE[a.state] || a.state) + (a.helper ? " · helper running" : "") }),
          h("div", { class: "muted small", text: a.error || a.description })),
        up ? h("button", { class: "btn primary", text: "Update to " + up.version, onclick: () => send({ t: "addon_install", id: a.id }), disabled: !!A.busy }) : null,
        h("button", { class: "btn", text: a.on ? "Turn off" : "Turn on", onclick: () => send({ t: "addon_on", id: a.id, on: !a.on }) }),
        h("button", { class: "btn", text: "Remove", onclick: () => {
          if (!confirm("Remove the " + a.name + " addon?")) return;
          send({ t: "addon_remove", id: a.id, keepData: confirm("Keep its data (your scans, settings) in case you add it again?\nOK keeps it, Cancel deletes it.") });
        } })));
    }
    for (const av of avail.filter((x) => !inst.has(x.id))) {
      // org-trackers needs both fleet and inventory.
      const needs = av.id === "org-trackers" ? ["fleet", "inventory"].filter((x) => !inst.has(x)) : [];
      rows.push(h("div", { class: "addon-row" },
        h("div", { class: "grow" }, h("b", { text: ADDON_NAMES[av.id] || av.id }), h("span", { class: "muted small", text: " " + av.version + (av.size ? " · " + Math.round(av.size / 1e6) + " MB" : "") }),
          h("div", { class: "muted small", text: needs.length ? "Add the " + needs.join(" and ") + " addon" + (needs.length > 1 ? "s" : "") + " first." : ADDON_ABOUT[av.id] || "" })),
        h("button", { class: "btn primary", text: A.busy && A.busy.id === av.id ? A.busy.step + "…" : "Add", disabled: !!A.busy || needs.length > 0, onclick: () => send({ t: "addon_install", id: av.id }) })));
    }
    if (!rows.length) rows.push(h("div", { class: "muted", text: A.available ? "No addons found." : "Looking for addons…" }));
    box.replaceChildren(...rows,
      h("div", { class: "fl-row mt" },
        h("button", { class: "btn", text: "Check for addons", onclick: () => send({ t: "addons_refresh" }) }),
        h("button", { class: "btn", text: "Update addons by themselves: " + (A.autoUpdate ? "On" : "Off"), onclick: () => send({ t: "addons_auto", on: !A.autoUpdate }) })),
      h("div", { class: "muted small", text: "Addons come from github.com/" + A.repo + ". Each download is checked against its SHA-256 fingerprint before it's installed." }));
  } };
}
const ADDON_NAMES = { fleet: "Fleet", inventory: "Inventory scanner", "org-trackers": "Org trackers" };
const ADDON_ABOUT = {
  fleet: "Your org's fleet: who flies what, events, payouts, rescue beacons, battlemap. Needs your org's server.",
  inventory: "Reads item and ore tooltips with OCR and keeps your inventory on this PC.",
  "org-trackers": "Org ore stockpile and blueprint tracker. Shares only what you choose.",
};
function cmpVersion(a, b) { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; }
