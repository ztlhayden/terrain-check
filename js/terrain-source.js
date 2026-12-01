// The Terrain source panel, and putting the user's files on the grid.
"use strict";

let rasters = [],
  ownV = 0;
const scaleOf = (r) => (r.vu ?? (r.unit === "ft" ? 0.3048 : 1)) * FT;
$("tf").addEventListener("change", async (e) => {
  const bad = [],
    take = async (f) => {
      try {
        if (/\.zip$/i.test(f.name)) {
          const o = await unzip(new Uint8Array(await f.arrayBuffer()), (n) =>
            /\.(tiff?|hgt|dt[0-2])$/i.test(n),
          );
          if (!Object.keys(o).length) throw new Error("has no terrain files in it");
          for (const [n, b] of Object.entries(o)) await take(new File([b], n));
          return;
        }
        const r = await (/\.hgt$/i.test(f.name) ? openHGT : /\.dt[0-2]$/i.test(f.name) ? openDTED : openTIFF)(
          f,
        );
        const c = [
            [0, 0],
            [r.w - 1, 0],
            [0, r.h - 1],
            [r.w - 1, r.h - 1],
          ].map((p) => r.toLL(...p)),
          m = [r.w / 2, r.h / 2],
          a = r.toLL(...m),
          b = r.toLL(m[0] + 1, m[1]),
          q = r.toLL(m[0], m[1] + 1),
          ll = (p) => ({ lon: p[0], lat: p[1] });
        r.box = [
          Math.min(...c.map((p) => p[0])),
          Math.min(...c.map((p) => p[1])),
          Math.max(...c.map((p) => p[0])),
          Math.max(...c.map((p) => p[1])),
        ];
        r.res = Math.max(between(ll(a), ll(b)).m, between(ll(a), ll(q)).m);
        r.unit = $("tu").value;
        if (!r.box.every(Number.isFinite) || Math.abs(r.box[1]) > 90 || Math.abs(r.box[3]) > 90)
          throw new Error("has positions that make no sense");
        rasters = rasters.filter((x) => x.name !== r.name);
        rasters.push(r);
      } catch (x) {
        bad.push(`${f.name} ${x.message}`);
      }
    };
  for (const f of [...e.target.files]) await take(f);
  e.target.value = "";
  if (rasters.length) {
    $("tOwn").disabled = false;
    $("tOwn").checked = true;
  }
  ownV++;
  showTerrain(bad);
  stale();
});
$("tDel").onclick = () => {
  rasters = [];
  ownV++;
  $("tOwn").disabled = true;
  document.querySelector("[name=t][value=auto]").checked = true;
  showTerrain([]);
  stale();
};
$("tu").onchange = () => {
  for (const r of rasters) r.unit = $("tu").value;
  ownV++;
  showTerrain([]);
  stale();
};
document.querySelectorAll("[name=t]").forEach((x) => (x.onchange = () => stale()));
const ownMode = () => $("tOwn").checked && rasters.length > 0;
function showTerrain(bad) {
  const D = (v, p, n) => `${Math.abs(v).toFixed(2)}${v < 0 ? n : p}`;
  $("tl").innerHTML =
    rasters
      .map(
        (r) =>
          `<div><b>${esc(r.name)}</b>: ${D(r.box[1], "N", "S")} ${D(r.box[0], "E", "W")} to ${D(r.box[3], "N", "S")} ${D(r.box[2], "E", "W")}, about ${r.res < 10 ? r.res.toFixed(1) : Math.round(r.res)} m, ${r.vu ? (r.vu === 1 ? "metres" : "feet") : `${r.unit === "ft" ? "feet" : "metres"} (assumed)`}</div>`,
      )
      .join("") + bad.map((b) => `<div class="err">${esc(b)}</div>`).join("");
  $("tDel").hidden = !rasters.length;
}
// The highest of the file's points in each grid cell; cells between coarse points are interpolated.
async function ownGrid(g, prog) {
  const E = new Float32Array(g.W * g.H).fill(NaN),
    used = [];
  const L = lonOf(g.ox, g.S),
    Rr = lonOf(g.ox + g.W, g.S),
    Tt = latOf(g.oy, g.S),
    Bb = latOf(g.oy + g.H, g.S);
  const hits = rasters.filter((r) => r.box[0] < Rr && r.box[2] > L && r.box[1] < Tt && r.box[3] > Bb);
  for (const [ri, r] of hits.entries()) {
    const k = scaleOf(r);
    let c0 = 1 / 0,
      c1 = -1 / 0,
      r0 = 1 / 0,
      r1 = -1 / 0;
    for (let i = 0; i <= 8; i++)
      for (const [a, b] of [
        [i / 8, 0],
        [i / 8, 1],
        [0, i / 8],
        [1, i / 8],
      ]) {
        const [c, q] = r.fromLL(L + (Rr - L) * a, Bb + (Tt - Bb) * b);
        c0 = Math.min(c0, c);
        c1 = Math.max(c1, c);
        r0 = Math.min(r0, q);
        r1 = Math.max(r1, q);
      }
    c0 = Math.max(0, Math.floor(c0) - 3);
    r0 = Math.max(0, Math.floor(r0) - 3);
    c1 = Math.min(r.w - 1, Math.ceil(c1) + 3);
    r1 = Math.min(r.h - 1, Math.ceil(r1) + 3);
    if (c1 < c0 || r1 < r0) continue;
    const coarse = r.res > g.cell * 0.6,
      ww = c1 - c0 + 1,
      win = coarse ? new Float32Array(ww * (r1 - r0 + 1)).fill(NaN) : null;
    const bx0 = Math.floor(c0 / r.bw),
      bx1 = Math.floor(c1 / r.bw),
      by0 = Math.floor(r0 / r.bh),
      by1 = Math.floor(r1 / r.bh),
      total = (bx1 - bx0 + 1) * (by1 - by0 + 1);
    let done = 0;
    const G = (c, q) => {
      const [lon, lat] = r.toLL(c, q);
      return [px(lon, g.S) - g.ox, py(lat, g.S) - g.oy];
    };
    for (let by = by0; by <= by1; by++)
      for (let bx = bx0; bx <= bx1; bx++) {
        let D;
        try {
          D = await r.block(bx, by);
        } catch (x) {
          throw new Error(`${r.name} ${x.message}`);
        }
        const X0 = bx * r.bw,
          Y0 = by * r.bh,
          xa = Math.max(X0, c0),
          xb = Math.min(X0 + r.bw - 1, c1),
          ya = Math.max(Y0, r0),
          yb = Math.min(Y0 + r.bh - 1, r1);
        for (let sy = ya; sy <= yb; sy += 32)
          for (let sx = xa; sx <= xb; sx += 32) {
            const [ax, ay] = G(sx, sy),
              [ex, ey] = G(sx + 32, sy),
              [fx, fy] = G(sx, sy + 32),
              [hx, hy] = G(sx + 32, sy + 32);
            for (let y = sy; y <= Math.min(yb, sy + 31); y++) {
              const t = (y - sy) / 32,
                lx = ax + (fx - ax) * t,
                ly = ay + (fy - ay) * t,
                dx = (ex + (hx - ex) * t - lx) / 32,
                dy = (ey + (hy - ey) * t - ly) / 32;
              for (let x = sx; x <= Math.min(xb, sx + 31); x++) {
                const v = D[(y - Y0) * r.bw + x - X0] * k;
                if (!(v > -30000)) continue;
                if (win) win[(y - r0) * ww + x - c0] = v;
                const gx = Math.floor(lx + dx * (x - sx)),
                  gy = Math.floor(ly + dy * (x - sx));
                if (gx < 0 || gy < 0 || gx >= g.W || gy >= g.H) continue;
                const i = gy * g.W + gx;
                if (!(E[i] >= v)) E[i] = v;
              }
            }
          }
        prog((ri + ++done / total) / hits.length, `${r.name}: ${done} of ${total}`);
        if (done % 4 === 0) await frame();
      }
    if (win)
      for (let y = 0; y < g.H; y++)
        for (let x = 0; x < g.W; x++) {
          const i = y * g.W + x;
          if (E[i] > -30000) continue;
          const [c, q] = r.fromLL(lonOf(g.ox + x + 0.5, g.S), latOf(g.oy + y + 0.5, g.S)),
            a = Math.floor(c) - c0,
            b = Math.floor(q) - r0;
          if (a < 0 || b < 0 || a + 1 >= ww || b + 1 > r1 - r0) continue;
          const u = c - c0 - a,
            v = q - r0 - b,
            o = b * ww + a;
          E[i] =
            (win[o] * (1 - u) + win[o + 1] * u) * (1 - v) + (win[o + ww] * (1 - u) + win[o + ww + 1] * u) * v;
        }
    used.push(r.name);
  }
  // Close one-cell seams between files that do not overlap.
  const fill = [];
  for (let y = 1; y < g.H - 1; y++)
    for (let x = 1; x < g.W - 1; x++) {
      const i = y * g.W + x;
      if (E[i] > -30000) continue;
      let n = 0,
        m = -1 / 0;
      for (const o of [-g.W - 1, -g.W, -g.W + 1, -1, 1, g.W - 1, g.W, g.W + 1])
        if (E[i + o] > -30000) {
          n++;
          m = Math.max(m, E[i + o]);
        }
      if (n >= 5) fill.push([i, m]);
    }
  for (const [i, m] of fill) E[i] = m;
  return { E, used };
}
