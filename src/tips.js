// Short descriptions of the settings, shown beside the sidebar.
const SETTING = {
  place: 'Ready-made examples, an invented slope, or a place of your own from the national map.',
  cell: 'Side of the squares the water is calculated in. Small for a slope, large for a valley. Half the size takes four times as long.',
  pick: 'The springs that are added up in the chart, the figures and the watersheds.',
  ahead: 'Continues the calculation beyond today with the weather of a real year. Hydrological years run from October to September.',
  aheadYears: 'How many times that year follows itself.',
  climate: 'Warms the repeated years and shifts rain between the seasons.',
  warming: 'Rise of the yearly mean against 1991–2020.', summerWarming: 'Rise of the summer mean against 1991–2020.',
  summer: 'Rain from June to August compared with the real year. 100 % leaves it as it was.', winter: 'Rain and snow from December to February compared with the real year. 100 % leaves it as it was.',
  ground: 'What the colours on the terrain mean. The legend stands at the lower left of the model.',
  sheds: 'Areas whose water runs to the same place: of the chosen springs, or of every stream in the area.',
  shedKind: 'On the surface water follows the terrain. In the ground it follows the water table, which can lead into another valley.',
  minArea: 'Smaller watersheds are added to the one they flow into.',
  ways: 'Fine lines that follow the water from cell to cell, blue on the surface and plum in the ground.',
  chart: 'What the curve below the model shows, day by day.',
  horizon: 'Goes on up to a hundred years. AS IT IS and DESIGN get the same weather, so their difference comes from the design.',
  path: 'How temperature and rain change until then.', seed: 'Which real years follow each other is drawn by lot. Another number draws another order in the same climate.',
  compare: 'The two states whose difference is drawn on the terrain.', window: 'A mean over thirty years shows the climate. A single state also shows the weather of that day.',
  azimuth: 'Direction in which the section runs. 0 is north, 90 is east.', shift: 'Moves the section across its own direction.', stretch: 'Makes the ground below the surface deeper in the picture. The scale at its left edge shows real depths.',
  cut: 'Takes away the land in front of the section line, so that you look into the ground.',
  demand: 'Water a village or farm needs each day from the chosen springs. 0 switches this off.', tank: 'Reservoir that fills on good days and helps on dry ones.',
  depth: 'Depth of the next work you draw.', spacing: 'Distance between two trenches or terrace walls, measured down the slope.', height: 'Positive values fill, negative values dig.', cover: 'What will grow or lie on the drawn area.',
  rule: 'Applies one measure to all land that suits it, without drawing.', share: 'Part of the suitable land that takes part.', low: 'Lowest height at which the strategy applies.', high: 'Greatest height at which the strategy applies.', spare: 'More water in the ground can set a slide moving. Leave this on unless a geologist agrees.',
  streams: 'Water on the surface. The width follows the flow.', above: 'White strokes that run along the streams.', below: 'Plum strokes that follow the water table. In reality this takes weeks to years.', table: 'The top of the ground that is full of water. Lower GROUND OPACITY to see it.', snowy: 'Whitens the terrain where snow lies.',
  dots: 'Drops at the springs you chose under 1.2. The size follows the yield.', others: 'Small, pale drops: springs outside the choice.', dryOnes: 'Hollow red drops: springs without water at this date.', fills: 'Colours the ground that belongs to one spring or stream.', borders: 'The exact divide between two watersheds.',
  houses: 'Buildings of swissBUILDINGS3D.', names: 'Villages, hamlets, summits and lakes from the national map.',
  opacity: 'Lower values let you look through the terrain at the water table.', contourLines: 'Lines of equal height. Their interval is in the legend.', faces: 'Shows the ground on the sides of the block, 200 m deep.', drawn: 'Coloured outlines around the works. Their shape is in the terrain either way.', secLine: 'Line with three handles: the ends turn it, the middle moves it.',
  showSection: 'Panel with the ground in section below the model.', showChart: 'Panel with the curve over time.', showLegends: 'Explanation of the colours in the model.', theme: 'Paper: dark text on a warm ground. Dark: black.', camera: 'The top view has no perspective and a scale bar, for use as a plan.', exaggeration: 'Raises the relief. 1 is true to scale.',
  start: 'First day that is shown. An early start takes longer to calculate.', spin: 'The groundwater needs years to find its level. These years are calculated first and not shown.', speed: 'Weeks that pass in one second, also in films.',
  infiltration: 'How fast the surface takes up rain. Low values give more runoff.', fieldWater: 'Water a soil keeps for roots. Much of it means late recharge after a drought.', bypass: 'Share of the water that runs down cracks and worm holes without wetting the roots.',
  loose: 'How easily water moves in debris, gravel and moraine.', poresLoose: 'Space for water in debris, gravel and moraine.', rock: 'How easily water moves in the rock.', poresRock: 'Space for water in the cracks of the rock. Little space means a water table that rises and falls fast.', decay: 'Depth over which the conductivity of the rock falls to a third.', leak: 'Share of the water in the upper storey that finds its way into the deep rock. This value was chosen so that the springs of Feldis come close to the reported yields of autumn 2026.', weathered: 'The top of the rock is full of joints. Together with the loose ground it forms the upper storey that feeds the springs.', degreeDay: 'Snow that melts for every degree above zero.',
  coords: 'LV95 minus a round number keeps Rhino exact, because it works badly far from its origin.', printSize: 'Longer side of the printed model.', printBase: 'Thickness below the lowest point.', printScale: 'Raises the relief of the print.',
  filmWhat: 'WHOLE PICTURE shows model, section and chart as on the screen, with date and names.', filmWidth: 'Width of the film. Large films take longer to record, their speed stays the same.', filmBack: 'What stands behind the model.', alpha: 'How the transparency is stored. MP4 needs a second film for it.', ink: 'Choose LIGHT when the picture will stand on a dark ground.',
  imageWhat: 'WHOLE PICTURE shows model, section and chart as on the screen, with date and names.', imageWidth: 'Width of the picture.', imageBack: 'What stands behind the model.', imageInk: 'Choose LIGHT when the picture will stand on a dark ground.'
};
const BUTTON = {
  'CHOOSE A PLACE ON THE MAP': 'Draw an outline anywhere in Switzerland, up to 30 × 30 km.', 'OPEN A DETAIL': 'Two corners in the model become a model of their own with finer cells.', 'BACK TO THE VALLEY': 'Returns with everything you have drawn.',
  'WHY SO LITTLE WATER?': 'Repeats the last months with average rain and average temperature, to see what the drought is made of.',
  'DRAW A NEW LINE': 'Click both ends of the section in the model.', 'FULL LENGTH': 'Lets the section run to the edges of the model.', 'WEST – EAST': 'Turns the section to run from west to east.', 'SOUTH – NORTH': 'Turns the section to run from south to north.', 'ZOOM IN': 'You can also scroll in the section, and drag it sideways.', 'WHOLE SECTION': 'Double-clicking in the section does the same.',
  'SECTION AS DWG': 'True proportions in metres, with a layer each for terrain, water table, groundwater, springs and works.', 'LOAD CSV': 'One line per measurement: 2026-09-30;80 with the yield in m³ a day.', CLEAR: 'Removes everything in this list.',
  'LOAD SHAPED TERRAIN': 'A surface from Rhino as STL, OBJ, PLY or 3DM, in the coordinates of the export.', 'ADD STRATEGY': 'Calculates the design with this strategy.', 'WHERE DOES IT HELP?': 'Colours the places where held-back water does most good.',
  UNDO: 'Removes the last work.', 'SAVE AS VARIANT': 'Keeps this design with its figures, to compare it with others.', 'DEFAULT VALUES': 'Sets all ground values back.',
  '3DM FOR RHINO': 'Terrain, water table, watersheds, works and buildings on their own layers.', OBJ: 'The same surfaces for other programs.', 'TABLE AS CSV': 'All daily values of the version shown.', 'DIFFERENCE FOR GIS (ASC)': 'The difference map as a grid for QGIS or ArcGIS.', 'STL FOR 3D PRINT': 'A closed body in millimetres.',
  RECORD: 'From the shown date to the end of the timeline, or until you press STOP.', 'SAVE PNG': 'Saves the shown date.', 'DIFFERENCE MAP': 'Flat map with north up, legend and scale.',
  PLAY: 'Runs through the years. The space bar does the same.', 'TO THE START': 'Jumps to the first date.', 'READ ME': 'Film, first steps, how it calculates and where its data come from.', ABOUT: 'People, contact, data and licences.'
};
const MENU = {
  '1 PLACE AND DROUGHT': 'Where you are and how dry it is.', '1.1 PLACE': 'Example places, your own place, size of the cells.', '1.2 DROUGHT': 'Rain of all years, cause of a drought, dry years to come.',
  '2 ANALYSIS': 'Tools for reading the land.', '2.1 MAPS OF THE GROUND': 'Colours on the terrain, watersheds and the ways of the water.', '2.2 THE NEXT 100 YEARS': 'Projection up to 2126, with and without a design.', '2.3 DIFFERENCE MAPS': 'Where something changes, and by how much.', '2.4 SECTION': 'Move, turn, zoom and export the section.', '2.5 SUPPLY AND STORAGE': 'Is there enough water for a village, and how large must a storage be?',
  '3 DESIGN': 'Tools for changing the land.', '3.1 DRAW IN THE LANDSCAPE': 'Terraces, swales, basins, ditches and other works.', '3.2 STRATEGY FOR THE WHOLE AREA': 'One measure on all suitable land.', '3.3 WORKS AND VARIANTS': 'List of what you have drawn, and saved designs.',
  '4 APPEARANCE': 'Shows or hides every layer. Paper or dark.', '5 WEATHER, TIME AND GROUND': 'Assumptions of the model.', '5.1 WEATHER AND TIME': 'First year, playback and weather stations.', '5.2 GROUND': 'Conductivity and pores, for fitting the model to measurements.',
  '6 EXPORT': 'Models, drawings, films and images.', '6.1 MODELS AND DRAWINGS': '3DM, OBJ, STL, DWG, CSV and ASC.', '6.2 FILM': 'MP4 in H.265, or with transparency.', '6.3 IMAGES': 'PNG with the background you choose.'
};

/** Puts the descriptions on the elements of the sidebar and shows them after a short rest of the pointer. */
/** how(key): method and source of the chosen option. */
export function tips(root, how = () => '') {
  for (const [key, text] of Object.entries(SETTING)) { const c = document.getElementById('c_' + key)?.closest('.control'); if (c) { c.dataset.tip = text; c.dataset.key = key; document.getElementById('c_' + key).setAttribute('aria-description', text); } else console.warn('no setting', key); }
  for (const b of root.querySelectorAll('button')) { const t = BUTTON[b.textContent.trim()]; if (t) b.dataset.tip = t; }
  for (const m of root.querySelectorAll('summary')) m.dataset.tip = MENU[m.textContent.trim()] ?? '';
  const box = document.getElementById('tip'); let now = null, timer = 0;
  const hide = () => { clearTimeout(timer); now = null; box.classList.remove('on'); };
  const show = (e) => {
    if (!e.isConnected || !e.dataset.tip) return;
    box.textContent = e.dataset.tip; const more = how(e.dataset.key); if (more) box.append(Object.assign(document.createElement('div'), { className: 'how', textContent: more })); const r = e.getBoundingClientRect(), side = root.getBoundingClientRect(), h = box.offsetHeight, beside = side.left > 260;
    box.style.left = (beside ? side.left - box.offsetWidth - 10 : r.left) + 'px'; box.style.top = Math.max(8, Math.min(innerHeight - h - 8, beside ? r.top + Math.min(r.height, 40) / 2 - h / 2 : r.bottom + 6)) + 'px'; box.classList.add('on');
  };
  root.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const t = e.target.closest?.('[data-tip]'); if (t === now) return; hide(); if (!t || !t.dataset.tip) return; now = t; timer = setTimeout(() => show(t), 350); });
  root.addEventListener('pointerleave', hide); root.addEventListener('scroll', hide, { passive: true }); root.addEventListener('pointerdown', hide);
  root.addEventListener('focusin', (e) => { if (!e.target.matches(':focus-visible') || !/SELECT|INPUT|BUTTON|SUMMARY/.test(e.target.tagName)) return; const t = e.target.closest('[data-tip]'); hide(); if (t) { now = t; timer = setTimeout(() => show(t), 350); } }); root.addEventListener('focusout', hide);
}
