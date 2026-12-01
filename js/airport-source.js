// The Airport source panel: the automatic FAA file, the user's own airport files, and the template.
"use strict";

// Kept between visits. If the browser refuses, files are just loaded again next time.
function store(key, val) {
  return new Promise((res) => {
    try {
      const q = indexedDB.open("terrain-floor-2", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("k");
      q.onerror = () => res(null);
      q.onsuccess = () => {
        const t = q.result.transaction("k", val === undefined ? "readonly" : "readwrite").objectStore("k"),
          r = val === undefined ? t.get(key) : val ? t.put(val, key) : t.delete(key);
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
      };
    } catch {
      res(null);
    }
  });
}
let faa = null,
  own = null,
  faaNote = "";
const DAY = 864e5,
  eff = (c) => Date.parse(c.replace(/\//g, "-") + "T09:01:00Z");
function faaState() {
  if (!faa) return { cls: "warn", t: "FAA NASR: not loaded." };
  const s = eff(faa.cycle),
    e = s + 28 * DAY,
    end = new Date(e).toISOString().slice(0, 10);
  if (Date.now() < s) return { cls: "warn", t: `FAA NASR cycle ${faa.cycle} is not effective yet.` };
  if (Date.now() >= e) return { cls: "err", t: `FAA NASR cycle ${faa.cycle} expired on ${end}.` };
  return { cls: "", t: `FAA NASR cycle ${faa.cycle}, good until ${end}.` };
}
function showSources() {
  const s = faaState();
  $("faa").className = s.cls;
  $("faa").innerHTML =
    `${esc(s.t)} ${faa ? `<span class="mute">${fmt(faa.count)} airports, ${esc(faa.how)}.</span>` : ""} ${faaNote ? `<span class="mute">${esc(faaNote)}</span>` : ""} <a href="https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/" target="_blank" rel="noopener" class="mute">FAA page</a>`;
  $("own").innerHTML = own
    ? `Your airports: <b>${esc(own.list.join(" "))}</b> (${esc(own.file)})${own.orphans.length ? `<br><span class="err">Runway ends for airports not in APT_BASE:${esc(own.orphans.slice(0, 5).join(", "))}</span>` : ""}`
    : "No airports of your own loaded.";
  $("ownAll").hidden = $("ownDel").hidden = !own;
}
$("apf").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  $("own").textContent = "Reading…";
  try {
    const r = await readAirports(files);
    if (r.count > 5000) {
      // a whole NASR file rather than a list of the user's own
      if (!/^\d{4}\/\d\d\/\d\d$/.test(r.cycle)) throw new Error("no effective date in the file");
      faa = { ...r, how: `loaded by hand from ${r.file}` };
      faaNote = "";
      store("faa", faa);
    } else {
      own = { ...r, list: [...new Set(Object.values(r.by).map((s) => s.icao || s.id))].sort() };
      store("own", own);
    }
    showSources();
    status("");
  } catch (x) {
    showSources();
    status(`Could not read ${files.map((f) => f.name).join(", ")}: ${x.message}`, true);
  }
  e.target.value = "";
});
$("ownDel").onclick = () => {
  if (confirm("Remove your airports from this browser?")) {
    own = null;
    store("own", null);
    showSources();
  }
};
$("ownAll").onclick = () => {
  $("icao").value = own.list.join(" ");
  $("f").requestSubmit();
};
// The FAA server does not let a web page read its files, so a scheduled job copies the FAA zip, unchanged, next to this page.
const BASE =
  location.protocol === "https:" && location.hostname.endsWith(".github.io")
    ? ""
    : "https://ztlhayden.github.io/terrain-check/";
async function autoFAA() {
  try {
    const m = await (await fetch(BASE + "data/manifest.json", { cache: "no-store" })).json();
    if (faa && eff(faa.cycle) >= eff(m.cycle)) return;
    $("faa").className = "mute";
    $("faa").innerHTML = `Fetching FAA NASR cycle ${esc(m.cycle)}…<progress></progress>`;
    const r = await fetch(BASE + "data/" + m.file);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const b = await r.arrayBuffer(),
      sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
    if (sha !== m.sha256) throw new Error("the file does not match its checksum");
    const a = await readAirports([new File([b], m.file)]);
    if (a.cycle !== m.cycle) throw new Error("the file is a different cycle than announced");
    faa = { ...a, how: `fetched automatically (${m.file})` };
    store("faa", faa);
    faaNote = "";
  } catch (x) {
    faaNote = `Automatic update failed (${x.message}). You can load the FAA zip by hand.`;
  }
  showSources();
}

$("tpl").onclick = async () =>
  save(
    "airport_template.zip",
    await zip({
      "APT_BASE.csv":
        "EFF_DATE,ARPT_ID,ICAO_ID,ARPT_NAME,COUNTRY_CODE,LAT_DEG,LAT_MIN,LAT_SEC,LAT_HEMIS,LAT_DECIMAL,LONG_DEG,LONG_MIN,LONG_SEC,LONG_HEMIS,LONG_DECIMAL,ELEV,ARPT_PSN_SOURCE,POSITION_SRC_DATE,ARPT_ELEV_SOURCE,ELEVATION_SRC_DATE\r\n2026/11/26,ZZZZ,ZZZZ,EXAMPLE ONLY,ZZ,10,0,6.9,N,,20,0,39.4,E,,1200,JEPPESEN,2026/11/26,JEPPESEN,2026/11/26\r\n",
      "APT_RWY.csv": "ARPT_ID,RWY_ID,RWY_LEN\r\nZZZZ,08/26,8000\r\n",
      "APT_RWY_END.csv":
        "ARPT_ID,RWY_ID,RWY_END_ID,RWY_END_LAT_DEG,RWY_END_LAT_MIN,RWY_END_LAT_SEC,RWY_END_LAT_HEMIS,LAT_DECIMAL,RWY_END_LONG_DEG,RWY_END_LONG_MIN,RWY_END_LONG_SEC,RWY_END_LONG_HEMIS,LONG_DECIMAL,LAT_DISPLACED_THR_DECIMAL,LONG_DISPLACED_THR_DECIMAL,DISPLACED_THR_LEN,RWY_END_PSN_SOURCE,RWY_END_PSN_DATE\r\nZZZZ,08/26,08,,,,,10.000000,,,,,20.000000,,,,JEPPESEN,2026/11/26\r\nZZZZ,08/26,26,,,,,,,,,,,10.003589,20.020533,500,JEPPESEN,2026/11/26\r\n",
    }),
  );
