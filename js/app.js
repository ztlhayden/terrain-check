// The page: the airport form, Check all, the downloads and the summary.
"use strict";

function settings() {
  const c = { afe: num($("afe").value), rr: num($("rr").value), ar: num($("ar").value) };
  if (!(c.afe > 0 && c.rr > 0 && c.ar > 0)) throw new Error("Height and radii must be positive numbers");
  return c;
}
let cards = [],
  stopped = false,
  running = false;

function stale() {
  for (const c of cards) c.reset();
}
function summary() {
  $("bulk").hidden = !cards.length;
  $("csvAll").disabled = !cards.some((c) => c.info);
  $("chkAll").disabled = running || !cards.some((c) => c.ok && !c.info && !c.busy);
  $("sum").innerHTML =
    cards.length < 2
      ? ""
      : `<div class="scroll" style="margin-top:12px"><table><thead><tr><th>Airport</th><th>Name</th><th>Runway ends</th><th>Airport circle</th></tr></thead><tbody>${cards
          .map((c) => {
            const R = c.info && c.rules(),
              s = (v) =>
                R
                  ? `<span class="v ${v}">${WORD[v]}</span>`
                  : `<span class="mute">${c.busy ? "checking…" : c.ok ? "not checked" : "no elevation"}</span>`;
            return `<tr><td><a href="#ap-${esc(c.ap.code)}"><b>${esc(c.ap.code)}</b></a></td><td>${esc(c.ap.name)}</td><td>${s(R?.[0])}</td><td>${s(R?.[1])}</td></tr>`;
          })
          .join("")}</tbody></table></div>`;
}
$("f").addEventListener("submit", (e) => {
  e.preventDefault();
  stopped = true;
  $("out").innerHTML = "";
  cards = [];
  const errs = [];
  const codes = [
    ...new Set(
      $("icao")
        .value.toUpperCase()
        .match(/[A-Z0-9]{3,}/g) || [],
    ),
  ];
  try {
    const cfg = settings();
    if (!codes.length) errs.push("Enter an airport");
    for (const c of codes)
      try {
        const n = faa && Object.hasOwn(faa.by, c) ? faa.by[c] : null,
          h = own && Object.hasOwn(own.by, c) ? own.by[c] : null;
        if (h && !(n && n.country === "US"))
          card(build(c, h, true), cfg); // the FAA wins for US airports only
        else if (n) card(build(c, n, false), cfg);
        else
          errs.push(
            `${c}: not in ${[faa && "the FAA file", own && "your file"].filter(Boolean).join(" or ") || "any loaded file"}`,
          );
      } catch (x) {
        errs.push(x.message);
      }
  } catch (x) {
    errs.push(x.message);
  }
  summary();
  status(errs.join(" · "), errs.length);
});
$("icao").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("f").requestSubmit();
  }
});
for (const i of ["afe", "rr", "ar"])
  $(i).addEventListener("change", () => {
    if (cards.length) $("f").requestSubmit();
  });
$("chkAll").onclick = async () => {
  if (running) return;
  const todo = cards.filter((c) => c.ok && !c.info && !c.busy),
    bar = $("allP").firstElementChild,
    txt = $("allP").lastElementChild;
  running = true;
  stopped = false;
  $("allP").hidden = $("stop").hidden = false;
  summary();
  let n = 0,
    failed = 0;
  for (const c of todo) {
    if (stopped) break;
    const show = (f) => {
      bar.value = ((n + f) / todo.length) * 100;
      txt.textContent = `${Math.round(bar.value)}% ${c.ap.code}, ${n + 1} of ${todo.length}`;
    };
    show(0);
    c.onprog = show;
    await c.check();
    c.onprog = null;
    n++;
    if (!c.info) failed++;
  }
  running = false;
  $("allP").hidden = $("stop").hidden = true;
  if (cards.includes(todo[0]))
    status(
      stopped
        ? `Stopped after ${n} of ${todo.length}.`
        : `Checked ${n - failed} of ${todo.length}.${failed ? " Some failed: use Check all to retry." : ""}`,
      failed,
    );
  summary();
};
$("stop").onclick = () => {
  stopped = true;
  $("stop").hidden = true;
  status("Stopping after this airport…");
};
$("kmlAll").onclick = async () => {
  const l = cards.filter((c) => c.ok);
  if (l.length)
    save(
      `terrain_floors_${new Date().toISOString().slice(0, 10)}.zip`,
      await zip(Object.fromEntries(l.map((c) => [kmlName(c), kml(c)]))),
    );
};
$("csvAll").onclick = () => {
  const q = (v) =>
      `"${String(v ?? "")
        .replace(/"/g, '""')
        .replace(/^([=+@])/, "'$1")}"`,
    rows = [
      [
        "Airport",
        "Name",
        "Circle",
        "Radius NM",
        "Latitude",
        "Longitude",
        "Position source",
        "Field elevation ft",
        "Floor ft MSL",
        "Highest ft MSL",
        "Distance NM",
        "Bearing true",
        "Result",
        "Why",
        "Airport data",
        "Terrain",
        "Notes",
      ],
    ];
  for (const c of cards)
    if (c.info)
      for (const p of c.ap.pts) {
        const r = p.res,
          h = r.elev !== undefined;
        rows.push([
          c.ap.code,
          c.ap.name,
          p.label,
          p.r,
          p.lat.toFixed(7),
          p.lon.toFixed(7),
          p.src,
          c.ap.elev,
          +c.limit.toFixed(1),
          h ? Math.round(r.elev) : "",
          h ? r.dist.toFixed(2) : "",
          h ? Math.round(r.brg) : "",
          WORD[p.v],
          p.why.join(" "),
          c.ap.source,
          c.info.text,
          [...c.ap.checks, ...c.info.notes].join(" "),
        ]);
      }
  save(
    `terrain_results_${new Date().toISOString().slice(0, 10)}.csv`,
    new Blob(["﻿" + rows.map((r) => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }),
  );
};
showSources();
Promise.all([store("faa"), store("own")]).then(([a, b]) => {
  if (a && !faa) faa = a;
  if (b && !own) own = b;
  showSources();
  autoFAA();
});

for (const [b, d] of [
  ["hA", "dA"],
  ["hT", "dT"],
])
  $(b).onclick = () => $(d).showModal();
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
