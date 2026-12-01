// Shared constants, formatting and geodesy.
"use strict";

const FT = 3.280839895; // feet in a metre
const NM = 1852; // metres in a nautical mile
const MARGIN = 100; // feet; terrain this close to the floor is “Verify”
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (s) => (String(s ?? "").trim() === "" ? NaN : Number(s));
const status = (t, bad) => {
  $("status").textContent = t;
  $("status").className = bad ? "above err" : "above mute";
};
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const frame = () => new Promise((r) => setTimeout(r, 0));
const rad = Math.PI / 180;
// WGS84 metres per degree
function mPerDeg(lat) {
  const a = 6378137,
    e2 = 0.00669437999,
    s = Math.sin(lat * rad),
    k = 1 - e2 * s * s;
  return { lat: (rad * a * (1 - e2)) / k ** 1.5, lon: ((rad * a) / Math.sqrt(k)) * Math.cos(lat * rad) };
}
function between(a, b) {
  // metres and true bearing, for distances of a few NM
  const d = mPerDeg((a.lat + b.lat) / 2),
    n = (b.lat - a.lat) * d.lat,
    e = (((b.lon - a.lon + 540) % 360) - 180) * d.lon;
  return { m: Math.hypot(n, e), brg: (Math.atan2(e, n) / rad + 360) % 360 };
}
function move(p, m, brg) {
  const dy = m * Math.cos(brg * rad),
    dx = m * Math.sin(brg * rad),
    lat = p.lat + dy / mPerDeg(p.lat + dy / 222000).lat;
  return { lat, lon: p.lon + dx / mPerDeg((lat + p.lat) / 2).lon };
}
const where = (r) => `${r.dist.toFixed(2)} NM / ${String(Math.round(r.brg) % 360).padStart(3, "0")}°T`;

function save(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^\w.-]+/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
