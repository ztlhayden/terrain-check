// The page: the airport form, the overview, Check all and the downloads.
"use strict";

let cards = [];
let running = false; // Check all is working
let stopped = false; // and has been asked to stop

function settings() {
  const c = { afe: num($("afe").value), rr: num($("rr").value), ar: num($("ar").value) };
  if (!(c.afe > 0 && c.rr > 0 && c.ar > 0)) throw new Error("Height and radii must be positive numbers");
  return c;
}
const today = () => new Date().toISOString().slice(0, 10);

// The terrain source changed, so results on show are out of date.
function stale() {
  for (const c of cards) c.reset();
}

/* ---------- overview ---------- */

function summary() {
  $("bulk").hidden = !cards.length;
  $("csvAll").disabled = !cards.some((c) => c.info);
  $("chkAll").disabled = running || !cards.some((c) => c.ok && !c.info && !c.busy);
  if (cards.length < 2) {
    $("sum").innerHTML = "";
    return;
  }
  const row = (c) => {
    const r = c.info && rulesFor(c.ap),
      out = excludedLabels(c.ap).length,
      waiting = c.busy ? "checking…" : c.ok ? "not checked" : "no elevation",
      cell = (v) => (r ? `<span class="v ${v}">${WORD[v]}</span>` : `<span class="mute">${waiting}</span>`);
    return `<tr>
      <td><a href="#ap-${esc(c.ap.code)}"><b>${esc(c.ap.code)}</b></a></td>
      <td>${esc(c.ap.name)}</td>
      <td>${cell(r?.runways)}${out && r?.runways !== "EXCLUDED" ? ` <span class="mute">${out} excluded</span>` : ""}</td>
      <td>${cell(r?.airport)}</td>
    </tr>`;
  };
  $("sum").innerHTML = `<div class="scroll above"><table>
    <thead><tr><th>Airport</th><th>Name</th><th>Runway ends</th><th>Airport circle</th></tr></thead>
    <tbody>${cards.map(row).join("")}</tbody>
  </table></div>`;
}

/* ---------- airport form ---------- */

function showAirport(code, cfg) {
  const fromFaa = faa && Object.hasOwn(faa.by, code) ? faa.by[code] : null,
    fromOwn = own && Object.hasOwn(own.by, code) ? own.by[code] : null;
  // The FAA wins for US airports only.
  if (fromOwn && fromFaa?.country !== "US") return card(build(code, fromOwn, true), cfg);
  if (fromFaa) return card(build(code, fromFaa, false), cfg);
  const files = [faa && "the FAA file", own && "your file"].filter(Boolean).join(" or ") || "any loaded file";
  throw new Error(`${code}: not in ${files}`);
}

$("f").addEventListener("submit", (e) => {
  e.preventDefault();
  stopped = true;
  $("out").innerHTML = "";
  cards = [];
  const errors = [],
    attempt = (fn) => {
      try {
        fn();
      } catch (x) {
        errors.push(x.message);
      }
    };
  const codes = new Set(
    $("icao")
      .value.toUpperCase()
      .match(/[A-Z0-9]{3,}/g) || [],
  );
  attempt(() => {
    const cfg = settings();
    if (!codes.size) throw new Error("Enter an airport");
    for (const code of codes) attempt(() => showAirport(code, cfg));
  });
  summary();
  status(errors.join(" · "), errors.length);
});
$("icao").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("f").requestSubmit();
  }
});
for (const id of ["afe", "rr", "ar"])
  $(id).addEventListener("change", () => {
    if (cards.length) $("f").requestSubmit();
  });

/* ---------- check all ---------- */

$("chkAll").onclick = async () => {
  if (running) return;
  const todo = cards.filter((c) => c.ok && !c.info && !c.busy),
    bar = $("allP").querySelector("progress"),
    label = $("allP").querySelector("span");
  running = true;
  stopped = false;
  $("allP").hidden = $("stop").hidden = false;
  summary();
  let done = 0,
    failed = 0;
  for (const c of todo) {
    if (stopped) break;
    c.onprog = (f) => {
      bar.value = ((done + f) / todo.length) * 100;
      label.textContent = `${Math.round(bar.value)}% ${c.ap.code}, ${done + 1} of ${todo.length}`;
    };
    c.onprog(0);
    await c.check();
    c.onprog = null;
    done++;
    if (!c.info) failed++;
  }
  running = false;
  $("allP").hidden = $("stop").hidden = true;
  if (cards.includes(todo[0])) {
    const retry = failed ? " Some failed: use Check all to retry." : "";
    status(
      stopped
        ? `Stopped after ${done} of ${todo.length}.`
        : `Checked ${done - failed} of ${todo.length}.${retry}`,
      failed,
    );
  }
  summary();
};
$("stop").onclick = () => {
  stopped = true;
  $("stop").hidden = true;
  status("Stopping after this airport…");
};

/* ---------- downloads ---------- */

$("kmlAll").onclick = async () => {
  const ready = cards.filter((c) => c.ok);
  if (ready.length)
    save(
      `terrain_floors_${today()}.zip`,
      await zip(Object.fromEntries(ready.map((c) => [kmlName(c), kml(c)]))),
    );
};

// One row for each circle that was checked and is not excluded.
function resultRows() {
  const rows = [];
  for (const c of cards.filter((c) => c.info)) {
    const { ap, info, limit } = c,
      out = excludedLabels(ap);
    const notes = [
      ...(out.length ? [`Excluded by the user: ${out.join(", ")}.`] : []),
      ...usedChecks(ap),
      ...info.notes,
    ];
    for (const p of usedPts(ap)) {
      const r = p.res,
        has = r.elev !== undefined;
      rows.push({
        Airport: ap.code,
        Name: ap.name,
        Circle: p.label,
        "Radius NM": p.r,
        Latitude: p.lat.toFixed(7),
        Longitude: p.lon.toFixed(7),
        "Position source": p.src,
        "Field elevation ft": ap.elev,
        "Floor ft MSL": +limit.toFixed(1),
        "Highest ft MSL": has ? Math.round(r.elev) : "",
        "Distance NM": has ? r.dist.toFixed(2) : "",
        "Bearing true": has ? Math.round(r.brg) : "",
        Result: WORD[p.v],
        Why: p.why.join(" "),
        "Airport data": ap.source,
        Terrain: info.text,
        Notes: notes.join(" "),
      });
    }
  }
  return rows;
}
$("csvAll").onclick = () => {
  const rows = resultRows();
  if (!rows.length) return;
  // A leading = + or @ would be run as a formula by a spreadsheet.
  const quote = (v) => {
    const s = String(v ?? "").replace(/"/g, '""');
    return `"${/^[=+@]/.test(s) ? "'" : ""}${s}"`;
  };
  const lines = [Object.keys(rows[0]), ...rows.map(Object.values)].map((r) => r.map(quote).join(","));
  const byteOrderMark = String.fromCharCode(0xfeff); // tells Excel the file is UTF-8
  save(
    `terrain_results_${today()}.csv`,
    new Blob([byteOrderMark + lines.join("\r\n")], { type: "text/csv" }),
  );
};

/* ---------- pop-ups and start ---------- */

$("hA").onclick = () => $("dA").showModal();
$("hT").onclick = () => $("dT").showModal();
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

showSources();
Promise.all([store("faa"), store("own")]).then(([savedFaa, savedOwn]) => {
  if (savedFaa && !faa) faa = savedFaa;
  if (savedOwn && !own) own = savedOwn;
  showSources();
  autoFAA();
});
