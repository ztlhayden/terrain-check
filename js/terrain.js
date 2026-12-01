// Chooses the terrain source for an airport and loads its elevation grid.
"use strict";

// The source that a check would use now, for the panel.
function plannedSource(ap) {
  if (ownMode()) return `your terrain files (${rasters.map((r) => r.name).join(", ")})`;
  return ap.us ? "USGS 3DEP, cross-checked with AWS Terrain Tiles" : "AWS Terrain Tiles";
}

// Returns:
//   grid    elevations to check against; NaN where the source has no data
//   second  the cross-check grid, or null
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
      name: "Your terrain file",
      secondName,
      text: `your files: ${used.join(", ") || "none cover this airport"}; highest point per grid cell, ${how}. ${second ? "Cross-checked with AWS Terrain Tiles." : "Not cross-checked: no connection to a second source."}`,
      notes,
    };
  }

  if (ap.us) {
    // Anything USGS lacks stays missing, which makes a circle Incomplete. Over the sea USGS gives exactly 0
    // where it has no data, so a 0 only counts when the second source has a value there to compare with.
    const E = await usgsGrid(base, part(0.3, 1));
    for (let i = 0; i < E.length; i++)
      if (!(Math.abs(E[i]) < 21000) || (E[i] === 0 && Number.isNaN(tiles.E[i]))) E[i] = NaN;
    return {
      grid: { ...base, E },
      second,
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
    name: "AWS Terrain Tiles",
    secondName: null,
    text: `AWS Terrain Tiles (SRTM and national models), ${how}. Not cross-checked.`,
    notes,
  };
}
