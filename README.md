# terrain-check

Is there terrain above a given height AFE near a runway end or the airport? A single page that builds "glass floor" KML files for Google Earth and checks the terrain itself.

**Open it: https://ztlhayden.github.io/terrain-check/**

Nothing to install. `index.html` also works as a downloaded file. Defaults: 1,000 ft AFE, within 2 NM of each runway end and 5 NM of the airport reference point.

## Sources

- **US airports:** the FAA NASR airport file. A daily workflow copies the current 28-day cycle's zip, unchanged, next to the page with its SHA-256, because the FAA server does not let web pages read it.
- **Other airports:** load your own CSV files in the FAA's layout. The page has a template and a column guide.
- **Terrain:** USGS 3DEP in the US, cross-checked with AWS Terrain Tiles; the tiles alone elsewhere, as a screening aid. Or add your own GeoTIFF, SRTM `.hgt` or DTED files.

Your own files are read in the browser and not uploaded.

## Limits

- Terrain only: no towers, buildings or other obstacles.
- Circles are centred on runway ends, not displaced thresholds.
- Not an FAA product. Check results against official sources before relying on them.
