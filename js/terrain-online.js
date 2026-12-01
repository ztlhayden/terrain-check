// Elevation from online services: AWS Terrain Tiles and USGS 3DEP, on one Web Mercator grid.
"use strict";

// Decoded by hand rather than through a canvas: privacy settings in some browsers add noise to canvas reads.
async function decodePNG(buf) {
  const d = new DataView(buf),
    u = new Uint8Array(buf),
    idat = [];
  let p = 8,
    w,
    h,
    ct;
  while (p < u.length) {
    const len = d.getUint32(p),
      type = String.fromCharCode(...u.subarray(p + 4, p + 8)),
      at = p + 8;
    if (type === "IHDR") {
      w = d.getUint32(at);
      h = d.getUint32(at + 4);
      ct = u[at + 9];
      if (u[at + 8] !== 8 || (ct !== 2 && ct !== 6) || u[at + 12])
        throw new Error("unexpected elevation tile format");
    } else if (type === "IDAT") idat.push(u.subarray(at, at + len));
    p = at + len + 4;
  }
  const raw = new Uint8Array(
    await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer(),
  );
  const n = ct === 2 ? 3 : 4,
    st = w * n,
    out = new Uint8Array(st * h),
    elev = new Float32Array(w * h);
  for (let y = 0, s = 0; y < h; y++) {
    const f = raw[s++],
      o = y * st;
    for (let x = 0; x < st; x++) {
      const a = x >= n ? out[o + x - n] : 0,
        b = y ? out[o + x - st] : 0,
        c = y && x >= n ? out[o + x - st - n] : 0;
      let v = raw[s++];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c,
          pa = Math.abs(q - a),
          pb = Math.abs(q - b),
          pc = Math.abs(q - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[o + x] = v;
    }
  }
  for (let i = 0, j = 0; i < elev.length; i++, j += n)
    elev[i] = (out[j] * 256 + out[j + 1] + out[j + 2] / 256 - 32768) * FT;
  return elev;
}
async function tile(z, x, y) {
  const n = 2 ** z;
  for (let t = 0; t < 3; t++)
    try {
      const r = await fetch(
        `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${((x % n) + n) % n}/${y}.png`,
      );
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await decodePNG(await r.arrayBuffer());
    } catch {}
  return null;
}
const px = (lon, S) => ((lon + 180) / 360) * S,
  py = (lat, S) => ((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2) * S;
const latOf = (y, S) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / S))) / rad,
  lonOf = (x, S) => (x / S) * 360 - 180;
function box(p, m, S) {
  const d = mPerDeg(p.lat),
    dy = m / d.lat,
    dx = m / mPerDeg(Math.min(89, Math.abs(p.lat) + dy)).lon;
  return [px(p.lon - dx, S), py(p.lat + dy, S), px(p.lon + dx, S), py(p.lat - dy, S)].map(Math.floor);
}
function gridFor(circles) {
  const maxLat = Math.max(...circles.map((c) => Math.abs(c.lat))),
    z = maxLat > 75 ? 11 : maxLat > 58 ? 12 : 13,
    S = 256 * 2 ** z;
  let b = [1 / 0, 1 / 0, -1 / 0, -1 / 0];
  for (const c of circles) {
    const q = box(c, c.r * NM + 100, S);
    b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])];
  }
  const [x0, y0, x1, y1] = b.map((v) => v >> 8),
    nx = x1 - x0 + 1,
    ny = y1 - y0 + 1;
  if (nx * ny > 400) throw new Error("area too large: check the positions and radii");
  return {
    W: nx * 256,
    H: ny * 256,
    ox: x0 * 256,
    oy: y0 * 256,
    S,
    z,
    nx,
    ny,
    x0,
    y0,
    cell: (mPerDeg(circles[0].lat).lon * 360) / S,
  };
}
async function tilesGrid(g, prog) {
  const E = new Float32Array(g.W * g.H).fill(NaN),
    jobs = [],
    total = g.nx * g.ny;
  let done = 0,
    got = 0;
  for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) jobs.push([x, y]);
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let j; (j = jobs.pop());) {
        const [x, y] = j,
          t = await tile(g.z, g.x0 + x, g.y0 + y);
        if (t) {
          got++;
          for (let r = 0; r < 256; r++)
            E.set(t.subarray(r * 256, r * 256 + 256), (y * 256 + r) * g.W + x * 256);
        }
        prog(++done / total, `AWS Terrain Tiles ${done} of ${total}`);
      }
    }),
  );
  return { ...g, E, got };
}
// USGS 3DEP on the same pixel grid, as uncompressed float TIFFs of up to 1024 px.
// Without the noData settings the server blends its 3.4e38 no-data value into pixels over water.
function readTIFF(buf, n, m) {
  const d = new DataView(buf),
    le = d.getUint16(0) === 0x4949,
    u16 = (o) => d.getUint16(o, le),
    u32 = (o) => d.getUint32(o, le),
    tag = {};
  const o = u32(4);
  for (let i = 0; i < u16(o); i++) {
    const e = o + 2 + i * 12,
      t = u16(e + 2),
      c = u32(e + 4),
      sz = t === 3 ? 2 : 4;
    if (t !== 3 && t !== 4) continue;
    const at = c * sz > 4 ? u32(e + 8) : e + 8;
    tag[u16(e)] = Array.from({ length: c }, (_, k) => (t === 3 ? u16(at + k * 2) : u32(at + k * 4)));
  }
  if (tag[256][0] !== n || tag[257][0] !== m || tag[258][0] !== 32 || tag[259][0] !== 1 || tag[339][0] !== 3)
    throw new Error("unexpected USGS format");
  const tw = tag[322] ? tag[322][0] : n,
    th = tag[323] ? tag[323][0] : tag[278][0],
    off = tag[324] || tag[273],
    across = Math.ceil(n / tw),
    out = new Float32Array(n * m);
  off.forEach((b, k) => {
    const x0 = (k % across) * tw,
      y0 = Math.floor(k / across) * th;
    for (let y = y0; y < Math.min(m, y0 + th); y++)
      for (let x = x0; x < Math.min(n, x0 + tw); x++)
        out[y * n + x] = d.getFloat32(b + ((y - y0) * tw + x - x0) * 4, le) * FT;
  });
  return out;
}
async function usgsGrid(g, prog) {
  const E = new Float32Array(g.W * g.H).fill(NaN),
    jobs = [],
    C = 1024,
    half = 20037508.342789244,
    m = (2 * half) / g.S;
  for (let y = 0; y < g.H; y += C) for (let x = 0; x < g.W; x += C) jobs.push([x, y]);
  const total = jobs.length;
  let done = 0;
  prog(0, `USGS 3DEP 0 of ${total}`);
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let j; (j = jobs.pop());) {
        const [x, y] = j,
          w = Math.min(C, g.W - x),
          h = Math.min(C, g.H - y),
          l = (g.ox + x) * m - half,
          t = half - (g.oy + y) * m;
        const url =
          "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?f=image&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&noData=-999999&noDataInterpretation=esriNoDataMatchAny&bboxSR=3857&imageSR=3857" +
          `&size=${w},${h}&bbox=${l},${t - h * m},${l + w * m},${t}`;
        for (let k = 0; k < 5; k++)
          try {
            // this service is often slow and sometimes answers 502
            if (k) await new Promise((r) => setTimeout(r, 1000 * 2 ** (k - 1)));
            const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
            if (!r.ok) throw new Error("HTTP " + r.status);
            const v = readTIFF(await r.arrayBuffer(), w, h);
            for (let q = 0; q < h; q++) E.set(v.subarray(q * w, q * w + w), (y + q) * g.W + x);
            break;
          } catch {}
        prog(++done / total, `USGS 3DEP ${done} of ${total}`);
      }
    }),
  );
  return E;
}
