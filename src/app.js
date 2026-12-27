import { View, COLOURS, PASTELS, SYMBOL, css, ramp, rampCss } from './view.js';
import { regions } from './regions.js';
import { catchments, allSheds, borders, snap, wayDown, groundPath, slopeOf } from './flow.js';
import { shapes, KIND } from './detail.js';
import { loadBuildings, loadNames } from './buildings.js';
import { recall, keep } from './store.js';
import { tips } from './tips.js';
import { toDWG } from './dwg.js';
import { EDGES, LAYERS, DEPTH, COVERS } from './sim.js';
import { loadSite, refineSite, closeUp, boxOf, goodCell, GEO_COLOUR } from './geo.js';
import { loadWeather, yearTable, future, averaged, projected, trends, CLIMATES, dayNumber, isoOf, hydroYear } from './weather.js';
import { makeHill, makeWeather } from './hill.js';
import { WORKS, RULES, applyWorks, sameGrid, designedFlow, contours, traits, ruleCells, latency, suitability, supply } from './design.js';
import { meanMap, summary, ascGrid } from './compare.js';
import { MAPS, HOW, firstWater } from './maps.js';
import { touchedCells } from './nest.js';
import { SiteMap, EXAMPLES } from './map.js';
import { surface, readBody, toSTL, toOBJ, to3DM } from './models.js';
import { zip, png, webm, mp4 } from './capture.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const COLUMNS = ['p', 't', 'melt', 'et', 'runoff', 'recharge', 'groundwater', 'snow', 'soil', 'springs', 'percolating', 'deficit', 'irrigation'];
const COL = Object.fromEntries(COLUMNS.map((k, i) => [k, i])), C = COLUMNS.length;
const COVER_COLOUR = [[0.87, 0.88, 0.71], [0.64, 0.74, 0.58], [0.77, 0.81, 0.62], [0.79, 0.77, 0.73], [0.81, 0.62, 0.56], [0.55, 0.71, 0.80]];
const NOW = [0.29, 0.51, 0.66], PLAN = [0.77, 0.54, 0.22], FONT = '"Geist Mono", ui-monospace, Menlo, monospace';
/** Yields the municipality of Domleschg reported for the Feldis supply in autumn 2026, m³ a day. */
const FELDIS = [['2026-09-01', 114], ['2026-09-30', 80]];

// ------------------------------------------------------------------- state

const state = {
  place: 'feldis', cell: 50,
  pick: 'captured', demand: 0, tank: 200, chart: 'springs',
  ahead: 'none', aheadYears: 2, climate: 'now', warming: 1.6, summerWarming: 2.1, summer: 95, winter: 105,
  horizon: '0', path: 'trend', seed: 1,
  compare: 'design', window: '10',
  depth: 1.5, spacing: 15, height: -2, cover: 1,
  rule: 'soil', share: 50, low: 0, high: 4000, spare: true,
  version: 'now', ground: 'normal', diff: false, opacity: 100, table: false, streams: true, above: true, below: false, dots: true, others: true, dryOnes: true, sheds: 'springs', shedKind: 'under', fills: true, borders: true, minArea: 0.5,
  contourLines: true, faces: false, drawn: false, ways: true, houses: true, names: true, secLine: true, snowy: true, showChart: true, showLegends: true, theme: 'paper',
  camera: 'perspective', exaggeration: 1, showSection: true, azimuth: 90, shift: 0, cut: false, stretch: 6,
  start: '2015', spin: 8, speed: 12,
  infiltration: 1, bypass: 10, fieldWater: 17, loose: 1, poresLoose: 20, rock: 1, poresRock: 3, decay: 50, leak: 1.2, weathered: 8, degreeDay: 3.8,
  coords: 'shifted', printSize: 200, printBase: 5, printScale: 1, filmWhat: 'one', filmWidth: '1920', filmBack: 'transparent', alpha: 'matte', ink: 'dark', imageWhat: 'one', imageWidth: '3840', imageBack: 'transparent', imageInk: 'dark',
  sectionHigh: 196, chartHigh: 122
};
let site = null, weather = null, run = null;  // run: weather the models use now
let runs = { now: null, plan: null, base: null }; // calculated versions; base: the land as it is on the small cells of the design
const control = () => (runs.base?.frames.length && (runs.base.ready || runs.base.frames.at(-1).day >= (shownFrame()?.day ?? Infinity)) ? runs.base : runs.now);
let ops = [], variants = [], parent = null, request = null;
let frame = 0, playing = false;
let variantKey = '';
let problem = '';                             // why the Swiss data is missing
let geo = null;                               // drainage, traits and view weights of the site shown
let chosen = null;                            // { kind: 'spring' | 'point', index, cell, x, y }
let masks = null, maps = {}, observed = [], why = null, sec = { x: 0, y: 0, half: null }, tool = null, draft = [], film = null, ticket = 0;
let town = { site: null, xyz: null, names: [] };  // buildings and names around
const zoom = { section: [0, 1], chart: [0, 1] };     // shown part of the section and of the time

let view; try { view = new View($('viewer')); } catch (e) { $('loadTitle').textContent = 'NO 3D IN THIS BROWSER'; $('loadList').textContent = 'The model needs WebGL. Switch on hardware acceleration in the settings of your browser, or use a current Chrome, Edge, Firefox or Safari.'; throw e; }

// ---------------------------------------------------------------- controls

const fields = {};

function number(panel, key, label, o) {
  const log = o.log;
  const id = 'c_' + key;
  const num = el('input', { id, type: 'number', className: 'numeric-input', step: 'any' });
  const range = el('input', { type: 'range', min: 0, max: 1000, step: 1, ariaLabel: label });
  const text = el('label', { htmlFor: id });
  const wrap = el('div', { className: 'control' }, el('div', { className: 'label-row' }, text, num), range);
  $(panel).append(wrap);
  const f = fields[key] = { wrap, min: o.min, max: o.max };
  const pos = (v) => 1000 * (log ? Math.log(v / f.min) / Math.log(f.max / f.min) : (v - f.min) / (f.max - f.min));
  const val = (p) => (log ? f.min * Math.pow(f.max / f.min, p / 1000) : f.min + ((f.max - f.min) * p) / 1000);
  f.unit = (u) => { text.textContent = label + (u ? ' ' + u : ''); };
  f.unit(o.unit);
  f.sync = () => { num.value = tidy(state[key] / (f.factor ?? 1)); range.value = pos(state[key]); };
  const set = (v, done) => {
    if (!Number.isFinite(v)) return f.sync();
    state[key] = Math.min(f.max, Math.max(f.min, v));
    f.sync();
    o.on?.(done);
  };
  range.addEventListener('input', () => { const v = val(+range.value); state[key] = o.round ? Math.round(v / o.round) * o.round : +v.toPrecision(3); num.value = tidy(state[key] / (f.factor ?? 1)); o.on?.(false); });
  range.addEventListener('change', () => o.on?.(true));
  num.addEventListener('change', () => set(+num.value * (f.factor ?? 1), true));
  return f;
}

function buttons(panel, ...list) {
  const row = el('div', { className: 'button-row' });
  for (const [text, on, id] of list) { const b = el('button', { type: 'button', textContent: text }); if (id) b.id = id; b.addEventListener('click', on); row.append(b); }
  $(panel).append(row);
}

function choice(panel, key, label, options, on) {
  const select = el('select', { id: 'c_' + key });
  for (const [v, t] of Object.entries(options)) select.append(el('option', { value: v, textContent: t }));
  const wrap = el('div', { className: 'control' }, el('div', { className: 'label-row' }, el('label', { htmlFor: select.id, textContent: label }), select));
  $(panel).append(wrap);
  select.addEventListener('change', () => { state[key] = select.value; on?.(true); });
  fields[key] = { wrap, select, sync: () => { select.value = state[key]; } };
}

function check(panel, key, label, on) {
  const box = el('input', { type: 'checkbox', id: 'c_' + key });
  const text = el('label', { htmlFor: box.id, textContent: label });
  const wrap = el('div', { className: 'control' }, el('div', { className: 'label-row check' }, box, text));
  $(panel).append(wrap);
  box.addEventListener('change', () => { state[key] = box.checked; on?.(true); });
  fields[key] = { wrap, text, sync: () => { box.checked = state[key]; } };
}

const note = (panel, id, text = '') => $(panel).append(el('div', { id, className: 'terrain-info', textContent: text }));
const title = (panel, text) => $(panel).append(el('div', { className: 'group-title', textContent: text }));

function tidy(v) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  return String(+v.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.1 ? 3 : 5));
}

function buildControls() {
  const redo = (done) => { if (done) calculate(); };
  const draw = () => redraw();

  // 1.1 Place
  buttons('panelPlace', ['CHOOSE A PLACE ON THE MAP', () => map.open(), 'mapButton']);
  choice('panelPlace', 'place', 'PLACE', { feldis: 'FELDIS · SLOPE', domleschg: 'DOMLESCHG · VALLEY', hill: 'SIMPLE HILLSIDE', own: 'OWN PLACE' }, () => { if (state.place === 'own') map.open(); else openPlace(state.place); });
  number('panelPlace', 'cell', 'CELL SIZE', { unit: 'm', min: 5, max: 300, log: true, on: (d) => { if (d && request) load({ ...request, cell: state.cell }, true); } });
  buttons('panelPlace', ['OPEN A DETAIL', () => setTool('detail'), 'detailButton'], ['BACK TO THE VALLEY', back, 'backButton']);
  note('panelPlace', 'siteNote');
  note('panelPlace', 'siteMore');

  // 1.2 Drought
  $('panelDrought').append(el('canvas', { id: 'years' }));
  note('panelDrought', 'yearNote');
  choice('panelDrought', 'pick', 'SPRINGS', { captured: 'ALL CAPTURED', group: 'ABOVE FELDIS', all: 'ALL SPRINGS', one: 'THE CLICKED ONE' }, () => { why = null; if (state.pick !== 'one') { chosen = masks = null; view.setPath([], 1); } redraw(); });
  buttons('panelDrought', ['WHY SO LITTLE WATER?', explain, 'whyButton']);
  note('panelDrought', 'whyNote');
  title('panelDrought', 'UPCOMING DROUGHTS');
  choice('panelDrought', 'ahead', 'WEATHER FROM NOW ON', { none: 'STOP TODAY', last: 'THE LAST YEAR AGAIN', dry: 'A DRY YEAR', average: 'AN AVERAGE YEAR', wet: 'A WET YEAR', 2003: 'THE YEAR 2003', 2018: 'THE YEAR 2018', 2022: 'THE YEAR 2022' }, (d) => { if (state.ahead !== 'none') state.horizon = '0'; redo(d); });
  number('panelDrought', 'aheadYears', 'REPEATED FOR', { unit: 'YEARS', min: 1, max: 6, round: 1, on: redo });
  choice('panelDrought', 'climate', 'CLIMATE', { now: 'AS MEASURED', two: '2 °C WARMER WORLD', three: '3 °C WARMER WORLD', own: 'OWN VALUES' }, () => { if (CLIMATES[state.climate]) Object.assign(state, CLIMATES[state.climate]); syncAll(); calculate(); });
  const own = (d) => { if (d) { state.climate = 'own'; syncAll(); calculate(); } };
  number('panelDrought', 'warming', 'WARMING, YEAR', { unit: '°C', min: 0, max: 6, round: 0.1, on: own });
  number('panelDrought', 'summerWarming', 'WARMING, SUMMER', { unit: '°C', min: 0, max: 8, round: 0.1, on: own });
  number('panelDrought', 'summer', 'RAIN IN SUMMER', { unit: '%', min: 40, max: 150, round: 5, on: own });
  number('panelDrought', 'winter', 'RAIN IN WINTER', { unit: '%', min: 40, max: 150, round: 5, on: own });
  note('panelDrought', 'climateNote');

  // 2.1 Maps of the ground
  choice('panelMaps', 'ground', 'GROUND SHOWS', Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, m.label])), () => { notes(); redraw(); });
  note('panelMaps', 'groundHow');
  choice('panelMaps', 'sheds', 'WATERSHEDS', { springs: 'OF THE CHOSEN SPRINGS', all: 'ALL IN THE AREA', none: 'HIDE' }, () => { notes(); redraw(); });
  note('panelMaps', 'shedsHow');
  check('panelMaps', 'ways', 'LINES ALONG THE WAY OF THE WATER', draw);
  choice('panelMaps', 'shedKind', 'WATER THAT FLOWS', { under: 'IN THE GROUND', surface: 'ON THE SURFACE' }, () => { notes(); redraw(); });
  number('panelMaps', 'minArea', 'WATERSHEDS LARGER THAN', { unit: 'km²', min: 0.02, max: 50, log: true, on: () => redraw() });
  choice('panelMaps', 'chart', 'CHART SHOWS', { springs: 'YIELD OF THE SPRINGS', groundwater: 'STORED GROUNDWATER', runoff: 'RUNOFF', deficit: 'WATER PLANTS LACK' }, () => { notes(); redraw(); });
  note('panelMaps', 'chartHow');
  note('panelMaps', 'mapNote', 'Click any point in the model: the blue line shows where rain on the surface runs, the plum line where the water in the ground goes and comes out.');

  // 2.2 Projection
  choice('panelFuture', 'horizon', 'CALCULATE UNTIL', { 0: 'TODAY', 2050: '2050', 2075: '2075', 2100: '2100', 2126: '2126 · 100 YEARS' }, () => {
    // A climate needs thirty years on both sides of a comparison.
    if (state.horizon !== '0') { state.ahead = 'none'; if (+state.start > 1990) state.start = '1990'; state.window = '30'; } else { state.start = '2015'; state.window = '10'; }
    goal = null; calculate();
  });
  choice('panelFuture', 'path', 'CLIMATE', { trend: 'MEASURED TREND CONTINUES', today: 'STAYS AS IT IS TODAY', two: '2 °C WARMER WORLD', three: '3 °C WARMER WORLD' }, redo);
  number('panelFuture', 'seed', 'ORDER OF THE YEARS, NO.', { min: 1, max: 20, round: 1, on: redo });
  note('panelFuture', 'futureNote');
  $('panelFuture').append(el('div', { id: 'futureTable' }));

  // 2.3 Difference maps
  choice('panelCompare', 'compare', 'COMPARE', { design: 'DESIGN − AS IT IS, SAME DATE', time: 'SHOWN DATE − TODAY, AS IT IS', both: 'DESIGN AT SHOWN DATE − AS IT IS TODAY', usual: 'SHOWN 12 MONTHS − MEAN OF ALL YEARS' }, () => setMode('diff'));
  note('panelCompare', 'compareWhat');
  choice('panelCompare', 'window', 'MEAN OF', { 0: 'THE SHOWN STATE', 1: 'ONE YEAR', 10: 'TEN YEARS', 30: 'THIRTY YEARS' }, () => setMode('diff'));
  note('panelCompare', 'compareNote');

  // 2.4 Section
  number('panelSection', 'azimuth', 'ROTATE, DIRECTION', { unit: '°', min: 0, max: 359, round: 1, on: () => sectionChanged() });
  number('panelSection', 'shift', 'MOVE SIDEWAYS', { unit: '%', min: -70, max: 70, round: 1, on: () => { moveSection(); sectionChanged(); } });
  buttons('panelSection', ['DRAW A NEW LINE', () => setTool('section'), 'sectionButton'], ['FULL LENGTH', () => { sec.half = null; sectionChanged(); }]);
  buttons('panelSection', ['WEST – EAST', () => { state.azimuth = 90; sec.half = null; sectionChanged(); }], ['SOUTH – NORTH', () => { state.azimuth = 0; sec.half = null; sectionChanged(); }]);
  buttons('panelSection', ['ZOOM IN', () => zoomBy('section', 0.5, 0.5)], ['WHOLE SECTION', () => resetZoom('section')]);
  number('panelSection', 'stretch', 'DEPTH IN THE PICTURE ×', { min: 1, max: 20, round: 1, on: draw });
  check('panelSection', 'cut', 'CUT THE MODEL OPEN ALONG IT', () => { cut(); redraw(); });
  buttons('panelSection', ['SECTION AS DWG', exportSection]);
  note('panelSection', 'sectionNote', 'In the model, drag the middle handle to move the line and an end handle to turn or shorten it.');

  // 2.5 Supply
  number('panelSupply', 'demand', 'DEMAND', { unit: 'm³ / DAY', min: 0, max: 5000, round: 1, on: draw });
  number('panelSupply', 'tank', 'STORAGE', { unit: 'm³', min: 0, max: 100000, round: 10, on: draw });
  note('panelSupply', 'supplyNote');
  title('panelSupply', 'MEASURED YIELD');
  buttons('panelSupply', ['LOAD CSV', () => $('yieldInput').click()], ['CLEAR', () => { observed = []; redraw(); }]);

  // 3.1 Draw
  const grid = el('div', { className: 'tool-grid' });
  for (const [key, t] of Object.entries(WORKS)) {
    const b = el('button', { type: 'button' }); b.append(el('i'), t.label); b.dataset.tip = t.hint; b.firstChild.style.background = css(t.colour);
    b.addEventListener('click', () => setTool(tool === key ? null : key)); t.button = b; grid.append(b);
  }
  $('panelDraw').append(grid);
  note('panelDraw', 'toolNote');
  number('panelDraw', 'depth', 'DEPTH', { unit: 'm', min: 0.1, max: 60, log: true });
  number('panelDraw', 'spacing', 'DISTANCE BETWEEN LINES', { unit: 'm', min: 3, max: 100, log: true });
  number('panelDraw', 'height', 'HEIGHT', { unit: 'm', min: -20, max: 20, round: 0.1 });
  choice('panelDraw', 'cover', 'LAND COVER', Object.fromEntries(COVERS.slice(0, 5).map((c, i) => [i, c.name.toUpperCase()])));
  buttons('panelDraw', ['LOAD SHAPED TERRAIN', () => $('bodyInput').click()]);

  // 3.2 Strategy
  choice('panelStrategy', 'rule', 'STRATEGY', Object.fromEntries(Object.entries(RULES).map(([k, r]) => [k, r.label])), draw);
  number('panelStrategy', 'share', 'SHARE OF SUITABLE LAND', { unit: '%', min: 5, max: 100, round: 5, on: draw });
  number('panelStrategy', 'low', 'FROM', { unit: 'm.ü.M.', min: 0, max: 4500, round: 10, on: draw });
  number('panelStrategy', 'high', 'UP TO', { unit: 'm.ü.M.', min: 0, max: 4500, round: 10, on: draw });
  check('panelStrategy', 'spare', 'LEAVE OUT MAPPED SLIDES', draw);
  note('panelStrategy', 'ruleNote');
  buttons('panelStrategy', ['ADD STRATEGY', () => addWork({ type: 'rule', rule: state.rule, share: state.share, low: state.low, high: state.high, spare: state.spare })], ['WHERE DOES IT HELP?', () => { state.ground = state.ground === 'suit' ? 'normal' : 'suit'; syncAll(); }, 'suitButton']);

  // 3.3 Works and variants
  $('panelWorks').append(el('div', { id: 'works', className: 'works' }));
  buttons('panelWorks', ['UNDO', () => { ops.pop(); worksChanged(); }, 'undoButton'], ['CLEAR', () => { ops = []; worksChanged(); }, 'clearButton']);
  buttons('panelWorks', ['SAVE AS VARIANT', saveVariant, 'variantButton']);
  $('panelWorks').append(el('div', { id: 'variants' }));
  note('panelWorks', 'designNote');

  // 4 Appearance
  title('panelLook', 'WATER');
  check('panelLook', 'streams', 'STREAMS', draw);
  check('panelLook', 'above', 'MOVING WATER ON THE SURFACE', draw);
  check('panelLook', 'below', 'MOVING WATER IN THE GROUND', draw);
  check('panelLook', 'table', 'WATER TABLE AS A SURFACE', draw);
  check('panelLook', 'snowy', 'SNOW COVER', draw);
  title('panelLook', 'SPRINGS AND WATERSHEDS');
  check('panelLook', 'dots', 'CHOSEN SPRINGS', draw);
  check('panelLook', 'others', 'OTHER SPRINGS', draw);
  check('panelLook', 'dryOnes', 'DRY SPRINGS', draw);
  check('panelLook', 'fills', 'WATERSHEDS AS SURFACES', draw);
  check('panelLook', 'borders', 'BORDERS OF THE WATERSHEDS', draw);
  title('panelLook', 'ORIENTATION');
  check('panelLook', 'houses', 'BUILDINGS', draw);
  check('panelLook', 'names', 'NAMES OF PLACES', draw);
  title('panelLook', 'GROUND');
  number('panelLook', 'opacity', 'GROUND OPACITY', { unit: '%', min: 0, max: 100, round: 5, on: draw });
  check('panelLook', 'contourLines', 'CONTOUR LINES', draw);
  check('panelLook', 'faces', 'CUT FACES OF THE BLOCK', draw);
  check('panelLook', 'drawn', 'OUTLINES OF THE WORKS', () => { drawWorks(); redraw(); });
  check('panelLook', 'secLine', 'SECTION LINE', draw);
  title('panelLook', 'PICTURE');
  check('panelLook', 'showSection', 'SECTION PANEL', () => { layout(); redraw(); });
  check('panelLook', 'showChart', 'CHART PANEL', () => { layout(); redraw(); });
  check('panelLook', 'showLegends', 'LEGENDS', () => { layout(); redraw(); });
  choice('panelLook', 'theme', 'BACKGROUND', { paper: 'PAPER', dark: 'DARK' }, () => { layout(); redraw(); });
  choice('panelLook', 'camera', 'VIEW', { perspective: 'PERSPECTIVE', top: 'TOP VIEW, ORTHOGRAPHIC' }, () => { layout(); fit(); });
  number('panelLook', 'exaggeration', 'HEIGHTS ×', { min: 0.5, max: 4, round: 0.1, on: () => { view.exaggeration = state.exaggeration; view.raise(); if (geo.fl) view.buildStreams(geo.fl.channels); view.buildContours(view.valid); drops.frame = null; overlayKey = ''; drawWorks(); redraw(); } });

  // 5.1 Weather and time
  choice('panelTime', 'start', 'START IN', Object.fromEntries([1972, 1980, 1990, 2000, 2005, 2010, 2015, 2018, 2020, 2023].map((y) => [y, y])), redo);
  number('panelTime', 'spin', 'YEARS BEFORE THE START', { min: 1, max: 30, round: 1, on: redo });
  number('panelTime', 'speed', 'PLAYBACK', { unit: 'WEEKS / s', min: 1, max: 60, log: true });
  note('panelTime', 'weatherNote');

  // 5.2 Ground
  number('panelGround', 'infiltration', 'INFILTRATION CAPACITY ×', { min: 0.05, max: 5, log: true, on: redo });
  number('panelGround', 'fieldWater', 'WATER THE SOIL HOLDS FOR PLANTS', { unit: '%', min: 4, max: 30, round: 1, on: redo });
  number('panelGround', 'bypass', 'THROUGH CRACKS PAST THE ROOTS', { unit: '%', min: 0, max: 60, round: 1, on: redo });
  number('panelGround', 'loose', 'CONDUCTIVITY, LOOSE GROUND ×', { min: 0.05, max: 20, log: true, on: redo });
  number('panelGround', 'poresLoose', 'PORES, LOOSE GROUND', { unit: '%', min: 2, max: 35, round: 1, on: redo });
  number('panelGround', 'rock', 'CONDUCTIVITY, ROCK ×', { min: 0.05, max: 20, log: true, on: redo });
  number('panelGround', 'poresRock', 'PORES AND CRACKS, ROCK', { unit: '%', min: 0.3, max: 15, round: 0.1, on: redo });
  number('panelGround', 'weathered', 'JOINTED TOP OF THE ROCK', { unit: 'm', min: 0, max: 40, round: 1, on: redo });
  number('panelGround', 'leak', 'LOSS INTO THE DEEP ROCK', { unit: '%', min: 0.1, max: 30, log: true, on: redo });
  number('panelGround', 'decay', 'ROCK TIGHTENS WITHIN', { unit: 'm', min: 5, max: 200, round: 1, on: redo });
  number('panelGround', 'degreeDay', 'SNOW MELT', { unit: 'mm PER °C AND DAY', min: 1, max: 8, round: 0.1, on: redo });
  buttons('panelGround', ['DEFAULT VALUES', () => { Object.assign(state, { infiltration: 1, bypass: 10, fieldWater: 17, loose: 1, poresLoose: 20, rock: 1, poresRock: 3, decay: 50, leak: 1.2, weathered: 8, degreeDay: 3.8 }); syncAll(); calculate(); }]);

  // 6.1 Models and drawings
  choice('panelExport', 'coords', 'COORDINATES', { local: 'LOCAL', shifted: 'LV95 MINUS A ROUND NUMBER', lv95: 'LV95' }, notes);
  note('panelExport', 'coordNote');
  buttons('panelExport', ['3DM FOR RHINO', () => exportModel('3dm')], ['OBJ', () => exportModel('obj')]);
  buttons('panelExport', ['SECTION AS DWG', exportSection], ['TABLE AS CSV', exportTable]);
  buttons('panelExport', ['DIFFERENCE FOR GIS (ASC)', exportDifference]);
  title('panelExport', '3D PRINT');
  number('panelExport', 'printSize', 'LONGER SIDE', { unit: 'mm', min: 40, max: 1000, round: 5 });
  number('panelExport', 'printBase', 'BASE', { unit: 'mm', min: 1, max: 50, round: 1 });
  number('panelExport', 'printScale', 'HEIGHTS ×', { min: 0.5, max: 5, round: 0.1 });
  buttons('panelExport', ['STL FOR 3D PRINT', () => exportModel('stl')]);

  // 6.2 Film, 6.3 images
  const what = { one: 'WHOLE PICTURE', view: '3D VIEW', section: 'SECTION', chart: 'CHART', both: 'EACH IN ITS OWN FILE' }, wide = { screen: 'AS ON SCREEN', 1920: '1920 px', 3840: '3840 px' }, ink = { dark: 'DARK', light: 'LIGHT' }, behind = { transparent: 'TRANSPARENT', black: 'BLACK', white: 'WHITE', paper: 'PAPER' };
  choice('panelFilm', 'filmWhat', 'CAPTURE', what);
  choice('panelFilm', 'filmWidth', 'WIDTH', wide);
  choice('panelFilm', 'filmBack', 'BACKGROUND', behind, notes);
  choice('panelFilm', 'alpha', 'TRANSPARENCY AS', { matte: 'MP4 H.265 + MATTE FILM', webm: 'WEBM, ONE FILE', png: 'PNG SEQUENCE' }, notes);
  choice('panelFilm', 'ink', 'LINES AND TEXT', ink);
  buttons('panelFilm', ['RECORD', record, 'recordButton']);
  note('panelFilm', 'filmNote');
  choice('panelImages', 'imageWhat', 'CAPTURE', what);
  choice('panelImages', 'imageWidth', 'WIDTH', wide);
  choice('panelImages', 'imageBack', 'BACKGROUND', behind, notes);
  choice('panelImages', 'imageInk', 'LINES AND TEXT', ink);
  buttons('panelImages', ['SAVE PNG', saveImages], ['DIFFERENCE MAP', mapImage]);
  note('panelImages', 'imageNote', 'Hide what you do not need under 4 APPEARANCE first.');
}

// ------------------------------------------------------------------- place

async function openPlace(name) {
  if (name === 'hill') {
    ticket++; stopRuns(); loading(null); town.load?.stop(); town = { site: null, xyz: null, names: [] };
    parent = null; request = null; ops = []; site = makeHill(); weather = makeWeather();
    Object.assign(state, { cell: site.dx, low: 0, high: 4000, start: '2015' });
    opened(true); return;
  }
  const x = EXAMPLES[name === 'domleschg' ? 'DOMLESCHG AND HEINZENBERG · WHOLE VALLEY' : 'FELDIS / VEULDEN'];
  parent = null; ops = [];
  await load({ polygon: x.polygon, cell: x.cell, name });
}

/** Coordinates of works belong to a model; keep them in place when the model changes. */
const moved = (list, from, to) => list.map((o) => {
  const dx = from.E - to.E, dy = from.N - to.N;
  if (o.points) return { ...o, points: o.points.map(([x, y]) => [x + dx, y + dy]) };
  if (o.triangles) return { ...o, triangles: o.triangles.map((v, i) => v + [dx, dy, 0][i % 3]) };
  return { ...o };
});

async function load(req, stay = false) {
  const id = ++ticket, old = site, mine = () => id === ticket, part = {};
  stopRuns(); setPlaying(false); setStatus('LOADING');
  const step = (name, share = 1) => { if (!mine()) return; part[name.split(' ')[0]] = [name, share]; loading(req, part); };
  try {
    const key = 'site 3 ' + JSON.stringify([req.polygon, req.cell]);
    let s = await recall(key, 24 * 60); if (!mine()) return;
    if (!s) {
      loading(req, part);
      s = await loadSite(req, step, (g) => { if (mine() && !stay) preview(g); }); if (!mine()) return;
      if (!s.missing.length) keep(key, s);
    }
    const [e0, n0, e1, n1] = boxOf(req.polygon), near = s.springs.filter((q) => q.captured), l = near.length ? near : s.springs;
    const z = l.length ? l.reduce((a, q) => a + q.z, 0) / l.length : s.z.reduce((a, v) => a + v, 0) / s.z.length, at = [(e0 + e1) / 2, (n0 + n1) / 2, z].map(Math.round), wkey = 'weather 2 ' + at.join();
    let w = await recall(wkey, 10); if (!mine()) return;
    if (!w) { step('WEATHER', 0.3); w = await loadWeather(...at, (t) => step('WEATHER', 0.6)); if (!mine()) return; keep(wkey, w); }
    if (stay && old) ops = moved(ops, old, s);
    problem = ''; site = s; weather = w; request = req; state.cell = s.dx; state.place = req.name ?? 'own';
    opened(!stay, old); loading(null); around(s, key); closer(s, key);
  } catch (e) {
    console.error(e);
    if (!mine()) return;
    loading(null);
    if (!site) { state.place = 'hill'; problem = e.message; await openPlace('hill'); } else { setStatus('ERROR · ' + e.message); if (!geo) rebuildGeo(); syncAll(); }
  }
}

/** What is being read, on a card over the model. */
function loading(req, part = {}) {
  $('loading').classList.toggle('hidden', !req); if (!req) return;
  $('loadTitle').textContent = { feldis: 'FELDIS / VEULDEN', domleschg: 'DOMLESCHG' }[req.name] ?? 'NEW PLACE';
  const names = { TERRAIN: 'Terrain', GEOLOGY: 'Rock, deposits, springs, land cover', WEATHER: 'Rain and temperature since the 1970s' }, share = (k) => part[k]?.[1] ?? 0;
  $('loadList').replaceChildren(...Object.entries(names).map(([k, t]) => el('div', { className: share(k) >= 1 ? 'done' : share(k) > 0 ? 'now' : '' }, el('span', { textContent: t }), el('span', { textContent: share(k) >= 1 ? '✓' : share(k) > 0 ? Math.round(100 * share(k)) + ' %' : '' }))));
  $('loadBar').style.width = 100 * (0.55 * share('TERRAIN') + 0.25 * share('GEOLOGY') + 0.2 * share('WEATHER')) + '%';
}

/** The bare terrain, while everything else is still on its way. */
let early = false;
function preview(g) {
  early = true; document.body.classList.add('bare'); town.load?.stop(); town = { site: null, xyz: null, names: [] }; geo = null; chosen = masks = null; asking = null; overlayKey = ''; view.exaggeration = state.exaggeration; view.build({ ...g, springs: [], drops: 6000 }); view.buildContours(g.valid); view.skirt.visible = view.table.visible = false; labels(true); fit(); rise();
}
/** The land grows out of the paper once. */
let risen = 0;
function rise() { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; risen = performance.now(); view.group.scale.y = 0.02; }
function rising(now) { if (!risen) return; const t = Math.min(1, (now - risen) / 1100); view.group.scale.y = 0.02 + 0.98 * (1 - (1 - t) ** 3); view.dirty = true; if (t === 1) risen = 0; }

/** Buildings and names, read after the model is there. */
async function around(s, key) {
  town.load?.stop(); town = { site: s, xyz: null, names: [] }; view.setHouses(null); labels(true); const T = town, F = s.fine;
  const ground = (x, y) => { const i = Math.floor(x / F.dx), j = Math.floor(y / F.dx), c = (((i / F.fold) | 0) + ((j / F.fold) | 0) * s.nx); return i < 0 || j < 0 || i >= F.nx || j >= F.ny || !s.inside[c] ? NaN : F.z[i + j * F.nx]; };
  recall('names ' + key, 24 * 60).then(async (n) => { n ??= await loadNames(s).then((v) => { keep('names ' + key, v); return v; }); if (town === T) { T.names = n; labels(true); redraw(); } }).catch((e) => console.warn(e));
  try {
    let h = await recall('houses ' + key, 24 * 60); if (town !== T) return;
    if (!h) { T.load = loadBuildings(s, ground); h = await T.load.ready; if (h.count) keep('houses ' + key, h); }
    if (town !== T) return; T.xyz = h.xyz; T.count = h.count; view.setHouses(h.xyz); redraw(); notes();
  } catch (e) { console.warn('buildings', e); }
}

/** A valley starts with coarse heights; closer ones follow and sharpen terrain and watersheds. */
async function closer(s, key) {
  if (s.dx < 75 || s.close) return;
  try {
    const r = await refineSite(s, (f) => { if (site === s) $('siteMore').textContent = `Reading closer heights for exact watersheds: ${Math.round(100 * f)} %.`; }); if (!r) return;
    s.flow = r.flow; s.fine = { ...s.fine, z: r.fine }; s.close = true; if (!s.missing.length) keep(key, s); if (site !== s) return;
    if (runs.plan && ops.length) runs.plan.site.fine = applyWorks(s, ops).fine;
    $('siteMore').textContent = ''; geo = null; rebuildGeo(); redraw();
  } catch (e) { console.warn('closer heights', e); if (site === s) $('siteMore').textContent = ''; }
}

function opened(fresh, old = null) {
  resetZoom('section'); resetZoom('chart');
  chosen = null; masks = null; maps = {}; why = null; frame = 0; overlayKey = ''; geo = null; goal = null; runs = { now: null, plan: null, base: null };
  variants = []; // figures of another area or cell size cannot be compared
  if (fresh) { observed = state.place === 'feldis' ? FELDIS.map(([d, v]) => [dayNumber(d), v]) : []; state.pick = state.place === 'feldis' ? 'group' : site.springs.some((s) => s.captured) ? 'captured' : 'all'; state.demand = 0; }
  if (state.pick === 'one' || (state.pick === 'group' && state.place !== 'feldis')) state.pick = 'captured';
  let lo = Infinity, hi = -Infinity; for (let c = 0; c < site.z.length; c++) if (site.inside[c]) { lo = Math.min(lo, site.z[c]); hi = Math.max(hi, site.z[c]); }
  site.lo = lo; site.hi = hi;
  if (fresh) { state.low = Math.floor(lo / 10) * 10; state.high = Math.ceil(hi / 10) * 10; state.minArea = +Math.max(0.05, (site.nx * site.ny * site.dx ** 2) / 4e7).toPrecision(2); }
  const group = groupSprings();
  if (old && !fresh) { sec.x += old.E - site.E; sec.y += old.N - site.N; }
  if (fresh || !insideAt(sec.x, sec.y)) {
    const mean = (k, o) => group.reduce((a, i) => a + site.springs[i][k] - o, 0) / group.length;
    sec = { x: 0.5 * site.nx * site.dx, y: group.length ? mean('n', site.N) : 0.5 * site.ny * site.dx, half: null }; state.azimuth = 90;
  }
  syncShift();
  state.version = 'now';
  rebuildGeo(); if (!early) { fit(); if (fresh) rise(); } early = false; syncAll(); calculate(true);
}

/** Two corners in the valley become a model of their own with finer cells. */
function openDetail(a, b) {
  const E = site.E, N = site.N, p = [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]];
  const w = p[1][0] - p[0][0], h = p[1][1] - p[0][1];
  if (!request) { setStatus('THE SIMPLE HILLSIDE HAS NO FINER DATA'); return; }
  if (Math.min(w, h) < 200) { setStatus('THIS AREA IS TOO SMALL'); return; }
  parent = { request, back: parent };
  const [[x0, y0], [x1, y1]] = p.map(([x, y]) => [Math.round(x + E), Math.round(y + N)]);
  load({ polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], cell: Math.min(site.dx, goodCell(w * h)) }, true);
}
function back() { if (!parent) return; const p = parent; parent = p.back; load(p.request, true); }

// ------------------------------------------------------------- calculation

const params = () => ({ infiltration: state.infiltration, bypass: state.bypass / 100, fieldWater: state.fieldWater / 100, loose: state.loose, poresLoose: state.poresLoose / 100, rock: state.rock, poresRock: state.poresRock / 100, decay: state.decay, leak: state.leak / 100, weathered: state.weathered, degreeDay: state.degreeDay / 1000 });
const climate = () => (state.climate === 'now' ? null : { warming: state.warming, summerWarming: state.summerWarming, summer: state.summer, winter: state.winter });

function stopRuns() { for (const k of ['now', 'plan', 'base']) runs[k]?.worker?.terminate(); for (const w of why?.workers ?? []) w.terminate(); if (why?.workers?.length) { why = null; $('whyButton').disabled = false; } }

function calculate(both = true) {
  if (!site || !weather) return;
  const key = [state.ahead, state.aheadYears, state.climate, state.warming, state.summerWarming, state.summer, state.winter, state.horizon, state.path, state.seed, state.start, state.spin, ...Object.values(params())].join();
  if (key !== variantKey) { variants = []; variantKey = key; } // figures under other weather or ground cannot be compared
  run = state.horizon !== '0' ? projected(weather, +state.horizon, state.path, state.seed) : state.ahead === 'none' ? { ...weather, measured: weather.to } : future(weather, state.ahead, state.aheadYears, climate());
  why?.workers?.forEach((w) => w.terminate()); why = null; $('whyButton').disabled = false; $('whyNote').replaceChildren();
  const at = shownFrame()?.day; if (at !== undefined) goal = at;
  if (both) begin('now', site);
  if (ops.length) plan(); else { planned++; runs.plan?.worker?.terminate(); runs.base?.worker?.terminate(); runs.plan = runs.base = null; if (state.version === 'plan') { state.version = 'now'; rebuildGeo(); } }
  syncAll();
}

/** Reads the terrain of half a metre below the works, then calculates the design. */
let planned = 0; const nearby = { site: null, known: null, close: null };
async function plan() {
  const mine = ++planned, S = site, id = ticket; if (nearby.site !== S) Object.assign(nearby, { site: S, known: new Map(), close: null });
  if (!S.invented) try { nearby.close = await closeUp(S, touchedCells(S, ops), nearby.known, (f) => { if (mine === planned) setStatus(`READING TERRAIN AT 0.5 m · ${Math.round(100 * f)} %`); }); } catch (e) { console.warn('close terrain', e); }
  // It starts from the state of the land as it is on that day.
  while (mine === planned && id === ticket && ops.length && runs.now?.worker && !runs.now.state) await new Promise((r) => setTimeout(r, 200));
  if (mine !== planned || id !== ticket || !ops.length) return;
  const bare = sameGrid(S, ops, nearby.close); runs.base?.worker?.terminate(); runs.base = null;
  begin('plan', applyWorks(S, ops, nearby.close)); if (bare) begin('base', bare); if (state.version === 'plan') { rebuildGeo(); syncAll(); } else notes();
}
const firstDay = () => Math.max(weather.from + 366, dayNumber(`${state.start}-01-01`));
const slim = (s) => ({ nx: s.nx, ny: s.ny, dx: s.dx, z: s.z, inside: s.inside, cover: s.cover, thickness: s.thickness, kLoose: s.kLoose, kRock: s.kRock, sun: s.sun, springs: s.springs, design: s.design, nest: s.nest });
const slimWeather = (w) => ({ from: w.from, to: w.to, p: w.p, t: w.t, zp: w.zp, zt: w.zt, gradient: w.gradient });

function begin(name, s) {
  runs[name]?.worker?.terminate();
  const from = firstDay(), total = run.to - from + 1;
  // As many states as fit into about 220 MB.
  const every = Math.max(7, Math.ceil((total * s.z.length * (s.nest ? 1 + s.nest.z.length / s.z.length : 1) * (22 + LAYERS)) / 3.2e8));
  const r = runs[name] = { site: s, from, every, total, frames: [], days: new Float32Array(total * C), flows: new Float32Array(total * s.springs.length), n: 0, done: 0, ready: false };
  const id = ticket;
  r.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  r.worker.onerror = (e) => setStatus('ERROR · ' + e.message);
  r.worker.onmessage = ({ data }) => {
    if (id !== ticket || runs[name] !== r) return;
    if (data.type === 'error') { setStatus('ERROR · ' + data.message); return; }
    if (data.type === 'end') { r.ready = true; r.done = 1; r.fine = data.fine; r.worker.terminate(); r.worker = null; maps = {}; if (!runs.now?.worker && !runs.plan?.worker && !runs.base?.worker) finished(); redraw(); return; }
    if (data.type === 'state') { r.state = data.state; return; }
    r.done = data.done;
    if (data.type === 'frame') {
      const f = data.frame;
      r.days.set(f.days, r.n * C); r.flows.set(f.flows, r.n * s.springs.length); r.n += f.days.length / C;
      delete f.days; delete f.flows; r.frames.push(f);
      // Stay at the date that was shown before the calculation.
      if (r === shownRun() && !playing) frame = Math.max(0, r.frames.findLastIndex((q) => q.day <= (goal ?? run.measured) + 3));
      if (r === shownRun()) { const t = $('timeline'); t.max = Math.max(0, r.frames.length - 1); t.disabled = r.frames.length < 2; t.value = frame; }
      if (performance.now() - drawn > 400) { drawn = performance.now(); redraw(); }
    }
    const done = Math.min(...['now', 'plan', 'base'].filter((k) => runs[k]).map((k) => runs[k].done)); setStatus(`CALCULATING ${Math.round(100 * done)} %`); $('progress').style.width = 100 * done + '%'; $('progress').classList.remove('hidden');
  };
  r.worker.postMessage({ site: slim(s), params: params(), w: slimWeather(run), from, spin: state.spin, every, share: name === 'now', state: name !== 'now' ? runs.now?.state ?? null : null }); // a design is built on the first shown day
}
let drawn = 0;
let goal = null; // date to return to
function finished() { $('progress').classList.add('hidden'); setStatus(playing ? 'RUNNING' : 'READY'); notes(); }

/** Repeats the last dry stretch with average weather to see what the drought is made of. */
function explain() {
  const base = runs.now;
  if (!base?.ready) { setStatus('WAIT UNTIL THE CALCULATION IS READY'); return; }
  const F = base.frames[frame] ?? base.frames.at(-1), date = Math.min(F.day, run.measured), a = dayNumber(`${hydroYear(date) - 1 - (hydroYear(date) > hydroYear(date - 150) ? 1 : 0)}-10-01`);
  const cases = { rain: { rain: true, warmth: false }, warmth: { rain: false, warmth: true }, both: { rain: true, warmth: true } };
  why?.workers?.forEach((w) => w.terminate());
  const mine = why = { from: a, date, result: {}, workers: [] };
  $('whyButton').disabled = true; $('whyNote').textContent = 'Repeating the time since ' + dateText(a) + ' with average weather …';
  const from = Math.max(firstDay(), a - 30);
  for (const [k, o] of Object.entries(cases)) {
    const w = { ...slimWeather(averaged(run, a, date, o)), to: Math.min(date, run.to) }, wk = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    mine.workers.push(wk);
    const flows = [];
    wk.onmessage = ({ data }) => {
      if (why !== mine) return;
      if (data.type === 'frame') flows.push(data.frame.flows);
      if (data.type === 'error') $('whyNote').textContent = data.message;
      if (data.type !== 'end') return;
      wk.terminate(); mine.workers = mine.workers.filter((x) => x !== wk);
      const all = new Float32Array(flows.reduce((s, f) => s + f.length, 0)); let q = 0; for (const f of flows) { all.set(f, q); q += f.length; }
      mine.result[k] = { from, flows: all };
      if (Object.keys(mine.result).length === 3) { mine.done = true; $('whyButton').disabled = false; redraw(); }
    };
    wk.postMessage({ site: slim(site), params: params(), w, from, spin: Math.max(2, (from - firstDay()) / 365.25 + state.spin), every: 30, frames: false, ...(base.state ? { state: base.state, since: firstDay() } : {}) });
  }
}

// ----------------------------------------------------------------- springs

const inGroup = (s) => s.captured && !s.work && s.e > 2752900 && s.e < 2754800 && s.n > 1184200 && s.n < 1185800;
const groupSprings = (s = site) => s.springs.map((_, i) => i).filter((i) => inGroup(s.springs[i]));
function picked(s = site) {
  const all = s.springs.map((_, i) => i), P = state.pick;
  if (P === 'one') return chosen?.kind === 'spring' ? [chosen.index] : [];
  if (P === 'group') return [...groupSprings(s), ...all.filter((i) => s.springs[i].kind === 'intake')];
  return all.filter((i) => s.springs[i].kind !== 'ditch' && (P === 'all' || s.springs[i].captured));
}
const pickName = () => ({ captured: 'CAPTURED SPRINGS', group: 'CAPTURED SPRINGS ABOVE FELDIS', all: 'ALL SPRINGS', one: chosen?.kind === 'spring' ? springName(chosen.index) : 'CLICK A SPRING' }[state.pick]);
const springName = (i) => { const s = runs.plan?.site.springs[i] ?? site.springs[i]; return s.kind === 'intake' ? 'NEW INTAKE' : `SPRING ${s.id}${s.captured ? ' · CAPTURED' : ''} · ${Math.round(s.z)} m`; };

/** Yield of the chosen springs per day, m³. */
function yieldOf(r, list = picked(r.site)) {
  const ns = r.site.springs.length, key = list.join() + '|' + r.n;
  if (r.yieldKey === key) return r.yield;
  const out = new Float32Array(r.n);
  for (let d = 0; d < r.n; d++) { let s = 0; for (const i of list) s += r.flows[d * ns + i]; out[d] = s; }
  r.yieldKey = key; r.yield = out;
  return out;
}
const meanOf = (a, i0, i1) => { let s = 0, n = 0; for (let i = Math.max(0, i0); i <= Math.min(a.length - 1, i1); i++) { s += a[i]; n++; } return n ? s / n : NaN; };

// ----------------------------------------------------------------- drawing

/** While a design is still being calculated, the water of the land as it is stands in for it. */
const shownRun = () => { const r = runs[state.version]; return r?.frames.length && (r === runs.now || r.ready || r.frames.at(-1).day >= (goal ?? run.measured)) ? r : runs.now; };
const shownFrame = () => { const r = shownRun(); return r?.frames[Math.min(frame, r.frames.length - 1)]; };
let pending = false;
const redraw = () => { pending = true; };

/** Upper storey and small cells of a version. */
function storeys(s) {
  const n = s.nx * s.ny, N = s.nest, H = new Float32Array(n + (N?.z.length ?? 0)); for (let c = 0; c < n; c++) H[c] = s.thickness[c] + state.weathered; if (N) for (let q = 0; q < N.z.length; q++) H[n + q] = N.thickness[q] + state.weathered;
  let subs = null; if (N) { subs = new Map(); for (let q = 0; q < N.z.length; q++) subs.set(N.sx[q] + N.sy[q] * s.nx * N.q, n + q); }
  return { H, subOf: (x, y) => (N ? subs.get(Math.floor(x / N.g) + Math.floor(y / N.g) * s.nx * N.q) ?? -1 : -1) };
}
/** Everything that depends on the terrain of the version shown. */
function rebuildGeo() {
  const s = state.version === 'plan' && runs.plan ? runs.plan.site : site;
  if (geo?.site === s) return;
  const T = traits(s), F = s.fine, valid = new Uint8Array(F.nx * F.ny);
  const cellOf = (c) => (((c % F.nx) / F.fold) | 0) + ((Math.floor(c / F.nx) / F.fold) | 0) * s.nx;
  for (let c = 0; c < valid.length; c++) valid[c] = s.inside[cellOf(c)];
  geo = { site: s, traits: T, to: T.to, order: T.order, valid, cellOf, fl: null, weights: View.weights(F.nx, F.ny, F.fold, s.nx, s.inside), deep: new Float32Array(valid.length), rgb: new Float32Array(3 * s.nx * s.ny), ...storeys(s) };
  view.exaggeration = state.exaggeration;
  view.build({ nx: F.nx, ny: F.ny, dx: F.dx, z: F.raw ?? F.z, valid, fold: F.fold, springs: s.springs, drops: 6000 });
  if (town.xyz && town.site === site) view.setHouses(town.xyz);
  showWorks(); view.buildContours(valid); overlayKey = ''; ways(geo, s === site ? site.flow : designedFlow(site, ops));
  maps = {}; if (chosen) choose(chosen); drops.above.length = drops.below.length = 0; drops.frame = null;
  drawWorks(); if (state.cut) cut();
}

/** The works as shapes in the terrain. now: before the design has been calculated. */
function showWorks(now = false) { view.close = nearby.site === site ? nearby.close : null; const list = ops.filter((o) => o.points); view.setDetail(list.length && (now || state.version === 'plan') ? (base, grain) => shapes(list, base, grain, true) : null); }

// The ways of the water are calculated beside the model on a much finer grid.
let flowWorker = null, flowJobs = new Map(), flowId = 0;
function askFlow(q, transfer = []) {
  if (!flowWorker) { flowWorker = new Worker(new URL('./flowworker.js', import.meta.url), { type: 'module' }); flowWorker.onmessage = ({ data }) => { const j = flowJobs.get(data.id); flowJobs.delete(data.id); if (data.error) j?.[1](new Error(data.error)); else j?.[0](data); }; }
  return new Promise((...j) => { flowJobs.set(++flowId, j); flowWorker.postMessage({ ...q, id: flowId }, transfer); });
}
async function ways(g, F) {
  try {
    const known = F === site.flow && F.known, r = known || await askFlow({ type: 'surface', grid: { nx: F.nx, ny: F.ny, dx: F.dx, z: F.z, inside: F.inside }, least: Math.max(8e3, 120 * F.dx ** 2), gap: (Math.max(F.nx, F.ny) * F.dx) / 64 });
    if (F === site.flow) Object.defineProperty(F, 'known', { value: r, configurable: true, enumerable: false });
    if (geo !== g) return;
    // Every point of a stream takes its water from the model cell with the most similar catchment.
    const s = g.site, A = g.traits.area, c = r.channels, n = c.x.length, from = new Int32Array(n), part = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = Math.floor(c.x[k] / s.dx), j = Math.floor(c.y[k] / s.dx); let best = -1, d = Infinity;
      for (let v = Math.max(0, j - 1); v <= Math.min(s.ny - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(s.nx - 1, i + 1); u++) { const q = u + v * s.nx, e = Math.abs(Math.log(A[q] / c.area[k])) + (u === i && v === j ? 0 : 0.15); if (s.inside[q] && e < d) { d = e; best = q; } }
      from[k] = Math.max(0, best); part[k] = best < 0 ? 0 : Math.max(0.1, Math.min(1.5, c.area[k] / A[best]));
    }
    g.fl = { ...r, from, part }; view.buildStreams(c); drops.frame = null; drops.above.length = 0; overlayKey = ''; if (chosen) choose(chosen); redraw();
  } catch (e) { console.warn('ways of the water', e); }
}


function cut() {
  overlayKey = '';
  if (!state.cut) { view.setCut(geo.valid); view.buildContours(geo.valid); return; }
  const [[ax, ay], [bx, by]] = sectionLine(), F = geo.site.fine, v = geo.valid.slice(); overlayKey = '';
  for (let c = 0; c < v.length; c++) { const x = ((c % F.nx) + 0.5) * F.dx, y = (Math.floor(c / F.nx) + 0.5) * F.dx; if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) v[c] = 0; }
  view.setCut(v); view.buildContours(v);
}

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const GEO_RGB = Object.fromEntries(Object.entries(GEO_COLOUR).map(([k, v]) => [k, rgbOf(v)]));

/** Which states a difference map compares; null while one of them is missing. */
function sides() {
  const f = shownFrame(), K = state.compare; if (!f || !runs.now || (!['time', 'usual'].includes(K) && !(runs.plan?.frames.length && (runs.plan.ready || runs.plan.frames.at(-1).day >= f.day)))) return null;
  if (K === 'usual') { const r = shownRun(); return { A: r, a: [Math.max(r.from, f.day - 364), f.day], B: r, b: [r.from, Math.min(run.measured, r.from + r.n - 1)] }; }
  const half = { 0: 0, 1: 183, 10: 1826, 30: 5479 }[state.window], span = (day, r) => { if (!half) return [day, day]; let a = day - half, b = day + half; const end = r.from + r.n - 1; if (b > end) { a -= b - end; b = end; } if (a < r.from) { b = Math.min(end, b + r.from - a); a = r.from; } return [a, b]; };
  // «Today» is the end of the measured record: the last state, year or ten years.
  const today = half ? [Math.max(runs.now.from, run.measured - 2 * half), run.measured] : [run.measured, run.measured];
  const A = K === 'time' ? runs.now : runs.plan, B = K === 'time' ? runs.now : control(); if (B === runs.now && K !== 'time' && runs.base) return null;
  return { A, a: span(f.day, A), B, b: K === 'design' ? span(f.day, B) : today };
}
/** Values of a map over a stretch of time, for the large cells and behind them the small ones below works. */
function values(r, G, a, b) {
  const s = r.site, M = MAPS[G], n = s.nx * s.ny, m = s.nest?.z.length ?? 0, x = r.storeys?.of === state.weathered ? r.storeys : (r.storeys = { ...storeys(s), of: state.weathered }), key = [G, a, b, r.n].join(), kept = (r.maps ??= new Map()).get(key); if (kept) return kept;
  const cells = r.cells ??= Int32Array.from([...geo.order, ...Array.from({ length: m }, (_, q) => n + q)]), mean = (of) => meanMap(r.frames, of, a, b, cells, n + m); let out;
  if (G === 'normal') { const all = values(r, 'recharge', r.from, Math.min(run.measured, r.from + r.n - 1)), now = values(r, 'recharge', a, b); out = now.map((v, c) => (all[c] > 60 ? Math.max(0, Math.min(400, (100 * v) / all[c])) : NaN)); }
  else if (G === 'latency') { const h = mean((f, c) => f.hang[c]), l = latency(s, params(), h).years; out = new Float32Array(n + m); out.set(l.subarray(0, n)); for (let q = 0; q < m; q++) out[n + q] = l[s.nest.parent[q]]; }
  else if (G === 'suit') { const d = mean((f, c) => 100 * firstWater(f, c, x.H)), w = mean((f, c) => f.run[c]), l = ranked(suitability(s, d, w, traits(s)), geo.order); out = new Float32Array(n + m); for (let c = 0; c < n; c++) out[c] = 100 * l[c]; for (let q = 0; q < m; q++) out[n + q] = out[s.nest.parent[q]]; }
  else if (G === 'plain') { out = new Float32Array(n + m); out.set(s.z); if (m) out.set(s.nest.z, n); }
  else if (G === 'cover') { out = new Float32Array(n + m); out.set(s.cover); if (m) out.set(s.nest.cover, n); }
  else if (G === 'geology') out = new Float32Array(n + m);
  else out = mean((f, c) => M.of(f, c, x));
  if (r.maps.size > 24) r.maps.delete(r.maps.keys().next().value); r.maps.set(key, out); return out;
}
/** Days a map shows for a state. */
const spanOf = (r, G, day) => (MAPS[G].year ? [Math.max(r.from, day - 364), day] : [day, day]);
function difference() {
  const S = sides(), G = state.ground, M = MAPS[G]; if (!S) return null;
  const key = [G, state.compare, state.window, ...S.a, ...S.b, S.A.n, S.B.n].join();
  if (maps.diffKey === key && maps.diffRuns === S.A) return maps.diff;
  const grow = ([a, b], r) => (M.year && b - a < 364 ? [Math.max(r.from, b - 364), b] : [a, b]), A = values(S.A, G, ...grow(S.a, S.A)), B = values(S.B, G, ...grow(S.b, S.B)), n = site.nx * site.ny, N = S.A.site.nest, map = new Float32Array(A.length);
  for (const c of geo.order) map[c] = G === 'normal' && !(A[c] - B[c] === A[c] - B[c]) ? 0 : A[c] - B[c]; if (N) for (let q = 0; q < N.z.length; q++) map[n + q] = A[n + q] - (B.length > n ? B[n + q] : G === 'plain' ? A[n + q] - (view.detail?.at((N.sx[q] + 0.5) * N.g, (N.sy[q] + 0.5) * N.g)[0] ?? 0) : B[N.parent[q]]);
  if (G === 'cover') for (let c = 0; c < map.length; c++) map[c] = map[c] ? 1 : 0;
  maps.diffKey = key; maps.diffRuns = S.A;
  return (maps.diff = { map, ...summary(map, geo.order, (M.scale ?? 1) / 30), S });
}

function setMode(mode) {
  if (mode === 'diff') { if (!runs.plan && !['time', 'usual'].includes(state.compare)) { if (ops.length) setStatus('THE DESIGN IS STILL BEING CALCULATED'); else state.compare = 'usual'; } state.diff = true; state.version = ['time', 'usual'].includes(state.compare) || !runs.plan ? 'now' : 'plan'; }
  else { if (mode === 'plan' && !runs.plan) return; state.diff = false; state.version = mode; }
  rebuildGeo(); syncAll();
}
const spanText = ([a, b]) => { const x = isoOf(a), y = isoOf(b); return b - a < 60 ? dateText(b) : `${x.slice(0, 7)} to ${y.slice(0, 7)}`; };
const signed = (v, digits) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(digits);

/** Position of every value in the order of all of them, 0 to 1. */
function ranked(v, cells) {
  const l = Array.from(cells).filter((c) => v[c] > 0).sort((a, b) => v[a] - v[b]), out = new Float32Array(v.length);
  l.forEach((c, i) => { out[c] = i / l.length; }); return out;
}

function groundColours(r, f) {
  const s = geo.site, n = s.nx * s.ny, out = geo.rgb, t = [0, 0, 0], G = state.ground, M = MAPS[G], set = (c, v) => { out[3 * c] = v[0]; out[3 * c + 1] = v[1]; out[3 * c + 2] = v[2]; }, grey = COLOURS.land;
  const D = state.diff ? difference() : null, own = r.site === s, V = state.diff ? D?.map : M.kinds || G === 'plain' ? null : values(r, G, ...spanOf(r, G, f.day));
  const shade = (v, o) => {
    if (!(v === v)) { o[0] = grey[0]; o[1] = grey[1]; o[2] = grey[2]; return o; }
    if (state.diff) { const m = Math.min(1, Math.sqrt(Math.abs(v) / (M.scale ?? 1))), k = v * (M.wet || 1) > 0 ? COLOURS.up : COLOURS.down; for (let a = 0; a < 3; a++) o[a] = grey[a] * (1 - m) + k[a] * m; }
    else ramp(M.ramp, G === 'normal' ? v / 200 : G === 'suit' ? Math.pow(v / 100, 3) : M.at(v), o);
    return o;
  };
  for (const c of geo.order) {
    if (V) { if (G === 'suit' && !state.diff && s.slide?.[c]) set(c, COLOURS.slide); else set(c, shade(V[c], t)); }
    else if (state.diff) set(c, grey);
    else if (G === 'cover') set(c, COVER_COLOUR[s.cover[c]]);
    else if (G === 'geology') set(c, GEO_RGB[s.looseName[c] ?? s.rockName[c]] ?? grey);
    else set(c, grey);
  }
  // Below works every small cell has its own colour; water taken up is known for every half metre.
  const N = s.nest, F = N?.fine, fine = own && G === 'infil' && !state.diff && r.fine; view.nearColour = null;
  if (N && V && V.length > n) view.nearColour = (x, y, o) => {
    if (fine) { const i = Math.floor(x / F.h) - F.x0, j = Math.floor(y / F.h) - F.y0, q = i + j * F.nx; if (i >= 0 && j >= 0 && i < F.nx && j < F.ny && F.sub[q] >= 0) { shade(fine[q], o); return true; } }
    const q = geo.subOf(x, y); if (q < 0) return false; shade(V[q], o); return true;
  };
  const white = (o, mm) => { const k = 0.55 * Math.min(1, mm / 60); for (let a = 0; a < 3; a++) o[a] += k * (0.98 - o[a]); };
  if (state.snowy && G !== 'snow' && !state.diff) { for (const c of geo.order) { const q = [out[3 * c], out[3 * c + 1], out[3 * c + 2]]; white(q, f.snow[c]); set(c, q); } const under = view.nearColour; if (under) view.nearColour = (x, y, o) => { if (!under(x, y, o)) return false; white(o, f.snow[geo.subOf(x, y)] ?? 0); return true; }; }
  // Only the ground that drains to a chosen spring feeds it.
  const L = G === 'feed' && !state.diff ? geo.feed : null, fed = L && ((x, y) => L.label[Math.floor((x / (s.nx * s.dx)) * L.nx) + Math.floor((y / (s.ny * s.dx)) * L.ny) * L.nx] >= 0);
  if (fed && view.nearColour) { const under = view.nearColour; view.nearColour = (x, y, o) => { if (!under(x, y, o)) return false; if (!fed(x, y)) { o[0] = grey[0]; o[1] = grey[1]; o[2] = grey[2]; } return true; }; }
  const sharp = !state.diff && ['cover', 'geology'].includes(G), F2 = s.fine, { at, w } = geo.weights, cellOf = geo.cellOf;
  let kinds = null;
  if (sharp && maps.kindsOf !== G) { // smooth borders between the classes
    const names = [...new Set(s.looseName.map((v, c) => v ?? s.rockName[c]))], label = Int32Array.from({ length: n }, (_, c) => (!s.inside[c] ? -1 : G === 'cover' ? s.cover[c] : names.indexOf(s.looseName[c] ?? s.rockName[c])));
    const first = new Map(); label.forEach((l, c) => { if (l >= 0 && !first.has(l)) first.set(l, c); }); maps.kinds = { fine: regions(label, s.nx, s.ny, s.fine.fold).fine, colour: new Map([...first].map(([l, c]) => [l, G === 'cover' ? COVER_COLOUR[l] : GEO_RGB[names[l]] ?? grey])) }; maps.kindsOf = G;
  }
  if (sharp && !state.snowy) kinds = maps.kinds;
  return (c, o) => {
    if (fed && !fed(((c % F2.nx) + 0.5) * F2.dx, (Math.floor(c / F2.nx) + 0.5) * F2.dx)) { o[0] = grey[0]; o[1] = grey[1]; o[2] = grey[2]; return; }
    if (kinds && kinds.fine[c] >= 0) { const k = kinds.colour.get(kinds.fine[c]); o[0] = k[0]; o[1] = k[1]; o[2] = k[2]; return; }
    if (sharp) { const q = 3 * cellOf(c); o[0] = out[q]; o[1] = out[q + 1]; o[2] = out[q + 2]; return; }
    o[0] = o[1] = o[2] = 0;
    for (let e = 4 * c; e < 4 * c + 4; e++) { const k = w[e]; if (k) { const q = 3 * at[e]; o[0] += k * out[q]; o[1] += k * out[q + 1]; o[2] += k * out[q + 2]; } }
  };
}

/** Watersheds as a picture on the ground, with their borders and the ways of the water. */
let overlayKey = '', overlayAt = 0, picture = null, asking = null;
const headOf = (f) => { const s = geo.site, h = new Float64Array(s.z.length); for (let c = 0; c < h.length; c++) h[c] = s.z[c] - geo.H[c] + f.hang[c] / 100; return h; };
/** Springs that draw groundwater now. Those that are not chosen take theirs away without a colour. */
function sinks(f, flow, on) { const s = geo.site, mine = new Set(on); return s.springs.flatMap((q, i) => ((flow[i] ?? 0) > 0.05 ? [{ x: q.e - s.E, y: q.n - s.N, id: mine.has(i) ? i : -1 }] : [])); }
const inSight = (l) => { const F = geo.site.fine, ok = (x, y) => { const a = Math.floor(x / F.dx), b = Math.floor(y / F.dx); return a >= 0 && b >= 0 && a < F.nx && b < F.ny && !!view.valid[a + b * F.nx]; }, out = []; for (let i = 0; i < l.length; i += 4) if (ok(l[i], l[i + 1]) && ok(l[i + 2], l[i + 3])) out.push(l[i], l[i + 1], l[i + 2], l[i + 3]); return out; };
/** layers: [{ label, nx, ny, colour(l) }], later ones on top. */
function compose(layers) {
  const F = geo.fl?.flow; if (!F || !layers.length) { view.setOverlay(null); return; }
  const n = F.nx * F.ny; if (picture?.length !== 4 * n) picture = new Uint8Array(4 * n);
  const strong = state.ground === 'plain' && !state.diff ? 200 : 58, land = COLOURS.land.map((v) => v * 255);
  for (let c = 0; c < n; c++) { const o = 4 * c; picture[o] = land[0]; picture[o + 1] = land[1]; picture[o + 2] = land[2]; picture[o + 3] = 0; }
  for (const { label, nx, ny, colour } of layers) {
    const seen = new Map(), same = nx === F.nx;
    for (let j = 0; j < F.ny; j++) { const row = same ? j * nx : Math.floor(((j + 0.5) / F.ny) * ny) * nx; for (let i = 0; i < F.nx; i++) { const l = label[row + (same ? i : Math.floor(((i + 0.5) / F.nx) * nx))]; if (l < 0) continue; let k = seen.get(l); if (!k) seen.set(l, (k = colour(l).map((v) => v * 255))); const o = 4 * (i + j * F.nx); picture[o] = k[0]; picture[o + 1] = k[1]; picture[o + 2] = k[2]; picture[o + 3] = strong; } }
  }
  view.setOverlay(picture, F.nx, F.ny);
}
function areas(r, f, flow) {
  const s = geo.site, fl = geo.fl; if (!fl) return;
  const on = picked(s), mode = state.sheds === 'none' ? 'none' : chosen && masks ? 'chosen' : state.sheds, under = state.shedKind === 'under' && mode !== 'all', moving = under || mode === 'chosen' || state.ground === 'feed';
  const key = [mode, state.shedKind, state.minArea, state.fills, state.borders, state.ways, state.ground === 'plain', state.ground === 'feed', state.diff, chosen?.cell, chosen?.kind, chosen?.x, on.length, on[0], state.version, state.cut, state.exaggeration, moving ? r.site === s : '', moving ? f.day : ''].join();
  // The border of a groundwater catchment moves slowly: now and then is enough while playing.
  if (key === overlayKey || asking || (playing && !film && overlayKey && performance.now() - overlayAt < 600)) return;
  overlayKey = key; overlayAt = performance.now();
  const F = fl.flow, colour = (l) => PASTELS[on.indexOf(l) % PASTELS.length], g = geo;
  const show = (layers, lines, way, tint) => {
    compose(state.fills ? layers : []); view.setSegments(view.outlines, state.borders ? inSight(lines) : [], 1, 0.13);
    view.ways.material.color.setRGB(...tint); view.ways.material.opacity = mode === 'chosen' ? 0.3 : 0.6; view.setSegments(view.ways, state.ways ? inSight(way) : [], 1, 0.08); view.outlines.visible = view.ways.visible = true;
  };
  const metres = (l, d) => { const o = new Float32Array(l.length); for (let i = 0; i < l.length; i++) o[i] = l[i] * d; return o; };
  const surface = mode === 'all' ? { label: allSheds(F, state.minArea * 1e6), colour: (l) => PASTELS[l % PASTELS.length] } : mode === 'chosen' ? { label: masks.surface, colour: () => COLOURS.surface } : mode === 'springs' && !under ? { label: catchments(F, on.map((i) => ({ cell: snap(F, s.springs[i].e - s.E, s.springs[i].n - s.N, Math.max(12, 0.3 * s.dx)), id: i }))), colour } : null;
  const top = surface ? [{ ...surface, nx: F.nx, ny: F.ny }] : [], edge = surface ? metres(borders(surface.label, F.nx, F.ny), F.dx) : [];
  way(f, flow);
  if (!moving) { show(top, edge, fl.lines, COLOURS.way); return; }
  const list = mode === 'chosen' ? (chosen.kind === 'spring' ? [chosen.index] : []) : mode === 'springs' || state.ground === 'feed' ? on : [];
  asking = askFlow({ type: 'under', head: headOf(f), inside: s.inside, nx: s.nx, ny: s.ny, dx: s.dx, sources: sinks(f, flow, list), fold: Math.max(1, Math.min(5, Math.round(s.dx / 8))), gap: Math.max(1.3 * s.dx, (Math.max(s.nx, s.ny) * s.dx) / 64) }).then((u) => {
    asking = null; if (geo !== g) return; geo.feed = u.under; if (overlayKey !== key) { redraw(); return; }
    const below = { ...u.under, colour: mode === 'chosen' ? () => COLOURS.under : colour };
    if (mode === 'chosen' && masks) { masks.under = chosen.kind === 'spring' ? u.under : null; describe(); legendKey = ''; }
    const seen = list.length && mode !== 'none' && (under || mode === 'chosen'); show([...(seen ? [below] : []), ...top], [...(seen ? metres(u.borders, u.under.dx) : []), ...edge], under ? u.lines : fl.lines, under ? COLOURS.groundWay : COLOURS.way); redraw();
  }).catch((e) => { asking = null; console.warn(e); });
}
/** Where the water of the clicked point goes, on the surface and in the ground. */
function way(f, flow) {
  if (!chosen || !geo.fl) { view.setPath([], 1); return; }
  const s = geo.site, list = [], F = geo.fl.flow; chosen.end = '';
  if (chosen.kind === 'point') {
    const S = sinks(f, flow, []), p = groundPath(headOf(f), s.inside, s.nx, s.ny, s.dx, chosen.x, chosen.y, S.map((q) => [q.x, q.y])), e = p.at(-1);
    let best = -1, d = 0.75 * s.dx; s.springs.forEach((q, i) => { const k = Math.hypot(q.e - s.E - e[0], q.n - s.N - e[1]); if ((flow[i] ?? 0) > 0.05 && k < d) { d = k; best = i; } });
    chosen.end = best >= 0 ? (s.springs[best].kind === 'ditch' ? 'THE DITCH' : springName(best)) : insideAt(e[0] + (e[0] - (p.at(-6) ?? e)[0]), e[1] + (e[1] - (p.at(-6) ?? e)[1])) ? 'A STREAM OR WET HOLLOW' : 'THE EDGE OF THE MODEL';
    if (p.length > 3) list.push({ points: p, colour: COLOURS.ground, dotted: true });
  }
  if (chosen.kind === 'point' || !s.springs[chosen.index]?.captured) list.push({ points: wayDown(F, chosen.fine), colour: COLOURS.run });
  view.setPath(list, 0.0028 * Math.max(s.nx, s.ny) * s.dx); describe();
}

function flowsAt(r, f) { // mean of the days of a state
  const ns = r.site.springs.length, i1 = f.day - r.from, i0 = Math.max(0, i1 - r.every + 1), out = new Float32Array(ns);
  for (let d = i0; d <= i1; d++) for (let q = 0; q < ns; q++) out[q] += r.flows[d * ns + q] / (i1 - i0 + 1);
  return out;
}

function paint() {
  const r = shownRun(), f = shownFrame();
  if (!r || !f || !geo) return;
  if (state.version === 'plan' && geo.site !== runs.plan?.site) rebuildGeo();
  const s = geo.site, { at, w } = geo.weights, deep = geo.deep;
  if (state.table) for (let c = 0; c < deep.length; c++) { let v = 0; for (let e = 4 * c; e < 4 * c + 4; e++) v += w[e] * firstWater(f, at[e], geo.H); deep[c] = v; }
  const flow = flowsAt(r, f), big = Math.max(20, ...flow), on = new Set(picked(s));
  areas(r, f, flow);
  const colour = groundColours(r, f); view.update({ colour, near: view.nearColour, depth: deep, cellOf: geo.cellOf, sat: (c, l) => f.sat[c * LAYERS + l] / 255, opacity: state.opacity / 100, table: state.table, faces: state.faces });
  const crowd = Math.max(0.45, Math.min(1, Math.sqrt(26 / Math.max(1, on.size)))); // many springs, small symbols
  view.setSymbols(view.dots, s.springs.map((q, i) => {
    const runs_ = (flow[i] ?? 0) > 0.5, mine = on.has(i), show = !q.kind && (mine ? state.dots : state.others) && (runs_ || state.dryOnes) && !!view.valid[view.fineOf(q.cell)], me = chosen?.kind === 'spring' && chosen.index === i;
    return { x: q.e - s.E, y: q.n - s.N, size: !show ? 0 : (mine ? (17 + 13 * Math.sqrt((flow[i] ?? 0) / big)) * crowd : 7.5) * (me ? 1.45 : 1), kind: !runs_ ? SYMBOL.dry : q.captured && mine ? SYMBOL.captured : SYMBOL.free, colour: runs_ ? (mine ? COLOURS.spring : COLOURS.other) : mine ? COLOURS.dry : COLOURS.otherDry };
  }));
  let most = 1; for (const c of geo.order) if (f.run[c] > most) most = f.run[c];
  if (geo.fl) view.setStreams((k) => f.run[geo.fl.from[k]] * geo.fl.part[k], Math.max(5, most), state.streams);
  if (view.houses) view.houses.visible = state.houses;
  if (view.contours) view.contours.visible = state.contourLines && state.opacity > 5;
  if (state.cut && sec.moved) { sec.moved = false; cut(); }
  if (drops.frame !== f) { drops.frame = f; drops.head = null; }
  const lined = state.secLine && !film; view.sectionLine.visible = lined; if (lined) view.drape(view.sectionLine, sectionLine());
  const [P, Q] = sectionLine(), hot = lined && !tool && (sec.hot || grip), handle = (p) => ({ x: p[0], y: p[1], size: 15, kind: SYMBOL.handle, colour: COLOURS.ink });
  view.setSymbols(view.marks, hot ? [handle(P), { ...handle([(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2]), size: 20 }, handle(Q)] : []); // handles only while the pointer is on the line
  document.body.classList.remove('bare'); labels(); compareNote(); futureTable(); readouts(r, f); drawSection(r, f); drawChart(); drawYears(); legends();
}

// Drops that show the ways of the water. Their number and speed are for the eye only.
const drops = { above: [], below: [], frame: null, head: null, wet: [] };
let last = 0;
function moveDrops(now, dt = Math.min(0.06, (now - last) / 1000)) {
  const f = drops.frame; last = now;
  if (!f || !geo || (!state.above && !state.below)) { view.setDrops('above', [], 0); view.setDrops('below', [], 0); return; }
  const s = geo.site, { nx, ny, dx } = s, n = geo.order.length, W = geo.fl?.channels, out = (drops.out ??= new Float32Array(36000)), rnd = (l) => l[(Math.random() * l.length) | 0] ?? -1, age = () => 4 + Math.random() * 8;
  if (!drops.head) {
    drops.level = headOf(f); drops.head = slopeOf(drops.level, nx, ny, dx); drops.wet = []; drops.exit = new Uint8Array(s.z.length);
    if (W) for (let k = 0; k < W.x.length; k++) if (W.next[k] >= 0 && f.run[geo.fl.from[k]] * geo.fl.part[k] > 0.05 * (dx / 50)) drops.wet.push(k);
    for (const q of s.springs) if (q.cell < s.z.length && f.hang[q.cell] > 5) drops.exit[q.cell] = 1;
  }
  const seen = (x, y) => { const i = Math.floor(x / view.dx), j = Math.floor(y / view.dx); return i >= 0 && j >= 0 && i < view.nx && j < view.ny && !!view.valid[i + j * view.nx]; }; let o = 0;
  // On the surface: along the streams.
  const A = drops.above, many = state.above && W ? Math.min(3500, drops.wet.length) : 0, start = () => { for (let k = 0; k < 6; k++) { const c = rnd(drops.wet); if (c < 0 || Math.random() < Math.sqrt((f.run[geo.fl.from[c]] * geo.fl.part[c]) / 8) + 0.05) return c; } return rnd(drops.wet); };
  A.length = Math.min(A.length, many); while (A.length < many) A.push({ c: start(), t: Math.random(), life: age() });
  for (const p of A) {
    p.life -= dt; if (p.life <= 0 || W.next[p.c] < 0) { p.c = start(); p.t = 0; p.life = age(); if (W.next[p.c] < 0) continue; }
    let q = W.next[p.c], l = Math.hypot(W.x[q] - W.x[p.c], W.y[q] - W.y[p.c]) || 1; p.t += (5 * dx * dt) / l;
    while (p.t >= 1 && W.next[q] >= 0) { p.t -= 1; p.c = q; q = W.next[q]; } if (p.t >= 1) { p.life = 0; continue; }
    const x = W.x[p.c] + p.t * (W.x[q] - W.x[p.c]), y = W.y[p.c] + p.t * (W.y[q] - W.y[p.c]); if (!seen(x, y)) continue;
    const e = 0.3 * dx / l, u = x + (W.x[q] - W.x[p.c]) * e, v = y + (W.y[q] - W.y[p.c]) * e; for (const [a, b] of [[u, v], [x, y]]) { out[o++] = a; out[o++] = b; out[o++] = view.surfaceAt(a, b); }
  }
  view.setDrops('above', out, o / 6);
  // In the ground: down the slope of the water table.
  const B = drops.below, much = state.below ? 2600 : 0, born = (p) => { const c = geo.order[(Math.random() * n) | 0]; p.x = ((c % nx) + Math.random()) * dx; p.y = (Math.floor(c / nx) + Math.random()) * dx; p.life = age(); return p; }, g = [0, 0], level = (x, y) => { const u = Math.min(nx - 1.001, Math.max(0, x / dx - 0.5)), v = Math.min(ny - 1.001, Math.max(0, y / dx - 0.5)), i = u | 0, j = v | 0, a = u - i, b = v - j, c = i + j * nx, h = drops.level; return (h[c] * (1 - a) + h[c + 1] * a) * (1 - b) + (h[c + nx] * (1 - a) + h[c + nx + 1] * a) * b; };
  B.length = Math.min(B.length, much); while (B.length < much) B.push(born({})); o = 0;
  for (const p of B) {
    p.life -= dt; const i = Math.floor(p.x / dx), j = Math.floor(p.y / dx), c = i + j * nx; if (p.life <= 0 || i < 0 || j < 0 || i >= nx || j >= ny || !s.inside[c] || drops.exit[c]) { born(p); continue; }
    drops.head(p.x, p.y, g); const l = Math.hypot(...g); if (l < 1e-6) { p.life = 0; continue; } const u = g[0] / l, v = g[1] / l; p.x += u * 1.4 * dx * dt; p.y += v * 1.4 * dx * dt; if (!seen(p.x, p.y)) continue;
    for (const k of [0, 0.35 * dx]) { const x = p.x - u * k, y = p.y - v * k; out[o++] = x; out[o++] = y; out[o++] = level(x, y); }
  }
  view.setDrops('below', out, o / 6);
}

let clock = 0;
function animate(now) {
  requestAnimationFrame(animate); if (film?.own) return; // a film makes its own pictures
  const r = shownRun(); rising(now);
  if (playing && r?.frames.length) {
    clock += Math.min(0.2, (now - (animate.last ?? now)) / 1000) * state.speed * (7 / r.every);
    if (clock >= 1) { const k = Math.floor(clock); clock -= k; step(k); }
  }
  animate.last = now;
  if (pending) { pending = false; paint(); }
  if (geo) moveDrops(now);
  if (view.dirty) labels(); view.render(); scaleBar();
}
function step(k) {
  const r = shownRun();
  frame = Math.min(r.frames.length - 1, frame + k); $('timeline').value = frame; redraw();
  if (frame === r.frames.length - 1 && r.ready) { setPlaying(false); }
}

// ----------------------------------------------------------------- section

const insideAt = (x, y) => { const i = Math.floor(x / site.dx), j = Math.floor(y / site.dx); return i >= 0 && j >= 0 && i < site.nx && j < site.ny && !!site.inside[i + j * site.nx]; };
const heading = () => { const a = (state.azimuth * Math.PI) / 180; return [Math.sin(a), Math.cos(a)]; };
/** Line through the point `sec` in the direction `azimuth`, to the edge of the model or of a set length. */
function sectionLine() {
  const [u, v] = heading(), reach = (s) => { if (sec.half) return s * sec.half; const d = 0.25 * site.dx; let t = 0; while (insideAt(sec.x + s * u * (t + d), sec.y + s * v * (t + d))) t += d; return s * Math.max(t, site.dx); };
  return [reach(-1), reach(1)].map((t) => [sec.x + t * u, sec.y + t * v]);
}
const extent = () => Math.max(site.nx, site.ny) * site.dx;
/** The slider MOVE SIDEWAYS measures from the middle of the model, across the line. */
function syncShift() { const [u, v] = heading(); state.shift = Math.round((100 * (-(sec.x - 0.5 * site.nx * site.dx) * v + (sec.y - 0.5 * site.ny * site.dx) * u)) / extent()); }
function moveSection() {
  const [u, v] = heading(), X = 0.5 * site.nx * site.dx, Y = 0.5 * site.ny * site.dx, along = (sec.x - X) * u + (sec.y - Y) * v, d = (state.shift / 100) * extent();
  const x = X + along * u - d * v, y = Y + along * v + d * u;
  if (insideAt(x, y)) { sec.x = x; sec.y = y; } else if (insideAt(X - d * v, Y + d * u)) { sec.x = X - d * v; sec.y = Y + d * u; } else syncShift();
}
function sectionChanged() { syncShift(); fields.azimuth.sync(); fields.shift.sync(); sec.moved = true; redraw(); }
function setSection(a, b) {
  state.azimuth = (Math.round((Math.atan2(b[0] - a[0], b[1] - a[1]) * 1800) / Math.PI) / 10 + 360) % 360;
  sec = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, half: Math.max(site.dx, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2) }; sectionChanged();
}

/** Ground, water and deposits along the section. count: points in it. */
function profile(f, count, ends = sectionLine()) {
  const s = geo.site, [[ax, ay], [bx, by]] = ends, col = [], raw = s.fine.raw ?? s.fine.z, works = view.detail;
  for (let q = 0; q <= count; q++) {
    const x = ax + ((bx - ax) * q) / count, y = ay + ((by - ay) * q) / count, u = x / s.dx - 0.5, v = y / s.dx - 0.5, i = Math.floor(u), j = Math.floor(v), p = u - i, k = v - j, C4 = [];
    let sum = 0;
    for (const [a, b, m] of [[i, j, (1 - p) * (1 - k)], [i + 1, j, p * (1 - k)], [i, j + 1, (1 - p) * k], [i + 1, j + 1, p * k]]) { const c = a + b * s.nx; if (a >= 0 && b >= 0 && a < s.nx && b < s.ny && s.inside[c] && m > 0) { C4.push([c, m]); sum += m; } }
    if (!sum) { col.push(null); continue; }
    const sub = geo.subOf(x, y), have = sub >= 0 && f.depth.length > sub; if (have) { C4.length = 0; C4.push([sub, 1]); sum = 1; }
    const base = works ? view.nearAt(x, y) : view.heightAt(x, y, raw), [dz, kind] = works ? works.at(x, y) : [0, 0], mix = (fn) => C4.reduce((a, [c, m]) => a + m * fn(c), 0) / sum;
    col.push({ base, z: base + dz, kind, C4, sum, depth: mix((c) => f.depth[c] / 100), hang: mix((c) => f.hang[c] / 100), H: mix((c) => geo.H[c]), snow: mix((c) => f.snow[c]), loose: mix((c) => geo.H[c]) - state.weathered });
  }
  return col;
}
/** Works the section passes: spans of areas, places of lines, from 0 to 1 along it. */
function worksAlong() {
  if (!view.detail) return [];
  const [[ax, ay], [bx, by]] = sectionLine(), out = [];
  for (const o of ops) {
    if (!o.points || WORKS[o.type].kind === 'point') continue; const area = WORKS[o.type].kind === 'area', p = area ? [...o.points, o.points[0]] : o.points, hits = [];
    for (let i = 1; i < p.length; i++) { const [cx, cy] = p[i - 1], [dx, dy] = p[i], q = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (!q) continue; const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / q, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / q; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) hits.push(t); }
    hits.sort((a, b) => a - b); if (area) for (let i = 0; i + 1 < hits.length; i += 2) out.push({ o, a: hits[i], b: hits[i + 1] }); else for (const t of hits) out.push({ o, a: t, b: t });
  }
  return out;
}
/** Springs close to the section: position along it from 0 to 1. */
function springsAlong(s) {
  const [[ax, ay], [bx, by]] = sectionLine(), len = Math.hypot(bx - ax, by - ay), reach = Math.max(1.5 * s.dx, 0.02 * len), out = [];
  s.springs.forEach((q, i) => { const x = q.e - s.E, y = q.n - s.N, t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len ** 2, d = Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / len; if (t >= 0 && t <= 1 && d <= reach && q.kind !== 'ditch') out.push({ i, t, q }); });
  return out;
}
const compass = (a) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((a % 360) + 360) % 360) / 45) % 8];

function canvasContext(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, r = film && canvas.id !== 'years' ? film.width / (film.what === 'one' ? $('viewer').clientWidth : w) : Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
  const g = canvas.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}
const inks = () => { const dark = film ? { black: false, white: true, paper: true }[film.back] ?? film.ink === 'dark' : state.theme === 'paper'; return dark ? { ink: '#5d5a52', strong: '#26282c', faint: 'rgba(60,50,35,.14)' } : { ink: '#b9b6ae', strong: '#f1eee6', faint: 'rgba(255,255,255,.10)' }; };

function drawSection(r, f) {
  if (!state.showSection) return;
  const { g, w, h } = canvasContext($('sectionCanvas')), { ink, strong, faint } = inks(), dark = strong === '#f1eee6';
  const s = geo.site, [A, B] = sectionLine(), [u0, u1] = zoom.section, at = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], full = Math.hypot(B[0] - A[0], B[1] - A[1]), len = full * (u1 - u0);
  const L0 = 56, R0 = w - 12, T0 = 34, B0 = h - 18, n = Math.max(2, Math.round((R0 - L0) / (view.detail ? 1 : 1.5)));
  const col = profile(f, n, [at(u0), at(u1)]); let lo = Infinity, hi = -Infinity; for (const c of col) if (c) { lo = Math.min(lo, c.base); hi = Math.max(hi, c.base); }
  if (!Number.isFinite(lo)) return;
  // The ground profile keeps its shape, the depth below it is stretched.
  const X = (q) => L0 + (q / n) * (R0 - L0), along = (t) => L0 + ((t - u0) / (u1 - u0)) * (R0 - L0);
  let k = (B0 - T0) / (hi - lo + 10), deep = 0;
  for (let e = 0; e < 4; e++) { deep = Math.min((len < 700 ? 0.3 : 0.46) * (B0 - T0), Math.max(26, DEPTH * k * state.stretch * 0.6)); k = (B0 - T0 - deep) / Math.max(1, hi - lo); }
  k = Math.min(k, ((R0 - L0) / len) * 12); // hardly any relief: no needless exaggeration
  const Y = (z) => B0 - deep - (z - lo) * k, D = (d) => deep * Math.pow(d / DEPTH, 0.6);
  // Works are enlarged where they would be too small to see, and true to the terrain when zoomed in.
  let step_ = 0; if (view.detail) for (const c of col) if (c) step_ = Math.max(step_, Math.abs(c.z - c.base));
  const big = step_ ? Math.max(k, Math.min(5 / step_, 6 * k + 2)) : k, top = (c) => Y(c.base) - (c.z - c.base) * big;
  const rgb = [], W = Math.min(devicePixelRatio, 2), edge = (q) => Math.round(X(q) * W) / W; // whole pixels, so that no seams show
  for (let q = 0; q <= n; q++) {
    const c = col[q]; if (!c) continue;
    const x0 = edge(q - 0.5), wide = edge(q + 0.5) - x0, y0 = Y(c.base), t0 = top(c);
    for (let l = 0; l < LAYERS; l++) {
      const t = c.C4.reduce((a, [e, m]) => a + m * f.sat[e * LAYERS + l], 0) / c.sum / 255, a = l ? Math.max(t0, y0 + D(EDGES[l])) : t0, b = y0 + D(EDGES[l + 1]); if (b <= a) continue;
      ramp('water', t, rgb); g.fillStyle = css(rgb); g.fillRect(x0, a, wide, b - a + 0.5);
    }
    if (c.hang > 0.1) { g.fillStyle = css(ramp('water', 0.86)); const y = Math.max(t0, y0 + D(Math.max(0, c.H - c.hang))); g.fillRect(x0, y, wide, Math.max(2, y0 + D(c.H) - y)); } // water that hangs in the upper storey
    if ((c.kind & 15) === KIND.water) { g.fillStyle = css(COLOURS.pond); g.fillRect(x0, t0, wide, Math.max(3, 0.6 * (c.base - c.z) * big)); }
    if (c.snow > 5) { g.fillStyle = '#fdfdfb'; const t = Math.min(6, Math.sqrt(c.snow) * 0.28); g.fillRect(x0, t0 - t, wide, t); }
  }
  // Rock is hatched: it holds little water even when it is full.
  g.save(); g.beginPath(); let open = -1; const close = (q) => { for (let i = q; i >= open; i--) g.lineTo(X(i), Y(col[i].base) + D(DEPTH)); g.closePath(); open = -1; };
  col.forEach((c, q) => { if (!c) { if (open >= 0) close(q - 1); return; } const y = Y(c.base) + D(Math.min(DEPTH, c.loose)); if (open < 0) { open = q; g.moveTo(X(q), y); } else g.lineTo(X(q), y); }); if (open >= 0) close(n);
  g.clip(); g.beginPath(); for (let x = L0 - h; x < R0; x += 7) { g.moveTo(x, h); g.lineTo(x + h, 0); } g.strokeStyle = 'rgba(58,56,50,.20)'; g.lineWidth = 0.8; g.stroke(); g.restore();
  const path = (fn) => { g.beginPath(); let pen = false; col.forEach((c, q) => { if (!c) { pen = false; return; } const y = fn(c); if (pen) g.lineTo(X(q), y); else g.moveTo(X(q), y); pen = true; }); };
  path((c) => Y(c.base) + D(Math.min(DEPTH, c.loose))); g.setLineDash([3, 4]); g.strokeStyle = 'rgba(120,84,48,.8)'; g.lineWidth = 1; g.stroke(); g.setLineDash([]);
  path((c) => Y(c.base) + D(Math.min(DEPTH, c.depth))); g.strokeStyle = '#2b557a'; g.lineWidth = 1.6; g.setLineDash([7, 3]); g.stroke(); g.setLineDash([]);
  if (view.detail) { path((c) => Y(c.base)); g.setLineDash([2, 3]); g.strokeStyle = ink; g.lineWidth = 0.8; g.stroke(); g.setLineDash([]); }
  path(top); g.strokeStyle = strong; g.lineWidth = 1.5; g.stroke();
  g.font = '500 9px ' + FONT; g.textBaseline = 'middle';
  // Works: a bar over the ground they cover, a line in the ground at its place.
  let last = [-1e9, -1e9]; g.textAlign = 'center';
  for (const { o, a, b } of worksAlong().sort((p, q) => p.a - q.a)) {
    if (b < u0 || a > u1) continue; const x0 = Math.max(L0, along(a)), x1 = Math.min(R0, along(b)), xm = (x0 + x1) / 2, c = col[Math.max(0, Math.min(n, Math.round(((xm - L0) / (R0 - L0)) * n)))]; if (!c) continue;
    const colour = css(WORKS[o.type].colour), line = WORKS[o.type].kind === 'line', y = Y(c.base); g.fillStyle = g.strokeStyle = colour;
    if (o.type === 'dam') g.fillRect(xm - 1.5, y, 3, D(Math.min(DEPTH, o.depth)));
    if (o.type === 'ditch' && (3 * o.depth * (R0 - L0)) / len < 14) { const half = Math.max(5, (1.5 * o.depth * (R0 - L0)) / len), d = D(o.depth); g.beginPath(); g.moveTo(xm - half, y - 1); g.lineTo(xm, y + d); g.lineTo(xm + half, y - 1); g.closePath(); g.fillStyle = film ? css(COLOURS.paper) : dark ? '#000' : '#f5efe2'; g.fill(); g.lineWidth = 1.6; g.beginPath(); g.moveTo(xm - half, y); g.lineTo(xm, y + d); g.lineTo(xm + half, y); g.stroke(); g.fillStyle = colour; }
    const text = { terraces: 'TERRACES', swales: 'SWALES', basin: 'BASIN', pond: 'POND', soil: 'SOIL', cover: 'LAND COVER', level: o.height < 0 ? 'DUG' : 'FILLED', dam: 'DAM', ditch: 'DITCH' }[o.type] + (o.depth && ['basin', 'pond', 'dam', 'ditch'].includes(o.type) ? ` ${fmt(o.depth)} m` : o.type === 'level' ? ` ${fmt(Math.abs(o.height))} m` : ''), wide = g.measureText(text).width / 2 + 5, row = xm - wide > last[0] ? 0 : xm - wide > last[1] ? 1 : -1;
    let high = y; if (!line) for (let q = Math.round(((x0 - L0) / (R0 - L0)) * n); q <= ((x1 - L0) / (R0 - L0)) * n; q++) if (col[q]) high = Math.min(high, top(col[q]));
    const yt = Math.max(28, high - 13 - 11 * Math.max(0, row)); if (!line) g.fillRect(x0, yt + 6, Math.max(2, x1 - x0), 2); else g.fillRect(xm - 0.5, yt + 6, 1, y - yt - 6);
    if (row >= 0) { last[row] = xm + wide; g.fillStyle = strong; g.fillText(text, Math.max(L0 + wide, Math.min(R0 - wide, xm)), yt); }
  }
  // Springs close to the line
  const flow = flowsAt(r, f), on = new Set(picked(s));
  for (const { i, t } of springsAlong(s)) {
    if (t < u0 || t > u1) continue;
    const c = col[Math.round(((t - u0) / (u1 - u0)) * n)], runs_ = (flow[i] ?? 0) > 0.5, mine = on.has(i); if (!c || !(mine ? state.dots : state.others) || (!runs_ && !state.dryOnes)) continue;
    const x = along(t), y = top(c) - 3, k = mine ? 1 : 0.7;
    g.beginPath(); g.moveTo(x, y - 12 * k); g.bezierCurveTo(x + 1.5 * k, y - 8 * k, x + 4 * k, y - 6 * k, x + 4 * k, y - 4 * k); g.arc(x, y - 4 * k, 4 * k, 0, Math.PI); g.bezierCurveTo(x - 4 * k, y - 6 * k, x - 1.5 * k, y - 8 * k, x, y - 12 * k); g.closePath();
    const colour = css(runs_ ? (mine ? COLOURS.spring : COLOURS.other) : mine ? COLOURS.dry : COLOURS.otherDry); g.fillStyle = runs_ ? colour : css(COLOURS.paper); g.strokeStyle = runs_ ? css(COLOURS.paper) : colour; g.lineWidth = 1; g.fill(); g.stroke();
  }
  g.textAlign = 'right'; g.fillStyle = ink;
  const step = nice((hi - lo) / 3 || 1);
  for (let z = Math.ceil(lo / step) * step; z <= hi; z += step) { const y = Y(z); if (y < T0) break; g.fillStyle = faint; g.fillRect(L0, y, R0 - L0, 1); g.fillStyle = ink; g.fillText(fmt(z), L0 - 7, y); }
  // Scale of the stretched depth, hanging from the first column.
  const c0 = col.find(Boolean), q0 = col.indexOf(c0); g.textAlign = 'left';
  for (const d of [2, 10, 50, 200]) { const y = Y(c0.base) + D(d); g.fillStyle = '#34363a'; g.fillRect(X(q0), y, 5, 1); if (d !== 2) g.fillText(d + ' m', X(q0) + 8, Math.min(y, B0 - 5)); }
  // Names of what lies in the ground, where there is room for them.
  const word = (text, q, fn, colour) => { const c = col[Math.round(q * n)]; if (!c) return; const [a, b] = fn(c); if (b - a < 12) return; const y = (a + b) / 2; g.textAlign = 'center'; g.fillStyle = colour; g.fillText(text, X(Math.round(q * n)), y); };
  word('LOOSE GROUND', 0.80, (c) => [Y(c.base), Y(c.base) + D(c.loose)], '#6d4f30'); word('JOINTED ROCK', 0.42, (c) => [Y(c.base) + D(c.loose), Y(c.base) + D(c.H)], '#3d4a50'); word('ROCK', 0.80, (c) => [Y(c.base) + D(c.H), Y(c.base) + D(DEPTH)], '#34363a');
  word('WATER IN THE UPPER STOREY', 0.28, (c) => (c.hang > 0.1 ? [Y(c.base) + D(c.H) + 1, Y(c.base) + D(c.H) + 14] : [0, 0]), '#2f628c');
  word('WATER TABLE IN THE ROCK', 0.60, (c) => { const y = Y(c.base) + D(Math.min(DEPTH, c.depth)); return c.depth < DEPTH ? [y, y + 17] : [0, 0]; }, '#1f4566');
  g.fillStyle = strong; g.textAlign = 'left';
  g.fillText(`SECTION ${compass(state.azimuth + 180)}–${compass(state.azimuth)} · ${fmt(len)} m · HEIGHTS IN m.ü.M. ×${fmt(k / ((R0 - L0) / len))} · DEPTH STRETCHED, 200 m`, 10, 13);
  g.textAlign = 'center'; g.fillStyle = ink; for (let q = 0; q <= 4; q++) g.fillText(fmt(full * u0 + (len * q) / 4) + (q === 4 ? ' m' : ''), Math.min(R0 - 16, X((q * n) / 4)), h - 8);
}

// ------------------------------------------------------------------- chart

const axis = { x0: 46, x1: 0 };
/** Running mean over ten years around every day. */
function running(v, a) {
  if (v.meanOf === a && v.meanN === a.length) return v.mean10;
  const n = a.length, h = 1826, sum = new Float64Array(n + 1), out = new Float32Array(n); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + a[i];
  for (let i = 0; i < n; i++) { const p = Math.max(0, i - h), q = Math.min(n, i + h + 1); out[i] = (sum[q] - sum[p]) / (q - p); }
  v.meanOf = a; v.meanN = n; return (v.mean10 = out);
}
function drawChart() {
  const r = runs.now; if (!r || !state.showChart) return;
  const { g, w, h } = canvasContext($('chartCanvas')), { ink, strong, faint } = inks(), total = r.total, L0 = 56, R0 = w - 12, T0 = 24, B0 = h - 17;
  if (axis.total && axis.total !== total) zoom.chart = [0, 1];
  axis.x0 = L0; axis.x1 = R0; axis.total = total;
  const [u0, u1] = zoom.chart, d0 = u0 * total, span = (u1 - u0) * total, X = (d) => L0 + ((d - r.from - d0) / span) * (R0 - L0), n = Math.round(R0 - L0), K = state.chart;
  const data = (v) => {
    if (!v) return null;
    if (K === 'springs') return yieldOf(v);
    const key = K + v.n; if (v.colKey === key) return v.col;
    const a = new Float32Array(v.n); for (let d = 0; d < v.n; d++) a[d] = v.days[d * C + COL[K]];
    if (K === 'deficit') for (let d = v.n - 1; d >= 0; d--) a[d] = meanOf(a, d - 29, d);
    v.colKey = key; v.col = a; return a;
  };
  const like = runs.base?.n >= r.n ? runs.base : r, A = data(like), P = data(runs.plan); let hi = 0, lo = K === 'groundwater' ? Infinity : 0;
  for (const a of [A, P]) if (a) for (let i = Math.max(0, Math.floor(d0)); i < Math.min(a.length, d0 + span + 1); i++) { if (a[i] > hi) hi = a[i]; if (K === 'groundwater' && a[i] < lo) lo = a[i]; }
  if (K === 'springs' && state.demand) hi = Math.max(hi, state.demand * 1.1);
  if (!(hi > lo)) hi = lo + 1;
  // Yields span a wide range: a square root keeps the low ones readable.
  const root = K === 'springs' || K === 'runoff', T = (v) => (root ? Math.sqrt(Math.max(0, v) / hi) : (v - lo) / (hi - lo)), Y = (v) => B0 - T(v) * (B0 - T0);
  // Rain per month
  const M = (r.months ??= { map: new Map(), n: 0 }), month = M.map; for (; M.n < r.n; M.n++) { const d = M.n, m = isoOf(r.from + d).slice(0, 7), q = month.get(m) ?? month.set(m, [r.from + d, 0]).get(m); q[1] += r.days[d * C]; }
  const long = total > 40 * 365; let bars = month;
  const long_ = long && span > 12 * 365; if (long_) { bars = new Map(); for (const [k, [d, p]] of month) { const q = bars.get(k.slice(0, 4)) ?? bars.set(k.slice(0, 4), [d, 0]).get(k.slice(0, 4)); q[1] += p / 12; } }
  g.save(); g.beginPath(); g.rect(L0, 0, R0 - L0 + 1, h); g.clip();
  g.fillStyle = 'rgba(98,140,165,.32)'; for (const [, [d, p]] of bars) { const y = Math.min(1, p / 300) * (B0 - T0) * 0.7; g.fillRect(X(d), T0, Math.max(1, X(d + (long_ ? 330 : 29)) - X(d)), y); }
  if (run.to > run.measured) { g.fillStyle = 'rgba(190,140,60,.10)'; g.fillRect(X(run.measured), T0 - 4, R0 - X(run.measured), B0 - T0 + 4); }
  g.restore(); g.font = '500 9px ' + FONT; g.textBaseline = 'middle';
  const y0 = +isoOf(r.from + d0).slice(0, 4), y1 = +isoOf(r.from + d0 + span).slice(0, 4), every = Math.max(1, Math.ceil((y1 - y0) / (n / 46)));
  g.textAlign = 'left'; for (let y = y0; y <= y1; y++) { const x = X(dayNumber(`${y}-01-01`)); if (x < L0) continue; g.fillStyle = faint; g.fillRect(x, T0, 1, B0 - T0); if ((y - y0) % every === 0 && x < R0 - 24) { g.fillStyle = ink; g.fillText(y, x + 3, h - 8); } }
  if (span < 1500) for (let y = y0; y <= y1; y++) for (let m = 2; m <= 12; m++) { const x = X(dayNumber(`${y}-${String(m).padStart(2, '0')}-01`)), room = ((R0 - L0) * 30) / span; if (x < L0 || x > R0) continue; g.fillStyle = faint; g.fillRect(x, B0 - 5, 1, 5); if (room > 26 || (m % 3 === 1 && room > 10)) { g.fillStyle = ink; g.fillText(['', '', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][m], x + 3, h - 8); } }
  g.textAlign = 'right'; const marks = root ? [0.06, 0.3, 1].map((v) => nice(hi * v * 0.8)) : [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi]; g.fillStyle = ink; for (const v of marks) g.fillText(fmt(v), L0 - 6, Y(v));
  const line = (a, from, colour, width, dash = []) => {
    if (!a?.length) return; g.save(); g.beginPath(); g.rect(L0, 0, R0 - L0 + 1, h); g.clip(); g.beginPath(); const sx = span / n, off = from - r.from; let pen = false;
    const add = (x, v) => { if (pen) g.lineTo(x, Y(v)); else g.moveTo(x, Y(v)); pen = true; };
    if (sx >= 1) for (let x = 0; x <= n; x++) { const i = Math.round(d0 + x * sx) - off; if (i >= 0 && i < a.length) add(L0 + x, meanOf(a, i, i + Math.floor(sx) - 1)); }
    else for (let i = Math.max(0, Math.floor(d0 - off)); i < a.length && i <= d0 + span - off + 1; i++) add(X(from + i), a[i]);
    g.strokeStyle = colour; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.restore();
  };
  if (why?.done && K === 'springs') { const l = picked(site), ns = site.springs.length; for (const [k, c] of [['rain', '#7c9a66'], ['warmth', '#c4714e']]) { const v = why.result[k], a = new Float32Array(v.flows.length / ns); for (let d = 0; d < a.length; d++) for (const i of l) a[d] += v.flows[d * ns + i]; line(a, v.from, c, 1.4, [4, 3]); } }
  if (long) {
    // Single years faint, means of ten years strong.
    g.globalAlpha = 0.38; line(A, r.from, css(NOW), 1); line(P, r.from, css(PLAN), 1); g.globalAlpha = 1;
    line(running(like, A), r.from, css(NOW), 2.4); if (P) line(running(runs.plan, P), r.from, css(PLAN), 2.4);
  } else { line(A, r.from, css(NOW), 1.7); line(P, r.from, css(PLAN), 1.5); }
  if (K === 'springs') {
    if (state.demand) { g.setLineDash([2, 4]); g.strokeStyle = strong; g.lineWidth = 1; g.beginPath(); g.moveTo(L0, Y(state.demand)); g.lineTo(R0, Y(state.demand)); g.stroke(); g.setLineDash([]); const s = supply(A, state.demand, state.tank).short; g.fillStyle = css(COLOURS.dry); for (let d = 0; d < s.length; d++) if (s[d] && d >= d0 && d <= d0 + span) g.fillRect(X(r.from + d), B0 - 3, Math.max(1.2, (R0 - L0) / span), 3); }
    for (const [d, v] of observed) { if (X(d) < L0 || X(d) > R0) continue; g.beginPath(); g.arc(X(d), Y(v), 3, 0, 7); g.fillStyle = '#c46f2a'; g.fill(); }
  }
  const f = shownFrame(); if (f && X(f.day) >= L0 - 1 && X(f.day) <= R0 + 1) { g.fillStyle = strong; g.fillRect(X(f.day), T0 - 4, 1.2, B0 - T0 + 4); }
  g.textAlign = 'left'; let x = 10; const word = (t, c) => { g.fillStyle = c; g.fillText(t, x, 12); x += g.measureText(t).width + 12; };
  word({ springs: `YIELD m³/DAY · ${pickName()}`, groundwater: 'STORED GROUNDWATER, mm', runoff: 'RUNOFF, mm/DAY', deficit: 'WATER PLANTS LACK, mm/DAY, 30-DAY MEAN' }[K], strong);
  word('— AS IT IS', css(NOW)); if (runs.plan) word('— DESIGN', css(PLAN)); if (why?.done && K === 'springs') { word('--- AVERAGE RAIN', '#7c9a66'); word('--- AVERAGE WARMTH', '#c4714e'); }
  if (observed.length && K === 'springs') word('● REPORTED', '#c46f2a'); word(long_ ? '▮ RAIN PER YEAR · THICK LINES: MEAN OF TEN YEARS' : '▮ RAIN PER MONTH', 'rgba(98,140,165,.95)');
}

function drawYears() {
  const canvas = $('years'); if (!canvas.clientWidth || !weather) return;
  const z = seedHeight(), all = (weather.table ??= yearTable(weather, z)), t = state.horizon === '0' ? all : (run.table ??= yearTable(run, z)), { g, w, h } = canvasContext(canvas), f = shownFrame(), now = f ? hydroYear(f.day) : 0;
  const hi = Math.max(...t.map((y) => y.p)), k = (w - 4) / t.length, m = all.reduce((a, y) => a + y.p, 0) / all.length, measured = all.at(-1).year;
  t.forEach((y, i) => { const v = (y.p / hi) * (h - 20); g.fillStyle = y.year === now ? (state.theme === 'paper' ? '#111' : '#fff') : y.year > measured ? '#8a7b4e' : (all[i]?.rank_p ?? 9) <= 5 ? css(COLOURS.dry) : '#5d8095'; g.fillRect(2 + i * k, h - 13 - v, Math.max(1, k - 1), v); });
  const y = h - 13 - (m / hi) * (h - 20); g.fillStyle = state.theme === 'paper' ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.5)'; g.fillRect(2, y, w - 4, 1);
  g.font = '500 9px ' + FONT; g.fillStyle = state.theme === 'paper' ? '#5d5a52' : '#8d8d8d'; g.textBaseline = 'middle'; t.forEach((q, i) => { if (q.year % (t.length > 80 ? 20 : 10) === 0) g.fillText(q.year, 2 + i * k, h - 5); });
  const F = now > measured ? t.find((q) => q.year === now) : null, T = all.find((q) => q.year === now) ?? all.at(-1), place = (n) => (n === 1 ? '' : `${n}. `);
  $('yearNote').textContent = F ? `Projected year ${F.year} at ${Math.round(z)} m: ${Math.round(F.p)} mm, ${F.t.toFixed(1)} °C. Measured mean ${Math.round(m)} mm. It repeats the real year ${run.years?.find((q) => q[0] === F.year)?.[1] ?? ''} in the climate of the projection.` : `Precipitation per hydrological year at ${Math.round(z)} m, October to September. ${T.year}: ${Math.round(T.p)} mm, ${place(T.rank_p)}driest of ${t.length}; ${T.t.toFixed(1)} °C, ${place(T.rank_t)}warmest. Mean ${Math.round(m)} mm. Red: the five driest.`;
}
const seedHeight = () => { const l = picked(site).map((i) => site.springs[i].z); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : (site.lo + site.hi) / 2; };

// ---------------------------------------------------------------- readouts

const fmt = (v) => { const a = Math.abs(v); if (a >= 1000) return Math.round(+v.toPrecision(4)).toLocaleString('en-US').replaceAll(',', ' '); return String(+v.toPrecision(3)); };
function nice(v) { const e = Math.pow(10, Math.floor(Math.log10(v))); return +([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * e >= v * 0.999) * e).toPrecision(2); }
const dateText = (d) => new Date(d * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const perDay = (v) => `${fmt(v)} m³ / day`;
function list(id, rows) {
  const dl = $(id);
  if (dl.children.length !== 2 * rows.length) dl.replaceChildren(...rows.flatMap(() => [el('dt'), el('dd')]));
  rows.forEach(([t, v], i) => { dl.children[2 * i].textContent = t; dl.children[2 * i + 1].textContent = v; });
}
const sumOf = (r, key, i0, i1) => { let s = 0; for (let d = Math.max(0, i0); d <= i1; d++) s += r.days[d * C + COL[key]]; return s; };

function readouts(r, f) {
  const i1 = f.day - r.from, i0 = Math.max(0, i1 - 364), mm = (v) => `${fmt(v)} mm`;
  $('clockTime').textContent = dateText(f.day);
  const y = yieldOf(r), q = meanOf(y, i1 - r.every + 1, i1);
  $('clockFlow').textContent = (f.day > run.measured ? (state.horizon === '0' ? 'ASSUMED WEATHER · ' : 'PROJECTION · ') : '') + `${pickName()} ${perDay(q)}`;
  $('timelineTime').textContent = isoOf(f.day);
  const store = (k) => r.days[i1 * C + COL[k]] - r.days[i0 * C + COL[k]];
  const rows = [['RAIN AND SNOW', mm(sumOf(r, 'p', i0, i1))], ['− EVAPORATION', mm(sumOf(r, 'et', i0, i1))], ['− RUNOFF', mm(sumOf(r, 'runoff', i0, i1))], ['NEW GROUNDWATER', mm(sumOf(r, 'recharge', i0, i1))], ['CHANGE OF GROUNDWATER', mm(store('groundwater'))], ['MISSING FOR PLANTS', mm(sumOf(r, 'deficit', i0, i1))]];
  const irr = sumOf(r, 'irrigation', i0, i1); if (irr > 0) rows.push(['IRRIGATION', `${fmt((irr / 1000) * geo.order.length * site.dx ** 2)} m³`]);
  list('balance', rows);
  const past = []; for (let d = i1 - 365; d >= 15; d -= 365) past.push(meanOf(y, d - 15, d + 15));
  const flow = flowsAt(r, f), on = picked(r.site);
  let low = Infinity, at = 0; for (let d = 15; d <= Math.min(y.length - 1, i1); d++) if (y[d] < low) { low = y[d]; at = d; }
  list('space', [['YIELD NOW', `${perDay(q)}`], ['', `${fmt(q / 1.44)} l / min`], ['SAME DATE, EARLIER YEARS', past.length ? perDay(meanOf(past, 0, past.length)) : '–'], ['LOWEST SO FAR', Number.isFinite(low) ? `${fmt(low)} · ${isoOf(r.from + at)}` : '–'], ['RUNNING / DRY', `${on.filter((i) => flow[i] > 0.5).length} / ${on.filter((i) => flow[i] <= 0.5).length}`]]);
  $('particleCountStatus').textContent = `${geo.order.length} cells of ${site.dx} m`;
  // Supply
  const say = [];
  if (state.demand > 0) for (const [k, name] of [['now', 'As it is'], ['plan', 'Design']]) if (runs[k]?.n) { const s = supply(yieldOf(runs[k]), state.demand, state.tank); say.push(`${name}: ${s.days ? `${s.days} days short, ${fmt(s.missing)} m³ missing` : 'always enough'}. ${s.need > 1 ? `A storage of ${fmt(s.need)} m³ would have covered the whole period.` : ''}`); }
  $('supplyNote').textContent = say.join(' ') || 'Enter a demand to see on how many days the chosen springs are not enough.';
  if (why?.done) answer(r, f);
}

function answer() {
  const l = picked(site), ns = site.springs.length, end = (k) => { const v = why.result[k], n = v.flows.length / ns; let s = 0; for (let d = n - 30; d < n; d++) for (const i of l) s += v.flows[d * ns + i]; return s / 30; };
  const i1 = why.date - runs.now.from, is = meanOf(yieldOf(runs.now), i1 - 29, i1), rain = end('rain'), warm = end('warmth'), both = end('both'), lost = both - is;
  const box = el('div', { className: 'answer' }), b = (t) => el('b', { textContent: t });
  box.append(b(`${perDay(is)}`), ` in the thirty days up to ${dateText(why.date)}. With average rain and snow since ${dateText(why.from)} it would be `, b(perDay(rain)), ', with average temperature only ', b(perDay(warm)), ', with both ', b(perDay(both)), '. ');
  box.append(lost < 0.1 * both ? 'The weather explains no shortage here. Look at other dates, at the intakes or at the demand.' : `In the model the missing rain and snow explain ${Math.round((100 * Math.max(0, Math.min(1, (rain - is) / lost))))} % of the loss of ${perDay(lost)}. Intakes, pipes and demand are not included.`);
  $('whyNote').replaceChildren(box);
}

function compareNote() {
  for (const k of ['now', 'plan', 'diff']) { const b = $('mode_' + k); b.classList.toggle('active', k === 'diff' ? state.diff : !state.diff && state.version === k); b.disabled = k === 'plan' && !runs.plan; }
  $('compareWhat').textContent = `OF: ${MAPS[state.ground].label}. Change it under 2.1, GROUND SHOWS.`;
  if (!state.diff) { $('compareNote').textContent = 'Choose what to compare, or press DIFFERENCE above the model.'; return; }
  const D = difference(), M = MAPS[state.ground]; if (state.ground === 'geology') { $('compareNote').textContent = 'The geology is the same in every version and at every date.'; return; }
  if (state.ground === 'cover' && D) { $('compareNote').textContent = `Land cover changed on ${Math.round(1000 * D.up) / 10} % of the area.`; return; }
  if (!D) { $('compareNote').textContent = ops.length ? 'Design and land as it is are being calculated on the same fine grid. The map follows.' : 'Draw a design first, or compare the shown date with today.'; return; }
  const [x, y] = M.wet < 0 ? ['more', 'less'] : ['higher', 'lower'], S = D.S;
  $('compareNote').textContent = `${S.A === runs.plan ? 'Design' : 'As it is'}, ${spanText(S.a)}, minus ${S.B === runs.plan ? 'design' : 'as it is'}, ${spanText(S.b)}. Mean ${signed(D.mean, M.digits)} ${M.unit}; ${x} on ${Math.round(100 * D.up)} % of the area, ${y} on ${Math.round(100 * D.down)} %.` + (chosen ? ` At the clicked point ${signed(D.map[chosen.cell], M.digits)} ${M.unit}.` : '') + (state.compare !== 'design' && S.a[1] <= run.measured ? ' The shown date is not in the future: choose a year under 2.2 and move the timeline.' : '');
}

/** Periods of thirty years: control and design side by side. */
let futureKey = '';
function futureTable() {
  const box = $('futureTable'); if (state.horizon === '0' || !runs.now?.n) { if (box.children.length) box.replaceChildren(); futureKey = ''; return; }
  const end = +state.horizon, this_ = +isoOf(run.measured).slice(0, 4), spans = [[Math.max(+state.start, this_ - 29), this_]]; for (const e of [2050, 2075, 2100, 2126]) if (e <= end) spans.push([e - 29, e]);
  const key = [state.pick, chosen?.index, state.demand, state.tank, runs.now.n, runs.plan?.n, ...spans.flat()].join(); if (key === futureKey) return; futureKey = key;
  const of = (r, [a, b]) => {
    const i0 = Math.max(0, dayNumber(`${a}-01-01`) - r.from), i1 = dayNumber(`${b}-12-31`) - r.from; if (i1 >= r.n && b > +isoOf(run.measured).slice(0, 4)) return null;
    const last = Math.min(i1, r.n - 1), y = yieldOf(r); let low = Infinity, sum = 0; for (let d = i0; d + 29 <= last; d += 5) low = Math.min(low, meanOf(y, d, d + 29));
    const n = (last - i0 + 1) / 365.25; sum = meanOf(y, i0, last);
    return { mean: sum, low, lack: sumOf(r, 'deficit', i0, last) / n, recharge: sumOf(r, 'recharge', i0, last) / n, t: sumOf(r, 't', i0, last) / (last - i0 + 1), p: sumOf(r, 'p', i0, last) / n, short: state.demand ? supply(y.slice(i0, last + 1), state.demand, state.tank).days / n : null };
  };
  const A = spans.map((q) => of(runs.now, q)), P = runs.plan ? spans.map((q) => of(runs.plan, q)) : null, cell = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '…' : fmt(v));
  const rows = [['TEMPERATURE °C', 't', 1], ['RAIN AND SNOW mm/a', 'p', 1], ['MEAN YIELD m³/DAY', 'mean'], ['DRIEST MONTH m³/DAY', 'low'], ...(state.demand ? [['DAYS SHORT A YEAR', 'short']] : []), ['NEW GROUNDWATER mm/a', 'recharge'], ['PLANTS LACK mm/a', 'lack']];
  const t = el('table'), tr = (kind, ...c) => { const e = el('tr'); c.forEach((x, i) => e.append(el(i && kind !== 'head' ? 'td' : 'th', { textContent: x }))); if (kind === 'plan') e.className = 'plan'; t.append(e); };
  tr('head', '', ...spans.map(([a, b]) => `${a}–${b}`));
  for (const [name, k, once] of rows) { tr('now', name, ...A.map((q) => cell(q?.[k]))); if (P && !once) tr('plan', 'with the design', ...P.map((q) => cell(q?.[k]))); }
  box.replaceChildren(t);
}

let legendKey = '';
function legends() {
  const key = [state.ground, state.diff, state.compare, state.sheds, state.shedKind, state.fills, state.borders, !!masks, state.dots, state.others, state.dryOnes, state.faces, state.showSection, state.contourLines, view.contourStep, state.ways, chosen?.kind, state.houses].join(); if (key === legendKey) return; legendKey = key;
  const box = (name, bar, a, b, c) => { const l = el('div', { className: 'overlay-box legend' }, el('div', { textContent: name })), s = el('div', { className: 'legend-bar' }); s.style.background = bar; l.append(s, el('div', { className: 'color-legend-scale' }, el('span', { textContent: a }), el('span', { textContent: b }), el('span', { textContent: c }))); return l; };
  const keys = (items) => { const l = el('div', { className: 'overlay-box legend' }); items.forEach(([c, t]) => { const i = el('i'); i.style.background = c; l.append(el('div', { className: 'legend-key' }, i, t)); }); return l; };
  const G = state.ground, out = [], grad = (...c) => `linear-gradient(90deg, ${c.join(', ')})`;
  const M = MAPS[G];
  if (state.diff) { const l = css(COLOURS.down), h = css(COLOURS.up), flip = M.wet < 0, what = { design: 'DESIGN − AS IT IS', time: 'SHOWN DATE − TODAY', both: 'DESIGN THEN − TODAY', usual: '12 MONTHS − MEAN OF ALL YEARS' }[state.compare]; out.push(G === 'cover' ? keys([[h, 'CHANGED LAND COVER']]) : G === 'geology' ? keys([[css(COLOURS.land), 'GEOLOGY DOES NOT CHANGE']]) : box(`${G === 'plain' ? 'TERRAIN HEIGHT' : M.label}, ${what}`, grad(flip ? h : l, css(COLOURS.land), flip ? l : h), `−${M.scale} ${M.unit}`, 0, `+${M.scale} ${M.unit}`)); }
  else if (M.ramp) out.push(...(G === 'normal' ? [keys([[css(COLOURS.land), 'GROUNDWATER COMES OUT HERE']])] : []),box(`${M.label}${['%', 'points'].includes(M.unit) ? '' : ' ' + M.unit}`, rampCss(M.ramp), ...M.marks), ...(G === 'suit' ? [keys([[css(COLOURS.slide), 'MAPPED SLIDE: NO ADDED WATER']])] : []));
  if (!state.diff && G === 'cover') out.push(keys(COVERS.map((c, i) => [css(COVER_COLOUR[i]), c.name.toUpperCase()])));
  if (!state.diff && G === 'geology') { const names = [...new Set(geo.order.length ? Array.from(geo.order, (c) => geo.site.looseName[c] ?? geo.site.rockName[c]) : [])].slice(0, 12); out.push(keys(names.map((k) => [GEO_COLOUR[k] ?? '#777', k.toUpperCase()]))); }
  const list = [], many = `linear-gradient(90deg, ${PASTELS.slice(0, 4).map(css).join(', ')})`;
  if ((state.fills || state.borders) && state.sheds !== 'none') list.push(...(state.sheds === 'all' ? [[many, `WATERSHEDS OVER ${fmt(state.minArea)} km²`]] : masks ? [[css(COLOURS.surface), 'WATERSHED ON SURFACE'], ...(masks.under ? [[css(COLOURS.under), 'GROUNDWATER FROM HERE']] : [])] : [[many, state.shedKind === 'under' ? 'GROUND FEEDING A SPRING' : 'WATERSHED OF A SPRING']]));
  if (state.ways) { const g = state.shedKind === 'under' && state.sheds !== 'all'; list.push([css(g ? COLOURS.groundWay : COLOURS.way), g ? 'WAY OF THE GROUNDWATER' : 'WAY OF THE SURFACE WATER']); }
  if (chosen?.kind === 'point') list.push([css(COLOURS.run), 'FROM THE POINT, SURFACE'], [css(COLOURS.ground), 'FROM THE POINT, GROUND']);
  if (state.dots || state.others) list.push([css(COLOURS.spring), 'SPRING, RING: CAPTURED'], ...(state.dryOnes ? [[css(COLOURS.dry), 'DRY SPRING']] : []));
  if (state.contourLines && view.contourStep) list.push([css(COLOURS.contour), `CONTOUR LINES ${view.contourStep} m`]);
  if (list.length) out.push(keys(list));
  if (state.showSection || state.faces) out.push(box('SECTION: WATER, LITRES PER m³', rampCss('water'), 0, 125, 250));
  $('legends').replaceChildren(...out);
}

function notes() {
  if (!site) return;
  const s = site, show = (key, on) => fields[key].wrap.classList.toggle('hidden', !on), km = (v) => fmt(v / 1000);
  $('siteNote').replaceChildren(...(s.invented ? [...(problem ? [`The Swiss data could not be read (${problem}). Choose the place again to retry.`] : []), 'An invented slope with invented weather, to see the principle. It needs no connection.'] : [
    `${km(s.nx * s.dx)} × ${km(s.ny * s.dx)} km, ${Math.round(s.lo)} to ${Math.round(s.hi)} m, cells of ${s.dx} m.`,
    s.flight ? `TERRAIN: swissALTI3D, flown ${s.flight[0] === s.flight[1] ? s.flight[0] : s.flight.join('–')}.` : `TERRAIN: swissALTI3D, one height every ${s.dx / 2} m.`,
    `SPRINGS: ${s.counts.springs} on the geological map, ${s.springs.filter((q) => q.captured).length} model cells with captured ones.`,
    s.missing.includes('thickness') ? 'GROUND: thickness of the deposits not available here, 4 m assumed.' : `GROUND: deposits up to ${Math.round(Math.max(...s.thickness))} m thick, GeoCover and thickness model.`,
    ...(s.missing.includes('cover') ? ['LAND COVER: could not be read, meadow assumed. The results are not reliable. Choose the place again.'] : []),
    ...(s.tracers.length ? [`TRACER TESTS: ${s.tracers.length} injections on the FOEN register, last ${String(s.tracers.map((t) => t.date).sort((a, b) => String(a).split('.').reverse().join('').localeCompare(String(b).split('.').reverse().join(''))).at(-1))}.`] : []),
    ...(town.count && town.site === s ? [`BUILDINGS: ${town.count}, swissBUILDINGS3D.`] : []),
    s.dx >= 90 ? 'VALLEY SCALE: for comparing areas and strategies. OPEN A DETAIL gives finer cells for one slope; your works come along.' : 'SLOPE SCALE: draw single works here.'
  ]).map((t) => el('div', { textContent: t })));
  $('detailButton').classList.toggle('hidden', !request); $('backButton').classList.toggle('hidden', !parent);
  fields.cell.wrap.classList.toggle('hidden', !request);
  const st = weather.stations, y = (d) => isoOf(d).slice(0, 4);
  $('weatherNote').textContent = st ? `MeteoSwiss. Rain: ${st.p.map((q) => `${q.name} (${q.z} m, ${fmt(q.km)} km, since ${y(q.from)})`).join(', ')}; temperature: ${st.t.map((q) => `${q.name} (${q.z} m)`).join()}. Rain increases by ${fmt(weather.gradient.rain * 1e4)} % per 100 m. Until ${dateText(weather.to)}.` : 'Invented weather.';
  const far = state.horizon !== '0', seasons = ['winter', 'spring', 'summer', 'autumn'];
  show('path', far); show('seed', far);
  const T0 = (weather.trends ??= trends(weather)), per = (v) => signed(v * 10, 2), rain = T0.map((q, i) => (q.sureP ? `${seasons[i]} ${signed(q.rain * 1000, 1)} %` : '')).filter(Boolean);
  $('futureNote').replaceChildren(...[
    `Measured since 1981, °C per ten years: ${T0.map((q, i) => `${seasons[i]} ${per(q.warming)}`).join(', ')}. Rain per ten years: ${rain.length ? rain.join(', ') + '; the other seasons show no trend beyond chance' : 'no season shows a trend beyond chance, so it stays unchanged'}.`,
    ...(far ? [{ trend: 'CONTROL WITH EXTRAPOLATED DATA: these trends continue in a straight line.', today: 'Real years in the climate of today, without further warming.', two: 'Climate CH2025: +1.6 °C, summer +2.1 °C against 1991–2020, reached in 2050. Summer rain −5 % and winter rain +5 % are assumptions.', three: 'Climate CH2025: +2.9 °C, summer +3.6 °C against 1991–2020, reached in 2100 and unchanged afterwards. Summer rain −15 % and winter rain +10 % are assumptions.' }[state.path],
      'AS IT IS and DESIGN get exactly the same weather. The years are real ones in a drawn order: read periods, not single years.', 'The table shows means of thirty years. The driest month is the lowest within them.',
      ...(runs.now && !runs.now.ready ? ['A century takes one to three minutes. You can look around meanwhile.'] : [])] : ['Choose a year to calculate beyond today.'])
  ].map((t) => el('div', { textContent: t })));
  const ahead = state.ahead !== 'none';
  show('aheadYears', ahead); show('climate', ahead); for (const k of ['warming', 'summerWarming', 'summer', 'winter']) show(k, ahead && state.climate !== 'now');
  $('climateNote').textContent = !ahead ? '' : `Repeats the hydrological year ${run?.like ?? ''}.` + (state.climate !== 'now' ? ' Warming from Climate CH2025 against 1991–2020, less what the year already had. The change of rain is an assumption.' : '');
  show('minArea', state.sheds === 'all'); show('shedKind', state.sheds !== 'all'); show('summer', ahead && state.climate !== 'now');
  $('groundHow').textContent = HOW.ground[state.ground]; $('chartHow').textContent = HOW.chart[state.chart]; $('shedsHow').textContent = HOW.sheds[state.sheds] + (state.sheds === 'springs' ? ' ' + HOW.shedKind[state.shedKind] : '');
  const T = WORKS[tool]; for (const k of ['depth', 'spacing', 'height', 'cover']) show(k, !!T?.fields.includes(k));
  $('toolNote').textContent = T ? T.hint : 'Choose a tool, then draw in the model.';
  const o = { rule: state.rule, low: state.low, high: state.high, spare: state.spare }, cells = ruleCells(site, o, (site.traits ??= traits(site)));
  $('ruleNote').textContent = `${RULES[state.rule].note} Suitable here: ${fmt((cells.length * site.dx ** 2) / 1e4)} ha, of which ${state.share} %.`;
  $('works').replaceChildren(...ops.map((w, i) => { const b = el('button', { type: 'button', textContent: '×', ariaLabel: 'Remove' }); b.addEventListener('click', () => { ops.splice(i, 1); worksChanged(); }); return el('div', {}, workName(w), b); }));
  $('undoButton').disabled = $('clearButton').disabled = !ops.length; $('variantButton').disabled = !runs.now?.ready || (ops.length && !runs.plan?.ready);
  $('suitButton').classList.toggle('active', state.ground === 'suit');
  const slides = ops.filter((w) => w.points && ['basin', 'swales', 'pond', 'terraces'].includes(w.type) && w.points.some(([x, y2]) => site.slide?.[Math.floor(x / site.dx) + Math.floor(y2 / site.dx) * site.nx]));
  $('designNote').textContent = (slides.length ? 'CAUTION: a work lies on a mapped slide. More water in the ground can set a slide moving. This needs a geologist. ' : '') + (ops.length ? (runs.plan?.site.nest ? `Calculated on a terrain with a point every ${fmt(runs.plan.site.nest.h)} m${nearby.close ? ' (swissALTI3D 0.5 m)' : ''}, soil and groundwater below it in cells of ${fmt(runs.plan.site.nest.g)} m. ` : ops.some((w) => w.type !== 'rule') && runs.plan ? 'The works cover too much land for the fine grid and are added to the large cells. ' : '') + 'Compare in the chart, or press DIFFERENCE above the model.' : '');
  const [E, N] = shift(); $('coordNote').textContent = state.coords === 'local' || s.invented ? 'Metres from the south-west corner, Z up.' : `E and N in the Swiss grid${state.coords === 'shifted' ? `, minus ${E} / ${N}` : ''}. Heights in m.ü.M.`;
  fields.pick.select.options[1].hidden = state.place !== 'feldis' && !groupSprings().length;
  const clear = state.filmBack === 'transparent'; show('alpha', clear); show('ink', clear); show('imageInk', state.imageBack === 'transparent');
  $('filmNote').textContent = (clear ? { matte: 'H.265 cannot hold transparency when a browser writes it. You get two MP4 files: the picture on black, and a matte film whose white parts are the picture. After Effects, Premiere, Resolve and Final Cut use it as a luma matte.', webm: 'One WebM file (VP9) with real transparency, recorded in real time. QuickTime does not open it.', png: 'One PNG with transparency per picture, in a ZIP file.' }[state.alpha] : 'MP4, H.265. If your browser cannot write H.265, the film is saved in H.264.') + ' Recording starts at the shown date and ends at the end of the timeline or with STOP.';
  drawVariants();
}
const workName = (o) => (o.type === 'rule' ? `${RULES[o.rule].label} · ${o.share} %` : o.type === 'mesh' ? 'SHAPED TERRAIN' : WORKS[o.type].label + (WORKS[o.type].kind === 'area' ? ` · ${fmt(areaOfWork(o) / 1e4)} ha` : ''));
const areaOfWork = (o) => Math.abs(o.points.reduce((a, p, i) => { const q = o.points[(i + 1) % o.points.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

/** Figures to compare versions with, from the last October on. */
function figures(r) {
  const a = Math.max(0, dayNumber(`${hydroYear(run.measured) - 2}-10-01`) - r.from), b = r.n - 1, y = yieldOf(r); let low = Infinity, peak = 0;
  for (let d = a + 29; d <= b; d++) low = Math.min(low, meanOf(y, d - 29, d));
  for (let d = a; d <= b; d++) peak = Math.max(peak, r.days[d * C + COL.runoff]);
  const years = (b - a + 1) / 365, s = state.demand ? supply(y.slice(a), state.demand, state.tank) : null;
  return { low, short: s?.days, recharge: sumOf(r, 'recharge', a, b) / years, lack: sumOf(r, 'deficit', a, b) / years, peak, water: ((sumOf(r, 'irrigation', a, b) / years) / 1000) * geo.order.length * site.dx ** 2 };
}
/** Difference map as grid for GIS, and as a flat picture with north up. */
function exportDifference() {
  setMode('diff'); const D = difference(); if (!D) { setStatus('NOTHING TO COMPARE YET'); return; }
  save(new Blob([ascGrid(D.map, site)], { type: 'text/plain' }), `groundwater-${state.place}-difference-${state.compare}-${state.ground}-${isoOf(D.S.a[1])}.asc`);
}
async function mapImage() {
  setMode('diff'); const D = difference(); if (!D) { setStatus('NOTHING TO COMPARE YET'); return; }
  const k = Math.max(1, Math.ceil(1600 / Math.max(site.nx, site.ny))), W = site.nx * k, H = site.ny * k, c = el('canvas', { width: W, height: H + 74 }), g = c.getContext('2d'), M = MAPS[state.ground], t = document.createElement('canvas');
  t.width = site.nx; t.height = site.ny; const q = t.getContext('2d'), im = q.createImageData(site.nx, site.ny);
  for (const cell of geo.order) { const x = cell % site.nx, y = site.ny - 1 - Math.floor(cell / site.nx), d = D.map[cell], m = Math.min(1, Math.sqrt(Math.abs(d) / M.scale)), h = d * (M.wet || 1) > 0 ? COLOURS.up : COLOURS.down, z = site.z, i = cell, near = (q, ok) => (ok && site.inside[q] ? z[q] : z[i]), light = Math.max(0.72, Math.min(1.12, 1 + 0.35 * (near(i + 1, x < site.nx - 1) - near(i - 1, x > 0) - near(i + site.nx, y > 0) + near(i - site.nx, y < site.ny - 1)) / (2 * site.dx))), o = 4 * (x + y * site.nx); for (let a = 0; a < 3; a++) im.data[o + a] = 255 * light * (0.9 * (1 - m) + h[a] * m); im.data[o + 3] = 255; }
  q.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(t, 0, 0, W, H);
  const at = (e) => [(e.e - site.E) / site.dx * k, H - (e.n - site.N) / site.dx * k]; g.fillStyle = '#111'; for (const s of site.springs) { const [x, y] = at(s); g.beginPath(); g.arc(x, y, s.captured ? 4 : 2, 0, 7); g.fill(); }
  g.strokeStyle = '#111'; g.lineWidth = 2; for (const o of ops) if (o.points) { g.beginPath(); o.points.forEach(([x, y], i) => (i ? g.lineTo(x / site.dx * k, H - y / site.dx * k) : g.moveTo(x / site.dx * k, H - y / site.dx * k))); if (WORKS[o.type].kind === 'area') g.closePath(); g.stroke(); }
  g.fillStyle = '#fff'; g.fillRect(0, H, W, 74); const bar = g.createLinearGradient(16, 0, 256, 0), flip = M.wet < 0; bar.addColorStop(0, css(flip ? COLOURS.up : COLOURS.down)); bar.addColorStop(0.5, '#e5e5e5'); bar.addColorStop(1, css(flip ? COLOURS.down : COLOURS.up)); g.fillStyle = bar; g.fillRect(16, H + 42, 240, 10);
  g.fillStyle = '#111'; g.font = '500 14px ' + FONT; g.fillText(`${M.label}: ${$('compareNote').textContent.split('. Mean')[0]}`, 16, H + 26); g.font = '12px ' + FONT; g.fillText(`−${M.scale} ${M.unit}`, 16, H + 68); g.textAlign = 'right'; g.fillText(`+${M.scale} ${M.unit}`, 256, H + 68);
  const km = [100, 200, 500, 1000, 2000, 5000].findLast((v) => v / site.dx * k < W / 4) ?? 100, w = km / site.dx * k; g.fillRect(W - 16 - w, H + 46, w, 3); g.fillText(`${km >= 1000 ? km / 1000 + ' km' : km + ' m'} · N ↑ · Data: swisstopo, MeteoSwiss, FSO`, W - 16, H + 66);
  save(await png(c), `groundwater-${state.place}-difference-${state.compare}-${state.ground}-${isoOf(D.S.a[1])}.png`);
}
function saveVariant() {
  if (!variants.length && runs.now.ready) variants.push({ name: 'AS IT IS', ops: [], ...figures(runs.now) });
  if (ops.length && runs.plan?.ready) variants.push({ name: `${variants.length} · ${ops.map(workName).join(' + ')}`.slice(0, 90), ops: structuredClone(ops), ...figures(runs.plan) });
  notes();
}
function drawVariants() {
  if (!variants.length) { $('variants').replaceChildren(); return; }
  const rows = [['LOWEST YIELD m³/DAY', 'low'], ['DAYS SHORT', 'short'], ['NEW GROUNDWATER mm/a', 'recharge'], ['PLANTS LACK mm/a', 'lack'], ['PEAK RUNOFF mm/DAY', 'peak'], ['IRRIGATION m³/a', 'water']];
  $('variants').replaceChildren(...variants.map((v, i) => {
    const load = el('button', { type: 'button', textContent: v.name }); load.addEventListener('click', () => { ops = structuredClone(v.ops); worksChanged(); });
    const dl = el('dl'); for (const [t, k] of rows) if (v[k] !== undefined && !(k === 'water' && !v[k])) { const d = i && variants[0][k] !== undefined ? v[k] - variants[0][k] : 0; dl.append(el('dt', { textContent: t }), el('dd', { textContent: fmt(v[k]) + (i && Math.abs(d) > 1e-6 ? ` (${d > 0 ? '+' : '−'}${fmt(Math.abs(d))})` : '') })); }
    return el('div', { className: 'sediment' }, load, dl);
  }));
}

function syncAll() { for (const f of Object.values(fields)) f.sync(); notes(); layout(); redraw(); }
const covered = () => (state.showChart ? state.chartHigh + 16 : 0) + (state.showSection ? state.sectionHigh + 8 : 0) + 16;
function fit() { view.inset = covered() + (state.showLegends ? 74 : 0); view.fit(state.camera); redraw(); }
function layout() {
  document.body.classList.toggle('paper', state.theme === 'paper');
  $('sectionPanel').classList.toggle('hidden', !state.showSection); $('chartPanel').classList.toggle('hidden', !state.showChart); $('legends').classList.toggle('hidden', !state.showLegends);
  $('sectionPanel').style.height = state.sectionHigh + 'px'; $('chartPanel').style.height = state.chartHigh + 'px'; $('sectionPanel').style.bottom = (state.showChart ? state.chartHigh + 24 : 16) + 'px'; $('legends').style.bottom = covered() - 2 + 'px'; $('scaleBar').classList.toggle('hidden', state.camera !== 'top');
  if (!tool) { if (chosen && masks) describe(); else $('hint').textContent = hintText(); }
}

// ------------------------------------------------------------------- tools

const hintText = () => 'CLICK ANY POINT OR SPRING TO SEE WHERE ITS WATER GOES · ' + (state.camera === 'top' ? 'DRAG TO PAN' : 'DRAG TO ORBIT · RIGHT-DRAG TO PAN') + ' · SCROLL TO ZOOM';
function setTool(key) {
  tool = key; draft = [];
  for (const [k, t] of Object.entries(WORKS)) t.button?.classList.toggle('active', k === key);
  $('sectionButton').classList.toggle('active', key === 'section'); $('detailButton').classList.toggle('active', key === 'detail');
  if (WORKS[key]?.fields.includes('depth')) { state.depth = { basin: 1.5, swales: 0.4, pond: 2, dam: 15, ditch: 1.5, intake: 3 }[key]; fields.depth.sync(); }
  view.canvas.style.cursor = key ? 'crosshair' : 'grab'; if (view.draft) view.draft.visible = false; view.dirty = true;
  const kind = WORKS[key]?.kind;
  $('hint').textContent = !key ? hintText() : key === 'section' ? 'CLICK BOTH ENDS OF THE SECTION · ESC TO CANCEL' : key === 'detail' ? 'CLICK TWO OPPOSITE CORNERS. INCLUDE THE SLOPE UP TO THE RIDGE · ESC TO CANCEL' : kind === 'point' ? 'CLICK TO PLACE · ESC TO STOP' : `CLICK TO ADD POINTS · DOUBLE-CLICK TO FINISH THE ${kind === 'area' ? 'AREA' : 'LINE'} · ESC TO CANCEL`;
  notes();
}

function addWork(o) { ops.push(o); worksChanged(); }
let later = 0;
function worksChanged() { showWorks(true); overlayKey = ''; drawWorks(); notes(); clearTimeout(later); later = setTimeout(() => { calculate(!runs.now?.ready); if (ops.length) { state.version = 'plan'; if (state.diff && ['time', 'usual'].includes(state.compare)) state.compare = 'design'; rebuildGeo(); syncAll(); } else if (!['time', 'usual'].includes(state.compare) && state.diff) setMode('now'); }, 500); }
function drawWorks() {
  if (!site || !view.works) return;
  // Shapes speak for themselves in the terrain. What lies below it, or is a point, needs a sign.
  view.setWorks(ops.filter((o) => o.points && (state.drawn || ['dam', 'intake'].includes(o.type))).map((o) => {
    const t = WORKS[o.type];
    if (t.kind === 'point') { const [x, y] = o.points[0], r = 0.35 * site.dx; return { colour: t.colour, lines: [[[x - r, y], [x, y + r], [x + r, y], [x, y - r], [x - r, y]]] }; }
    if (t.kind === 'line') return { colour: t.colour, lines: [o.points] };
    const lines = [[...o.points, o.points[0]]]; if (o.type === 'swales' || o.type === 'terraces') lines.push(...contours(o.points, o.spacing, site.fine).slice(0, 4000));
    return { colour: t.colour, lines };
  }));
}

/** A spring near the point, or the point itself moved onto the nearest stream. */
function choose(p) {
  const s = geo.site, L = Math.max(s.nx, s.ny) * s.dx;
  if (p.kind === 'spring' || p.kind === 'point') chosen = p;
  else {
    const [x, y] = p; let best = -1, d = 0.018 * L;
    const mine = new Set(picked(s)); s.springs.forEach((q, i) => { if (q.kind === 'ditch' || !(mine.has(i) ? state.dots : state.others)) return; const k = Math.hypot(q.e - s.E - x, q.n - s.N - y); if (k < d) { d = k; best = i; } });
    if (best >= 0) { const q = s.springs[best]; chosen = { kind: 'spring', index: best, cell: q.cell, x: q.e - s.E, y: q.n - s.N }; }
    else {
      const c = Math.floor(x / s.dx) + Math.floor(y / s.dx) * s.nx; if (!s.inside[c]) return;
      chosen = { kind: 'point', cell: c, x, y };
    }
  }
  if (chosen.kind === 'spring' && !s.springs[chosen.index]) { chosen = null; masks = null; view.setPath([], 1); return; }
  const F = geo.fl?.flow; overlayKey = '';
  if (F) {
    // A click beside a stream means the stream, a spring lies in its hollow.
    chosen.fine = snap(F, chosen.x, chosen.y, chosen.kind === 'spring' ? Math.max(12, 0.3 * s.dx) : Math.max(1.5 * F.dx, 0.006 * L)); masks = { surface: catchments(F, [{ cell: chosen.fine, id: 0 }]), area: F.area[chosen.fine], under: null };
  } else masks = null;
  if (chosen.kind === 'spring') { state.pick = 'one'; fields.pick.sync(); }
  describe(); redraw();
}
function describe() {
  if (!chosen || !masks || tool) return;
  let k = 0; if (masks.under) for (const v of masks.under.label) if (v >= 0) k++;
  $('hint').textContent = (chosen.kind === 'spring' ? springName(chosen.index) : 'POINT') + ` · SURFACE WATERSHED ${fmt(masks.area / 1e4)} ha` + (masks.under ? ` · GROUNDWATER FROM ${fmt((k * masks.under.dx ** 2) / 1e4)} ha` : '') + (chosen.end ? ` · WATER THAT SEEPS IN HERE COMES OUT AT: ${chosen.end}` : '') + ' · ESC TO CLOSE';
}

let press = null, grip = null;
/** Handle of the section line under the pointer: 0 and 2 are the ends, 1 the middle. */
function handleAt(e) {
  if (!site || !geo || tool || !state.secLine || film) return -1;
  const [a, b] = sectionLine(), P = [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b]; let best = -1, d = 14;
  P.forEach((p, i) => { const [x, y] = view.screen(...p), k = Math.hypot(x - e.clientX, y - e.clientY); if (k < d) { d = k; best = i; } });
  return best;
}
/** Is the pointer on the section line, or close to it? */
function nearLine(e) {
  if (!site || !geo || !state.secLine) return false; const [a, b] = sectionLine().map((p) => view.screen(...p)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  for (let t = 0; t <= 1.0001; t += 0.05) { const [P, Q] = sectionLine(), [x, y] = view.screen(P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t); if (Math.hypot(x - e.clientX, y - e.clientY) < Math.max(18, l / 36)) return true; } return false;
}
// Before the camera hears of it: a handle moves the line, not the view.
view.canvas.addEventListener('pointerdown', (e) => {
  press = [e.clientX, e.clientY]; const h = e.button === 0 ? handleAt(e) : -1; if (h < 0) return;
  grip = { h, ends: sectionLine() }; press = null; view.controls.enabled = false; view.canvas.setPointerCapture(e.pointerId);
}, { capture: true });
view.canvas.addEventListener('pointermove', (e) => {
  if (!grip) { if (!tool && !e.buttons) { view.canvas.style.cursor = handleAt(e) >= 0 ? 'move' : 'grab'; const on = nearLine(e); if (on !== !!sec.hot) { sec.hot = on; redraw(); } } return; }
  const p = view.pick(e); if (!p || !insideAt(...p)) return;
  if (grip.h === 1) { sec.x = p[0]; sec.y = p[1]; sectionChanged(); return; }
  const other = grip.ends[grip.h ? 0 : 1]; if (Math.hypot(p[0] - other[0], p[1] - other[1]) < 3 * site.dx) return;
  if (grip.h) setSection(other, p); else setSection(p, other);
});
const release = () => { if (!grip) return; grip = null; view.controls.enabled = true; };
view.canvas.addEventListener('pointerup', release); view.canvas.addEventListener('pointercancel', release);
view.canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !press || !geo || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 5) return;
  const p = view.pick(e); if (!p) return;
  if (!tool) { choose(p); return; }
  const t = WORKS[tool];
  if (t?.kind === 'point') { addWork(work([p])); setTool(null); return; }
  const q = draft.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.1 * site.dx) draft.push(p);
  if ((tool === 'section' || tool === 'detail') && draft.length === 2) {
    const [a, b] = draft, k = tool; setTool(null);
    if (k === 'section') { state.showSection = true; setSection(a, b); syncAll(); } else openDetail(a, b);
  }
  drawDraft();
});
const work = (points) => ({ type: tool, points, depth: state.depth, spacing: state.spacing, height: state.height, cover: +state.cover });
view.canvas.addEventListener('pointermove', (e) => { if (tool && draft.length && !e.buttons) drawDraft(view.pick(e)); });
view.canvas.addEventListener('dblclick', () => {
  const k = WORKS[tool]?.kind; if (!k || k === 'point') return;
  if (draft.length < (k === 'area' ? 3 : 2)) { $('hint').textContent = k === 'area' ? 'AN AREA NEEDS THREE POINTS OR MORE' : 'A LINE NEEDS TWO POINTS'; return; }
  const o = work(draft); setTool(null); addWork(o);
});
function drawDraft(cursor) {
  if (!tool || !draft.length) { view.draft.visible = false; view.dirty = true; return; }
  let pts = cursor ? [...draft, cursor] : draft;
  if (tool === 'detail' && cursor) { const [a] = draft; pts = [a, [cursor[0], a[1]], cursor, [a[0], cursor[1]], a]; } else if (WORKS[tool]?.kind === 'area' && pts.length > 2) pts = [...pts, pts[0]];
  if (pts.length < 2) return;
  view.draft.visible = true; view.drape(view.draft, pts); view.dirty = true;
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (tool) setTool(null); else if (chosen) { chosen = masks = null; view.setPath([], 1); overlayKey = ''; if (state.pick === 'one') { state.pick = groupSprings().length ? 'group' : 'captured'; fields.pick.sync(); } layout(); redraw(); } }
  if (e.key === ' ' && !/INPUT|SELECT|BUTTON|SUMMARY/.test(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); setPlaying(!playing); }
});

// ---------------------------------------------------------------- run, i/o

function setPlaying(on) {
  if (film) { film.stop = true; return; }
  const r = shownRun(); if (on && r && frame >= r.frames.length - 1) frame = 0;
  playing = on; $('playButton').textContent = on ? 'PAUSE' : 'PLAY'; $('playButton').classList.toggle('active', on);
  if (!runs.now?.worker && !runs.plan?.worker && !runs.base?.worker) setStatus(on ? 'RUNNING' : 'READY');
}
/** Names of places over the model. */
function labels() {
  const box = $('names'), l = state.names && town.names.length && town.site === site && geo ? view.placed(town.names) : [];
  while (box.children.length < l.length) box.append(el('span')); while (box.children.length > l.length) box.lastChild.remove();
  l.forEach((q, i) => { const e = box.children[i]; if (e.textContent !== q.name) e.textContent = q.name; e.className = q.rank === 3 ? 'top' : ''; e.style.transform = `translate(${q.px.toFixed(1)}px, ${q.py.toFixed(1)}px) translate(-50%, -100%)`; });
}
function setStatus(t) { $('status').textContent = t; }
function save(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const fileName = () => `groundwater-${state.place}-${isoOf(shownFrame()?.day ?? 0)}`;

const shift = () => (site.invented ? [0, 0] : [Math.floor(site.E / 1000) * 1000, Math.floor(site.N / 1000) * 1000]);
function toExport(x, y, z) { if (state.coords === 'local' || site.invented) return [x, y, z]; const [E, N] = state.coords === 'shifted' ? shift() : [0, 0]; return [x + site.E - E, y + site.N - N, z]; }

const inMask = (m, c) => { const F = geo.site.fine; return m.label[Math.floor((((c % F.nx) + 0.5) / F.nx) * m.nx) + Math.floor(((Math.floor(c / F.nx) + 0.5) / F.ny) * m.ny) * m.nx] >= 0; };
async function exportModel(format) {
  const f = shownFrame(); if (!f) return;
  setStatus('PREPARING ' + format.toUpperCase()); await new Promise((r) => setTimeout(r, 40));
  try {
    const s = geo.site, F = s.fine, n = F.nx * F.ny, inside = (c) => !!geo.valid[c], { at, w } = geo.weights;
    if (format === 'stl') {
      const k = state.printSize / Math.max(F.nx * F.dx, F.ny * F.dx), v = k * state.printScale; let lo = Infinity; for (let c = 0; c < n; c++) if (inside(c) && F.z[c] < lo) lo = F.z[c];
      save(toSTL([surface({ nx: F.nx, ny: F.ny, dx: F.dx, height: (c) => F.z[c], valid: inside, base: lo - state.printBase / v, map: (x, y, z) => [x * k, y * k, (z - lo) * v + state.printBase] })]), fileName() + '-print-mm.stl');
    } else {
      const layer = (name, color, height, valid) => ({ name, color, ...surface({ nx: F.nx, ny: F.ny, dx: F.dx, height, valid, map: toExport }) });
      const deep = (c) => { let v = 0; for (let e = 4 * c; e < 4 * c + 4; e++) v += w[e] * firstWater(f, at[e], geo.H); return v; }, rock = (c) => { let v = 0; for (let e = 4 * c; e < 4 * c + 4; e++) v += w[e] * f.depth[at[e]]; return v / 100; };
      const meshes = [layer('Terrain', [150, 140, 125], (c) => F.z[c], inside), layer('First_water', [60, 140, 215], (c) => F.z[c] - deep(c), inside), layer('Water_table_in_rock', [40, 80, 130], (c) => F.z[c] - rock(c), inside)];
      if (s !== site) meshes.push(layer('Terrain_as_it_is', [110, 110, 110], (c) => site.fine.z[c], inside));
      if (masks) { meshes.push(layer('Surface_watershed', [90, 200, 250], (c) => F.z[c] + 0.5, (c) => inside(c) && inMask({ label: masks.surface, nx: geo.fl.flow.nx, ny: geo.fl.flow.ny }, c))); if (masks.under) meshes.push(layer('Groundwater_catchment', [185, 130, 255], (c) => F.z[c] - deep(c) + 0.3, (c) => inside(c) && inMask(masks.under, c))); }
      if (view.patch) { const g = view.patch.geometry, p = g.attributes.position.array, vert = new Float64Array(p.length); for (let v = 0; v < p.length; v += 3) vert.set(toExport(p[v] / view.k + 0.5 * F.nx * F.dx, -p[v + 2] / view.k + 0.5 * F.ny * F.dx, p[v + 1] / view.k / view.exaggeration + view.zRef), v); meshes.push({ name: 'Works_in_detail', color: [185, 138, 60], vert, tri: Uint32Array.from(g.index.array) }); }
      if (view.houses && state.houses) { const p = town.xyz, vert = new Float64Array(p.length); for (let v = 0; v < p.length; v += 3) vert.set(toExport(p[v], p[v + 1], p[v + 2]), v); meshes.push({ name: 'Buildings', color: [190, 140, 120], vert, tri: Uint32Array.from({ length: p.length / 3 }, (_, v) => v) }); }
      const info = { Source: 'Groundwater, https://dennishaus.github.io/groundwater/', Date: isoOf(f.day), Coordinates: $('coordNote').textContent };
      const list = meshes.filter((m) => m.tri.length);
      save(format === '3dm' ? await to3DM(list, info) : toOBJ(list, info.Date + ', ' + info.Coordinates), `${fileName()}.${format}`);
    }
    setStatus('READY');
  } catch (e) { console.error(e); setStatus('ERROR · ' + e.message); }
}

/** The section in true proportions: x along the line, y in m.ü.M. */
async function exportSection() {
  const r = shownRun(), f = shownFrame(); if (!f) return;
  setStatus('PREPARING DWG');
  try {
    const [a, b] = sectionLine(), len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.min(6000, Math.max(60, Math.round(len / (view.detail ? 0.5 : Math.max(1, site.fine.dx))))), X = (q) => (len * q) / n;
    const layers = { Terrain: [52, 54, 58], Water_table: [47, 98, 140], Water_in_upper_storey: [147, 182, 191], Loose_ground_base: [139, 109, 76], Jointed_rock_base: [110, 110, 110], Model_base_200m: [150, 150, 150], Springs: [47, 98, 140], Springs_dry: [180, 87, 63], Grid: [200, 200, 200], Text: [52, 54, 58] };
    const d = { layers, lines: [], fills: [], circles: [], texts: [] };
    /** Unbroken stretches of the line inside the model. */
    const runsOf = (col) => { const out = []; let l = null; col.forEach((c, q) => { if (!c) { l = null; return; } if (!l) out.push((l = [])); l.push([X(q), c]); }); return out; };
    const add = (col, tail, fill) => { for (const l of runsOf(col)) {
      const at = (fn) => l.map(([x, c]) => [x, fn(c)]);
      d.lines.push({ layer: 'Terrain' + tail, points: at((c) => c.z) }, { layer: 'Water_table' + tail, points: at((c) => c.base - Math.min(DEPTH, c.depth)) });
      if (fill) { d.lines.push({ layer: 'Loose_ground_base', points: at((c) => c.base - Math.min(DEPTH, c.loose)) }, { layer: 'Jointed_rock_base', points: at((c) => c.base - c.H) }, { layer: 'Model_base_200m', points: at((c) => c.base - DEPTH) }); d.fills.push({ layer: 'Water_in_upper_storey', points: [...at((c) => c.base - Math.max(0, c.H - c.hang)), ...at((c) => c.base - c.H).reverse()] }); }
    } };
    const col = profile(f, n); add(col, '', true);
    if (geo.site !== site && runs.now.frames[frame]) { layers.Terrain_as_it_is = [150, 140, 125]; layers.Water_table_as_it_is = [170, 190, 200]; add(profile(runs.now.frames[frame], n).map((c) => c && { ...c, z: c.base }), '_as_it_is', false); }
    for (const { o, a: t } of worksAlong()) if (o.type === 'dam') { const c = col[Math.round(t * n)]; if (c) { layers.Underground_dam = [58, 60, 66]; d.lines.push({ layer: 'Underground_dam', points: [[t * len, c.base], [t * len, c.base - Math.min(DEPTH, o.depth)]] }); } }
    let lo = Infinity, hi = -Infinity; for (const c of col) if (c) { lo = Math.min(lo, c.z - DEPTH); hi = Math.max(hi, c.z); }
    const h = nice(len / 160), step = nice((hi - lo) / 8), flow = flowsAt(r, f);
    for (let z = Math.ceil(lo / step) * step; z <= hi; z += step) { d.lines.push({ layer: 'Grid', points: [[0, z], [len, z]] }); d.texts.push({ layer: 'Text', x: -h, y: z - h / 2, h, text: `${Math.round(z)}`, align: 'right' }); }
    const along = nice(len / 8); for (let x = 0; x <= len; x += along) { d.lines.push({ layer: 'Grid', points: [[x, lo - 2 * h], [x, lo - h]] }); d.texts.push({ layer: 'Text', x, y: lo - 4 * h, h, text: `${Math.round(x)}` }); }
    for (const { i, t, q } of springsAlong(geo.site)) { const c = col[Math.round(t * n)]; if (!c) continue; const layer = (flow[i] ?? 0) > 0.5 ? 'Springs' : 'Springs_dry'; d.circles.push({ layer, x: t * len, y: c.z, r: h * 0.6 }); d.texts.push({ layer, x: t * len + h, y: c.z + h, h: h * 0.8, text: `${q.id || 'new'}: ${fmt(flow[i] ?? 0)} m3/day` }); }
    const lv = (p) => (site.invented ? `${Math.round(p[0])} / ${Math.round(p[1])}` : `${Math.round(p[0] + site.E)} / ${Math.round(p[1] + site.N)}`);
    d.texts.push({ layer: 'Text', x: 0, y: hi + 6 * h, h: 1.4 * h, text: `Groundwater section, ${isoOf(f.day)}, ${state.version === 'plan' ? 'design' : 'as it is'}` }, { layer: 'Text', x: 0, y: hi + 3.5 * h, h, text: `${site.invented ? 'Local' : 'LV95'} ${lv(a)} to ${lv(b)}, direction ${Math.round(state.azimuth)} deg, metres, 1:1, no exaggeration` });
    save(new Blob([await toDWG(d)], { type: 'image/vnd.dwg' }), fileName() + '-section.dwg'); setStatus('READY');
  } catch (e) { console.error(e); setStatus('ERROR · ' + e.message); }
}

function exportTable() {
  const r = shownRun(); if (!r?.n) return;
  const names = ['rain_and_snow_mm', 'temperature_C', 'snowmelt_mm', 'evaporation_mm', 'runoff_mm', 'new_groundwater_mm', 'stored_groundwater_mm', 'snow_mm', 'soil_water_mm', 'captured_springs_mm', 'percolating_mm', 'missing_for_plants_mm', 'irrigation_mm'];
  const list = r.site.springs.map((q, i) => i).filter((i) => r.site.springs[i].kind !== 'ditch'), ns = r.site.springs.length, y = yieldOf(r);
  const out = [['date', ...names, 'chosen_springs_m3_per_day', ...list.map((i) => { const q = r.site.springs[i]; return `spring_${q.id || 'new'}_${q.captured ? 'captured_' : ''}${Math.round(q.e)}_${Math.round(q.n)}`; })].join(';')];
  for (let d = 0; d < r.n; d++) out.push([isoOf(r.from + d), ...Array.from(r.days.subarray(d * C, d * C + C), (v) => +v.toFixed(3)), +y[d].toFixed(2), ...list.map((i) => +r.flows[d * ns + i].toFixed(2))].join(';'));
  save(new Blob([out.join('\n')], { type: 'text/csv' }), fileName() + `-${state.version === 'plan' ? 'design' : 'as-it-is'}.csv`);
}

async function loadTerrain(file) {
  if (!file) return;
  try {
    setStatus('READING ' + file.name.toUpperCase());
    const t = await readBody(file, 1), [E, N] = shift();
    // Coordinates of the file: LV95, LV95 minus a round number, or local.
    const add = site.invented ? [0, 0] : t[0] > 2e6 ? [-site.E, -site.N] : state.coords === 'local' ? [0, 0] : [E - site.E, N - site.N];
    for (let k = 0; k < t.length; k += 3) { t[k] += add[0]; t[k + 1] += add[1]; }
    let hit = 0; for (let k = 0; k < t.length; k += 3) if (t[k] > 0 && t[k + 1] > 0 && t[k] < site.nx * site.dx && t[k + 1] < site.ny * site.dx) hit++;
    if (!hit) throw new Error('This surface lies outside the model. Check COORDINATES under EXPORT');
    setStatus('READY'); addWork({ type: 'mesh', triangles: t });
  } catch (e) { setStatus('ERROR · ' + e.message); }
}
async function loadYield(file) {
  if (!file) return;
  const out = [];
  for (const l of (await file.text()).split(/\r?\n/)) {
    const m = /^\s*"?(?:(\d{4})-(\d\d?)-(\d\d?)|(\d\d?)\.(\d\d?)\.(\d{4}))[^;,\t]*[;,\t]\s*"?([\d.]+(?:,\d+)?)/.exec(l); if (!m) continue;
    const d = Date.UTC(+(m[1] ?? m[6]), +(m[2] ?? m[5]) - 1, +(m[3] ?? m[4])) / 864e5, v = parseFloat(m[7].replace(',', '.')); if (Number.isFinite(v)) out.push([d, v]);
  }
  if (!out.length) { setStatus('NO LINES LIKE 2026-09-30;80 FOUND'); return; }
  observed = out.sort((a, b) => a[0] - b[0]); setStatus(`${out.length} MEASUREMENTS`); redraw();
}

// -------------------------------------------------------------------- film

// A film makes its pictures one by one, so that a slow computer gives the same film as a fast one.
const parts = () => (film.what === 'both' ? ['view', ...(state.showSection ? ['section'] : []), ...(state.showChart ? ['chart'] : [])] : [film.what]);
const PAPER = '#f5efe2';
/** One picture: the model, the section, the chart, or all as on the screen. */
function pictureOf(kind, even = false) {
  const V = $('viewer'), box = kind === 'section' || kind === 'chart' ? $(kind + 'Canvas') : view.canvas, one = kind === 'one', src = kind === 'one' ? view.canvas : box;
  let w = src.width, h = src.height; if (even) { w -= w % 2; h -= h % 2; }
  const c = (film.sheets ??= {})[kind] ??= document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); if (film.back !== 'transparent') { g.fillStyle = { black: '#000', white: '#fff', paper: PAPER }[film.back]; g.fillRect(0, 0, w, h); }
  g.drawImage(src, 0, 0); if (kind === 'section' || kind === 'chart') return c;
  const k = w / V.clientWidth, { strong, ink } = inks(); g.setTransform(k, 0, 0, k, 0, 0);
  if (one) { const v = V.getBoundingClientRect(); for (const id of ['section', 'chart']) { if (!state[id === 'section' ? 'showSection' : 'showChart']) continue; const e = $(id + 'Canvas'), b = e.getBoundingClientRect(), pad = 6; if (film.back === 'transparent') g.clearRect(b.left - v.left - pad, b.top - v.top - pad, b.width + 2 * pad, b.height + 2 * pad); else { g.fillStyle = { black: '#000', white: '#fff', paper: PAPER }[film.back]; g.fillRect(b.left - v.left - pad, b.top - v.top - pad, b.width + 2 * pad, b.height + 2 * pad); } g.drawImage(e, b.left - v.left, b.top - v.top, b.width, b.height); } }
  if (state.names && town.names.length) { g.textAlign = 'center'; g.textBaseline = 'alphabetic'; for (const q of view.placed(town.names)) { g.font = `500 ${q.rank === 3 ? 9 : 10.5}px ` + FONT; g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = strong === '#f1eee6' ? 'rgba(0,0,0,.65)' : 'rgba(251,247,238,.85)'; g.strokeText(q.name, q.px, q.py - 4); g.fillStyle = strong; g.fillText(q.name, q.px, q.py - 4); } }
  if (one) { g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillStyle = strong; g.font = '500 17px ' + FONT; g.fillText($('clockTime').textContent, V.clientWidth - 28, 38); g.fillStyle = ink; g.font = '500 9px ' + FONT; g.fillText($('clockFlow').textContent, V.clientWidth - 28, 54); }
  return c;
}
/** Picture on black and its transparency as grey values. */
function split(c) {
  const [a, b] = (film.pair ??= new Map()).get(c) ?? film.pair.set(c, [0, 1].map(() => document.createElement('canvas'))).get(c); for (const q of [a, b]) if (q.width !== c.width || q.height !== c.height) { q.width = c.width; q.height = c.height; }
  const g = a.getContext('2d'), m = b.getContext('2d'); g.fillStyle = m.fillStyle = '#000'; g.fillRect(0, 0, a.width, a.height); g.drawImage(c, 0, 0);
  m.globalCompositeOperation = 'copy'; m.drawImage(c, 0, 0); m.globalCompositeOperation = 'source-in'; m.fillStyle = '#fff'; m.fillRect(0, 0, b.width, b.height); m.globalCompositeOperation = 'destination-over'; m.fillStyle = '#000'; m.fillRect(0, 0, b.width, b.height); m.globalCompositeOperation = 'source-over';
  return [a, b];
}
function beginCapture(what, wide, back, ink) {
  film = { what, back, ink, own: true, width: wide === 'screen' ? Math.round($('viewer').clientWidth * Math.min(devicePixelRatio, 2)) : +wide, section: state.showSection, chart: state.showChart };
  if (what === 'section') state.showSection = true; if (what === 'chart') state.showChart = true; layout(); view.setWidth(film.width);
}
function endCapture() { state.showSection = film.section; state.showChart = film.chart; film = null; view.setWidth(0); layout(); overlayKey = ''; redraw(); }
/** Calculates the areas and draws everything once, without waiting for the screen. */
async function shoot(dt) {
  paint(); if (asking) { await asking; paint(); } moveDrops(performance.now(), dt); view.dirty = true; view.render();
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function record() {
  if (film) { film.stop = true; return; }
  const r = shownRun(); if (!r?.frames.length) return; setPlaying(false);
  const FPS = 30, clear = state.filmBack === 'transparent', way = clear ? state.alpha : 'mp4', out = []; let shots = 0, codec = '';
  try {
    beginCapture(state.filmWhat, state.filmWidth, state.filmBack, state.ink); $('recordButton').textContent = 'STOP AND SAVE'; $('recordButton').classList.add('active'); await shoot(0);
    const kinds = parts(), called = (k) => (k === 'one' ? 'picture' : k), images = [], sinksOf = new Map(); let bytes = 0;
    if (way === 'mp4' || way === 'matte') for (const k of kinds) { const c = pictureOf(k, true); sinksOf.set(k, await Promise.all((way === 'matte' ? [0, 1] : [0]).map(() => mp4(c.width, c.height, FPS)))); codec = sinksOf.get(k)[0].codec; }
    if (way === 'webm') for (const k of kinds) sinksOf.set(k, webm(pictureOf(k), FPS, film.width >= 3000 ? 60 : 30));
    let clock = 0, then = performance.now();
    for (; !film.stop; shots++) {
      const now = performance.now(), dt = way === 'webm' ? Math.min(0.2, (now - then) / 1000) : 1 / FPS; then = now;
      await shoot(dt);
      for (const k of kinds) {
        const c = pictureOf(k, way !== 'webm' && way !== 'png');
        if (way === 'png') { const data = new Uint8Array(await (await png(c)).arrayBuffer()); images.push({ name: `${called(k)}/${called(k)}_${String(shots).padStart(5, '0')}.png`, data }); bytes += data.length; }
        else if (way === 'matte') { const pair = split(c), s = sinksOf.get(k); await s[0].add(pair[0], shots); await s[1].add(pair[1], shots); }
        else if (way === 'mp4') await sinksOf.get(k)[0].add(c, shots);
      }
      if (frame >= r.frames.length - 1 || bytes > 1.8e9) { if (r.ready || bytes > 1.8e9) break; }
      clock += dt * state.speed * (7 / r.every); const step = Math.floor(clock); clock -= step; if (step) { frame = Math.min(r.frames.length - 1, frame + step); $('timeline').value = frame; }
      setStatus(`RECORDING · ${dateText(r.frames[frame].day).toUpperCase()} · ${(shots / FPS).toFixed(1)} s`);
      await pause(way === 'webm' ? Math.max(0, 1000 / FPS - (performance.now() - now)) : 0);
    }
    setStatus('SAVING FILM'); const name = fileName();
    if (way === 'png') out.push([zip(images), `${name}-png.zip`]); else for (const [k, s] of sinksOf) { if (way === 'webm') out.push([await s(), `${name}-${called(k)}.webm`]); else for (let i = 0; i < s.length; i++) out.push([await s[i].finish(), `${name}-${called(k)}${i ? '-matte' : ''}.mp4`]); }
    for (const [b, n] of out) { save(b, n); await pause(500); }
    setStatus(codec ? `READY · FILM SAVED AS ${codec}` : 'READY');
  } catch (e) { console.error(e); setStatus('ERROR · ' + e.message); }
  if (film) endCapture(); $('recordButton').textContent = 'RECORD'; $('recordButton').classList.remove('active');
}
async function saveImages() {
  if (film || !shownFrame()) return; setPlaying(false);
  try { beginCapture(state.imageWhat, state.imageWidth, state.imageBack, state.imageInk); await shoot(0.02); for (const k of parts()) { save(await png(pictureOf(k)), `${fileName()}-${k === 'one' ? 'picture' : k}.png`); await pause(400); } setStatus('READY'); } catch (e) { console.error(e); setStatus('ERROR · ' + e.message); }
  if (film) endCapture();
}

let barKey = '';
function scaleBar() {
  if (state.camera !== 'top' || !geo) return;
  const m = view.metresPerPixel, key = m.toPrecision(4); if (key === barKey) return; barKey = key;
  const v = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].findLast((x) => x / m <= 160) ?? 5;
  $('scaleBar').style.width = v / m + 'px'; $('scaleBar').textContent = (v >= 1000 ? v / 1000 + ' km' : v + ' m') + ' · N ↑';
}

const map = new SiteMap($('mapDialog'), (req) => { parent = null; ops = []; load({ ...req, name: 'own' }); });
$('mapDialog').addEventListener('close', () => { if (site) syncAll(); });
for (const k of ['now', 'plan', 'diff']) $('mode_' + k).addEventListener('click', () => setMode(k));
$('playButton').addEventListener('click', () => setPlaying(!playing));
$('resetButton').addEventListener('click', () => { setPlaying(false); frame = 0; $('timeline').value = 0; redraw(); });
$('timeline').addEventListener('input', (e) => { if (playing) setPlaying(false); frame = +e.target.value; goal = shownFrame()?.day ?? goal; redraw(); });
const seek = (e) => { const r = shownRun(); if (!r?.frames.length) return; const b = $('chartCanvas').getBoundingClientRect(), d = r.from + (zoom.chart[0] + ((e.clientX - b.left - axis.x0) / (axis.x1 - axis.x0)) * (zoom.chart[1] - zoom.chart[0])) * axis.total; let k = r.frames.findIndex((f) => f.day >= d); if (k < 0) k = r.frames.length - 1; if (playing) setPlaying(false); frame = k; goal = r.frames[k].day; $('timeline').value = k; redraw(); };
$('chartCanvas').addEventListener('pointerdown', (e) => { e.target.setPointerCapture(e.pointerId); seek(e); }); $('chartCanvas').addEventListener('pointermove', (e) => { if (e.buttons) seek(e); });
// Zoom with the wheel or two fingers, move sideways with the trackpad or by dragging the section.
const least = { section: () => { const [a, b] = sectionLine(); return 15 / Math.max(15, Math.hypot(b[0] - a[0], b[1] - a[1])); }, chart: () => Math.min(1, 21 / (axis.total || 21)) };
function show(which, a, b) {
  const wide = Math.max(least[which](), Math.min(1, b - a)), m = Math.max(0, Math.min(1 - wide, a)); zoom[which] = [m, m + wide]; $(which + 'Reset').classList.toggle('hidden', wide > 0.9999); redraw();
}
function zoomBy(which, factor, at) { if (!geo) return; const [a, b] = zoom[which], p = a + at * (b - a), w = Math.max(least[which](), Math.min(1, (b - a) * factor)); show(which, p - at * w, p + (1 - at) * w); }
function resetZoom(which) { zoom[which] = [0, 1]; $(which + 'Reset').classList.add('hidden'); redraw(); }
for (const which of ['section', 'chart']) {
  const c = $(which + 'Canvas'), place = (e) => { const b = c.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left - 56) / (b.width - 68))); };
  c.addEventListener('wheel', (e) => { e.preventDefault(); if (!geo) return; const [a, b] = zoom[which]; if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const d = (e.deltaX / (c.clientWidth - 68)) * (b - a); show(which, a + d, b + d); } else zoomBy(which, Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), place(e)); }, { passive: false });
  c.addEventListener('dblclick', () => resetZoom(which));
  $(which + 'In').addEventListener('click', () => zoomBy(which, 0.5, which === 'chart' ? inChart() : 0.5)); $(which + 'Out').addEventListener('click', () => zoomBy(which, 2, which === 'chart' ? inChart() : 0.5)); $(which + 'Reset').addEventListener('click', () => resetZoom(which));
  // The upper edge of a panel can be dragged.
  const e0 = $(which + 'Edge'); let from = null; e0.addEventListener('pointerdown', (e) => { from = [e.clientY, state[which + 'High']]; e0.setPointerCapture(e.pointerId); }); e0.addEventListener('pointermove', (e) => { if (!from) return; state[which + 'High'] = Math.round(Math.max(90, Math.min(0.55 * $('viewer').clientHeight, from[1] + from[0] - e.clientY))); layout(); redraw(); }); e0.addEventListener('pointerup', () => { from = null; });
}
/** The shown date stays in the middle of the zoom. */
const inChart = () => { const f = shownFrame(), [a, b] = zoom.chart, p = f ? (f.day - runs.now.from) / axis.total : 0.5; return p > a && p < b ? (p - a) / (b - a) : 0.5; };
let slide = null; $('sectionCanvas').addEventListener('pointerdown', (e) => { slide = [e.clientX, ...zoom.section]; e.target.setPointerCapture(e.pointerId); }); $('sectionCanvas').addEventListener('pointermove', (e) => { if (!slide || !e.buttons) return; const d = ((slide[0] - e.clientX) / (e.target.clientWidth - 68)) * (slide[2] - slide[1]); show('section', slide[1] + d, slide[2] + d); }); $('sectionCanvas').addEventListener('pointerup', () => { slide = null; });
$('openDescription').addEventListener('click', () => $('descriptionDialog').showModal());
$('openAbout').addEventListener('click', () => $('aboutDialog').showModal()); $('closeAbout').addEventListener('click', () => $('aboutDialog').close());
$('aboutDialog').addEventListener('click', (e) => { if (e.target === $('aboutDialog')) $('aboutDialog').close(); });
$('descriptionDialog').addEventListener('close', () => $('tour')?.pause());
$('closeDescription').addEventListener('click', () => $('descriptionDialog').close());
$('descriptionDialog').addEventListener('click', (e) => { if (e.target === $('descriptionDialog')) $('descriptionDialog').close(); });
$('bodyInput').addEventListener('change', (e) => { loadTerrain(e.target.files[0]); e.target.value = ''; });
$('yieldInput').addEventListener('change', (e) => { loadYield(e.target.files[0]); e.target.value = ''; });
for (const d of document.querySelectorAll('details')) d.addEventListener('toggle', redraw);
addEventListener('resize', redraw);
document.fonts?.ready.then(redraw); document.fonts?.load('500 9px "Geist Mono"').then(redraw).catch(() => {});

buildControls(); tips($('interface'), (key) => HOW[key]?.[state[key]]);
const wanted = new URLSearchParams(location.search).get('place');
state.place = ['hill', 'domleschg'].includes(wanted) ? wanted : 'feldis';
for (const f of Object.values(fields)) f.sync();
openPlace(state.place);
requestAnimationFrame(animate);
