# terrain-check

A single HTML page that builds "glass floor" KML files for Google Earth, to see whether terrain rises above a given height AFE near an airport. Nothing to install: download `terrain-check.html` and open it in a browser.

Defaults: 1,000 ft AFE, within 2 NM of each runway end and 5 NM of the airport reference point.

## Use

1. **US airports:** each 28-day cycle, download the `APT_CSV` zip from the [FAA NASR subscription](https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/) and load it on the page.
2. **Other airports:** choose **Add airport** and enter the positions, field elevation, source and revision by hand. Export and import share entries between computers.
3. Enter one or more ICAO codes, choose **Download KML**, and open it in Google Earth. Terrain showing through a disk is above the floor.

**Check elevation** is optional and needs internet. It scans USGS 3DEP in the US, cross-checked with AWS Terrain Tiles. Elsewhere it uses only the tiles, which is a screening aid.

## Limits

- Terrain only: no towers, buildings or other obstacles.
- Circles are centred on runway ends, not displaced thresholds.
- Not an FAA product. Check results against official sources before relying on them.
