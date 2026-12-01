// One airport's panel: its table, results, map and buttons.
"use strict";

function card(ap, cfg) {
  const el = document.createElement("section");
  el.className = "card";
  el.id = "ap-" + ap.code;
  $("out").append(el);
  const limit = ap.elev + cfg.afe,
    me = { ap, cfg, limit, el, info: null, busy: false, ok: Number.isFinite(limit), check, reset, rules };
  let canvas = null,
    Z = null,
    view = null;
  for (const p of ap.pts) p.r = p.kind === "apt" ? cfg.ar : cfg.rr;
  function rules() {
    const of = (k) => ap.pts.filter((p) => p.kind === k).map((p) => p.v);
    return [worst([...of("rwy"), ...(ap.gap ? ["INCOMPLETE"] : [])]), worst(of("apt"))];
  }
  function reset() {
    if (me.info) {
      me.info = null;
      canvas = null;
      for (const p of ap.pts) {
        delete p.res;
        delete p.v;
        delete p.why;
      }
      draw();
    } else if (!me.busy) draw();
  }
  function draw() {
    const t = me.info,
      R = t && rules();
    const plan = ownMode()
      ? `your terrain files (${rasters.map((r) => r.name).join(", ")})`
      : ap.us
        ? "USGS 3DEP, cross-checked with AWS Terrain Tiles"
        : "AWS Terrain Tiles";
    el.innerHTML = `<div class="head"><div><h2>${esc(ap.code)} <span style="font-weight:400">${esc(ap.name)}</span></h2>
      <p style="margin:0">Field elevation ${Number.isFinite(ap.elev) ? `<b>${+ap.elev.toFixed(1)} ft</b>, floor at <b>${+limit.toFixed(1)} ft MSL</b>` : "missing"} <span class="mute">${esc(ap.elevSrc)}</span></p>
      <p class="mute" style="margin:0"><b>Airport data:</b> ${esc(ap.source)}</p>
      <p class="mute" style="margin:0"><b>Terrain:</b> ${t ? esc(t.text) : `not checked yet. Will use ${esc(plan)}.`}</p></div>
      <div class="row" style="align-items:flex-start"><button type="button" data-a="kml" class="primary" ${me.ok ? "" : "disabled"}>Download KML</button><button type="button" data-a="elev" ${me.ok && !me.busy ? "" : "disabled"}>${t ? "Check again" : "Check terrain"}</button></div></div>
    <div data-p ${me.busy ? "" : "hidden"}><progress max="100" value="0" aria-label="Progress"></progress><span class="mute"></span></div>
    ${ap.checks.length ? `<ul class="warn">${ap.checks.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
    ${
      t
        ? `<div class="rules"><div class="rule ${R[0]}">Terrain above ${fmt(cfg.afe)} ft AFE within ${cfg.rr} NM of a runway end?<b>${WORD[R[0]]}</b>${ap.gap ? '<span class="mute">A runway end is missing.</span>' : ""}</div>
      <div class="rule ${R[1]}">Terrain above ${fmt(cfg.afe)} ft AFE within ${cfg.ar} NM of the airport?<b>${WORD[R[1]]}</b></div></div>`
        : ""
    }
    <div class="scroll"><table><thead><tr><th>Circle</th><th>Radius</th><th>Latitude</th><th>Longitude</th><th>Position source</th>${t ? `<th>Highest (ft MSL)</th>${t.second ? "<th>2nd source</th>" : ""}<th>AFE</th><th>Where</th><th>Penetrates?</th>` : ""}</tr></thead><tbody>
    ${ap.pts
      .map((p) => {
        const r = p.res,
          h = r && r.elev !== undefined;
        return `<tr><td><b>${esc(p.label)}</b></td><td>${p.r} NM</td><td>${p.lat.toFixed(7)}</td><td>${p.lon.toFixed(7)}</td><td class="mute">${esc(p.src) || "not given"}</td>
      ${t ? `<td>${h ? fmt(r.elev) : "–"}</td>${t.second ? `<td>${r.cross?.elev !== undefined ? fmt(r.cross.elev) : "–"}</td>` : ""}<td>${h ? (r.elev >= ap.elev ? "+" : "") + fmt(r.elev - ap.elev) : "–"}</td><td>${h ? where(r) : "–"}</td><td class="v ${p.v}">${WORD[p.v]}</td>` : ""}</tr>`;
      })
      .join("")}
    </tbody></table></div>
    ${
      t
        ? `<div class="detail"><div><h3>Why</h3><ul class="why">${ap.pts.map((p) => p.why.map((w) => `<li><b>${esc(p.label)}</b> <span class="v ${p.v}">${WORD[p.v]}</span>: ${esc(w)}</li>`).join("")).join("")}</ul>
      ${t.notes.map((n) => `<p class="warn">${esc(n)}</p>`).join("")}</div>
      <div data-m><p class="mute" data-hover>Red is above the floor, amber is within ${MARGIN} ft of it. Point at the map for elevation.</p></div></div>`
        : ""
    }`;
    if (t && canvas) {
      el.querySelector("[data-m]").prepend(canvas);
      canvas.onpointermove = (e) => {
        const b = canvas.getBoundingClientRect(),
          N = 800,
          X = Math.floor(((e.clientX - b.left) / b.width) * N),
          Y = Math.floor(((e.clientY - b.top) / b.height) * N),
          v = Z[Y * N + X],
          q = view(X + 0.5, Y + 0.5);
        if (v > -30000)
          el.querySelector("[data-hover]").textContent =
            `${q.lat.toFixed(5)}, ${q.lon.toFixed(5)}: ${fmt(v)} ft MSL, ${fmt(v - ap.elev)} ft AFE`;
      };
    }
    summary();
  }
  function prog(f, text) {
    const b = el.querySelector("[data-p]");
    if (!b) return;
    b.hidden = false;
    b.firstElementChild.value = f * 100;
    b.lastElementChild.textContent = `${Math.round(f * 100)}% ${text}`;
    me.frac = f;
    me.onprog?.(f);
  }
  async function check() {
    if (me.busy || !me.ok) return;
    me.busy = true;
    me.info = null;
    canvas = null;
    draw();
    prog(0, "Starting");
    const mine = ownMode(),
      v0 = ownV,
      part = (a, b) => (f, t) => prog(a + (b - a) * f, t);
    try {
      const g0 = gridFor(ap.pts),
        notes = [];
      let g,
        t,
        second = null,
        raw = null;
      const aws = await tilesGrid(g0, part(0, mine || ap.us ? 0.25 : 0.85));
      const when = new Date().toISOString().slice(0, 16) + "Z",
        grid = `read on a ${g0.cell.toFixed(0)} m grid, ${when}`;
      if (mine) {
        const o = await ownGrid(g0, part(0.25, 0.85));
        g = { ...g0, E: o.E };
        second = aws.got ? aws : null;
        t = {
          name: "Your terrain file",
          second: second ? "AWS Terrain Tiles" : null,
          text: `your files: ${o.used.join(", ") || "none cover this airport"}; highest point per grid cell, ${grid}. ${second ? "Cross-checked with AWS Terrain Tiles." : "Not cross-checked: no connection to a second source."}`,
        };
        if (rasters.some((r) => o.used.includes(r.name) && r.vu == null))
          notes.push(
            "A terrain file does not state its height units, so the units chosen at the top were assumed.",
          );
      } else if (ap.us) {
        // Any pixel USGS lacks (a failed request, or past the border) falls back to the tiles.
        const u = await usgsGrid(g0, part(0.25, 0.85)),
          e = u.slice();
        let filled = 0;
        for (let i = 0; i < e.length; i++)
          if (!(Math.abs(e[i]) < 21000)) {
            u[i] = NaN;
            e[i] = aws.E[i];
            filled++;
          }
        g = { ...g0, E: e };
        second = aws.got ? aws : null;
        raw = { ...g0, E: u };
        filled /= e.length;
        t = {
          name: "USGS 3DEP",
          second: second ? "AWS Terrain Tiles" : null,
          text: `USGS 3DEP bare-earth elevation (live service), ${grid}. ${second ? "Cross-checked with AWS Terrain Tiles." : "Not cross-checked: the second source could not be reached."}`,
        };
        if (filled > 0.001)
          notes.push(
            `USGS had no data for ${filled < 0.01 ? "under 1" : Math.round(filled * 100)}% of the area, so AWS Terrain Tiles were used there. Check again to retry.`,
          );
      } else {
        g = aws;
        t = {
          name: "AWS Terrain Tiles",
          second: null,
          text: `AWS Terrain Tiles (SRTM and national models), ${grid}. Not cross-checked.`,
        };
        notes.push(
          "Outside the US this is a screening aid: the public tiles can be coarse. Add your own terrain file for a better source.",
        );
      }
      if (second && ap.pts.some((p) => scan(second, p).missing))
        notes.push("The second source did not cover everything, so the cross-check is partial.");
      for (const [i, p] of ap.pts.entries()) {
        p.res = scan(g, p);
        if (second) p.res.cross = scan(second, p);
        if (raw) p.res.main = scan(raw, p).elev ?? -Infinity;
        Object.assign(p, verdict(p.res, limit, t, g));
        prog(0.85 + (0.07 * (i + 1)) / ap.pts.length, "Checking circles");
        await frame();
      }
      await map(g, part(0.92, 1));
      if (v0 !== ownV || mine !== ownMode())
        throw new Error("the terrain source changed during the check. Check again");
      prog(1, "Done");
      await frame();
      me.info = { ...t, notes, when };
      me.busy = false;
      draw();
    } catch (e) {
      me.busy = false;
      canvas = null;
      for (const p of ap.pts) {
        delete p.res;
        delete p.v;
        delete p.why;
      }
      draw();
      status(`${ap.code}: ${e.message}`, true);
    }
  }
  async function map(g, pr) {
    const N = 800,
      cv = document.createElement("canvas");
    cv.width = cv.height = N;
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", `Terrain map of ${ap.code}`);
    const ctx = cv.getContext("2d"),
      c = ap.pts[0],
      d = mPerDeg(c.lat),
      M = Math.max(...ap.pts.map((p) => between(c, p).m + p.r * NM)) * 1.04;
    view = (X, Y) => ({
      lon: c.lon + (((X / N) * 2 - 1) * M) / d.lon,
      lat: c.lat - (((Y / N) * 2 - 1) * M) / d.lat,
    });
    const im = ctx.createImageData(N, N),
      s = ((2 * M) / N) * FT;
    Z = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) Z[y * N + x] = elevAt(g, view(x + 0.5, y + 0.5));
      if (y % 100 === 99) {
        pr((0.5 * y) / N, "Drawing map");
        await frame();
      }
    }
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x,
          e = Z[i],
          gx = (Z[i + (x < N - 1 ? 1 : 0)] - Z[i - (x ? 1 : 0)]) / (2 * s),
          gy = (Z[i + (y < N - 1 ? N : 0)] - Z[i - (y ? N : 0)]) / (2 * s);
        const k =
          Math.max(0.25, Math.min(1, (0.72 + (gx + gy) * 0.45) / Math.sqrt(1 + gx * gx + gy * gy) || 0.72)) *
          255;
        im.data.set(
          [
            ...(!(e > -30000)
              ? [200, 200, 215]
              : e > limit
                ? [k, k * 0.35, k * 0.32]
                : e > limit - MARGIN
                  ? [k, k * 0.75, k * 0.3]
                  : [k * 0.93, k * 0.96, k * 0.92]),
            255,
          ],
          i * 4,
        );
      }
      if (y % 100 === 99) {
        pr(0.5 + (0.5 * y) / N, "Drawing map");
        await frame();
      }
    }
    ctx.putImageData(im, 0, 0);
    ctx.font = "600 20px Segoe UI,sans-serif";
    ctx.lineJoin = "round";
    const XY = (p) => [
      ((((p.lon - c.lon) * d.lon) / M + 1) * N) / 2,
      ((1 - ((p.lat - c.lat) * d.lat) / M) * N) / 2,
    ];
    const text = (t, x, y) => {
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(t, x, y);
      ctx.fillStyle = "#0b2540";
      ctx.fillText(t, x, y);
    };
    for (const [w, col] of [
      [7, "#fff"],
      [4, "#0b2540"],
    ])
      for (const l of ap.lines) {
        ctx.beginPath();
        ctx.moveTo(...XY(l.a));
        ctx.lineTo(...XY(l.b));
        ctx.lineWidth = w;
        ctx.strokeStyle = col;
        ctx.stroke();
      }
    for (const p of ap.pts) {
      const [x, y] = XY(p);
      ctx.beginPath();
      ctx.arc(x, y, (((p.r * NM) / M) * N) / 2, 0, 7);
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.kind === "apt" ? "#0b2540" : "#1464b4";
      ctx.stroke();
      if (p.kind === "rwy") text(p.label.replace(/^RWY /, ""), x + 7, y - 5);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 7);
      ctx.fillStyle = "#0b2540";
      ctx.fill();
    }
    if (c.res.elev !== undefined) {
      const [x, y] = XY(c.res);
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y + 7);
      ctx.lineTo(x - 9, y + 7);
      ctx.closePath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.fillStyle = "#0b2540";
      ctx.fill();
      ctx.textAlign = x > N * 0.8 ? "right" : "left";
      text(fmt(c.res.elev), x + (x > N * 0.8 ? -13 : 13), y + 7);
      ctx.textAlign = "left";
    }
    canvas = cv;
  }
  el.addEventListener("click", (e) => {
    const a = e.target.dataset?.a;
    if (a === "kml") save(kmlName(me), new Blob([kml(me)], { type: "application/vnd.google-earth.kml+xml" }));
    if (a === "elev") check();
  });
  cards.push(me);
  draw();
}
