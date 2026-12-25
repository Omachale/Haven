# Haven — world plan

A small, atmospheric post-apocalyptic game about sheltering from rain and dark.
The player never leaves the **Haven** service station. They can climb onto the
canopy roof and use binoculars to look out over a ruined world. The tone is
dark, sometimes horror. It must work at night, dawn, day and dusk.

## Ground rules

- **One viewpoint.** Everything beyond about 150 m is only ever seen from the
  station roof (eye height ≈ 7.4 m), usually through binoculars (≈ 6° field of view).
  Build for that view: station-facing sides, roofs and silhouettes matter; backs don't.
- **Detail where the lens lands.** Use cut-outs (impostors), painted façades and
  viewer-facing texture projection rather than raw geometry.
- **Blockers are allowed but rationed.** Ridges, tree lines and tall buildings
  may hide areas the player never needs to see.
- **Sightline corridors.** Trees near the station would wall off the horizon, so
  `viewCorridor()` in `src/world/terrain.js` keeps three corridors fairly clear:
  east (down to the lake), north (suburbs), south (town).
- **Budget.** A mid-range laptop should hold ~45–60 fps at 1080p with auto
  resolution on. Measure with `tools/shoot.py` (software renderer, relative
  numbers only) and ask Luke for real fps from the on-screen counter.

## World layout (north = −z, east = +x, station at the origin)

| Direction | Distance | Content | Status |
|---|---|---|---|
| North | 0.35–3.3 km | Suburbs on a gentle rise (about 2,800 houses), tree-lined streets, poles and wires, cars | Done (arc 2); landmarks in arc 3 |
| North | 3–6 km | Foothills, regrowth bush | Done (arc 1) |
| North | 6–8 km | Bush-clad front ranges (500–900 m) with tree-fringed crests | Done (arc 1) |
| North | 10–13 km | Snowy main range (1.5–2.5 km peaks) | Done (arc 1) |
| South | 1.5–3.1 km | Town centre on rising land: main street with verandas, offices, flats, sheds, hotel with dying neon, church spire, clock tower, water tower, car park, supermarket, collapsed and burned blocks | Done (arc 4) |
| South | 7–11 km | Low hills on the horizon | Done (arc 1) |
| East | 0.2–1.5 km | Open paddock sloping down (sightline) | Done (arc 1) |
| East | 1.3–3.7 km | Lake (y = −15): fake-reflection water, mist, shore houses, jetty, boatshed, dinghy | Done (arc 5) |
| West | 0.4–3 km | Forested ridge — closes the view along the highway | Done (arc 1) |
| E–W | through station | The old state highway (`z ≈ 17`) | Corridor flattened; far road surface in arc 6 |

Key constants: `LAKE` and `heightAt()`, `forestDensity()`, `urbanMask()` and
`viewCorridor()` in `src/world/terrain.js`. Layout constants for the station are
in `src/core.js` (`PAD`, `CANOPY`, `SHOP`, `ROAD`).

## Rendering architecture

- **Two layers.** `farScene` (sky, terrain, mountains, distant forests) is drawn first
  with `farCam` (near 20 m, far 32 km). Then the station `scene` is drawn on top with
  a cleared depth buffer (`post.js`). The near ground is a 160 m disc that dissolves
  (alpha hash) into the far terrain between 110 and 160 m. Anything inside 160 m
  must live in the **near** scene (`world` group); anything beyond goes in
  `farScene`.
- **Shared haze.** One `FogExp2` is shared by both scenes (`atmosphere.js`). Clear
  air is ~0.00006; rain adds up to ~0.0085, so heavy rain hides the distance.
- **Time of day.** `params.time` (hours). The sun crosses the **north** (southern
  hemisphere). Colours are keyframed by sun elevation in `atmosphere.js`. Shadows
  and reflections are re-baked when the time settles.
- **Terrain.** Polar meshes centred on the station: a base mesh from 60 m to 22 km,
  plus a finer northern sector for crisp ridgelines. They're chunked by angle and
  radius for culling. Biomes are worked out per pixel (grass, bush, scrub, rock,
  snow) from height, slope and a baked 512² region map (R forest, G lake,
  B urban). On slopes, the bush canopy uses a cylindrical projection around the
  station, so crowns stay round on screen. Gullies are darkened by baked cavity.
- **Impostor trees.** `impostors.js` bakes 10 variants into a 2560×512 atlas: 3 dense
  bush broadleaf (dome, oval kanuka-like, spreading), cabbage tree, 2 podocarp,
  tree fern, dead tree, and 2 open "street" trees (the station's own broadleaf
  generator). Street trees are used in the suburbs, town and farmland within 1.5 km,
  where you need to see past them; the bush domes are for real forest. Cut-outs face
  the station and are bucketed by sector and distance band for culling. An extra
  fringe of trees runs along visible ridge crests. Notes:
  - Trees (and houses, roads, poles) stand on `groundAt()`, the height of the terrain
    *as drawn* (interpolated from the coarse mesh), not `heightAt()`, or they float on
    humps and ridges. Use `groundAt()` for anything placed on the far terrain.
  - Mirroring is done in the texture (`aFlip`), never with a negative scale: a
    negative scale flips the face and the double-sided material then lights it from
    below (that's what made half the trees black).
  - The impostor shader boosts alpha by mip level so thin trunks don't vanish at range.
- **Fires** (`fires.js`). Two or three burning houses in the suburbs, the town's burned
  block, and a small campfire across the lake. Flame cards (additive noise), a glow
  (night only) and a smoke column leaning with the wind, all facing the station.
  Additive materials fade to black in fog (`FOG_ADD`), not to the fog colour.
- **Creatures** (`creatures.js`). Three silhouette kinds (strider, crawler, hunched),
  each an 8-frame walk cycle drawn procedurally on a canvas atlas, rendered as
  near-black cut-outs with seething edges. They only come out in darkness (night,
  late dusk, early dawn or heavy rain) and walk routes chosen to hide them: behind
  the station-facing row of suburb houses, in front of a lit window, between the
  station and a fire, along the main street behind the north row of shops, on the
  hotel roof behind the neon sign, and just behind crests (only the shoulders clear
  the skyline). Up to 3 at once, a new one every 10–45 s; they pause, and sometimes
  their eyes catch the light. The nearest route (the paddock edge behind the first row
  of houses, ~300 m) is the one you're most likely to actually see. They are drawn pure
  black: any fixed "dark" colour came out *lighter* than the moonlit scene at night.
  Key **C** calls one onto a route in the direction you're looking, at any time of day
  (a viewing aid while building). Test hooks: `__creatures.routes()`, `.pin(...)`,
  `.sim(seconds)`, `.summon(cam)`, `.step(t0, t1)`.
- **Binoculars.** The eyepiece mask is a plain 2D canvas (an SVG mask with a blur filter
  showed up as a flickering black block on Luke's machine). At night the view through
  the binoculars is brightened (`binoGain()` in `main.js`, up to ×3.2 exposure), as real
  binoculars gather more light than the eye; that's what makes shapes readable at night.
- **Performance.** All shaders are compiled at load (`warmUp()` in `main.js`), so
  turning the camera or starting rain never stalls. The terrain shader samples its
  canopy and rock textures only where those biomes are present (explicit gradients via
  `textureGrad`, so branching is safe).
- **Views.** Free orbit, isometric (`I`), roof lookout (`V` to cycle, mouse-look,
  WASD walks the roof), binoculars (`B`, wheel to zoom). `T` cycles time presets.

## Arcs

1. **Foundations and the mountains** — done. Modules, far layer, time of day, haze,
   roof and binoculars, terrain, ranges, lake basin, west ridge, impostor forests,
   sightline corridors.
2. **Suburbs (north)** — done. `src/world/suburbs.js` + `facades.js`. Houses are
   built from 2.5 m wall modules mapped onto a façade atlas (weatherboard, brick,
   stucco; windows intact, broken or boarded; doors, garages, sliders; charred;
   graffiti). Four styles, five states (intact, damaged with sagging roofs and
   missing sheets, boarded, burned with rubble and scorched ground, gone). The land
   rises ~34 m northwards so rows stack up in view. One to four houses have a
   curtained window glowing and flickering at night (front walls only).
3. **Larger buildings and far suburbs** — school, church, supermarket, water tower,
   power lines, out to the foothills.
4. **Town centre (south)** — done. `src/world/town.js` + town atlas in `facades.js`.
   Rotated grid around `TOWN`, main street at local b = −90. Landmarks: hotel
   (HOTEL neon, T dead, E flickering), church + spire, post office clock tower,
   water tower, car park, FRESHMART supermarket, collapsed office, burned block.
   About 860 buildings, ~170k triangles, 16 draw calls. "Station Road" curves from the
   highway to the town.
5. **East / lake** — done. `src/world/lake.js`. Water is a custom shader: for each
   azimuth from the station we bake the far-shore distance and treeline height
   (`bakeShore`). The shader puts the mirrored bank where geometry says it must be,
   sky elsewhere, plus gentle ripples (keep them gentle: at grazing angles small
   tilts wreck the reflection), sun glitter and a moon path. Mist banks thicken at
   night and dawn. Shore houses, jetty and boatshed go through the suburb kit via
   `extraHouses` / `extraBuilders` (`suburbs.js`).
6. **Near ring (0–600 m)** — first pass done (`src/world/nearring.js`): highway
   continues to the horizon both ways, highway power poles, farmhouse + sheds +
   tank across the road, burned house and hay barn to the south-west, boarded
   house north-east, ruined car yard, "PINE RIDGE — A safe place to raise a
   family" billboard (graffiti: LIES), burned-out truck, paddock fences, scrub.
   Still to do: wires on the highway poles, a culvert/bridge, letterboxes,
   livestock bones or a dead horse, more variety in the 40–160 m band (it's in the
   near scene and is currently just ground and grass).
7. **Life and horror** — first part done (`fires.js`, `creatures.js`): distant fires
   and smoke, and shadowy creatures on hidden routes at night (see above). Still to
   do: figures *inside* lit windows (nine suburb houses now glow, one or two windows each),
   birds by day, lightning in heavy rain, distant sounds (hooks), the odd creature
   that stops and *watches* the station from a gap for a long time.
8. **Polish** — performance, weather × time-of-day interplay, sound hooks. Started:
   shader warm-up, cheaper terrain shader, lighter grass (two segments per blade).
   Luke's laptop: usually 50s fps, low 40s when turning fast (before these fixes).

## Working method (each session)

1. Read this file and `CLAUDE.md`. `git pull`.
2. Build the arc's builder in `src/world/<area>.js` and call it from `src/world/world.js`.
3. Judge it from the roof with `tools/shoot.py` views (`roofN/E/S/W`,
   `binoN/NE/NW/E/W/S`, `peaks`) at times 23, 5.95, 13 and 18.1. Fix what looks wrong.
4. Benchmark (`tools/shoot.py` prints ms, draws and tris). Keep the far world lean.
5. Update the status table and "Known issues" here. Commit, push, publish the page.

## Known issues / ideas

- Suburbs/town were judged mostly by day at binocular zoom; at night they're
  (intentionally) near-black apart from the lit windows and the HOTEL sign.
- The paddocks between the station and the suburbs/town are bare apart from lone
  trees (arc 6).
- The town's land rise and the west ridge's southern end meet in a plain grassy
  slope to the south-south-west; could use more bush or a few farm buildings.

- The station's own trees north of the shop still cut into the binocular view
  from the middle of the canopy. Walk to the canopy corners, or thin them later.
- Mountains read a little "pyramidal" close up in binoculars. Erosion-style gullies
  (a ridged warp) or a rock detail texture would help.
- The near ground beyond the grass (40–160 m) is a plain texture: arc 6 adds cover.
- Distant impostors aren't affected by wind. Fine at that distance.
- Load is heavier now (software benchmark: roof view ~1M triangles, ~300 draws;
  free overview ~1.3M, ~440 draws). If Luke's laptop struggles, first options:
  coarser terrain (`buildTerrain` cols/rows), fewer far impostors
  (`scatter(700, 9500, …, 46000, …)`), drop suburb street trees beyond 2.4 km.
- Load time grew (texture atlases, terrain, impostor bake): a few seconds on a
  decent laptop.
- The station's own trees still block many binocular directions from the middle and
  corners of the roof, which also hides some fires and creature routes. Consider
  thinning or lowering them, or adding a raised spot (a ladder to the shop's roof
  plant?) for the lookout.
- Creatures are deliberately almost invisible at night except against lit windows,
  fires, the HOTEL sign or a lighter sky. If they're too hard to ever notice, raise
  the eye glint or add more light sources rather than lightening the silhouettes.
- Test views: `fW/fNW/fNE/fSW/fN` are zoomed free cameras just outside the station's
  trees (for judging forests); `tools/shoot.py` takes a JS snippet as a third
  argument (e.g. to pin creatures and add views via `window.__VIEWS`).

## Filling the sparse areas (24 Dec)
Luke asked for the near fields first, then south towards town, the flanks, then the
northern suburbs. All four are done (first pass):
- **Near fields** (`fields.js`): a paddock grid aligned with the highway (`PADDOCK` in
  `terrain.js`, shared with the terrain shader, which tints each paddock lush, dry or
  rank and darkens the fence lines). Each boundary is a post fence, a gorse hedge, or a
  pine shelter belt (belts only outside the N/S/E sightlines). Scrub thickets, tussock in
  rank paddocks, cabbage and dead trees; silage bales, stock yards, troughs, a Southern
  Cross windmill (fan turns with the wind), caravan, wrecks, farm tracks. The terrain
  blends into the station's own ground colour out to ~380 m. `CLEARINGS` in `terrain.js`
  keep regrowth off the farmyards.
- **New impostor plants**: gorse (yellow flowers), flax, toetoe, tussock, radiata pine
  (atlas now 15 tiles, 3840 px wide). Flowers and plumes are untextured straps (the leaf
  texture is green).
- **South** (`south.js` + a section in `town.js`): Station Road's town entrance (derelict
  FUEL station, MOTEL neon, warehouses, container yard, RURAL SUPPLIES, stock truck,
  power poles); a railway ~950 m south that swings round the lake, a level crossing on
  Station Road and an abandoned freight train; lifestyle blocks with L-shaped shelter
  belts on the SW slope. Regrowth in the roof's sightlines (N, S, E) is thinned to 25%.
- **Flanks** (`flanks.js`): dairy farm NE, baches at both ends of the near lake shore,
  paddock hedges and belts out to 1.5 km, shoreline flax; sawmill where the highway
  meets the western forest, houses in clearings, a cell tower on the west ridge with a
  blinking red aviation light. Nothing grows under the lake (`buildInstanced` filter).
  Two station trees were moved to open a west view from the roof.
- **Northern suburbs** (a section in `town.js`, lots reserved via `RESERVED` in
  `suburbs.js`): school with field and rugby posts, church with spire, shops on the
  arterial, sports ground with floodlight towers, a concrete water tower, a substation
  and a line of transmission pylons (with sagging wires) up into the foothills.
  Town chunks now have separate keys for the north so culling still works.
- Cost: about +3–5% draws/triangles over the morning's numbers.
- Next ideas: more variety inside the suburbs (a motorway overbridge, a petrol station,
  a marae or community hall), a quarry scar on the ridge, birds by day.

## More farmland (25 Dec)
- **Paddock table** (`paddockType` / `PT` in `terrain.js`): one 32×32 table of what each
  paddock is (lush, dry, rank, rough grass; maize, wheat, kale, ploughed), passed to the
  terrain shader as a texture so the shader and the JS placement code always agree
  (the old per-paddock hash could differ on a GPU). Crops only 230-1700 m out, away from
  the suburbs, forest, lake and farmyards; no maize in the near north view.
- **Crops** in the shader: maize rows, golden wheat with lodged patches, kale rows on
  bare soil, ploughed furrows, with a grassy headland. Rows fade out where they'd be
  finer than a pixel. `rural.js` adds a crop "edge wall" (maize 2.4 m, wheat 0.95 m,
  kale 0.55 m), built with both windings so neither side lights black.
- **Houses** (`rural.js`): ~23 more, strung along the highway and Station Road and as
  farmsteads in paddock corners, each with a shed, water tank, garden trees, hedge,
  and often a pine belt or poplar row.
- **Lombardy poplars** (new impostor tile, atlas now 16 tiles = 4096 px, the limit for a
  single row): rows along the highway east and west, gappy clumps on Station Road, a
  few along paddock edges.
- Scrub and tussock now stay out of crops (`isCrop`).

## Green fields, compass, apartment spots (25 Dec, evening)
- Near ground (`textures.js`): rich green pasture instead of brown/olive; the 4 m tile
  repeat is broken up in the shader (a rotated, rescaled second sample plus ~30 m lush/dry
  patches). `addWet` (weather.js) now chains any existing `onBeforeCompile` hook.
- Far grass (terrain shader) greener, and the blend near the station goes to green.
- ~8,000 green grass clumps (tussock cut-outs tinted green) across the near fields.
- Compass strip at the top of the screen (`drawCompass` in main.js): 0° = north.
- **The tower** (`tower.js`, replaces the candidate outlines): Luke chose spot A but much
  closer: a 12-storey 1970s council block ~52 m out on bearing ~287° (WNW), long face to
  the station, in the near scene (shadows, rain). Weathered concrete facade textures
  drawn on canvases (dark, broken, boarded, curtained windows, streaks, soot plumes above
  three burned-out flats, graffiti), balcony slabs and coloured parapet panels with some
  missing, roof plant room, tank, aerials and dish, rubble and a burned car at the foot.
  Two windows glow at night (`updateTower`). The station's shadow area was widened to
  ±72 m to cover it. Its footprint is in `CLEARINGS` / the fields `BLOCK` list.
  Ideas: a figure in one of the lit windows, a creature route along a balcony.
- **Tower rooms** (`rooms.js`): eight flats on the front face have real 3D interiors behind
  full-height balcony doors cut through the facade (an alpha map), with open railings instead
  of solid parapets so you can see in from below. Each room is ONE mesh with ONE material
  whose map is a canvas atlas (wallpaper, floor, ceiling, posters, books, tins); furniture is
  boxes tinted by vertex colour. Lamp light is baked per vertex (`aLight`) and multiplied
  into the emissive, so lit rooms cost nothing extra. Rooms (floor, bay): lounge 7,2 (lit:
  lamp, ceiling bulb, TV on, couch, fridge, posters), hideout 3,5 (lit, flickering lantern;
  mattress, tins, water, maps and red string, barricade, planks), kitchen 2,3 (fridge open,
  chairs over), nan's flat 4,0 (floral paper, china cabinet, photos, nets), student 6,4
  (posters, guitar, desk, pizza boxes), child's room 8,6 (blue star nightlight still on, space
  poster, drawings, toys), ransacked lounge 10,3, burned flat 5,6. Posters use invented
  names only. Corner flats shift inward so they never poke through the side walls.
  The room designs are in `THEMES`; add a room by adding a theme and an `OPEN` entry in tower.js.
