// Sidecar MFD page, part 4: Customise (on the PC only). A strip of screens in their real
// proportions, which layout each one shows in each game mode, and the grid editor.
"use strict";

function customiseTab() {
  const E = {
    draft: clone(savedLayouts()),
    profiles: {}, // device id -> profile, changed but not saved yet
    target: store.get("editTarget", "default"),
    mode: store.get("editMode", "combat"),
    selected: null, dirty: false, actionQ: "",
  };
  const root = h("div", { class: "cust2" });
  const bar = h("div", { class: "toolbar" });
  const strip = h("div", { class: "strip" });
  const modes = h("div", { class: "modes" });
  const palette = h("aside", { class: "ed-side" });
  const stage = h("div", { class: "stage" });
  const props = h("aside", { class: "ed-side right" });
  add(root, bar, strip, h("div", { class: "cust2-cols" }, palette, h("div", { class: "stage-wrap" }, modes, stage), props));
  let tiles = [], canvasInfo = null;

  // ---------- helpers ----------
  const devices = () => (S.devices || []).slice().sort((a, b) => (a.kind === "pc" ? 0 : a.kind === "touch" ? 1 : 2) - (b.kind === "pc" ? 0 : b.kind === "touch" ? 1 : 2) || a.name.localeCompare(b.name));
  const targetDev = () => (E.target === "default" ? null : devices().find((d) => d.id === E.target) || null);
  const profileOf = (d) => (d ? (d.id in E.profiles ? E.profiles[d.id] : d.profile) : null);
  const devView = (d) => (d ? { ...d, profile: profileOf(d) } : null);
  const curLayout = () => layoutFor(E.draft, devView(targetDev()), E.mode);
  const sizeOf = (d) => (d && d.w > 100 && d.h > 100 ? { w: d.w, h: d.h, real: true } : { w: 1280, h: 720, real: false });
  const touch = () => { E.dirty = true; drawBar(); };
  const widgets = () => curLayout().widgets;
  const findW = (id) => widgets().find((w) => w.id === id);

  // ---------- top toolbar ----------
  function drawBar() {
    bar.replaceChildren(
      h("span", { class: "muted", text: E.dirty ? "Unsaved changes" : "Changes are saved when you press Save." }),
      h("span", { class: "grow" }),
      h("button", { class: "btn", text: "Import", onclick: importLayouts }),
      h("button", { class: "btn", text: "Export", onclick: exportLayouts }),
      h("button", { class: "btn", text: "Reset to the original layouts", onclick: () => { if (!confirm("Replace every layout with the original Sidecar layouts? Your screens keep their names.")) return; E.draft = defaultLayouts(null); E.profiles = {}; for (const d of devices()) E.profiles[d.id] = null; E.selected = null; touch(); draw(); } }),
      h("button", { class: "btn", text: "Discard changes", disabled: !E.dirty, onclick: () => { E.draft = clone(savedLayouts()); E.profiles = {}; E.selected = null; E.dirty = false; draw(); } }),
      h("button", { class: "btn primary", text: "Save · send to every screen", onclick: save }));
  }
  function save() {
    if (!S.wsOpen) return toast("Not connected to Sidecar MFD.", "warn");
    // Screens get their new choices only once the layouts they point at are saved.
    const profiles = E.profiles;
    S.onLayoutResult = (r) => {
      S.onLayoutResult = null;
      if (!r.ok) return;
      for (const [id, p] of Object.entries(profiles)) send({ t: "set_device", id, profile: p });
      if (E.profiles === profiles) { E.profiles = {}; E.dirty = false; drawBar(); }
    };
    send({ t: "save_layout", layout: E.draft });
  }
  function exportLayouts() {
    const blob = new Blob([JSON.stringify(E.draft, null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "sidecar-layouts.json" });
    document.body.append(a); a.click(); a.remove();
  }
  function importLayouts() {
    const i = h("input", { type: "file", accept: ".json,application/json" });
    i.addEventListener("change", async () => {
      try {
        const L = JSON.parse(await i.files[0].text());
        if (!layoutsValid(L)) throw new Error("not a Sidecar layouts file");
        for (const l of L.layouts) { l.id = uid(); l.name += " (imported)"; E.draft.layouts.push(l); }
        touch(); draw(); toast("Imported " + L.layouts.length + " layout(s). Pick them per screen and mode, then Save.", "good");
      } catch (e) { toast("Couldn't import: " + e.message, "bad"); }
    });
    i.click();
  }

  // ---------- screens strip ----------
  function mini(d, layout) {
    const sz = sizeOf(d);
    const H = 84, Wd = Math.max(40, Math.min(190, (H * sz.w) / sz.h));
    const box = h("div", { class: "mini", style: `width:${Wd}px;height:${H}px` });
    const rows = Math.max(layout.rows || 12, ...layout.widgets.map((w) => w.y + w.h));
    if (isNarrow(sz.w)) {
      // Phones stack the widgets.
      let y = 3;
      for (const w of [...layout.widgets].sort((a, b) => a.y - b.y || a.x - b.x)) { const hh = Math.max(6, w.h * 3); if (y + hh > H) break; box.append(h("i", { style: `left:3px;right:3px;top:${y}px;height:${hh}px` })); y += hh + 2; }
    } else {
      for (const w of layout.widgets) box.append(h("i", { style: `left:${(w.x / COLS) * 100}%;top:${(w.y / rows) * 100}%;width:${(w.w / COLS) * 100}%;height:${(w.h / rows) * 100}%` }));
    }
    return box;
  }
  function drawStrip() {
    const items = [];
    const defBox = h("div", { class: "scr-item" + (E.target === "default" ? " on" : ""), onclick: () => pick("default") },
      mini(null, layoutFor(E.draft, null, E.mode)), h("b", { text: "Default" }), h("small", { text: "screens with no own choice" }));
    items.push(defBox);
    for (const d of devices()) {
      const sz = sizeOf(d);
      const lay = layoutFor(E.draft, devView(d), E.mode);
      items.push(h("div", { class: "scr-item" + (E.target === d.id ? " on" : "") + (d.online ? "" : " offline"), onclick: () => pick(d.id), title: d.online ? "Connected" : "Not connected right now" },
        mini(d, lay),
        h("b", {}, h("span", { class: "odot" + (d.online ? " on" : "") }), d.name),
        h("small", { text: (sz.real ? sz.w + " × " + sz.h : "size shows once it connects") + " · " + lay.name })));
    }
    items.push(h("div", { class: "scr-add", onclick: () => { if (!S.host) return toast("Touch windows need SidecarMFD.exe running on this PC.", "warn"); send({ t: "open_window" }); } },
      h("b", { class: "plus", text: "＋" }), h("span", { text: "Open a touch window" }), S.host ? null : h("small", { class: "muted", text: "needs SidecarMFD.exe" })));
    items.push(h("div", { class: "scr-add linkc" }, h("span", { text: "Link a phone or tablet" }),
      S.linkLocked ? h("small", { class: "muted", text: "Too many wrong codes. Wait " + S.linkLocked + " s." }) : h("span", { class: "code", text: S.linkCode || "····" }),
      h("small", { class: "muted", text: S.linkUrls && S.linkUrls[0] ? "open " + S.linkUrls[0].replace("http://", "") : "same Wi-Fi as this PC" })));
    strip.replaceChildren(...items);
  }
  function pick(id) { E.target = id; store.set("editTarget", id); E.selected = null; draw(); }

  // ---------- mode chips ----------
  function drawModes() {
    const d = targetDev();
    const opts = (m) => {
      const dflt = layoutFor(E.draft, null, m);
      const own = d ? (profileOf(d) || {})[m] : E.draft.profile[m];
      const sel = h("select", { class: "msel", title: "Layout shown in " + MODE_NAMES[m] });
      if (d) sel.append(h("option", { value: "", text: "Default (" + dflt.name + ")", selected: !own }));
      for (const l of E.draft.layouts) sel.append(h("option", { value: l.id, text: l.name, selected: own === l.id || (!d && !own && l.id === dflt.id) }));
      sel.addEventListener("click", (e) => e.stopPropagation());
      sel.addEventListener("change", () => {
        if (d) { const p = { ...(profileOf(d) || {}) }; if (sel.value) p[m] = sel.value; else delete p[m]; E.profiles[d.id] = Object.keys(p).length ? p : null; }
        else E.draft.profile[m] = sel.value;
        E.mode = m; store.set("editMode", m); E.selected = null; touch(); draw();
      });
      return sel;
    };
    modes.replaceChildren(h("span", { class: "muted small", text: (d ? d.name : "Default") + " shows:" }),
      ...MODES.map((m) => h("div", { class: "mchip" + (E.mode === m ? " on" : ""), onclick: () => { E.mode = m; store.set("editMode", m); E.selected = null; draw(); } },
        h("span", { text: MODE_NAMES[m] }), opts(m))));
  }

  // ---------- canvas ----------
  function drawCanvas() {
    const d = targetDev(), sz = sizeOf(d), layout = curLayout();
    const narrow = isNarrow(sz.w);
    const ew = narrow ? 1280 : sz.w, eh = narrow ? 720 : sz.h;
    const inner = h("div", { class: "canvas-inner", style: `width:${ew}px;height:${eh}px` });
    const frame = h("div", { class: "canvas-frame" }, inner);
    const note = h("div", { class: "muted small", style: "text-align:center" },
      "Editing ", h("b", { text: layout.name }), " as it fits on ", h("b", { text: d ? d.name : "a 16:9 screen" }),
      sz.real && !narrow ? ` (${sz.w} × ${sz.h})` : "",
      narrow ? " · this screen is narrow, so it shows these widgets stacked top to bottom" : "",
      usedBy(layout));
    stage.replaceChildren(note, frame);
    const r = drawLayout(inner, layout, { width: ew, height: eh, editing: true, selected: E.selected, onPointer: startMove });
    tiles = r.tiles;
    // Widgets below the bottom of the screen still show, under a line, so they can be moved back up.
    const fullH = Math.max(eh, r.grid.offsetHeight + 16);
    inner.style.height = fullH + "px";
    const used = Math.max(0, ...layout.widgets.map((w) => w.y + w.h));
    if (!narrow && used > (layout.rows || 12)) { inner.append(h("div", { class: "screen-edge", style: `top:${8 + (layout.rows || 12) * (r.rowH + r.gap) - r.gap / 2}px`, text: "bottom of the screen · widgets below this need scrolling" })); }
    canvasInfo = { inner, ew, eh: fullH, rowH: r.rowH, gap: r.gap, grid: r.grid };
    if (!layout.widgets.length) r.grid.append(h("div", { class: "empty", style: "grid-column:1/-1;grid-row:1/span 3", text: "Drag a widget here from the left, or click one to add it." }));
    fitCanvas2();
    update();
  }
  function usedBy(layout) {
    const names = [];
    for (const m of MODES) if (layoutFor(E.draft, null, m).id === layout.id) names.push("Default · " + MODE_NAMES[m]);
    for (const d of devices()) for (const m of MODES) { const p = profileOf(d); if (p && p[m] === layout.id) names.push(d.name + " · " + MODE_NAMES[m]); }
    return names.length > 1 ? " · also used by: " + names.length + " screen modes" : "";
  }
  function fitCanvas2() {
    if (!canvasInfo) return;
    const avail = stage.getBoundingClientRect();
    const k = Math.min(1, (avail.width - 24) / canvasInfo.ew, (avail.height - 40) / canvasInfo.eh);
    canvasInfo.k = k > 0 ? k : 0.5;
    canvasInfo.inner.style.transform = `scale(${canvasInfo.k})`;
    const frame = canvasInfo.inner.parentElement;
    frame.style.width = canvasInfo.ew * canvasInfo.k + "px";
    frame.style.height = canvasInfo.eh * canvasInfo.k + "px";
  }
  const ro = new ResizeObserver(() => fitCanvas2());
  ro.observe(stage);

  // Grid cell under a screen point.
  function cellAt(x, y) {
    const { grid, k, rowH, gap } = canvasInfo;
    const r = grid.getBoundingClientRect();
    const colW = (grid.offsetWidth - gap * (COLS - 1)) / COLS;
    return { col: Math.floor(((x - r.left) / k + gap / 2) / (colW + gap)), row: Math.floor(((y - r.top) / k + gap / 2) / (rowH + gap)), r, colW };
  }
  function ghostAt(x, y, w, hh) {
    const { grid, rowH, gap } = canvasInfo;
    let g = grid.querySelector(".ghostcell");
    if (!g) { g = h("div", { class: "ghostcell" }); grid.append(g); }
    const colW = (grid.offsetWidth - gap * (COLS - 1)) / COLS;
    g.style.cssText = `left:${x * (colW + gap)}px;top:${y * (rowH + gap)}px;width:${w * colW + (w - 1) * gap}px;height:${hh * rowH + (hh - 1) * gap}px`;
  }
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // Push anything under `moved` down, then float everything up so no gaps stay open.
  function settle(moved) {
    const ws = widgets();
    const placed = [moved];
    for (const o of ws.filter((w) => w !== moved).sort((a, b) => a.y - b.y || a.x - b.x)) { while (placed.some((p) => overlap(o, p))) o.y++; placed.push(o); }
    for (const w of [...ws].sort((a, b) => a.y - b.y || a.x - b.x)) while (w.y > 0 && !ws.some((o) => o !== w && overlap({ ...w, y: w.y - 1 }, o))) w.y--;
  }
  function startMove(e, wd, card, resize) {
    if (e.button !== 0 || e.target.closest("select,input,button")) return;
    e.preventDefault();
    const start = cellAt(e.clientX, e.clientY);
    const orig = { x: wd.x, y: wd.y, w: wd.w, h: wd.h };
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    card.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved = true;
      card.classList.add("dragging");
      const c = cellAt(ev.clientX, ev.clientY);
      if (resize) {
        wd.w = clamp(orig.w + c.col - start.col, 1, COLS - wd.x); wd.h = clamp(orig.h + c.row - start.row, 1, 40);
        card.style.gridColumn = `${wd.x + 1} / span ${wd.w}`; card.style.gridRow = `${wd.y + 1} / span ${wd.h}`;
      } else {
        wd.x = clamp(orig.x + c.col - start.col, 0, COLS - wd.w); wd.y = Math.max(0, orig.y + c.row - start.row);
        card.style.transform = `translate(${(ev.clientX - sx) / canvasInfo.k}px, ${(ev.clientY - sy) / canvasInfo.k}px)`;
      }
      ghostAt(wd.x, wd.y, wd.w, wd.h);
    };
    const onUp = () => {
      card.removeEventListener("pointermove", onMove); card.removeEventListener("pointerup", onUp); card.removeEventListener("pointercancel", onUp);
      if (moved) { settle(wd); touch(); }
      E.selected = wd.id;
      drawCanvas(); drawProps();
    };
    card.addEventListener("pointermove", onMove); card.addEventListener("pointerup", onUp); card.addEventListener("pointercancel", onUp);
  }
  function firstFree(w, hh) {
    const ws = widgets();
    for (let y = 0; y < 200; y++) for (let x = 0; x + w <= COLS; x++) { const t = { x, y, w, h: hh }; if (!ws.some((o) => overlap(t, o))) return t; }
    return { x: 0, y: 0, w, h: hh };
  }
  // Drag from the left: a widget onto the grid, or a game action onto a Buttons widget.
  function startPaletteDrag(e, label, onDrop) {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let ghost = null;
    const onMove = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!ghost) { ghost = h("div", { class: "dragghost", text: label }); document.body.append(ghost); }
      ghost.style.left = ev.clientX + 10 + "px"; ghost.style.top = ev.clientY + 10 + "px";
      onDrop.preview && onDrop.preview(ev);
    };
    const onUp = (ev) => {
      window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp);
      if (ghost) ghost.remove();
      const g = canvasInfo && canvasInfo.grid.querySelector(".ghostcell"); if (g) g.remove();
      onDrop(ghost ? ev : null);
    };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
  }
  function inGrid(ev) { const r = canvasInfo.grid.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom + 200; }
  function addWidget(type, opts, title, ev) {
    const def = W[type];
    let pos;
    if (ev) { if (!inGrid(ev)) return; const c = cellAt(ev.clientX, ev.clientY); pos = { x: clamp(c.col, 0, COLS - def.w), y: Math.max(0, c.row) }; }
    else pos = firstFree(def.w, def.h);
    const wd = wdg(type, pos.x, pos.y, def.w, def.h, opts, title);
    widgets().push(wd);
    settle(wd);
    E.selected = wd.id;
    touch(); drawCanvas(); drawProps();
  }
  function addAction(name, ev) {
    let target = null;
    if (ev) { const el = document.elementFromPoint(ev.clientX, ev.clientY); const card = el && el.closest(".wd-buttons"); target = card && card._wd; if (!target && !(el && el.closest(".stage"))) return; }
    if (!target) { const s = E.selected && findW(E.selected); if (s && s.type === "buttons") target = s; }
    if (!target) return addWidget("buttons", { actions: [{ a: name }], cols: 4 }, "My buttons");
    target.opts = target.opts || {};
    (target.opts.actions = target.opts.actions || []).push({ a: name });
    E.selected = target.id;
    touch(); drawCanvas(); drawProps();
  }

  // ---------- left: widgets and game actions ----------
  const PRESETS = [
    ["buttons", "Power buttons", "All, engines, weapons, shields", { actions: [{ a: "v_power_toggle" }, { a: "v_power_toggle_thrusters" }, { a: "v_power_toggle_weapons" }, { a: "v_power_toggle_shields" }], cols: 4, small: true }, "Power"],
  ];
  const GROUPS = [["Game info", ["defence", "ship", "qt", "op", "guns", "you", "vitals", "where", "contract", "status"]], ["Performance", ["client", "vram", "network", "server", "history", "components", "shard", "value"]]];
  function drawPalette() {
    const pal = (label, about, fn) => {
      const el = h("div", { class: "wpal" }, label, h("small", { text: about }));
      el.addEventListener("pointerdown", (e) => startPaletteDrag(e, label, Object.assign((ev) => fn(ev), { preview: (ev) => { if (inGrid(ev)) { const c = cellAt(ev.clientX, ev.clientY); ghostAt(clamp(c.col, 0, 11), Math.max(0, c.row), 3, 3); } } })));
      return el;
    };
    const search = h("input", { type: "search", placeholder: "Filter actions…", value: E.actionQ });
    const list = h("div", { class: "alist" });
    const fill = () => {
      const q = E.actionQ.toLowerCase();
      const names = new Set(Object.keys(STATE).concat(["@master", "v_flightready", "v_atc_request"]));
      (S.actions || []).forEach((a) => names.add(a.action_name));
      const l = [...names].filter((n) => !q || (n + " " + actionLabel(n)).toLowerCase().includes(q)).sort((a, b) => actionLabel(a).localeCompare(actionLabel(b)));
      list.replaceChildren(...l.map((n) => {
        const offered = n === "@master" || !S.actions || S.actionMap.has(n);
        const it = h("div", { class: "pi" + (offered ? "" : " off"), title: n }, h("span", { text: actionLabel(n) }), h("span", { class: "muted small", text: offered ? "+" : "not offered now" }));
        it.addEventListener("pointerdown", (e) => startPaletteDrag(e, actionLabel(n), (ev) => addAction(n, ev)));
        return it;
      }));
    };
    search.addEventListener("input", () => { E.actionQ = search.value; fill(); });
    fill();
    palette.replaceChildren(
      h("div", { class: "h2", text: "Widgets" }),
      pal("Buttons", "Any game actions as touch buttons", (ev) => addWidget("buttons", { actions: [], cols: 4 }, "My buttons", ev)),
      ...PRESETS.map(([type, label, about, opts, title]) => pal(label, about, (ev) => addWidget(type, clone(opts), title, ev))),
      ...GROUPS.map(([g, types]) => [h("div", { class: "h2", text: g }), ...types.map((t) => pal(W[t].name, W[t].about, (ev) => addWidget(t, {}, "", ev)))]).flat(),
      h("div", { class: "h2", text: "Game actions" }),
      h("div", { class: "muted small", text: "Click to add to the selected Buttons widget, or drag onto any Buttons widget." }),
      search, list);
  }

  // ---------- right: screen, layout and selected widget ----------
  function drawProps() {
    const d = targetDev(), L = curLayout();
    const parts = [];
    if (d) {
      const nm = h("input", { type: "text", value: d.name, maxlength: 40 });
      nm.addEventListener("change", () => send({ t: "set_device", id: d.id, name: nm.value }));
      parts.push(h("div", { class: "h2", text: "Screen" }), h("label", { class: "f", text: "Name" }), nm,
        h("div", { class: "muted small mt", text: d.w ? `${d.w} × ${d.h} · ${d.kind === "touch" ? "touch window" : d.kind === "pc" ? "browser on this PC" : "linked phone or tablet"} · ${d.online ? "connected" : "not connected"}` : "Size shows once it connects." }),
        h("div", { class: "toolbar mt" },
          d.kind === "touch" ? h("button", { class: "btn", text: d.online ? "Close window" : "Open window", onclick: () => send({ t: d.online ? "close_window" : "open_window", id: d.id }) }) : null,
          d.kind !== "pc" || !d.online ? h("button", { class: "btn danger", text: d.kind === "remote" ? "Unlink" : "Forget", onclick: () => { if (confirm("Forget " + d.name + "?" + (d.kind === "remote" ? " It will need a new code to link again." : ""))) { send({ t: "forget_device", id: d.id }); pick("default"); } } }) : null));
    } else {
      parts.push(h("div", { class: "h2", text: "Default" }), h("div", { class: "muted small", text: "What a screen shows in each game mode unless you choose something else for it. New phones, tablets and touch windows start with this." }));
    }
    const name = h("input", { type: "text", value: L.name, maxlength: 40 });
    name.addEventListener("change", () => { L.name = name.value.trim() || "Layout"; touch(); drawStrip(); drawModes(); drawCanvas(); });
    const rows = h("input", { type: "number", min: 4, max: 40, value: L.rows || 12 });
    rows.addEventListener("change", () => { L.rows = clamp(+rows.value, 4, 40); touch(); drawCanvas(); });
    parts.push(h("div", { class: "h2 mt2", text: "Layout: " + L.name }), h("label", { class: "f", text: "Name" }), name,
      h("label", { class: "f", text: "Rows that fit on the screen" }), rows,
      h("div", { class: "toolbar mt" },
        h("button", { class: "btn", text: d ? "Copy for this screen" : "Copy", title: "Make a copy of this layout" + (d ? " and use it on this screen in this mode" : ""), onclick: () => copyLayout(L, d) }),
        h("button", { class: "btn", text: "New empty layout", onclick: () => newLayout(d) }),
        h("button", { class: "btn danger", text: "Delete", disabled: E.draft.layouts.length < 2, onclick: () => deleteLayout(L) })));
    const wd = E.selected && findW(E.selected);
    if (wd) parts.push(...widgetProps(wd));
    else parts.push(h("div", { class: "muted small mt2", text: "Click a widget in the middle to change its title, size and settings. Drag its bottom-right corner to resize it." }));
    props.replaceChildren(...parts);
  }
  function assign(d, id) {
    if (d) { const p = { ...(profileOf(d) || {}) }; p[E.mode] = id; E.profiles[d.id] = p; }
    else E.draft.profile[E.mode] = id;
  }
  function copyLayout(L, d) {
    const c = clone(L); c.id = uid(); c.name = L.name + (d ? " · " + d.name : " copy"); c.widgets.forEach((w) => (w.id = uid()));
    E.draft.layouts.push(c); assign(d, c.id); E.selected = null; touch(); draw();
  }
  function newLayout(d) {
    const c = { id: uid(), name: "New layout", rows: 12, widgets: [] };
    E.draft.layouts.push(c); assign(d, c.id); E.selected = null; touch(); draw();
  }
  function deleteLayout(L) {
    if (E.draft.layouts.length < 2 || !confirm("Delete the layout “" + L.name + "”? Screens that use it go back to the default.")) return;
    E.draft.layouts = E.draft.layouts.filter((l) => l !== L);
    for (const m of MODES) if (E.draft.profile[m] === L.id) E.draft.profile[m] = (findLayout(E.draft, m) || E.draft.layouts[0]).id;
    for (const d of devices()) { const p = profileOf(d); if (p && Object.values(p).includes(L.id)) { const q = { ...p }; for (const k of Object.keys(q)) if (q[k] === L.id) delete q[k]; E.profiles[d.id] = Object.keys(q).length ? q : null; } }
    E.selected = null; touch(); draw();
  }
  function widgetProps(wd) {
    const def = W[wd.type], c = cfgOf(wd);
    wd.opts = wd.opts || {};
    const redraw = () => { touch(); drawCanvas(); };
    const out = [h("div", { class: "h2 mt2", text: "Selected: " + def.name })];
    const title = h("input", { type: "text", value: wd.title || "", placeholder: def.title ? def.title(c) : def.name, maxlength: 40 });
    title.addEventListener("change", () => { wd.title = title.value.trim(); redraw(); });
    const wIn = h("input", { type: "number", min: 1, max: 12, value: wd.w }), hIn = h("input", { type: "number", min: 1, max: 40, value: wd.h });
    wIn.addEventListener("change", () => { wd.w = clamp(+wIn.value, 1, 12); wd.x = Math.min(wd.x, 12 - wd.w); settle(wd); redraw(); });
    hIn.addEventListener("change", () => { wd.h = clamp(+hIn.value, 1, 40); settle(wd); redraw(); });
    out.push(h("label", { class: "f", text: "Title (blank = default)" }), title, h("label", { class: "f", text: "Size: columns (of 12) × rows" }), h("div", { class: "two" }, wIn, hIn));
    for (const o of def.opts) {
      const set = (v) => { wd.opts[o.k] = v; redraw(); };
      if (o.type === "bool") { const i = h("input", { type: "checkbox", checked: !!c[o.k] }); i.addEventListener("change", () => set(i.checked)); out.push(h("label", { class: "chk" }, i, o.label)); }
      else if (o.type === "num") { const i = h("input", { type: "number", step: "any", value: c[o.k] }); i.addEventListener("change", () => { if (i.value !== "" && isFinite(+i.value)) set(+i.value); }); out.push(h("label", { class: "f", text: o.label }), i); }
      else if (o.type === "text") { const i = h("input", { type: "text", value: c[o.k] }); i.addEventListener("change", () => set(i.value.trim())); out.push(h("label", { class: "f", text: o.label }), i); }
      else if (o.type === "select") {
        const i = h("select", {}, ...o.options.map((v) => h("option", { value: v, text: FIELDS[v] ? FIELDS[v].label : v, selected: String(v) === String(c[o.k]) })));
        i.addEventListener("change", () => set(typeof o.def === "number" ? +i.value : i.value));
        out.push(h("label", { class: "f", text: o.label }), i);
      } else if (o.type === "multi") {
        out.push(h("label", { class: "f", text: o.label }));
        for (const v of o.options) {
          const i = h("input", { type: "checkbox", checked: c[o.k].includes(v) });
          i.addEventListener("change", () => { const cur = cfgOf(wd)[o.k].filter((x) => x !== v); if (i.checked) cur.push(v); set(o.options.filter((x) => cur.includes(x))); });
          out.push(h("label", { class: "chk" }, i, FIELDS[v] ? FIELDS[v].label : v));
        }
      }
    }
    if (wd.type === "buttons") out.push(...buttonList(wd));
    out.push(h("div", { class: "toolbar mt" },
      h("button", { class: "btn", text: "Duplicate", onclick: () => { const c2 = clone(wd); c2.id = uid(); c2.y = wd.y + wd.h; widgets().push(c2); settle(c2); E.selected = c2.id; touch(); drawCanvas(); drawProps(); } }),
      h("button", { class: "btn danger", text: "Remove widget", onclick: () => { const ws = widgets(); ws.splice(ws.indexOf(wd), 1); E.selected = null; touch(); drawCanvas(); drawProps(); } })));
    return out;
  }
  // The buttons inside a Buttons widget: label, colour, width, order.
  function buttonList(wd) {
    const items = (wd.opts.actions = wd.opts.actions || []);
    const redraw = () => { touch(); drawCanvas(); drawProps(); };
    const out = [h("label", { class: "f", text: `Buttons (${items.length})` })];
    if (!items.length) out.push(h("div", { class: "muted small", text: "Click or drag game actions from the left to add them." }));
    items.forEach((sp, i) => {
      const lbl = h("input", { type: "text", value: sp.l || "", placeholder: actionLabel(sp.a) });
      lbl.addEventListener("change", () => { sp.l = lbl.value.trim() || undefined; touch(); drawCanvas(); });
      out.push(h("div", { class: "bitem" },
        h("div", { class: "brow" }, lbl,
          h("button", { class: "mini-btn", title: "Earlier", text: "▲", disabled: i === 0, onclick: () => { items.splice(i - 1, 0, items.splice(i, 1)[0]); redraw(); } }),
          h("button", { class: "mini-btn", title: "Later", text: "▼", disabled: i === items.length - 1, onclick: () => { items.splice(i + 1, 0, items.splice(i, 1)[0]); redraw(); } }),
          h("button", { class: "mini-btn x", title: "Remove", text: "✕", onclick: () => { items.splice(i, 1); redraw(); } })),
        h("div", { class: "brow" }, h("span", { class: "muted small grow", text: sp.a === "@master" ? "SCM ⇄ NAV" : sp.a }),
          h("button", { class: "mini-btn" + (sp.w === 2 ? " on" : ""), title: "Double width", text: "↔", onclick: () => { sp.w = sp.w === 2 ? undefined : 2; redraw(); } }),
          ...["", "#39d0ff", "#ffb347", "#ff5a5a", "#4be08a", "#b48cff"].map((col) => h("button", { class: "sw small" + ((sp.c || "") === col ? " on" : ""), style: { background: col || "var(--p2)" }, title: col || "Default colour", onclick: () => { sp.c = col || undefined; redraw(); } })))));
    });
    return out;
  }

  function draw() { drawBar(); drawStrip(); drawModes(); drawPalette(); drawCanvas(); drawProps(); }
  function update() { for (const t of tiles) { try { t.upd(S.frame); } catch (e) { console.error(e); } } }
  document.addEventListener("keydown", function onKey(e) {
    if (!root.isConnected) return document.removeEventListener("keydown", onKey);
    if (!E.selected || ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if (e.key === "Delete") { const ws = widgets(), wd = findW(E.selected); if (wd) { ws.splice(ws.indexOf(wd), 1); E.selected = null; touch(); drawCanvas(); drawProps(); } }
    if (e.key === "Escape") { E.selected = null; drawCanvas(); drawProps(); }
  });
  draw();
  let seen = { devices: S.devices, actions: S.actions, code: S.linkCode, host: S.host, layout: S.layout };
  return { el: root, keep: true, parts: [{ update() {
    if (seen.devices !== S.devices || seen.code !== S.linkCode || seen.host !== S.host) { seen = { ...seen, devices: S.devices, code: S.linkCode, host: S.host }; if (E.dirty) drawStrip(); else { drawStrip(); drawModes(); drawCanvas(); if (!E.selected) drawProps(); } }
    if (seen.actions !== S.actions) { seen.actions = S.actions; drawPalette(); }
    if (seen.layout !== S.layout && !E.dirty) { seen.layout = S.layout; E.draft = clone(savedLayouts()); draw(); }
    update();
  } }] };
}
