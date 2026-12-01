// Chooses the terrain source for an airport and loads its elevation grid.
"use strict";

// The source that a check would use now, for the panel.
function plannedSource(ap) {
  if (ownMode()) return `your terrain files (${rasters.map((r) => r.name).join(", ")})`;
  return ap.us ? "USGS 3DEP, cross-checked with AWS Terrain Tiles" : "AWS Terrain Tiles";
}

// Returns:
//   grid    elevations to check against
//   second  the cross-check grid, or null
//   raw     the main source alone, where grid has gaps filled from the second source, or null
//   name, secondName, text, notes  how to describe it
// prog(fraction, text) reports progress.
async function loadTerrain(ap, prog) {
  const mine = ownMode(),
    part = (from, to) => (f, t) => prog(from + (to - from) * f, t);
  const base = gridFor(ap.pts);
  const tiles = await tilesGrid(base, part(0, mine || ap.us ? 0.3 : 1));
  const second = tiles.got ? tiles : null,
    secondName = second ? "AWS Terrain Tiles" : null,
    how = `read on a ${base.cell.toFixed(0)} m grid, ${new Date().toISOString().slice(0, 16)}Z`,
    notes = [];

  if (mine) {
    const { E, used } = await ownGrid(base, part(0.3, 1));
    if (rasters.some((r) => used.includes(r.name) && r.vu == null))
      notes.push(
        "A terrain file does not state its height units, so the units chosen at the top were assumed.",
      );
    return {
      grid: { ...base, E },
      second,
      raw: null,
      name: "Your terrain file",
      secondName,
      text: `your files: ${used.join(", ") || "none cover this airport"}; highest point per grid cell, ${how}. ${second ? "Cross-checked with AWS Terrain Tiles." : "Not cross-checked: no connection to a second source."}`,
      notes,
    };
  }

  if (ap.us) {
    // Any pixel USGS lacks (a failed request, or past the border) falls back to the tiles.
    const usgs = await usgsGrid(base, part(0.3, 1)),
      E = usgs.slice();
    let filled = 0;
    for (let i = 0; i < E.length; i++)
      if (!(Math.abs(E[i]) < 21000)) {
        usgs[i] = NaN;
        E[i] = tiles.E[i];
        filled++;
      }
    filled /= E.length;
    if (filled > 0.001)
      notes.push(
        `USGS had no data for ${filled < 0.01 ? "under 1" : Math.round(filled * 100)}% of the area, so AWS Terrain Tiles were used there. Check again to retry.`,
      );
    return {
      grid: { ...base, E },
      second,
      raw: { ...base, E: usgs },
      name: "USGS 3DEP",
      secondName,
      text: `USGS 3DEP bare-earth elevation (live service), ${how}. ${second ? "Cross-checked with AWS Terrain Tiles." : "Not cross-checked: the second source could not be reached."}`,
      notes,
    };
  }

  notes.push(
    "Outside the US this is a screening aid: the public tiles can be coarse. Add your own terrain file for a better source.",
  );
  return {
    grid: tiles,
    second: null,
    raw: null,
    name: "AWS Terrain Tiles",
    secondName: null,
    text: `AWS Terrain Tiles (SRTM and national models), ${how}. Not cross-checked.`,
    notes,
  };
}
