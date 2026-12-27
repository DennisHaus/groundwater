// Everything that can be drawn on the ground: value per cell, colours, unit, method and source.
import { DEPTH } from './sim.js';

const YEAR = 3.6525; // 0.01 mm a day → mm a year
/** Depth of the first groundwater, m. H: thickness of the upper storey. */
export const firstWater = (f, c, H) => (f.hang[c] > 10 ? Math.max(0, H[c] - f.hang[c] / 100) : f.depth[c] / 100);

/**
 * of(f, c, x): value from a state f; year: drawn as the mean of twelve months.
 * at: value → 0 to 1 of the ramp. scale: difference at full colour. wet: 1 when more is wetter.
 */
export const MAPS = {
  normal: { label: 'NEW GROUNDWATER AGAINST A NORMAL YEAR', unit: '%', year: true, own: true, ramp: 'balance', marks: ['0 %', '100 %', '200 %'], scale: 50, wet: 1, digits: 0,
    how: 'Water that reached the groundwater in the last twelve months, divided by the mean of all years shown. Red: less than usual. Calculated with the water balance of this model from MeteoSwiss rain and temperature.' },
  feed: { label: 'WATER THAT FEEDS THE SPRINGS', unit: 'mm/a', year: true, ramp: 'recharge', marks: [0, 250, 1000], at: (v) => Math.sqrt(Math.max(0, v) / 1000), scale: 200, wet: 1, digits: 0, of: (f, c) => (f.recharge[c] - f.lost[c]) * YEAR,
    how: 'Mean of twelve months: water that arrives in the upper storey of the ground, less what is lost into the deep rock. Only the ground that drains to the chosen springs is coloured. To see what a warmer climate changes, calculate until 2050 or later under 2.2 and press DIFFERENCE.' },
  recharge: { label: 'WATER REACHING THE GROUNDWATER', unit: 'mm/a', year: true, ramp: 'recharge', marks: [0, 250, 1000], at: (v) => Math.sqrt(Math.max(0, v) / 1000), scale: 200, wet: 1, digits: 0, of: (f, c) => f.recharge[c] * YEAR,
    how: 'Mean of twelve months: rain and melt minus evaporation, runoff and what stays in the soil. Water that comes out of the ground and seeps in again is not counted twice. Rain: MeteoSwiss. Evaporation: formula of Oudin (2005).' },
  infil: { label: 'WATER TAKEN UP BY THE GROUND', unit: 'mm/a', year: true, ramp: 'recharge', marks: [0, 400, 2500], at: (v) => Math.pow(Math.max(0, v) / 2500, 0.5), scale: 200, wet: 1, digits: 0, of: (f, c) => f.taken[c] * YEAR,
    how: 'Mean of twelve months of the water that enters the soil, including water that runs in from above. Below drawn works it is calculated for every half metre, so basins, swales and ditches stand out.' },
  table: { label: 'DEPTH TO THE FIRST WATER', unit: 'm', ramp: 'depth', marks: [0, 10, '40+'], at: (v) => Math.sqrt(v / 40), scale: 3, wet: -1, digits: 2, of: (f, c, x) => firstWater(f, c, x.H),
    how: 'Depth of the uppermost water in the ground, in loose ground or jointed rock. Calculated from recharge and textbook conductivities. No borehole was used, so single values can be wrong by many metres.' },
  rock: { label: 'DEPTH TO THE WATER TABLE IN THE ROCK', unit: 'm', ramp: 'depth', marks: [0, 50, DEPTH], at: (v) => Math.sqrt(v / DEPTH), scale: 10, wet: -1, digits: 1, of: (f, c) => f.depth[c] / 100,
    how: 'Second storey: water in the joints of the solid rock. Below steep slopes it lies deep, because it drains sideways faster than it is filled. Conductivity of each rock after GeoCover and textbooks. The least certain map.' },
  soil: { label: 'SOIL MOISTURE', unit: '%', ramp: 'water', marks: ['DRY', '', 'FULL'], at: (v) => v / 100, scale: 20, wet: 1, digits: 1, of: (f, c) => f.soil[c] / 2.55,
    how: 'Filling of the root zone at the shown date, from the daily balance of rain, melt, evaporation and seepage. Root depth follows the land cover of the area statistics (FSO).' },
  stress: { label: 'DROUGHT STRESS OF PLANTS', unit: '%', ramp: 'stress', marks: ['NOTHING', '', 'ALL'], at: (v) => v / 100, scale: 20, wet: -1, digits: 1, of: (f, c) => f.stress[c] / 2.55,
    how: 'Share of the water plants would use that the soil cannot give them. Demand: formula of Oudin (2005) from temperature and day of the year, changed with land cover, slope and aspect.' },
  run: { label: 'WATER ON THE SURFACE', unit: 'l/s', ramp: 'recharge', marks: [0.1, 3, '100+'], at: (v) => (Math.log10(Math.max(0.1, v)) + 1) / 3, scale: 5, wet: 1, digits: 2, of: (f, c) => f.run[c],
    how: 'Rain, melt and spring water that the ground does not take up, passed on to the lowest neighbour. Terrain: swissALTI3D.' },
  snow: { label: 'SNOW, AS WATER', unit: 'mm', ramp: 'snow', marks: [0, 125, 500], at: (v) => Math.sqrt(v / 500), scale: 100, wet: 1, digits: 0, of: (f, c) => f.snow[c],
    how: 'Precipitation below about 1 °C stays as snow and melts by degree-days. Temperature: nearest long MeteoSwiss series, changed with height.' },
  latency: { label: 'ROUGH TIME UNTIL IT COMES OUT', unit: 'years', ramp: 'depth', marks: ['WEEKS', 'A YEAR', 'DECADES'], at: (v) => (Math.log10(Math.max(0.03, v)) + 1.5) / 3, scale: 1, wet: 1, digits: 2, slow: true,
    how: 'An estimate, not knowledge: length of the way to the next spring or wet hollow, divided by the speed that textbook values for conductivity and pores give. It can be wrong by a factor of ten. Use it to compare places. Only a tracer test shows the real time.' },
  suit: { label: 'WHERE HOLDING WATER HELPS', unit: 'points', ramp: 'suit', marks: ['LITTLE', '', 'MOST'], scale: 20, wet: 1, digits: 0, slow: true,
    how: 'Ranking inside the model from four things: water passes by, the ground takes it up, there is room above the groundwater, the slope is moderate. Mapped slides are left out (GeoCover). A first search, not a site report.' },
  geology: { label: 'GEOLOGY', kinds: true, how: 'Loose deposits and rock of GeoCover, swisstopo, sorted into classes of conductivity. It stays the same over time and in every design.' },
  cover: { label: 'LAND COVER', kinds: true, how: 'Area statistics of the Federal Statistical Office, one point every 100 m. A design can change it.' },
  plain: { label: 'TERRAIN ONLY', unit: 'm', scale: 3, wet: 0, digits: 2, how: 'swissALTI3D of swisstopo: 2 m heights for slopes, the height service for valleys, 0.5 m below drawn works. The difference shows what a design digs and fills.' }
};

/** How the other choices are calculated. */
export const HOW = {
  ground: Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, m.how])),
  chart: {
    springs: 'Sum of the daily flow of the chosen springs. A spring runs while water stands in the upper storey of the ground at its place. Springs: GeoCover. Orange points are yields reported by the municipality.',
    groundwater: 'All water stored in loose ground and rock, mean over the model, in mm. Only its changes mean something, the total depends on the assumed pores.',
    runoff: 'Surface water that leaves the model each day, as mm over its area.', deficit: 'Water plants would use but do not find in the soil, mean of 30 days. Demand after Oudin (2005).'
  },
  sheds: { springs: 'For every chosen spring the ground whose water arrives there.', all: 'Every stream above the chosen size gets its own area, from the fine terrain: swissALTI3D, one point every 5 m on slopes and 24 m in valleys.', none: 'No areas are drawn.' },
  shedKind: { under: 'Every point follows the slope of the calculated water in the upper storey until it meets a spring. As uncertain as that water level.', surface: 'Every point follows the steepest way over swissALTI3D; hollows are filled first (Barnes 2014).' },
  ahead: { none: 'The last day is yesterday.', last: 'Repeats the last hydrological year.', dry: 'Repeats the year with the driest tenth of rain since the series began.', average: 'Repeats the real year closest to the mean.', wet: 'Repeats a wet real year.', 2003: 'Repeats October 2002 to September 2003.', 2018: 'Repeats October 2017 to September 2018.', 2022: 'Repeats October 2021 to September 2022.' },
  climate: { now: 'Temperature and rain as measured.', two: 'Warming from Climate CH2025. The change of rain is an assumption.', three: 'Warming from Climate CH2025. The change of rain is an assumption.', own: 'Your own values.' },
  path: { trend: 'Linear trend of the MeteoSwiss series since 1981 for every season, continued. Rain only where the trend is beyond chance.', today: 'Real years since 1991 in a drawn order.', two: 'Climate CH2025, reached in 2050. Rain: assumption.', three: 'Climate CH2025, reached in 2100. Rain: assumption.' },
  compare: { design: 'Both versions get the same weather, so all of the difference comes from the design.', time: 'The land as it is at the shown date, minus the end of the measured weather.', both: 'The design at the shown date minus the land of today.', usual: 'The twelve months before the shown date minus the mean of all years in the timeline.' },
  pick: { captured: 'All springs marked as captured in GeoCover.', group: 'Captured springs of GeoCover between Feldis and Mutta. They need not be the same as the intakes of the village.', all: 'All springs of GeoCover.', one: 'The spring you clicked.' }
};
