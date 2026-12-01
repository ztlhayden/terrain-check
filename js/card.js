// One airport's panel: its table, exclusions, results, map and buttons.
"use strict";

function card(ap, cfg) {
  const el = document.createElement("section");
  el.className = "card";
  el.id = "ap-" + ap.code;
  $("out").append(el);

  const limit = ap.elev + cfg.afe; // the floor, ft MSL
  // info describes the terrain the last check used, or is null when there is no result to show.
  const me = { ap, cfg, limit, info: null, busy: false, ok: Number.isFinite(limit), check, reset };
  let map = null,
    progress = [0, ""];
  for (const p of ap.pts) p.r = p.kind === "apt" ? cfg.ar : cfg.rr;

  function clearResults() {
    me.info = null;
    map = null;
    for (const p of ap.pts) {
      delete p.res;
      delete p.v;
      delete p.why;
    }
  }

  // Called when the terrain source changes: any result shown is no longer current.
  function reset() {
    if (me.busy) return;
    clearResults();
    draw();
  }

  /* ----- drawing ----- */

  function header() {
    const floor = Number.isFinite(ap.elev)
      ? `<b>${+ap.elev.toFixed(1)} ft</b>, floor at <b>${+limit.toFixed(1)} ft MSL</b>`
      : "missing";
    const terrain = me.info ? esc(me.info.text) : `not checked yet. Will use ${esc(plannedSource(ap))}.`;
    return `<div class="head">
      <div>
        <h2>${esc(ap.code)} <span class="name">${esc(ap.name)}</span></h2>
        <p class="tight">Field elevation ${floor} <span class="mute">${esc(ap.elevSrc)}</span></p>
        <p class="tight mute"><b>Airport data:</b> ${esc(ap.source)}</p>
        <p class="tight mute"><b>Terrain:</b> ${terrain}</p>
      </div>
      <div class="row top">
        <button type="button" data-a="kml" class="primary" ${me.ok ? "" : "disabled"}>Download KML</button>
        <button type="button" data-a="elev" ${me.ok && !me.busy ? "" : "disabled"}>${me.info ? "Check again" : "Check terrain"}</button>
      </div>
    </div>
    <div data-p ${me.busy ? "" : "hidden"}>
      <progress max="100" value="${progress[0] * 100}" aria-label="Progress"></progress>
      <span class="mute">${esc(progress[1])}</span>
    </div>`;
  }

  function rules() {
    if (!me.info) return "";
    const r = rulesFor(ap),
      out = excludedLabels(ap),
      notes = [];
    if (usedMissing(ap).length || ap.noRunways) notes.push("A runway end is missing.");
    if (out.length) notes.push(`Not counted: ${out.join(", ")}.`);
    const box = (v, question, note) =>
      `<div class="rule ${v}">${question}<b>${WORD[v]}</b><span class="mute">${esc(note)}</span></div>`;
    const ask = `Terrain above ${fmt(cfg.afe)} ft AFE within`;
    return `<div class="rules">
      ${box(r.runways, `${ask} ${cfg.rr} NM of a runway end?`, notes.join(" "))}
      ${box(r.airport, `${ask} ${cfg.ar} NM of the airport?`, "")}
    </div>`;
  }

  function table() {
    const t = me.info,
      second = t && t.secondName;
    const resultHeads = t
      ? `<th>Highest (ft MSL)</th>${second ? "<th>2nd source</th>" : ""}<th>AFE</th><th>Where</th><th>Penetrates?</th>`
      : "";
    const results = (p, out) => {
      if (!t) return "";
      const v = out ? "EXCLUDED" : p.v || "INCOMPLETE",
        r = !out && p.res,
        has = r && r.elev !== undefined,
        cross = r && r.cross?.elev !== undefined;
      return `<td>${has ? fmt(r.elev) : "–"}</td>
        ${second ? `<td>${cross ? fmt(r.cross.elev) : "–"}</td>` : ""}
        <td>${has ? (r.elev >= ap.elev ? "+" : "") + fmt(r.elev - ap.elev) : "–"}</td>
        <td>${has ? where(r) : "–"}</td>
        <td class="v ${v}">${WORD[v]}</td>`;
    };
    const row = (p) => {
      const out = isOut(ap, p),
        here = p.lat !== undefined;
      const box = p.key
        ? `<input type="checkbox" data-x="${esc(p.key)}" aria-label="Exclude ${esc(p.label)}" ${out ? "checked" : ""}>`
        : "";
      return `<tr class="${out ? "out" : ""}">
        <td>${box}</td>
        <td><b>${esc(p.label)}</b></td>
        <td>${here ? `${p.r} NM` : "–"}</td>
        <td>${here ? p.lat.toFixed(7) : "–"}</td>
        <td>${here ? p.lon.toFixed(7) : "–"}</td>
        <td class="mute">${here ? esc(p.src) || "not given" : "position missing"}</td>
        ${results(p, out)}
      </tr>`;
    };
    return `<div class="scroll"><table>
      <thead><tr><th>Exclude</th><th>Circle</th><th>Radius</th><th>Latitude</th><th>Longitude</th><th>Position source</th>${resultHeads}</tr></thead>
      <tbody>${[...ap.pts, ...ap.missing].map(row).join("")}</tbody>
    </table></div>`;
  }

  function detail() {
    if (!me.info) return "";
    const pts = usedPts(ap),
      notes = [...me.info.notes];
    if (pts.some((p) => p.res.cross?.missing))
      notes.push("The second source did not cover everything, so the cross-check is partial.");
    const reasons = pts.flatMap((p) =>
      p.why.map(
        (w) => `<li><b>${esc(p.label)}</b> <span class="v ${p.v}">${WORD[p.v]}</span>: ${esc(w)}</li>`,
      ),
    );
    return `<div class="detail">
      <div>
        <h3>Why</h3>
        <ul class="why">${reasons.join("")}</ul>
        ${notes.map((n) => `<p class="warn">${esc(n)}</p>`).join("")}
      </div>
      <div data-m><p class="mute" data-hover>Red is above the floor, amber is within ${MARGIN} ft of it. Point at the map for elevation.</p></div>
    </div>`;
  }

  function draw() {
    const checks = usedChecks(ap);
    el.innerHTML = [
      header(),
      checks.length ? `<ul class="warn">${checks.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : "",
      rules(),
      table(),
      detail(),
    ].join("");
    if (me.info && map) {
      map.overlay();
      el.querySelector("[data-m]").prepend(map.canvas);
      map.canvas.onpointermove = (e) => {
        const q = map.at(e);
        if (q.elev > -30000)
          el.querySelector("[data-hover]").textContent =
            `${q.lat.toFixed(5)}, ${q.lon.toFixed(5)}: ${fmt(q.elev)} ft MSL, ${fmt(q.elev - ap.elev)} ft AFE`;
      };
    }
    summary();
  }

  /* ----- checking ----- */

  function prog(f, text) {
    progress = [f, `${Math.round(f * 100)}% ${text}`];
    const box = el.querySelector("[data-p]");
    box.hidden = false;
    box.querySelector("progress").value = f * 100;
    box.querySelector("span").textContent = progress[1];
    me.onprog?.(f);
  }

  // Excluded ends are checked too, so putting one back needs no new check.
  async function check() {
    if (me.busy || !me.ok) return;
    clearResults();
    me.busy = true;
    progress = [0, "Starting"];
    draw();
    const part = (from, to) => (f, text) => prog(from + (to - from) * f, text),
      source = [ownV, ownMode()].join();
    try {
      const t = await loadTerrain(ap, part(0, 0.85));
      for (const [i, p] of ap.pts.entries()) {
        p.res = scan(t.grid, p);
        if (t.second) p.res.cross = scan(t.second, p);
        if (t.raw) p.res.main = scan(t.raw, p).elev ?? -Infinity;
        Object.assign(p, verdict(p.res, limit, t));
        prog(0.85 + (0.07 * (i + 1)) / ap.pts.length, "Checking circles");
        await frame();
      }
      map = await buildMap(ap, t.grid, limit, part(0.92, 1));
      if (source !== [ownV, ownMode()].join())
        throw new Error("the terrain source changed during the check. Check again");
      prog(1, "Done");
      await frame();
      // The grids are large, so only the description is kept.
      me.info = { text: t.text, secondName: t.secondName, notes: t.notes };
    } catch (e) {
      clearResults();
      status(`${ap.code}: ${e.message}`, true);
    }
    me.busy = false;
    draw();
  }

  /* ----- events ----- */

  el.addEventListener("click", (e) => {
    const action = e.target.dataset?.a;
    if (action === "kml")
      save(kmlName(me), new Blob([kml(me)], { type: "application/vnd.google-earth.kml+xml" }));
    if (action === "elev") check();
  });
  el.addEventListener("change", (e) => {
    const key = e.target.dataset?.x;
    if (key === undefined) return;
    if (e.target.checked) ap.excluded.add(key);
    else ap.excluded.delete(key);
    draw();
    // Redrawing replaced the box, so give the new one the keyboard focus back.
    [...el.querySelectorAll("[data-x]")].find((b) => b.dataset.x === key)?.focus({ preventScroll: true });
  });

  cards.push(me);
  draw();
}
