// Reading and writing zip files in the browser.
"use strict";

const pipe = async (u, t) =>
  new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(t)).arrayBuffer());
async function unzip(u, want) {
  const d = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let e = u.length - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip file");
  const out = {};
  let p = d.getUint32(e + 16, true);
  for (let i = d.getUint16(e + 10, true); i--;) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new Error("damaged zip file");
    const method = d.getUint16(p + 10, true),
      size = d.getUint32(p + 20, true),
      nl = d.getUint16(p + 28, true),
      lo = d.getUint32(p + 42, true);
    const name = new TextDecoder()
      .decode(u.subarray(p + 46, p + 46 + nl))
      .split("/")
      .pop();
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    if (!want(name)) continue;
    const at = lo + 30 + d.getUint16(lo + 26, true) + d.getUint16(lo + 28, true),
      raw = u.subarray(at, at + size);
    if (method !== 0 && method !== 8) throw new Error("unsupported zip compression");
    out[name] = method ? await pipe(raw, new DecompressionStream("deflate-raw")) : raw;
  }
  return out;
}
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(u) {
  let c = ~0;
  for (const b of u) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
async function zip(files) {
  // {name: text}
  const parts = [],
    dir = [];
  let at = 0,
    n = 0;
  for (const [name, text] of Object.entries(files)) {
    const u = new TextEncoder().encode(text),
      z = await pipe(u, new CompressionStream("deflate-raw")),
      nm = new TextEncoder().encode(name);
    const h = (sig, extra) => {
      const b = new Uint8Array(sig === 0x04034b50 ? 30 : 46),
        d = new DataView(b.buffer);
      let o = 0;
      const w2 = (v) => {
          d.setUint16(o, v, true);
          o += 2;
        },
        w4 = (v) => {
          d.setUint32(o, v, true);
          o += 4;
        };
      w4(sig);
      if (extra) w2(20);
      w2(20);
      w2(0x800);
      w2(8);
      w2(0);
      w2(0x21);
      w4(crc32(u));
      w4(z.length);
      w4(u.length);
      w2(nm.length);
      w2(0);
      if (extra) {
        w2(0);
        w2(0);
        w2(0);
        w4(0);
        w4(at);
      }
      return b;
    };
    dir.push(h(0x02014b50, true), nm);
    const l = h(0x04034b50);
    parts.push(l, nm, z);
    at += l.length + nm.length + z.length;
    n++;
  }
  const dl = dir.reduce((s, x) => s + x.length, 0),
    e = new Uint8Array(22),
    d = new DataView(e.buffer);
  d.setUint32(0, 0x06054b50, true);
  d.setUint16(8, n, true);
  d.setUint16(10, n, true);
  d.setUint32(12, dl, true);
  d.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e], { type: "application/zip" });
}
