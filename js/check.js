// Scanning a circle for its highest terrain, and deciding the result and the reason for it.
"use strict";

// The highest point of grid g inside circle c (elev, and where it is), the highest including one extra
// pixel round the edge (edge), and how many of the circle's pixels have no elevation.
function scan(g, c) {
  const R = c.r * NM,
    [ax, ay, bx, by] = box(c, R + 100, g.S);
  let best = -1 / 0,
    edge = -1 / 0,
    bi = 0,
    bj = 0,
    missing = 0,
    total = 0;
  for (let y = ay; y <= by; y++) {
    const lat = latOf(y + 0.5, g.S),
      my = (lat - c.lat) * mPerDeg((lat + c.lat) / 2).lat,
      mx = (mPerDeg((lat + c.lat) / 2).lon * 360) / g.S;
    for (let x = ax; x <= bx; x++) {
      const dx = ((lonOf(x + 0.5, g.S) - c.lon) / 360) * g.S * mx;
      const q = dx * dx + my * my;
      if (q > (R + mx) ** 2) continue; // the extra pixel round the edge can make “Verify”, never YES
      const e = g.E[(y - g.oy) * g.W + x - g.ox];
      total++;
      if (!(e > -30000)) missing++;
      else {
        if (e > edge) edge = e;
        if (q <= R * R && e > best) {
          best = e;
          bi = x;
          bj = y;
        }
      }
    }
  }
  if (best === -1 / 0) return { missing, total };
  const at = { lat: latOf(bj + 0.5, g.S), lon: lonOf(bi + 0.5, g.S) },
    d = between(c, at);
  return { missing, total, edge, elev: best, ...at, dist: d.m / NM, brg: d.brg };
}
const elevAt = (g, q) => {
  const x = Math.floor(px(q.lon, g.S)) - g.ox,
    y = Math.floor(py(q.lat, g.S)) - g.oy;
  return x < 0 || y < 0 || x >= g.W || y >= g.H ? NaN : g.E[y * g.W + x];
};

// r is a scan, limit is the floor in ft MSL, t is the terrain it was scanned against (see loadTerrain).
function verdict(r, limit, t) {
  const why = [],
    g = t.grid,
    diff = (v) =>
      v > limit
        ? `${fmt(Math.max(1, v - limit))} ft above the floor`
        : `${fmt(limit - v)} ft below the floor`,
    near = limit - MARGIN;
  const main = r.main ?? r.elev; // what the named source itself shows, without anything filled in from the second source
  if (main > limit)
    return {
      v: "YES",
      why: [`${t.name} shows ${fmt(main)} ft, ${diff(main)}${main === r.elev ? `, at ${where(r)}` : ""}.`],
    };
  if (r.missing || r.elev === undefined)
    return {
      v: "INCOMPLETE",
      why: [
        `${t.name}: no elevation data for ${r.elev === undefined ? "any" : Math.min(99, Math.max(1, Math.round((r.missing / r.total) * 100))) + "%"} of the circle.${r.cross?.elev > near ? ` ${t.secondName} (the second source) shows ${fmt(r.cross.elev)} ft, ${diff(r.cross.elev)}.` : ""}`,
      ],
    };
  if (main > near)
    why.push(
      `The highest terrain in the circle is ${fmt(main)} ft at ${where(r)}: ${diff(main)}, inside the ${MARGIN} ft margin.`,
    );
  else if (r.elev > near)
    why.push(
      `${t.name} has no data for part of the circle. ${t.secondName} fills it in with ${fmt(r.elev)} ft at ${where(r)}, ${diff(r.elev)}.`,
    );
  if (r.edge > near && r.edge > r.elev)
    why.push(
      `Right at the circle's edge, within one data pixel (about ${fmt(g.cell * FT)} ft) outside it, terrain is ${fmt(r.edge)} ft: ${diff(r.edge)}.`,
    );
  const c = r.cross;
  if (c?.elev > near) {
    const h = elevAt(g, c);
    why.push(
      `${t.secondName} (the second source) shows ${fmt(c.elev)} ft, ${diff(c.elev)}, at ${c.lat.toFixed(5)}, ${c.lon.toFixed(5)} (${where(c)}). ${t.name} shows ${h > -30000 ? fmt(h) + " ft" : "nothing"} there. Look at that point in Google Earth.`,
    );
  } else if (c?.edge > near)
    why.push(
      `${t.secondName} (the second source) shows ${fmt(c.edge)} ft right at the circle's edge, ${diff(c.edge)}.`,
    );
  if (why.length) return { v: "CLOSE", why };
  return { v: "NO", why: [`The highest terrain is ${fmt(r.elev)} ft at ${where(r)}, ${diff(r.elev)}.`] };
}
const WORD = { YES: "YES", CLOSE: "Verify", NO: "No", INCOMPLETE: "Incomplete", EXCLUDED: "Excluded" };
const worst = (l) => ["YES", "INCOMPLETE", "CLOSE", "NO"].find((v) => l.includes(v)) || "INCOMPLETE";

// The answers to the two rules, from the circles that are not excluded.
function rulesFor(ap) {
  const of = (kind) =>
    usedPts(ap)
      .filter((p) => p.kind === kind)
      .map((p) => p.v);
  const ends = [...of("rwy"), ...usedMissing(ap).map(() => "INCOMPLETE")];
  if (ap.noRunways) ends.push("INCOMPLETE");
  return { runways: ends.length ? worst(ends) : "EXCLUDED", airport: worst(of("apt")) };
}
