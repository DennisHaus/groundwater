# Groundwater

Rain, snow, runoff, infiltration and groundwater on Swiss hillsides and valleys, and the springs they feed. It runs in the browser, day by day, with measured weather.

**https://dennishaus.github.io/groundwater/**

Example places: `?place=feldis` (slope, default), `?place=domleschg` (whole valley), `?place=hill` (invented slope, no connection needed).

For understanding, teaching and design. Not a hydrogeological report.

## What it does

- 3D view and section with the water content of the ground, water table, springs, moving water
- Exact surface watersheds (5 m grid on slopes, 24 m in valleys) and groundwater catchments of any spring; click a point to follow its water on the surface and in the ground
- Weather since the 1970s from MeteoSwiss; repeats a drought with average rain or temperature to find its cause
- Coming droughts: repeated dry years, also in a 2 or 3 °C warmer world (Climate CH2025)
- Projection up to 2126: control with unchanged land and the same weather for a design; measured trend continued, climate of today, or Climate CH2025
- Difference maps between design, control, today and future, also as ASC grid and PNG
- Demand and storage: days without enough water, storage size needed
- Works are built into the terrain mesh and the section
- Works to draw: infiltration basins, contour swales, terraces, ponds, soil, land cover, digging and filling, underground dams, ditches, spring intakes, terrain shaped in Rhino
- Strategies for whole areas by slope, land cover, catchment and height; variants compared in figures
- Maps: time until groundwater comes out, where holding water helps, drought stress, change by the design
- Any place in Switzerland up to 30 × 30 km; details of a valley open as finer models
- Section line to drag, turn and shorten in the model; export as DWG in true proportions, by layers
- Zoom in section and chart; swissBUILDINGS3D and place names; paper and dark appearance; descriptions on every setting
- Every layer of the picture can be shown or hidden
- Export: 3DM, OBJ, STL, DWG, CSV, ASC, PNG and MP4 (H.265); background transparent, black, white or paper. Transparent films as MP4 with matte, WebM or PNG sequence

## Model

One daily step per cell, `src/sim.js`:

1. Rain and temperature by height, snow with a degree-day factor.
2. Interception and evaporation (Oudin et al. 2005) by land cover, slope, aspect and soil moisture.
3. Infiltration limited by land cover, free pore space and the ground below. The rest runs to the lowest neighbour and can seep away there.
4. Percolation through twelve layers down to 200 m, conductivity ∝ saturation³.
5. Two storeys of groundwater. Upper: loose ground and the jointed top 8 m of the rock, flow along its base. Lower: rock, more open below steep slopes, conductivity falling with depth. A small share leaks from the upper into the lower one.
6. Mapped springs drain the upper storey. Free springs run on over the surface, captured ones leave.
7. Below works (`src/nest.js`): swissALTI3D at 0.5 m with the work cut in; fill-and-spill of hollows, infiltration per half metre, soil and groundwater in 5 m cells.

Conductivity and pore space per rock type are textbook values (`src/geo.js`), not measured on site.

## Check: Feldis, autumn 2026

Captured springs above the village: @SEP1@ m³/day on 1 September, @SEP30@ on 30 September 2026. Reported for the Feldis supply: 114, then 80 m³/day. The loss into the deep rock was chosen to come close to these two values. The springs of the geological map are not necessarily the same intakes.

## Data

swisstopo (swissALTI3D, height service, GeoCover, thickness of loose deposits, national map, swissBUILDINGS3D, swissNAMES3D), MeteoSwiss, Federal Statistical Office (area statistics), FOEN (tracer tests). All read live, no key, cached in the browser.

## Libraries

three.js (MIT), geotiff.js (MIT), rhino3dm (MIT), acad-ts (MIT, writes DWG), Draco decoder (Apache 2.0), mp4-muxer (MIT), Geist Mono (SIL OFL 1.1).

## Development

No build step. `python3 -m http.server`, then open the page. `npm test` checks water balance, analytical water table, drought response, works, strategies, maps and storage.

Contact: Professur Voser, c/o Dennis Häusler, Institute for Landscape and Urban Studies, ETH Zürich, haeusler@arch.ethz.ch
