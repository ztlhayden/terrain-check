// Elevation from the user's files: GeoTIFF, SRTM .hgt and DTED readers.
"use strict";

// Transverse Mercator (Krüger series), good to well under a millimetre inside a UTM zone.
function utm(zone, south) {
  const a = 6378137,
    f = 1 / 298.257223563,
    n = f / (2 - f),
    n2 = n * n,
    n3 = n2 * n,
    k0 = 0.9996,
    A = (a / (1 + n)) * (1 + n2 / 4 + (n2 * n2) / 64),
    lon0 = zone * 6 - 183;
  const al = [n / 2 - (2 * n2) / 3 + (5 * n3) / 16, (13 * n2) / 48 - (3 * n3) / 5, (61 * n3) / 240],
    be = [n / 2 - (2 * n2) / 3 + (37 * n3) / 96, n2 / 48 + n3 / 15, (17 * n3) / 480],
    de = [2 * n - (2 * n2) / 3 - 2 * n3, (7 * n2) / 3 - (8 * n3) / 5, (56 * n3) / 15];
  const e = (2 * Math.sqrt(n)) / (1 + n),
    N0 = south ? 1e7 : 0;
  return {
    fwd(lon, lat) {
      const s = Math.sin(lat * rad),
        t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s)),
        l = (((lon - lon0 + 540) % 360) - 180) * rad,
        x = Math.atan2(t, Math.cos(l)),
        y = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
      let X = y,
        Y = x;
      al.forEach((c, j) => {
        const k = 2 * (j + 1);
        X += c * Math.cos(k * x) * Math.sinh(k * y);
        Y += c * Math.sin(k * x) * Math.cosh(k * y);
      });
      return [5e5 + k0 * A * X, N0 + k0 * A * Y];
    },
    inv(E, N) {
      const x = (N - N0) / (k0 * A),
        y = (E - 5e5) / (k0 * A);
      let X = x,
        Y = y;
      be.forEach((c, j) => {
        const k = 2 * (j + 1);
        X -= c * Math.sin(k * x) * Math.cosh(k * y);
        Y -= c * Math.cos(k * x) * Math.sinh(k * y);
      });
      const chi = Math.asin(Math.sin(X) / Math.cosh(Y));
      let p = chi;
      de.forEach((c, j) => (p += c * Math.sin(2 * (j + 1) * chi)));
      return [lon0 + Math.atan2(Math.sinh(Y), Math.cos(X)) / rad, p / rad];
    },
  };
}
function projection(epsg) {
  const z = (lo, hi, base, s) => (epsg >= lo && epsg <= hi ? utm(epsg - base, s) : null);
  if (epsg === 3857) {
    const R = 6378137;
    return {
      fwd: (lon, lat) => [lon * rad * R, Math.asinh(Math.tan(lat * rad)) * R],
      inv: (x, y) => [x / R / rad, Math.atan(Math.sinh(y / R)) / rad],
    };
  }
  return (
    z(32601, 32660, 32600) ||
    z(32701, 32760, 32700, true) ||
    z(26901, 26923, 26900) ||
    z(25828, 25838, 25800) ||
    z(6330, 6348, 6329) ||
    (epsg === 6328 ? utm(59) : epsg === 6329 ? utm(60) : null)
  );
}
function lzw(src, size) {
  const out = new Uint8Array(size),
    pre = new Uint16Array(4097),
    ch = new Uint8Array(4097),
    len = new Uint16Array(4097);
  for (let i = 0; i < 256; i++) {
    ch[i] = i;
    len[i] = 1;
  }
  let bits = 9,
    next = 258,
    old = -1,
    o = 0,
    acc = 0,
    nb = 0;
  for (let i = 0; ;) {
    while (nb < bits) {
      if (i >= src.length) return out;
      acc = ((acc << 8) | src[i++]) & 0xffffff;
      nb += 8;
    }
    const code = (acc >>> (nb - bits)) & ((1 << bits) - 1);
    nb -= bits;
    if (code === 257) return out;
    if (code === 256) {
      bits = 9;
      next = 258;
      old = -1;
      continue;
    }
    const known = code < next || code < 256,
      c0 = known ? code : old;
    if (c0 < 0 || (!known && code !== next)) throw new Error("damaged LZW data");
    const L = len[c0];
    let c = c0;
    for (let k = L - 1; k >= 0; k--) {
      if (o + k < size) out[o + k] = ch[c];
      if (k) c = pre[c];
    }
    const first = ch[c];
    o += L;
    if (!known) {
      if (o < size) out[o] = first;
      o++;
    }
    if (old >= 0 && next < 4096) {
      pre[next] = old;
      ch[next] = first;
      len[next] = len[old] + 1;
      next++;
    }
    if (next >= (1 << bits) - 1 && bits < 12) bits++;
    old = code;
  }
}
async function openTIFF(file) {
  const bytes = async (o, n) => new DataView(await file.slice(o, o + n).arrayBuffer());
  let d = await bytes(0, 16);
  const le = d.getUint16(0) === 0x4949;
  if (!le && d.getUint16(0) !== 0x4d4d) throw new Error("not a TIFF");
  const big = d.getUint16(2, le) === 43,
    U = (v, o) => (big ? Number(v.getBigUint64(o, le)) : v.getUint32(o, le)),
    P = big ? 8 : 4;
  const ifd = U(d, big ? 8 : 4);
  d = await bytes(ifd, 8);
  const cnt = big ? U(d, 0) : d.getUint16(0, le),
    es = big ? 20 : 12;
  d = await bytes(ifd + (big ? 8 : 2), cnt * es);
  const tag = {},
    SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8, 13: 4 };
  for (let i = 0; i < cnt; i++) {
    const e = i * es,
      id = d.getUint16(e, le),
      ty = d.getUint16(e + 2, le),
      c = U(d, e + 4),
      n = (SZ[ty] || 0) * c;
    if (!n) continue;
    let v = d,
      o = e + 4 + P;
    if (n > P) {
      v = await bytes(U(d, o), n);
      o = 0;
    }
    const get = {
      1: (k) => v.getUint8(o + k),
      2: (k) => v.getUint8(o + k),
      3: (k) => v.getUint16(o + k * 2, le),
      4: (k) => v.getUint32(o + k * 4, le),
      13: (k) => v.getUint32(o + k * 4, le),
      11: (k) => v.getFloat32(o + k * 4, le),
      12: (k) => v.getFloat64(o + k * 8, le),
      16: (k) => Number(v.getBigUint64(o + k * 8, le)),
    }[ty];
    tag[id] = Array.from({ length: c }, (_, k) => get(k));
    if (ty === 2) tag[id] = String.fromCharCode(...tag[id]).replace(/\0.*$/s, "");
  }
  const T = (k, dflt) => (tag[k] ? tag[k][0] : dflt),
    w = T(256),
    h = T(257),
    bps = T(258),
    comp = T(259, 1),
    pred = T(317, 1),
    fmtc = T(339, 1);
  if (T(277, 1) !== 1) throw new Error("has more than one band");
  if (![1, 5, 8, 32946].includes(comp)) throw new Error(`compression ${comp} is not supported`);
  if (![16, 32, 64].includes(bps) || (bps === 64 && fmtc !== 3) || (bps === 16 && fmtc === 3))
    throw new Error(`${bps}-bit format is not supported`);
  if (![1, 2, 3].includes(pred) || (pred === 2 && bps === 64))
    throw new Error(`predictor ${pred} is not supported`);
  const key = {};
  for (let i = 4, k = tag[34735] || []; i < k.length; i += 4) if (!k[i + 1]) key[k[i]] = k[i + 3];
  let pr = null;
  if (key[1024] === 2 || (!key[1024] && key[2048])) pr = { fwd: (a, b) => [a, b], inv: (a, b) => [a, b] };
  else if (key[1024] === 1) {
    pr = projection(key[3072]);
    if (pr && key[3076] && key[3076] !== 9001) pr = null;
  }
  if (!pr)
    throw new Error(
      `its map projection (EPSG ${key[3072] || "not given"}) is not supported. Use latitude/longitude, UTM or Web Mercator`,
    );
  const half = key[1025] === 2 ? 0 : 0.5;
  let g; // x=g0+g1*c+g2*r, y=g3+g4*c+g5*r, at the top left of a pixel
  if (tag[33550] && tag[33922]) {
    const s = tag[33550],
      t = tag[33922];
    g = [t[3] - t[0] * s[0], s[0], 0, t[4] + t[1] * s[1], 0, -s[1]];
  } else if (tag[34264]) {
    const m = tag[34264];
    g = [m[3], m[0], m[1], m[7], m[4], m[5]];
  } else throw new Error("has no position information");
  const det = g[1] * g[5] - g[2] * g[4],
    vu = key[4099] === 9001 ? 1 : key[4099] === 9002 ? 0.3048 : key[4099] === 9003 ? 1200 / 3937 : null;
  const nd = tag[42113] !== undefined ? parseFloat(tag[42113]) : NaN;
  const tiled = !!tag[322],
    bw = tiled ? T(322) : w,
    bh = tiled ? T(323) : T(278, h),
    off = tag[324] || tag[273],
    cl = tag[325] || tag[279],
    across = Math.ceil(w / bw),
    B = bps / 8;
  return {
    name: file.name,
    w,
    h,
    bw,
    bh,
    vu,
    toLL(c, r) {
      c += half;
      r += half;
      return pr.inv(g[0] + g[1] * c + g[2] * r, g[3] + g[4] * c + g[5] * r);
    },
    fromLL(lon, lat) {
      const [x, y] = pr.fwd(lon, lat),
        X = x - g[0],
        Y = y - g[3];
      return [(X * g[5] - Y * g[2]) / det - half, (Y * g[1] - X * g[4]) / det - half];
    },
    async block(bx, by) {
      const k = by * across + bx,
        rows = tiled ? bh : Math.min(bh, h - by * bh),
        size = bw * rows * B,
        out = new Float32Array(bw * rows);
      if (!cl[k]) return out.fill(NaN); // sparse
      let u = new Uint8Array(await file.slice(off[k], off[k] + cl[k]).arrayBuffer());
      if (comp === 5) u = lzw(u, size);
      else if (comp !== 1) u = await pipe(u, new DecompressionStream("deflate"));
      if (u.length < size) throw new Error("is damaged");
      let little = le;
      const row = bw * B,
        dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
      if (pred === 2)
        for (let r = 0; r < rows; r++)
          for (let c = 1; c < bw; c++) {
            const o = r * row + c * B;
            if (B === 2) dv.setUint16(o, dv.getUint16(o, le) + dv.getUint16(o - 2, le), le);
            else dv.setUint32(o, dv.getUint32(o, le) + dv.getUint32(o - 4, le), le);
          }
      if (pred === 3) {
        const t = new Uint8Array(row);
        little = false;
        for (let r = 0; r < rows; r++) {
          const q = u.subarray(r * row, r * row + row);
          for (let i = 1; i < row; i++) q[i] += q[i - 1];
          for (let c = 0; c < bw; c++) for (let b = 0; b < B; b++) t[c * B + b] = q[b * bw + c];
          q.set(t);
        }
      }
      const get =
        fmtc === 3
          ? B === 4
            ? (o) => dv.getFloat32(o, little)
            : (o) => dv.getFloat64(o, little)
          : fmtc === 2
            ? B === 2
              ? (o) => dv.getInt16(o, little)
              : (o) => dv.getInt32(o, little)
            : B === 2
              ? (o) => dv.getUint16(o, little)
              : (o) => dv.getUint32(o, little);
      const nf = Math.fround(nd);
      for (let i = 0; i < out.length; i++) {
        const v = get(i * B);
        out[i] = v === nd || v === nf || !(Math.abs(v) < 1e5) ? NaN : v;
      }
      return out;
    },
  };
}
async function openHGT(file) {
  const m = /([NS])(\d\d)([EW])(\d{3})/i.exec(file.name),
    n = Math.sqrt(file.size / 2);
  if (!m) throw new Error("needs a name such as N39W107.hgt");
  if (n !== 1201 && n !== 3601) throw new Error("is not a 1 or 3 arc-second .hgt");
  const lat = (m[1].toUpperCase() === "S" ? -1 : 1) * m[2],
    lon = (m[3].toUpperCase() === "W" ? -1 : 1) * m[4],
    s = n - 1;
  return {
    name: file.name,
    w: n,
    h: n,
    bw: n,
    bh: 200,
    vu: 1,
    toLL: (c, r) => [lon + c / s, lat + 1 - r / s],
    fromLL: (x, y) => [(x - lon) * s, (lat + 1 - y) * s],
    async block(bx, by) {
      const rows = Math.min(200, n - by * 200),
        d = new DataView(await file.slice(by * 200 * n * 2, (by * 200 + rows) * n * 2).arrayBuffer());
      return Float32Array.from({ length: rows * n }, (_, i) => {
        const v = d.getInt16(i * 2);
        return v === -32768 ? NaN : v;
      });
    },
  };
}
async function openDTED(file) {
  const H = new TextDecoder("latin1").decode(await file.slice(0, 80).arrayBuffer());
  if (!H.startsWith("UHL1")) throw new Error("is not a DTED file");
  const dms = (s, neg) => {
    const k = s.length - 5;
    return (
      (+s.slice(0, k) + s.slice(k, k + 2) / 60 + s.slice(k + 2, k + 4) / 3600) * (s.at(-1) === neg ? -1 : 1)
    );
  };
  const lon = dms(H.slice(4, 12), "W"),
    lat = dms(H.slice(12, 20), "S"),
    dx = H.slice(20, 24) / 36000,
    dy = H.slice(24, 28) / 36000,
    w = +H.slice(47, 51),
    h = +H.slice(51, 55),
    rec = 12 + 2 * h;
  if (!(w > 1 && h > 1 && dx > 0 && dy > 0) || file.size < 3428 + w * rec) throw new Error("is damaged");
  return {
    name: file.name,
    w,
    h,
    bw: 64,
    bh: h,
    vu: 1,
    toLL: (c, r) => [lon + c * dx, lat + (h - 1 - r) * dy],
    fromLL: (x, y) => [(x - lon) / dx, h - 1 - (y - lat) / dy],
    async block(bx) {
      const n = Math.min(64, w - bx * 64),
        d = new DataView(await file.slice(3428 + bx * 64 * rec, 3428 + (bx * 64 + n) * rec).arrayBuffer()),
        out = new Float32Array(64 * h).fill(NaN);
      for (let c = 0; c < n; c++)
        for (let r = 0; r < h; r++) {
          const q = d.getUint16(c * rec + 8 + 2 * (h - 1 - r)),
            v = q & 0x8000 ? -(q & 0x7fff) : q;
          out[r * 64 + c] = v === -32767 ? NaN : v;
        }
      return out;
    },
  };
}
