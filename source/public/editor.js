// Sidecar MFD page, part 4: Customise (on the PC only). Each screen (this PC's browser, touch
// windows, phones and tablets) has its own pages: one per game mode, plus pages of its own.
// Save changes only the screen you are editing.
"use strict";

function customiseTab() {
  const E = {
    target: store.get("editTarget2", "template"), // a screen id, or "template" for new screens
    pageId: null,
    drafts: {},   // screen id -> pages being edited, not saved yet
    dirty: {},    // screen id -> true
    selected: null, actionQ: "", open: store.get("editGroups", { Flight: true }),
  };
  const root = h("div", { class: "cust2" });
  const bar = h("div", { class: "toolbar" });
  const strip = h("div", { class: "strip" });
  const pagesBar = h("div", { class: "modes" });
  const palette = h("aside", { class: "ed-side" });
  const stage = h("div", { class: "stage" });
  const props = h("aside", { class: "ed-side right" });
  add(root, bar, strip, pagesBar, h("div", { class: "cust2-cols" }, palette, h("div", { class: "stage-wrap" }, stage), props));
  let tiles = [], canvasInfo = null;

  // ---------- screens and their pages ----------
  const devices = () => (S.devices || []).slice().sort((a, b) => (a.kind === "pc" ? 0 : a.kind === "touch" ? 1 : 2) - (b.kind === "pc" ? 0 : b.kind === "touch" ? 1 : 2) || a.name.localeCompare(b.name));
  const doc = () => docV3(S.devices);
  const devOf = (id) => devices().find((d) => d.id === id) || null;
  const targetDev = () => (E.target === "template" ? null : devOf(E.target));
  const nameOf = (id) => (id === "template" ? "New screens" : (devOf(id) || { name: "Screen" }).name);
  // The saved pages of a screen (its own, or the template it starts from).
  const savedPages = (id) => (id === "template" ? doc().template.pages : pagesOf(doc(), devOf(id) || { id }));
  const pagesFor = (id) => E.drafts[id] || savedPages(id);
  const pages = () => {
    if (!E.drafts[E.target]) E.drafts[E.target] = completePages(clone(savedPages(E.target)));
    return E.drafts[E.target];
  };
  const page = () => { const ps = pages(); return ps.find((p) => p.id === E.pageId) || ps.find((p) => p.show === store.get("editMode", "combat")) || ps[0]; };
  const widgets = () => page().widgets;
  const findW = (id) => widgets().find((w) => w.id === id);
  const sizeOf = (d) => (d && d.w > 100 && d.h > 100 ? { w: d.w, h: d.h, real: true } : { w: 1600, h: 840, real: false });
  const touch = () => { E.dirty[E.target] = true; drawBar(); drawStrip(); };
  const showName = (sh) => (sh === "manual" ? "Only when I pick it" : MODE_NAMES[sh]);

  // ---------- top toolbar ----------
  function drawBar() {
    const dirty = !!E.dirty[E.target], others = Object.keys(E.dirty).filter((k) => k !== E.target && E.dirty[k]);
    bar.replaceChildren();
    add(bar,
      h("span", { class: dirty ? "unsaved" : "muted", text: dirty ? "Unsaved changes on " + nameOf(E.target) : "Editing " + nameOf(E.target) + ". Save changes only this screen." }),
      others.length ? h("span", { class: "muted small", text: "Also unsaved: " + others.map(nameOf).join(", ") }) : null,
      h("span", { class: "grow" }),
      h("button", { class: "btn", text: "Import", onclick: importDoc }),
      h("button", { class: "btn", text: "Export", onclick: exportDoc }),
      h("button", { class: "btn", text: "Start over", title: "Replace this screen's pages with the original Sidecar pages", onclick: startOver }),
      h("button", { class: "btn", text: "Discard", disabled: !dirty, onclick: () => { delete E.drafts[E.target]; delete E.dirty[E.target]; E.selected = null; draw(); } }),
      h("button", { class: "btn primary", text: "Save " + nameOf(E.target), disabled: !dirty, onclick: () => saveScreen(E.target) }));
  }
  function saveScreen(id, pagesToSave) {
    if (!S.wsOpen) return toast("Not connected to Sidecar MFD.", "warn");
    const ps = pagesToSave || E.drafts[id];
    if (!ps) return;
    if (isV3(S.layout)) send({ t: "save_screen", id, pages: ps });
    else {
      // First save in the new format: send the whole file, with every screen's current pages.
      const d = clone(doc());
      if (id === "template") d.template.pages = ps; else d.screens[id] = { pages: ps };
      send({ t: "save_layout", layout: d });
    }
    S.onLayoutResult = (r) => {
      S.onLayoutResult = null;
      if (!r.ok || pagesToSave) return;
      if (E.drafts[id] === ps) { delete E.drafts[id]; delete E.dirty[id]; }
      drawBar(); drawStrip();
    };
  }
  function startOver() {
    if (!confirm("Replace all of " + nameOf(E.target) + "'s pages with the original Sidecar pages? Nothing changes until you Save.")) return;
    E.drafts[E.target] = pagesFromV2(defaultLayouts(null), null).map((p) => ({ ...p, id: uid() }));
    E.selected = null; E.pageId = null; touch(); draw();
  }
  function exportDoc() {
    const d = clone(doc());
    for (const [id, ps] of Object.entries(E.drafts)) { if (id === "template") d.template.pages = ps; else d.screens[id] = { pages: ps }; }
    const blob = new Blob([JSON.stringify(d, null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "sidecar-pages.json" });
    document.body.append(a); a.click(); a.remove();
  }
  function importDoc() {
    const i = h("input", { type: "file", accept: ".json,application/json" });
    i.addEventListener("change", async () => {
      try {
        const L = JSON.parse(await i.files[0].text());
        let got;
        if (isV3(L)) got = L.template.pages;
        else if (layoutsValid(L)) got = pagesFromV2(L, null);
        else throw new Error("not a Sidecar layouts file");
        // Imported pages go onto the screen being edited, as pages you pick.
        for (const p of clone(got)) { p.id = uid(); p.name += " (imported)"; p.show = "manual"; pages().push(p); }
        touch(); draw(); toast("Imported " + got.length + " page(s) onto " + nameOf(E.target) + ". Set when each shows, then Save.", "good");
      } catch (e) { toast("Couldn't import: " + e.message, "bad"); }
    });
    i.click();
  }

  // ---------- screens strip ----------
  function mini(d, pg) {
    const sz = sizeOf(d);
    const H = 84, Wd = Math.max(40, Math.min(190, (H * sz.w) / sz.h));
    const box = h("div", { class: "mini", style: `width:${Wd}px;height:${H}px` });
    const rows = Math.max(pg.rows || 24, ...pg.widgets.map((w) => w.y + w.h));
    if (isNarrow(sz.w)) {
      let y = 3;
      for (const w of [...pg.widgets].sort((a, b) => a.y - b.y || a.x - b.x)) { const hh = Math.max(6, w.h * 1.5); if (y + hh > H) break; box.append(h("i", { style: `left:3px;right:3px;top:${y}px;height:${hh}px` })); y += hh + 2; }
    } else for (const w of pg.widgets) box.append(h("i", { style: `left:${(w.x / COLS) * 100}%;top:${(w.y / rows) * 100}%;width:${(w.w / COLS) * 100}%;height:${(w.h / rows) * 100}%` }));
    return box;
  }
  function drawStrip() {
    const mode = page().show === "manual" ? "combat" : page().show;
    const item = (id, d, label, sub, online) => h("div", { class: "scr-item" + (E.target === id ? " on" : "") + (online === false ? " offline" : ""), onclick: () => pick(id), title: online === false ? "Not connected right now" : "" },
      mini(d, pageFor(pagesFor(id), mode)),
      h("b", {}, online !== undefined ? h("span", { class: "odot" + (online ? " on" : "") }) : null, label, E.dirty[id] ? h("span", { class: "dirty", text: " •" }) : null),
      h("small", { text: sub }));
    const items = [];
    for (const d of devices()) {
      const sz = sizeOf(d);
      items.push(item(d.id, d, d.name, (sz.real ? sz.w + " × " + sz.h : "size shows once it connects") + (doc().screens[d.id] || E.drafts[d.id] ? "" : " · new-screen pages"), d.online));
    }
    items.push(item("template", null, "New screens", "what a newly linked screen starts with"));
    items.push(h("div", { class: "scr-add", onclick: () => { if (!S.host) return toast("Touch windows need SidecarMFD.exe running on this PC.", "warn"); send({ t: "open_window" }); } },
      iconEl("ui_touch_window", "plus"), h("span", { text: "Open a touch window" }), S.host ? null : h("small", { class: "muted", text: "needs SidecarMFD.exe" })));
    items.push(h("div", { class: "scr-add linkc" }, h("span", { text: "Link a phone or tablet" }),
      S.linkLocked ? h("small", { class: "muted", text: "Too many wrong codes. Wait " + S.linkLocked + " s." }) : h("span", { class: "code", text: S.linkCode || "····" }),
      h("small", { class: "muted", text: S.linkUrls && S.linkUrls[0] ? "open " + S.linkUrls[0].replace("http://", "") : "same Wi-Fi as this PC" })));
    strip.replaceChildren(...items);
  }
  function pick(id) { E.target = id; store.set("editTarget2", id); E.selected = null; E.pageId = null; draw(); }

  // ---------- page tabs ----------
  function drawPages() {
    const ps = pages(), cur = page();
    const ordered = [...MODES.map((m) => ps.find((p) => p.show === m)).filter(Boolean), ...ps.filter((p) => p.show === "manual")];
    pagesBar.replaceChildren(h("span", { class: "muted small", text: nameOf(E.target) + " pages:" }),
      ...ordered.map((p) => h("button", { class: "pg" + (p === cur ? " on" : ""), onclick: () => { E.pageId = p.id; if (p.show !== "manual") store.set("editMode", p.show); E.selected = null; drawPages(); drawStrip(); drawCanvas(); drawProps(); } },
        p.name, p.show === "manual" ? h("small", { text: "my page" }) : p.name !== MODE_NAMES[p.show] ? h("small", { text: MODE_NAMES[p.show] }) : null)),
      h("button", { class: "pg add", text: "＋ New page", onclick: newPage }),
      h("span", { class: "grow" }),
      h("button", { class: "btn", text: "Copy this page to…", onclick: copyPageTo }));
  }
  function newPage() {
    const n = pages().filter((p) => p.show === "manual").length + 1;
    const name = (prompt("Name for the new page:", "My page " + n) || "").trim();
    if (!name) return;
    const p = { id: uid(), name: name.slice(0, 30), show: "manual", rows: 24, widgets: [] };
    pages().push(p); E.pageId = p.id; E.selected = null; touch(); draw();
  }
  // Copy the page onto other screens, straight away (each of them is saved).
  function copyPageTo() {
    const src = page();
    const o = $("overlay");
    const close = () => o.classList.add("hidden");
    const targets = [...devices().map((d) => d.id), "template"].filter((id) => id !== E.target);
    const boxes = targets.map((id) => { const i = h("input", { type: "checkbox" }); return { id, i, el: h("label", { class: "chk" }, i, nameOf(id)) }; });
    o.replaceChildren(h("div", { class: "card" }, h("h1", { text: "Copy “" + src.name + "” to…" }),
      h("p", { text: src.show === "manual" ? "It's added to each screen as one of its own pages. They are saved straight away." : "It replaces each screen's " + MODE_NAMES[src.show] + " page. They are saved straight away." }),
      targets.length ? h("div", {}, boxes.map((b) => b.el)) : h("p", { text: "There are no other screens yet." }),
      h("div", { class: "toolbar" },
        h("button", { class: "btn primary", text: "Copy", onclick: () => {
          const chosen = boxes.filter((b) => b.i.checked).map((b) => b.id);
          // One save at a time: each waits for the one before it.
          const next = (i) => {
            if (i >= chosen.length) { if (chosen.length) toast("Copied to " + chosen.map(nameOf).join(", ") + ".", "good"); return; }
            const id = chosen[i];
            const ps = completePages(clone(pagesFor(id)));
            const c = clone(src); c.id = uid(); c.widgets.forEach((w) => (w.id = uid()));
            const at = src.show === "manual" ? -1 : ps.findIndex((p) => p.show === src.show);
            if (at >= 0) ps[at] = c; else ps.push(c);
            if (E.drafts[id]) E.drafts[id] = ps;
            saveScreen(id, ps);
            const prev = S.onLayoutResult;
            S.onLayoutResult = (r) => { if (prev) prev(r); if (r.ok) setTimeout(() => next(i + 1), 50); else toast("Couldn't copy to " + nameOf(id) + ": " + r.message, "bad"); };
          };
          close();
          next(0);
        } }),
        h("button", { class: "btn", text: "Cancel", onclick: close }))));
    o.classList.remove("hidden");
  }

  // ---------- canvas ----------
  function drawCanvas() {
    const d = targetDev(), sz = sizeOf(d), pg = page();
    const narrow = isNarrow(sz.w);
    const ew = narrow ? 1280 : sz.w, eh = narrow ? 720 : sz.h;
    const inner = h("div", { class: "canvas-inner", style: `width:${ew}px;height:${eh}px` });
    const frame = h("div", { class: "canvas-frame" }, inner);
    const note = h("div", { class: "muted small", style: "text-align:center" },
      h("b", { text: pg.name }), " on ", h("b", { text: d ? d.name : "new screens" }),
      sz.real && !narrow ? ` (${sz.w} × ${sz.h})` : !d ? " (shown at 1600 × 840)" : "",
      " · shows " + (pg.show === "manual" ? "only when picked" : "in " + MODE_NAMES[pg.show]),
      narrow ? " · this screen is narrow, so it shows these widgets stacked top to bottom" : "");
    stage.replaceChildren(note, frame);
    const r = drawLayout(inner, pg, { width: ew - 16, height: eh - 16, editing: true, selected: E.selected, onPointer: startMove, onText: (wd, d) => { setText(wd, textSize(wd) + d); drawProps(); } });
    tiles = r.tiles;
    const fullH = Math.max(eh, r.grid.offsetHeight + 16);
    inner.style.height = fullH + "px";
    const used = Math.max(0, ...pg.widgets.map((w) => w.y + w.h));
    if (!narrow && used > (pg.rows || 24)) inner.append(h("div", { class: "screen-edge", style: `top:${8 + (pg.rows || 24) * (r.rowH + r.gap) - r.gap / 2}px`, text: "bottom of the screen · widgets below this need scrolling" }));
    canvasInfo = { inner, ew, eh: fullH, rowH: r.rowH, gap: r.gap, grid: r.grid };
    if (!pg.widgets.length) r.grid.append(h("div", { class: "empty", style: "grid-column:1/-1;grid-row:1/span 4", text: "Drag a widget here from the left, or click one to add it." }));
    fitCanvas2();
    update();
    r.fit();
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

  function cellAt(x, y) {
    const { grid, k, rowH, gap } = canvasInfo;
    const r = grid.getBoundingClientRect();
    const colW = (grid.offsetWidth - gap * (COLS - 1)) / COLS;
    return { col: Math.floor(((x - r.left) / k + gap / 2) / (colW + gap)), row: Math.floor(((y - r.top) / k + gap / 2) / (rowH + gap)) };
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
  // how: "" = move, "r" = right edge, "b" = bottom edge, "c" = corner.
  function startMove(e, wd, card, how) {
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
      if (how) {
        if (how !== "b") wd.w = clamp(orig.w + c.col - start.col, 1, COLS - wd.x);
        if (how !== "r") wd.h = clamp(orig.h + c.row - start.row, 1, 80);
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
      drawCanvas(); drawProps(); drawStrip();
    };
    card.addEventListener("pointermove", onMove); card.addEventListener("pointerup", onUp); card.addEventListener("pointercancel", onUp);
  }
  function firstFree(w, hh) {
    const ws = widgets();
    for (let y = 0; y < 400; y++) for (let x = 0; x + w <= COLS; x++) { const t = { x, y, w, h: hh }; if (!ws.some((o) => overlap(t, o))) return t; }
    return { x: 0, y: 0, w, h: hh };
  }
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
    const def = W[type], [sw, sh] = shapeSize(def, (opts && opts.shape) || "sq", !!(opts && opts.simple)), dw = Math.min(COLS, sw), dh = sh;
    let pos;
    if (ev) { if (!inGrid(ev)) return; const c = cellAt(ev.clientX, ev.clientY); pos = { x: clamp(c.col, 0, COLS - dw), y: Math.max(0, c.row) }; }
    else pos = firstFree(dw, dh);
    const wd = wdg(type, pos.x, pos.y, dw, dh, opts, title);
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

  // ---------- left: widgets and game actions, in groups ----------
  const PRESETS = [
    ["buttons", "Power buttons", "All, engines, weapons, shields", { actions: [{ a: "v_power_toggle" }, { a: "v_power_toggle_thrusters" }, { a: "v_power_toggle_weapons" }, { a: "v_power_toggle_shields" }], cols: 4, style: "compact" }, "Power"],
    ["buttons", "On-foot gear", "Helmet, visor wipe, flashlight", { actions: [{ a: "toggleEquipHelmet" }, { a: "visor_wipe" }, { a: "toggle_flashlight" }], cols: 3, style: "box" }, "On foot"],
    ["buttons", "Remote turrets", "Enter remote turret 1, 2 or 3", { actions: [{ a: "v_enter_remote_turret_1" }, { a: "v_enter_remote_turret_2" }, { a: "v_enter_remote_turret_3" }], cols: 1, style: "line" }, "Remote turrets"],
    ["emotes", "Emotes", "All 34 emotes in six groups, with tabs", { show: "tabs", style: "box" }, ""],
  ];
  const WGROUPS = [["Game info", ["warnings", "defence", "ship", "qt", "op", "guns", "you", "vitals", "where", "contract", "status"]], ["Performance", ["client", "vram", "network", "server", "history", "components", "shard", "value"]], ...ADDON.groups];
  function fold(name, count, kids) {
    const open = !!E.open[name];
    return h("div", { class: "grp" + (open ? " open" : "") },
      h("button", { class: "grp-h", onclick: () => { E.open[name] = !open; store.set("editGroups", E.open); drawPalette(); } }, h("span", { text: name }), h("span", { class: "muted small", text: (count != null ? count + " " : "") + (open ? "▾" : "▸") })),
      open ? kids() : null);
  }
  function drawPalette() {
    const pal = (label, about, fn) => {
      const el = h("div", { class: "wpal" }, label, h("small", { text: about }));
      el.addEventListener("pointerdown", (e) => startPaletteDrag(e, label, Object.assign((ev) => fn(ev), { preview: (ev) => { if (inGrid(ev)) { const c = cellAt(ev.clientX, ev.clientY); ghostAt(clamp(c.col, 0, COLS - 6), Math.max(0, c.row), 6, 6); } } })));
      return el;
    };
    // One row per widget: its name, then a small shape for each version (vertical, horizontal, square).
    // Each shape is a widget of its own: drag it onto the page, or click it to add it.
    const shapeBtn = (type, shape, simple, label, opts, title) => {
      const def = W[type], [sw, sh] = shapeSize(def, shape, simple);
      const name = label + (simple ? " · simple" : "") + " · " + SHAPES.find(([k]) => k === shape)[1].toLowerCase();
      const el = h("button", { type: "button", class: "shp shp-" + shape, title: name }, h("i"));
      el.addEventListener("pointerdown", (e) => startPaletteDrag(e, name, Object.assign((ev) => addWidget(type, Object.assign(clone(opts || {}), { shape, simple: simple || undefined }), title || "", ev), {
        preview: (ev) => { if (inGrid(ev)) { const c = cellAt(ev.clientX, ev.clientY); ghostAt(clamp(c.col, 0, COLS - sw), Math.max(0, c.row), Math.min(COLS, sw), sh); } } })));
      return el;
    };
    const wrow = (type, label, about, opts, title) => {
      const def = W[type];
      if (!def) return null;
      const shapes = (simple) => h("span", { class: "shps" }, SHAPES.map(([k]) => shapeBtn(type, k, simple, label, opts, title)));
      return h("div", { class: "wrow" },
        h("div", { class: "wr-top" }, h("div", { class: "grow" }, h("b", { text: label }), h("small", { text: about })), def.round ? h("span", { class: "shps" }, shapeBtn(type, "sq", false, label, opts, title)) : shapes(false)),
        !def.round && hasSimple(def) ? h("div", { class: "wr-simple" }, h("span", { class: "grow", text: "Simple" }), shapes(true)) : null);
    };
    const search = h("input", { type: "search", placeholder: "Filter actions…", value: E.actionQ });
    const groupsBox = h("div");
    const fill = () => {
      const q = E.actionQ.toLowerCase();
      const names = new Set(Object.keys(STATE).concat(["@master", "v_flightready", "v_atc_request"]));
      (S.actions || []).forEach((a) => names.add(a.action_name));
      const l = [...names].filter((n) => !q || (n + " " + actionLabel(n)).toLowerCase().includes(q)).sort((a, b) => actionLabel(a).localeCompare(actionLabel(b)));
      const by = new Map(ACTION_GROUPS.map(([g]) => [g, []]));
      for (const n of l) by.get(actionGroup(n)).push(n);
      groupsBox.replaceChildren(...[...by].filter(([, list]) => list.length).map(([g, list]) => {
        const make = () => h("div", { class: "alist" }, list.map((n) => {
          const offered = n === "@master" || !S.actions || S.actionMap.has(n);
          const it = h("div", { class: "pi" + (offered ? "" : " off"), title: n },
            iconEl(actionIcon(n)),
            h("span", { class: "grow", text: actionLabel(n) }), h("span", { class: "muted small", text: offered ? "+" : "not offered now" }));
          it.addEventListener("pointerdown", (e) => startPaletteDrag(e, actionLabel(n), (ev) => addAction(n, ev)));
          return it;
        }));
        // While filtering, every group with a match is open.
        if (q) return h("div", { class: "grp open" }, h("div", { class: "grp-h" }, h("span", { text: g }), h("span", { class: "muted small", text: String(list.length) })), make());
        return fold(g, list.length, make);
      }));
    };
    search.addEventListener("input", () => { E.actionQ = search.value; fill(); });
    fill();
    palette.replaceChildren(
      h("div", { class: "h2", text: "Widgets" }),
      h("div", { class: "muted small", text: "Each shape is its own widget: vertical, horizontal or square. Drag one onto the page." }),
      fold("Buttons & emotes", null, () => h("div", {}, wrow("buttons", "Buttons", "Any game actions as touch buttons", { actions: [], cols: 4 }, "My buttons"),
        ...PRESETS.map(([type, label, about, opts, title]) => wrow(type, label, about, opts, title)))),
      fold("Emote wheels", EMOTE_GROUPS.length + 1, () => h("div", {}, wrow("wheel", "All emotes", "Tap the centre to switch group", { group: "all" }, ""),
        ...EMOTE_GROUPS.map(([g, n, l]) => wrow("wheel", n, l.map((e) => actionLabel("emote_" + e)).join(", "), { group: g }, "")))),
      ...WGROUPS.map(([g, types]) => fold(g, types.length, () => h("div", {}, types.map((t) => wrow(t, W[t].name, W[t].about, {}, ""))))),
      h("div", { class: "h2", text: "Game actions" }),
      h("div", { class: "muted small", text: "Click to add to the selected Buttons widget, or drag onto any Buttons widget." }),
      search, groupsBox);
  }

  // ---------- right: the selected widget, the page, the screen ----------
  function drawProps() {
    const d = targetDev(), pg = page(), ps = pages();
    const parts = [];
    const wd = E.selected && findW(E.selected);
    if (wd) parts.push(...widgetProps(wd));
    else parts.push(h("div", { class: "muted small", text: "Click a widget to change its title and settings. Drag its right edge, bottom edge or corner to resize it: its text and buttons grow and shrink with it. Use A− / A+ on the card to change its text size." }));
    const name = h("input", { type: "text", value: pg.name, maxlength: 30 });
    name.addEventListener("change", () => { pg.name = name.value.trim() || pg.name; touch(); drawPages(); });
    const show = h("select", {}, ...[...MODES, "manual"].map((m) => h("option", { value: m, text: showName(m), selected: pg.show === m })));
    show.addEventListener("change", () => {
      const v = show.value;
      // One page per game mode: the page that had this mode becomes one you pick.
      if (v !== "manual") for (const p of ps) if (p !== pg && p.show === v) p.show = "manual";
      pg.show = v; completePages(ps); touch(); drawPages(); drawStrip(); drawCanvas(); drawProps();
    });
    const rows = h("input", { type: "number", min: 8, max: 80, value: pg.rows || 24 });
    rows.addEventListener("change", () => { pg.rows = clamp(+rows.value, 8, 80); touch(); drawCanvas(); });
    parts.push(h("div", { class: "h2 mt2", text: "Page: " + pg.name }),
      h("label", { class: "f", text: "Name" }), name,
      h("label", { class: "f", text: "Show when" }), show,
      h("label", { class: "f", text: "Rows that fit on the screen" }), rows,
      h("div", { class: "toolbar mt" },
        h("button", { class: "btn", text: "Duplicate page", onclick: () => { const c = clone(pg); c.id = uid(); c.name = pg.name + " copy"; c.show = "manual"; c.widgets.forEach((w) => (w.id = uid())); ps.push(c); E.pageId = c.id; touch(); draw(); } }),
        pg.show === "manual"
          ? h("button", { class: "btn danger", text: "Delete page", onclick: () => { if (!confirm("Delete the page “" + pg.name + "”?")) return; ps.splice(ps.indexOf(pg), 1); E.pageId = null; E.selected = null; touch(); draw(); } })
          : h("button", { class: "btn danger", text: "Empty page", onclick: () => { if (!confirm("Remove every widget from “" + pg.name + "”?")) return; pg.widgets = []; E.selected = null; touch(); drawCanvas(); drawProps(); drawStrip(); } })));
    if (d) {
      const nm = h("input", { type: "text", value: d.name, maxlength: 40 });
      nm.addEventListener("change", () => send({ t: "set_device", id: d.id, name: nm.value }));
      parts.push(h("div", { class: "h2 mt2", text: "Screen" }), h("label", { class: "f", text: "Name" }), nm,
        h("div", { class: "muted small mt", text: d.w ? `${d.w} × ${d.h} · ${d.kind === "touch" ? "touch window" : d.kind === "pc" ? "browser on this PC" : "linked phone or tablet"} · ${d.online ? "connected" : "not connected"}` : "Size shows once it connects." }),
        h("div", { class: "toolbar mt" },
          d.kind === "touch" ? h("button", { class: "btn", text: d.online ? "Close window" : "Open window", onclick: () => send({ t: d.online ? "close_window" : "open_window", id: d.id }) }) : null,
          d.kind !== "pc" || !d.online ? h("button", { class: "btn danger", text: d.kind === "remote" ? "Unlink" : "Forget", onclick: () => { if (confirm("Forget " + d.name + "?" + (d.kind === "remote" ? " It will need a new code to link again." : ""))) { send({ t: "forget_device", id: d.id }); delete E.drafts[d.id]; delete E.dirty[d.id]; pick("template"); } } }) : null));
    } else parts.push(h("div", { class: "h2 mt2", text: "New screens" }), h("div", { class: "muted small", text: "A phone, tablet or touch window you add later starts with these pages. Screens you already have keep their own." }));
    props.replaceChildren(...parts);
  }
  function setText(wd, v) {
    wd.opts = wd.opts || {};
    v = Math.round(Math.max(0.5, Math.min(2.5, v || 1)) * 20) / 20;
    wd.opts.text = v === 1 ? undefined : v;
    touch(); drawCanvas();
  }
  function widgetProps(wd) {
    const def = W[wd.type], c = cfgOf(wd);
    wd.opts = wd.opts || {};
    const redraw = () => { touch(); drawCanvas(); };
    const out = [h("div", { class: "h2", text: "Selected: " + def.name })];
    const title = h("input", { type: "text", value: wd.title || "", placeholder: def.title ? def.title(c) : def.name, maxlength: 40 });
    title.addEventListener("change", () => { wd.title = title.value.trim(); redraw(); });
    const wIn = h("input", { type: "number", min: 1, max: COLS, value: wd.w }), hIn = h("input", { type: "number", min: 1, max: 80, value: wd.h });
    wIn.addEventListener("change", () => { wd.w = clamp(+wIn.value, 1, COLS); wd.x = Math.min(wd.x, COLS - wd.w); settle(wd); redraw(); });
    hIn.addEventListener("change", () => { wd.h = clamp(+hIn.value, 1, 80); settle(wd); redraw(); });
    out.push(h("label", { class: "f", text: "Title (blank = default)" }), title, h("label", { class: "f", text: `Size: columns (of ${COLS}) × rows` }), h("div", { class: "two" }, wIn, hIn));
    if (!def.round) {
      // Version and shape: the same choices as the shapes in the widget list.
      const ver = h("select", {}, h("option", { value: "", text: "Full", selected: !wd.opts.simple }), hasSimple(def) ? h("option", { value: "1", text: "Simple", selected: !!wd.opts.simple }) : null);
      ver.addEventListener("change", () => { wd.opts.simple = ver.value ? true : undefined; redraw(); });
      const shp = h("select", {}, SHAPES.map(([k, n]) => h("option", { value: k, text: n, selected: shapeOf(wd) === k })));
      shp.addEventListener("change", () => { wd.opts.shape = shp.value; redraw(); });
      out.push(h("label", { class: "f", text: "Version · shape" }), h("div", { class: "two" }, ver, shp));
    }
    const tv = h("span", { class: "muted", text: Math.round(textSize(wd) * 100) + "%" });
    const tr = h("input", { type: "range", min: 50, max: 250, step: 5, value: Math.round(textSize(wd) * 100) });
    tr.addEventListener("input", () => { tv.textContent = tr.value + "%"; setText(wd, +tr.value / 100); });
    const treset = h("button", { type: "button", class: "mini-btn", text: "Reset" });
    treset.addEventListener("click", () => { setText(wd, 1); drawProps(); });
    out.push(h("label", { class: "f", text: "Text size (also A− / A+ on the card)" }), h("div", { class: "tzrow" }, tr, tv, treset));
    for (const o of def.opts) {
      const set = (v) => { wd.opts[o.k] = v; redraw(); };
      if (o.type === "bool") { const i = h("input", { type: "checkbox", checked: !!c[o.k] }); i.addEventListener("change", () => set(i.checked)); out.push(h("label", { class: "chk" }, i, o.label)); }
      else if (o.type === "num") { const i = h("input", { type: "number", step: "any", value: c[o.k] }); i.addEventListener("change", () => { if (i.value !== "" && isFinite(+i.value)) set(+i.value); }); out.push(h("label", { class: "f", text: o.label }), i); }
      else if (o.type === "text") { const i = h("input", { type: "text", value: c[o.k] }); i.addEventListener("change", () => set(i.value.trim())); out.push(h("label", { class: "f", text: o.label }), i); }
      else if (o.type === "select") {
        const i = h("select", {}, ...o.options.map((v, i) => h("option", { value: v, text: o.labels ? o.labels[i] : FIELDS[v] ? FIELDS[v].label : v, selected: String(v) === String(c[o.k]) })));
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

  function draw() { drawBar(); drawStrip(); drawPages(); drawPalette(); drawCanvas(); drawProps(); }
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
    if (seen.devices !== S.devices || seen.code !== S.linkCode || seen.host !== S.host) {
      seen = { ...seen, devices: S.devices, code: S.linkCode, host: S.host };
      if (E.target !== "template" && S.devices && !devOf(E.target)) { E.target = "template"; E.pageId = null; E.selected = null; draw(); }
      else { drawStrip(); if (!E.selected) drawProps(); }
    }
    if (seen.actions !== S.actions) { seen.actions = S.actions; drawPalette(); }
    // Saved elsewhere: screens without unsaved changes show the new pages.
    if (seen.layout !== S.layout) { seen.layout = S.layout; for (const id of Object.keys(E.drafts)) if (!E.dirty[id]) delete E.drafts[id]; if (!E.dirty[E.target]) { E.selected = null; draw(); } else drawStrip(); }
    update();
  } }] };
}

// Groups for the game actions list in Customise.
const ACTION_GROUPS = [
  ["On foot", /^(toggleEquipHelmet|visor_wipe|toggle_flashlight|mobiglas|v_starmap|pc_pit_)/],
  ["Emotes", /^emote_/],
  ["Remote turrets", /^v_enter_remote_turret/],
  ["Flight", /^(@master|v_flightready|v_atc_request|v_toggle_landing_system|v_vtol|v_master_mode|v_autoland|v_eject|v_exit)/],
  ["Flight assists", /^v_ifcs_/],
  ["Quantum", /quantum|^v_qt/],
  ["Weapons & targeting", /^v_weapon|target|missile|countermeasure|decoy|noise|^v_attack|^v_aim|gimbal/],
  ["Power", /^v_power|^v_shield|^v_cooler|^v_engine/],
  ["Lights, doors & locks", /light|door|lock|^v_open|^v_close|ramp|helmet/],
  ["Mining, salvage & scanning", /operator_mode|mining|salvage|scan|ping|tractor|refuel/],
  ["Other", /./],
];
function actionGroup(name) {
  for (const [g, re] of ACTION_GROUPS) if (re.test(name)) return g;
  return "Other";
}
