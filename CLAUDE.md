# Haven — notes for Claude

Atmospheric post-apocalyptic game: a lit, mysteriously pristine NZ service
station at night, in a ruined world. Three.js (0.170, from jsdelivr via import
map), plain ES modules, no build step.

Read `PLAN.md` first: it has the world layout, rendering architecture, arc
status and working method.

## Owner preferences
- Luke is a non-coder: explain choices plainly, keep the project easy to run.
- NZ / British spelling in all text and comments (colour, centre, realise).
- Ask clarifying questions before large code changes when he's present. When
  he's away, make the reasonable call and note it in `PLAN.md`.
- Honest feedback over flattery.

## Run
- `python3 -m http.server 8000` then open http://localhost:8000
- Keys: V view (free/iso/roof) · B binoculars · T time presets · R rain · I iso · H hide help

## Check your work
- `npm install` (installs three locally for offline testing), then
  `python3 tools/shoot.py hero,roofN,binoN '{"time":13}'`
  → JPEGs in `shots/`, plus per-view ms, draws and tris (software renderer:
  compare relatively only). Needs Playwright and Chrome.
- Test views are in `VIEWS` in `src/main.js`. `?test` stops the render loop.

## Layout of the code
- `src/core.js` — renderer, params, noise, texture helpers, layout constants, shared lists
- `src/station.js`, `textures.js`, `vegetation.js` — the station and its grounds (near scene)
- `src/weather.js` — wind, rain, splashes, wet surfaces
- `src/atmosphere.js` — far scene, sky, sun and moon, time of day, haze, environment capture
- `src/view.js` — free, iso and roof cameras, binoculars
- `src/post.js` — two-pass render (far then near), bloom, grain
- `src/world/` — distant world: `terrain.js`, `impostors.js`, add new areas here
- Anything within 160 m of the station goes in the near scene (`world`); beyond goes in `farScene`.
