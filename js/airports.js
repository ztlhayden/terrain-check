// Airport data: reads files in the FAA NASR column layout and turns a record into circles, runway lines and data checks.
"use strict";

function decode(b) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}
function csv(bytes, each) {
  const t = decode(bytes),
    n = t.length;
  let i = t.charCodeAt(0) === 0xfeff ? 1 : 0,
    h = null,
    row = [];
  while (i < n) {
    let c = "";
    if (t[i] === '"') {
      for (i++; ;) {
        const j = t.indexOf('"', i);
        if (j < 0) throw new Error("damaged CSV");
        c += t.slice(i, j);
        i = j + 1;
        if (t[i] === '"') {
          c += '"';
          i++;
        } else break;
      }
    }
    while (i < n && t[i] !== "," && t[i] !== "\n") {
      const ch = t[i++];
      if (ch !== "\r") c += ch;
    }
    row.push(c.trim());
    if (i >= n || t[i] === "\n") {
      if (!h) h = row;
      else if (row.some((x) => x)) each(Object.fromEntries(h.map((k, j) => [k, row[j] ?? ""])));
      row = [];
    }
    i++;
  }
  return h || [];
}
// Decimal degrees, or degrees, minutes, seconds and hemisphere. res is the size of the last digit, in degrees.
function coord(r, dec, pre, pos, neg, max) {
  if (r[dec]) {
    const v = num(r[dec]);
    return Math.abs(v) <= max ? { v, res: 10 ** -(r[dec].split(".")[1] || "").length } : null;
  }
  const D = r[pre + "_DEG"],
    M = r[pre + "_MIN"] || "0",
    S = r[pre + "_SEC"] || "",
    H = (r[pre + "_HEMIS"] || "").toUpperCase();
  if (!D || (H !== pos && H !== neg)) return null;
  const d = num(D),
    m = num(M),
    s = num(S || "0"),
    v = d + m / 60 + s / 3600;
  if (!(d >= 0 && m >= 0 && m < 60 && s >= 0 && s < 60 && v <= max)) return null;
  const dp = (x) => (x.split(".")[1] || "").length,
    res = S ? 10 ** -dp(S) / 3600 : r[pre + "_MIN"] ? 10 ** -dp(M) / 60 : 10 ** -dp(D);
  return { v: H === neg ? -v : v, res };
}
function place(r, latDec, latPre, lonDec, lonPre) {
  const a = coord(r, latDec, latPre, "N", "S", 85),
    b = coord(r, lonDec, lonPre, "E", "W", 180);
  return a && b ? { lat: a.v, lon: b.v, res: Math.max(a.res, b.res) } : null;
}
const FILES = ["APT_BASE.csv", "APT_RWY.csv", "APT_RWY_END.csv"];
// H entries are helipads, and zero-length entries ending in X (such as 00X) are not runways.
const isRunway = (id, len) => !/^H/.test(id) && !(len === 0 && /X$/.test(id));
async function readAirports(files) {
  const z = {},
    want = (n) => FILES.some((f) => f.toLowerCase() === n.toLowerCase());
  const add = (o) => {
    for (const [n, b] of Object.entries(o)) {
      const f = FILES.find((x) => x.toLowerCase() === n.toLowerCase());
      if (f) z[f] = b;
    }
  };
  for (const file of files) {
    const u = new Uint8Array(await file.arrayBuffer());
    if (/\.zip$/i.test(file.name)) {
      const o = await unzip(u, (n) => want(n) || /APT_CSV\.zip$/i.test(n)),
        inner = Object.keys(o).find((n) => /\.zip$/i.test(n));
      add(inner ? await unzip(o[inner], want) : o);
    } else add({ [file.name]: u });
  }
  for (const f of FILES)
    if (!z[f]) throw new Error(`${f} is missing. Load all three files together, or a zip of them`);
  const need = (h, cols, f) => {
    for (const c of cols) if (!h.includes(c)) throw new Error(`${f} has no ${c} column`);
  };
  const site = {},
    src = (a, b) => [a, b].filter(Boolean).join(" "),
    key = (r) => r.SITE_NO || r.ARPT_ID;
  let cycle = "";
  need(
    csv(z[FILES[0]], (r) => {
      if ((r.SITE_TYPE_CODE || "A") !== "A" || !key(r)) return;
      cycle = r.EFF_DATE || cycle;
      site[key(r)] = {
        icao: (r.ICAO_ID || "").toUpperCase(),
        id: (r.ARPT_ID || "").toUpperCase(),
        name: r.ARPT_NAME || "",
        country: r.COUNTRY_CODE || "",
        status: r.ARPT_STATUS || "O",
        rev: r.EFF_DATE || "",
        pos: place(r, "LAT_DECIMAL", "LAT", "LONG_DECIMAL", "LONG"),
        elev: num(r.ELEV),
        psrc: src(r.ARPT_PSN_SOURCE, r.POSITION_SRC_DATE),
        esrc: src(r.ARPT_ELEV_SOURCE, r.ELEVATION_SRC_DATE),
        rwy: {},
      };
    }),
    ["ARPT_ID", "ELEV"],
    FILES[0],
  );
  need(
    csv(z[FILES[1]], (r) => {
      const s = site[key(r)];
      if (s && isRunway(r.RWY_ID, num(r.RWY_LEN))) s.rwy[r.RWY_ID] = { len: num(r.RWY_LEN), ends: [] };
    }),
    ["ARPT_ID", "RWY_ID", "RWY_LEN"],
    FILES[1],
  );
  const orphans = new Set();
  need(
    csv(z[FILES[2]], (r) => {
      const s = site[key(r)];
      if (!s) {
        if (orphans.size < 20) orphans.add(r.ARPT_ID);
        return;
      }
      if (!isRunway(r.RWY_ID, 0)) return;
      // An end whose runway is not in the runway file still counts, with no length to check it against.
      const w = (s.rwy[r.RWY_ID] ??= { len: NaN, ends: [] });
      // Excel drops the leading zero of 08.
      const id = /^\d$/.test(r.RWY_END_ID) ? "0" + r.RWY_END_ID : r.RWY_END_ID;
      const e = {
        id,
        src: src(r.RWY_END_PSN_SOURCE, r.RWY_END_PSN_DATE),
        pos: place(r, "LAT_DECIMAL", "RWY_END_LAT", "LONG_DECIMAL", "RWY_END_LONG"),
      };
      if (!e.pos) {
        const t = place(
            r,
            "LAT_DISPLACED_THR_DECIMAL",
            "DISPLACED_THR_LAT",
            "LONG_DISPLACED_THR_DECIMAL",
            "DISPLACED_THR_LONG",
          ),
          l = num(r.DISPLACED_THR_LEN);
        if (t && l >= 0) e.thr = { ...t, len: l };
      }
      w.ends.push(e);
    }),
    ["ARPT_ID", "RWY_ID", "RWY_END_ID"],
    FILES[2],
  );
  const by = {},
    all = Object.values(site);
  for (const s of all) if (s.id) by[s.id] = by[s.id] || s;
  for (const s of all) if (s.icao) by[s.icao] = s;
  if (!all.length) throw new Error("no airports found");
  return { cycle, file: files.map((f) => f.name).join(", "), by, count: all.length, orphans: [...orphans] };
}

function runwayChecks(id, a, b, lenFt, slackFt) {
  const r = [],
    g = between(a, b),
    L = g.m * FT;
  if (!(lenFt > 0)) r.push(`Runway ${id}: no published length, so the positions could not be checked.`);
  else if (Math.abs(L - lenFt) > Math.max(50, lenFt * 0.01) + slackFt)
    r.push(`Runway ${id}: the ends are ${fmt(L)} ft apart but the published length is ${fmt(lenFt)} ft.`);
  const m = /^(\d{1,2})(?!\d)/.exec(a.id || "");
  if (m && +m[1] >= 1 && +m[1] <= 36) {
    const diff = Math.abs(((g.brg - m[1] * 10 + 540) % 360) - 180);
    if (diff > 35)
      r.push(
        `Runway ${id}: the true bearing from ${a.id} is ${Math.round(g.brg)}°. Check the ends are not swapped.`,
      );
  }
  return r;
}
// A runway end is excluded by its key. Kept while the page is open, so changing a radius does not lose it,
// but not between visits, so an old exclusion never applies unseen.
const exclusions = new Map();

// What is left once the excluded runway ends are taken out.
const isOut = (ap, p) => ap.excluded.has(p.key);
const usedPts = (ap) => ap.pts.filter((p) => !isOut(ap, p));
const usedMissing = (ap) => ap.missing.filter((p) => !isOut(ap, p));
// A runway line, or a check on a runway, goes only when every end it belongs to is excluded.
const inUse = (ap, keys) => !keys || keys.some((k) => !ap.excluded.has(k));
const usedLines = (ap) => ap.lines.filter((l) => inUse(ap, l.keys));
const usedChecks = (ap) => ap.checks.filter((c) => inUse(ap, c.keys)).map((c) => c.text);
const excludedLabels = (ap) => [...ap.pts, ...ap.missing].filter((p) => isOut(ap, p)).map((p) => p.label);

// The circles, runway lines and data checks for one airport.
//   pts      the airport and each runway end that has a position
//   missing  runway ends without one
//   lines    runways with both positions
//   checks   {text, keys}: keys are the runway ends a check is about, if any
function build(code, s, mine) {
  const ap = {
    code,
    name: s.name,
    us: s.country === "US",
    mine,
    elev: s.elev,
    elevSrc: s.esrc,
    pts: [],
    missing: [],
    lines: [],
    checks: [],
  };
  const check = (text, keys) => ap.checks.push({ text, keys });
  ap.source = mine
    ? `Your airport file ${own.file}${s.rev ? `, revision ${s.rev}` : ""}`
    : `FAA NASR, cycle ${faa.cycle}`;
  if (!s.pos) throw new Error(`${code}: the airport reference point is missing or not valid`);
  ap.pts.push({ label: "Airport", kind: "apt", lat: s.pos.lat, lon: s.pos.lon, src: s.psrc });
  if (!mine) {
    const st = faaState();
    if (st.cls) check(st.t);
  }
  if (s.status !== "O") check("The file lists this airport as closed.");
  if (!mine && !ap.us)
    check(
      `This airport is in country ${s.country}. The FAA is not its data authority: consider loading it in your own airport file.`,
    );
  const exKey = `${code}|${mine ? "own" : "faa"}`;
  if (!exclusions.has(exKey)) exclusions.set(exKey, new Set());
  ap.excluded = exclusions.get(exKey);

  const coarse = (label, res, keys) => {
    const off = (res / 2) * 111320 * FT;
    if (mine && off > 100)
      check(
        `${label}: the position is only given to about ±${fmt(off)} ft (${(off / 6076.1).toFixed(2)} NM). Treat terrain near the circle's edge as inside it.`,
        keys,
      );
  };
  coarse("Airport", s.pos.res);
  for (const [rid, w] of Object.entries(s.rwy)) {
    // A runway with no rows in the runway end file still has its two ends, named in its own id.
    const ends = [...w.ends];
    for (const id of rid.split("/"))
      if (ends.length < 2 && !ends.some((e) => e.id === id)) ends.push({ id, src: "" });
    const ids = ends.map((e) => e.id).join("/"),
      at = (e) => e.pos || e.thr,
      key = (e) => `${rid}|${e.id}`;
    const done = ends.map((e, i) => {
      if (e.pos) return { ...e.pos, id: e.id, src: e.src };
      const o = ends.length === 2 && at(ends[1 - i]);
      return e.thr && o
        ? {
            ...move(e.thr, e.thr.len / FT, between(o, e.thr).brg),
            res: e.thr.res,
            id: e.id,
            src: `${e.src}, moved back ${fmt(e.thr.len)} ft from the displaced threshold`,
          }
        : null;
    });
    done.forEach((e, i) => {
      const label = "RWY " + ends[i].id,
        k = key(ends[i]);
      if (e) {
        ap.pts.push({ label, key: k, kind: "rwy", lat: e.lat, lon: e.lon, src: e.src });
        coarse(label, e.res, [k]);
      } else {
        ap.missing.push({ label, key: k });
        check(`${label}: the position is missing, so its circle is not drawn.`, [k]);
      }
    });
    const [a, b] = done;
    if (a && b) {
      const keys = ends.map(key);
      ap.lines.push({ id: ids, a, b, keys });
      for (const t of runwayChecks(ids, a, b, w.len, ((a.res + b.res) / 2) * 111320 * FT)) check(t, keys);
    }
  }
  if (mine && (!s.psrc || !s.esrc))
    check("Your file does not give a source for the airport position or the field elevation.");
  if (!Number.isFinite(ap.elev)) check("The field elevation is missing.");
  else if (ap.elev < -1500 || ap.elev > 16000) check(`Field elevation ${fmt(ap.elev)} ft is out of range.`);
  for (const p of ap.pts) {
    const d = between(ap.pts[0], p).m / NM;
    if (d > 3) check(`${p.label} is ${d.toFixed(1)} NM from the airport reference point.`, [p.key]);
  }
  ap.noRunways = ap.pts.length < 2 && !ap.missing.length;
  if (ap.noRunways) check("No runway ends.");
  return ap;
}
