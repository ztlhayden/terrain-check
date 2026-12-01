# terrain-check

Is there terrain above a given height AFE near a runway end or the airport? A page that builds "glass floor" KML files for Google Earth and checks the terrain itself.

**Open it: https://ztlhayden.github.io/terrain-check/**

Defaults: 1,000 ft AFE, within 2 NM of each runway end and 5 NM of the airport reference point.

## Use

1. Enter one or more ICAO codes.
2. **Check terrain** (or **Check all**) answers both rules and gives the reason for each circle.
3. **Exclude** takes a runway end out of the answers, map, KML and CSV. The KML and CSV name what was excluded.
4. **Download KML** for Google Earth. Terrain showing through a disk is above the floor.

| Result | Meaning |
|---|---|
| YES | The source itself shows terrain above the floor inside the circle |
| Verify | Within 100 ft of the floor, right at the circle's edge, or the sources disagree |
| Incomplete | Elevation or a runway end is missing, and the end has not been excluded |
| No | None of these |

## Sources

- **US airports:** the FAA NASR airport file. A daily workflow copies the current 28-day cycle's zip, unchanged, next to the page with its SHA-256, because the FAA server does not let web pages read it.
- **Other airports:** load your own CSV files in the FAA's layout. The page has a template and a column guide.
- **Terrain:** USGS 3DEP in the US, cross-checked with AWS Terrain Tiles; the tiles alone elsewhere, as a screening aid. Or add your own GeoTIFF, SRTM `.hgt` or DTED files.

Your own files are read in the browser and not uploaded.

## Limits

- Terrain only: no towers, buildings or other obstacles.
- Circles are centred on runway ends, not displaced thresholds.
- Not an FAA product. Check results against official sources before relying on them.

## Code

No build step and no dependencies. To run it locally, download the repository and open `index.html`. The scripts are plain files loaded in order, not modules, because browsers block modules when a page is opened from a folder.

| File | Job |
|---|---|
| `index.html`, `css/styles.css` | The page and its look |
| `js/util.js`, `js/zip.js` | Formatting, geodesy, zip files |
| `js/airports.js` | Reads FAA-layout files; builds circles, runway lines and checks; exclusions |
| `js/airport-source.js` | Airport source panel |
| `js/terrain-online.js` | USGS and AWS elevation |
| `js/terrain-files.js` | GeoTIFF, `.hgt` and DTED readers |
| `js/terrain-source.js` | Terrain source panel; puts your files on the grid |
| `js/terrain.js` | Picks the source for an airport and loads it |
| `js/check.js` | Scans circles and decides results |
| `js/map.js`, `js/kml.js` | The map and the Google Earth file |
| `js/card.js` | An airport's panel |
| `js/app.js` | Form, overview, Check all, downloads |
| `fetch-nasr.sh`, `.github/workflows/pages.yml` | Fetch the FAA file and publish the site |

## License

[MIT](LICENSE)
