// The Google Earth file.
"use strict";

const kmlName = (m) =>
  `${m.ap.code}_floor_${m.ap.mine ? "own" : "NASR_" + faa.cycle}.kml`.replace(/[^\w.-]+/g, "_");
// Each disk is built from small cells, so it follows the Earth's curve. One flat 5 NM polygon can sag about 22 ft in the middle.
function kml({ ap, limit, cfg, info }) {
  const alt = (limit / FT).toFixed(2);
  const pt = (c, m, deg) => {
    const q = move(c, m, deg);
    return `${q.lon.toFixed(7)},${q.lat.toFixed(7)},${alt}`;
  };
  const disk = (p) => {
    const R = p.r * NM,
      n = Math.max(1, Math.ceil(p.r)),
      st = 5;
    let g = "";
    for (let k = 0; k < n; k++)
      for (let a = 0; a < 360; a += st) {
        const r0 = (R * k) / n,
          r1 = (R * (k + 1)) / n,
          o = pt(p, r1, a),
          q = pt(p, r1, a + st),
          i = pt(p, r0, a),
          j = pt(p, r0, a + st);
        g += `<Polygon><altitudeMode>absolute</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${(k ? [i, j, q, o, i] : [i, q, o, i]).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
      }
    const ring = [];
    for (let a = 0; a <= 360; a += 2) ring.push(pt(p, R, a % 360));
    return `<MultiGeometry>${g}<LineString><altitudeMode>absolute</altitudeMode><coordinates>${ring.join(" ")}</coordinates></LineString></MultiGeometry>`;
  };
  const folder = (
    p,
  ) => `<Folder><name>${esc(p.label)}: ${p.r} NM</name><Placemark><name>${esc(p.label)} floor, ${+limit.toFixed(1)} ft MSL</name><styleUrl>#${p.kind}</styleUrl>${disk(p)}</Placemark>
<Placemark><name>${esc(ap.code)} ${esc(p.label)}</name><description>${esc(`${p.lat.toFixed(7)}, ${p.lon.toFixed(7)}. Position source: ${p.src || "not given"}`)}</description><styleUrl>#pin</styleUrl><Point><coordinates>${p.lon.toFixed(8)},${p.lat.toFixed(8)},0</coordinates></Point></Placemark></Folder>`;
  const style = (id, fill, line) =>
    `<Style id="${id}"><LineStyle><color>${line}</color><width>3</width></LineStyle><PolyStyle><color>${fill}</color><outline>0</outline></PolyStyle></Style>`;
  const c = ap.pts[0],
    lines = usedLines(ap),
    out = excludedLabels(ap),
    about = [
      `Airport data: ${ap.source}`,
      `Field elevation: ${+ap.elev.toFixed(1)} ft (${ap.elevSrc || "source not given"})`,
      `Floor: ${cfg.afe} ft AFE = ${+limit.toFixed(1)} ft MSL`,
      `Circles: ${cfg.rr} NM from each runway end, ${cfg.ar} NM from the airport reference point`,
      `Built: ${new Date().toISOString().slice(0, 16)}Z`,
      ...(out.length ? [`EXCLUDED BY THE USER: ${out.join(", ")}`] : []),
      ...usedChecks(ap).map((x) => "CHECK: " + x),
      ...(info
        ? [
            `Terrain check: ${info.text}`,
            ...usedPts(ap).map((p) => `${p.label}: ${WORD[p.v]}. ${p.why.join(" ")}`),
            ...info.notes,
          ]
        : ["Terrain check: not run"]),
    ].join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(ap.code)} floor, ${fmt(cfg.afe)} ft AFE</name><description>${esc(about)}</description>
<LookAt><longitude>${c.lon}</longitude><latitude>${c.lat}</latitude><altitude>${alt}</altitude><heading>0</heading><tilt>55</tilt><range>30000</range><altitudeMode>absolute</altitudeMode></LookAt>
${style("apt", "66ffaa33", "ffffaa33")}${style("rwy", "6600c8ff", "ff00c8ff")}<Style id="pin"><IconStyle><scale>0.8</scale></IconStyle></Style><Style id="line"><LineStyle><color>ffffffff</color><width>5</width></LineStyle></Style>
${lines.length ? `<Folder><name>Runways</name>${lines.map((l) => `<Placemark><name>RWY ${esc(l.id)}</name><styleUrl>#line</styleUrl><LineString><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><coordinates>${[l.a, l.b].map((p) => `${p.lon.toFixed(8)},${p.lat.toFixed(8)},0`).join(" ")}</coordinates></LineString></Placemark>`).join("")}</Folder>` : ""}
${usedPts(ap).map(folder).join("\n")}
</Document></kml>`;
}
