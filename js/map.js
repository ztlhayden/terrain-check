// The terrain map in an airport's panel: shaded terrain underneath, circles and runways on top.
"use strict";

const MAP_SIZE = 800; // pixels

// Shades the terrain once. overlay() then redraws the circles and runways, so excluding a runway is instant.
async function buildMap(ap, grid, limit, prog) {
  const N = MAP_SIZE,
    centre = ap.pts[0],
    perDeg = mPerDeg(centre.lat);
  const halfWidth = Math.max(...ap.pts.map((p) => between(centre, p).m + p.r * NM)) * 1.04; // metres
  const toLatLon = (X, Y) => ({
    lon: centre.lon + (((X / N) * 2 - 1) * halfWidth) / perDeg.lon,
    lat: centre.lat - (((Y / N) * 2 - 1) * halfWidth) / perDeg.lat,
  });
  const toXY = (p) => [
    ((((p.lon - centre.lon) * perDeg.lon) / halfWidth + 1) * N) / 2,
    ((1 - ((p.lat - centre.lat) * perDeg.lat) / halfWidth) * N) / 2,
  ];

  const newCanvas = () => Object.assign(document.createElement("canvas"), { width: N, height: N });
  const base = newCanvas(),
    canvas = newCanvas();
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `Terrain map of ${ap.code}`);

  const Z = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) Z[y * N + x] = elevAt(grid, toLatLon(x + 0.5, y + 0.5));
    if (y % 100 === 99) {
      prog((0.5 * y) / N, "Drawing map");
      await frame();
    }
  }

  const bctx = base.getContext("2d"),
    image = bctx.createImageData(N, N),
    pixel = ((2 * halfWidth) / N) * FT;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x,
        dx = (Z[i + (x < N - 1 ? 1 : 0)] - Z[i - (x ? 1 : 0)]) / (2 * pixel),
        dy = (Z[i + (y < N - 1 ? N : 0)] - Z[i - (y ? N : 0)]) / (2 * pixel),
        light = (0.72 + (dx + dy) * 0.45) / Math.sqrt(1 + dx * dx + dy * dy) || 0.72,
        k = Math.max(0.25, Math.min(1, light)) * 255;
      let rgb = [k * 0.93, k * 0.96, k * 0.92];
      if (!(Z[i] > -30000)) rgb = [200, 200, 215];
      else if (Z[i] > limit) rgb = [k, k * 0.35, k * 0.32];
      else if (Z[i] > limit - MARGIN) rgb = [k, k * 0.75, k * 0.3];
      image.data.set([...rgb, 255], i * 4);
    }
    if (y % 100 === 99) {
      prog(0.5 + (0.5 * y) / N, "Drawing map");
      await frame();
    }
  }
  bctx.putImageData(image, 0, 0);

  function overlay() {
    const ctx = canvas.getContext("2d");
    const text = (t, x, y) => {
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fff";
      ctx.strokeText(t, x, y);
      ctx.fillStyle = "#0b2540";
      ctx.fillText(t, x, y);
    };
    ctx.drawImage(base, 0, 0);
    ctx.font = "600 20px Segoe UI,sans-serif";
    ctx.lineJoin = "round";

    const outline = [7, "#fff"],
      stroke = [4, "#0b2540"];
    for (const [width, colour] of [outline, stroke])
      for (const l of usedLines(ap)) {
        ctx.beginPath();
        ctx.moveTo(...toXY(l.a));
        ctx.lineTo(...toXY(l.b));
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
      }

    for (const p of usedPts(ap)) {
      const [x, y] = toXY(p);
      ctx.beginPath();
      ctx.arc(x, y, (((p.r * NM) / halfWidth) * N) / 2, 0, 7);
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.kind === "apt" ? "#0b2540" : "#1464b4";
      ctx.stroke();
      if (p.kind === "rwy") text(p.label.replace(/^RWY /, ""), x + 7, y - 5);
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 7);
      ctx.fillStyle = "#0b2540";
      ctx.fill();
    }

    // The highest point in the airport circle.
    if (centre.res?.elev !== undefined) {
      const [x, y] = toXY(centre.res),
        left = x > N * 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y + 7);
      ctx.lineTo(x - 9, y + 7);
      ctx.closePath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.fillStyle = "#0b2540";
      ctx.fill();
      ctx.textAlign = left ? "right" : "left";
      text(fmt(centre.res.elev), x + (left ? -13 : 13), y + 7);
      ctx.textAlign = "left";
    }
  }

  // Position and elevation under the pointer.
  function at(event) {
    const b = canvas.getBoundingClientRect(),
      X = Math.floor(((event.clientX - b.left) / b.width) * N),
      Y = Math.floor(((event.clientY - b.top) / b.height) * N);
    return { ...toLatLon(X + 0.5, Y + 0.5), elev: X < 0 || Y < 0 || X >= N || Y >= N ? NaN : Z[Y * N + X] };
  }

  return { canvas, overlay, at };
}
