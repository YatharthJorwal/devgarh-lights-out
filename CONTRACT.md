# DEVGARH: Lights Out — build contract

A realistic first-person horror game for the browser (phone and desktop). Three.js r185, plain ES modules, no bundler, no minifying.
Seven agents build at once, one module each. **Only edit files you own.** Everything here is fixed unless the lead changes it.

## The game in one paragraph
Monsoon night, 1994. You are an electrician sent to a hill sanatorium in India that closed in 1962. The front door locks behind you. Find four ceramic fuses, fit them in the generator room, and run out of the front door when the power returns. **The Matron** walks the building with a handbell. Her eyes are bandaged, but she turns to light like a face to the sun: **your torch lets you see, and lets her find you.** Torch out, crouched, or hidden in a locker, she loses you. Read `src/story.js` for tone. It should feel like a found place, restrained and wet and real, never a cartoon haunted house. 10 to 15 minutes.

## Look: what "realistic" means here
Photographic. The place is an Indian colonial-era hospital: two-tone oil-painted plaster (chalky white above, institutional green dado below, a dark line between), terrazzo and chipped tile, enamel, steel cots, teak doors with wired glass, damp blooming up the walls, peeling paint, monsoon leaks, green-grey light through dirty windows. Muted, desaturated, warm torch against cold moonlight. No purple, no neon, no pentagrams, no gore showers. Small amounts of dried blood at most. Reference feeling: a night photograph taken with one torch.

## Coordinates and conventions
- Metres. +x east, +z south, +y up, floor y=0. `src/layout.js` is the only source of positions. Import it; never copy numbers out of it.
- Yaw 0 looks to -z. Forward = (-sin yaw, 0, -cos yaw). Positive yaw turns left. Same for player, creature and hide spots.
- Colour textures are sRGB, everything else is NoColorSpace. Lights use physical units with ACES tone mapping done in `render.js`.
- UVs on building and prop geometry that uses shared materials are **in metres** (1 uv = 1 m); materials set their own texture repeat.
- Vertex colours multiply albedo and carry baked ambient occlusion: ask for `materials.get(name, { vertexColors: true })` and give the geometry a `color` attribute. Fake AO matters a lot here: darken wall/floor/ceiling joins, corners, under furniture.
- Everything seeded with `rng('some-seed')` from `src/core/rng.js`, so the building is the same each run.
- Per-frame code allocates nothing.

## Files already written by the lead (read them, do not edit)
`src/layout.js` (plan, doors, windows, anchors, `computeWalls()`, `wallColliders()`, `roomAt()`), `src/story.js`, `src/core/assets.js` (`loadTexture`, `loadModel`, `loadAudioData`), `src/core/events.js`, `src/core/rng.js`, `src/core/interact.js`, `src/core/settings.js` (`quality`, `options`, `isTouch`), `tools/*`, `tests/_head.html` (import map). The lead also writes `src/main.js`, `src/director.js` and `index.html`.

## ctx
`main.js` builds one object and passes it to everything:
`{ scene, camera, renderer, events, interactables, materials, level, props, nav, player, creature, audio, ui, input, atmosphere, director, state }`
Modules are created in the order below, so only use `ctx.x` for later modules inside `update` or callbacks. `state = { phase: 'menu'|'intro'|'play'|'caught'|'ended'|'paused', power: false, fuses: 0, installed: 0, deaths: 0, time: 0 }`.

## Module exports

### 1. `src/materials.js` + `assets/tex/**` — MATERIALS
`createMaterials({ renderer, quality }) -> Promise<{ get(name, overrides?), names, decal(name), decalNames, sign(kind, text) }>`
- `get` returns a cached MeshStandardMaterial. Names (all required, exactly as in the stub's table): plaster_green plaster_white plaster_dado ceiling brick concrete tile_floor tile_checker tile_wall wood_floor wood_door wood_dark metal_paint metal_rust metal_steel metal_brass fabric_sheet fabric_stained fabric_dark leather rubber paper glass glass_dirty plastic_black enamel_white mud.
- `decal(name)` returns a transparent, polygon-offset material for a flat quad. Names: blood_dry blood_drag handprint stain_damp stain_leak mould cracks peel puddle leaves scratches grime_edge poster_tb poster_rules calendar_1962 child_drawings.
- `sign(kind, text)` returns a canvas-texture material: kind 'door' (small enamel door plate), 'ward' (hanging sign), 'frame' (framed printed page), 'chart' (bed chart). English with Hindi beneath where natural.

### 2. `src/level.js` + own models — BUILDING
`createLevel(ctx, { quality }) -> Promise<Level>` where Level is
`{ group, colliders: [{minx,minz,maxx,maxz,h}], doors: Map<id, Door>, fixtures: [Fixture], windows: [{id, room, position, normal, w, h}], update(dt), setVisibleFrom(x, z), surfaceAt(x, z) -> 'tile'|'wood'|'concrete'|'wet'|'glass' }`
- `Door = { id, def, isOpen, locked, sealed, position: Vector3, setOpen(bool, speed=1, awayFrom?: Vector3), slam(), collider (its own entry in colliders, moved out of the way while open), openAmount 0..1 }`. Doors register themselves in `ctx.interactables` and emit events. The `pharmacy` door starts locked; `front` starts open a crack for the intro, then `sealed`. Some room doors start ajar.
- `Fixture = { id, room, position: Vector3, kind: 'tube'|'bulb'|'theatre', setLevel(0..1) }` (setLevel drives the emissive part only; real light comes from atmosphere). At least one per room, one every 5 m or so in corridors.
- Ceilings, skirting, dado line, door frames, architraves, wall panels, pipes, conduit, vents, radiators, window frames with glass and a dark wet exterior backdrop, floor changes at thresholds, wall and floor decals, hanging ward signs, door plates, holes in plaster, fallen ceiling panels, damp.
- `setVisibleFrom` shows only rooms that could be seen from that spot (through open or glazed doors); the ring of corridors counts as visible.

### 3. `src/props.js` + `assets/models/**` — PROPS
`createProps(ctx, { quality }) -> Promise<{ group, hides: [Hide], pickups: Map<id, Pickup>, fuseBox, generator, setVisibleFrom(x, z), update(dt), moveScare(name) }>`
- Fills every room with believable furniture and pushes colliders (with real height `h`) into `ctx.level.colliders`. Never block a doorway (keep 1.2 m clear in front of each), a hide spot front, an anchor or a patrol point; keep a 1.1 m walkable route through every room.
- `Hide = { id, position, yaw, inside: Vector3 (eye point inside), exit: Vector3 (floor point in front), setOpen(0..1) }`, registered in interactables ("Hide").
- `Pickup = { id, type: 'fuse'|'key'|'battery'|'note', object, take() }`, placed at the layout anchors with the promised surface under each. Registered in interactables. Using one emits `pickup`.
- `fuseBox = { setInstalled(n 0..4), setLever(0..1), object }` (four sockets, a big lever), `generator = { setRunning(bool), object }` (shakes, dial, exhaust pipe).
- `moveScare`: 'wheelchair' (rolls 3 m by itself in the south corridor), 'swing_bed_curtain', 'tv'... your choice, list them in your report.

### 4. `src/creature.js` + `src/nav.js` + own assets — THE MATRON
`createNav(level) -> { path(from: Vector3, to: Vector3) -> Vector3[] | null, losClear(a: Vector3, b: Vector3) -> bool, walkable(x, z), nearestWalkable(x, z), rebuild() }`. 0.25 m grid from `level.colliders`; doors count as passable at a cost; `losClear` treats closed doors and anything with h > 1.5 as blocking.
`createCreature(ctx) -> Promise<{ object, position, yaw, state, active, update(dt), activate(level 1..4), setRage(bool), spawnAt(x, z, yaw), vanish(), hear(pos, radius), stareAt(pos), pose(name), kill(camera) -> Promise, reset() }>`
- States: 'dormant' 'patrol' 'investigate' 'search' 'hunt' 'attack' 'pose'. Emits `creature:state` on change.
- Senses: with the torch ON she notices the player at 15 m with clear sight, at any angle, and notices the lit wall the torch points at within 9 m of her; torch OFF 4 m standing, 1.8 m crouched. Hidden and torch off = invisible unless she saw the player get in. `noise` events within their radius make her investigate. Loses the player after about 6 s without contact, then searches the area, checking near hide spots but not opening them unless she saw.
- Speeds (m/s): patrol 1.0, investigate 1.5, hunt 2.9 + 0.2 per level, rage 4.1. Player: walk 1.9, crouch 0.95, sprint 4.3 for about 5 s. Doors slow her: she opens them.
- She must be frightening in torchlight at 2 m and as a silhouette at 15 m: a real human body and face (MakeHuman CC0 base mesh is reachable), too tall (about 2.05 m), starved, a rotten 1960s nursing uniform and veil with real cloth folds, gauze wound over the eyes, a brass handbell in one hand. Motion: patrol is a slow, wrong, almost gliding walk with a hitch; hunting is fast and low and broken. Skinned mesh, animation on bones, no T-poses, feet planted.

### 5. `src/audio.js` + `assets/audio/**` — SOUND
`createAudio(ctx) -> { unlock() (call in a tap), play(name, { position?, volume=1, rate=1, delay=0 }) -> handle, loop(name, { position?, volume, fade }) -> { setVolume(v, t), setPosition(p), stop(fade) }, setTension(0..1), setHeartbeat(0..1), setRoom(roomId), setPaused(bool), update(dt), names }`
- Mix of offline-made .mp3 and live WebAudio. HRTF panners, occlusion low-pass when `ctx.nav.losClear` is false, a convolution reverb per room size, one master limiter.
- One-shots: step_tile step_wood step_concrete step_wet step_glass (each with 4+ variants picked at random), breath_run breath_scared, torch_on torch_off torch_flicker, door_open door_close door_slam door_locked door_creak, locker_open locker_close, pickup_fuse pickup_key pickup_battery paper_open paper_close, fuse_insert lever generator_start lights_hum_on bulb_pop, bell_single bell_far, matron_breath matron_whisper matron_scream matron_step matron_notice, thunder_near thunder_far, metal_bang wheelchair_roll glass_break drip knock stinger_soft stinger_hard jumpscare phone_ring phone_voice heartbeat, bolt_release ending_rain.
- Loops: amb_rain_out amb_room_tone amb_wind generator_run lights_hum music_dread music_hunt music_escape matron_bell_walk radio_static.
- Listens to the events below and plays the obvious sounds itself, so other modules only emit events. Dynamic range matters: long quiet, then loud. Jumpscare peaks limited to a safe level.

### 6. `src/player.js`, `src/input.js`, `src/ui.js`, `src/style.css` — PLAYER, CONTROLS, INTERFACE
`createInput(ctx) -> { move: {x, y}, look: {dx, dy} (consumed each frame), pressed(action), held(action), update(), enabled, lockPointer(), usingTouch }`. Actions: use torch crouch sprint pause. Desktop: WASD, mouse (pointer lock), E, F, Ctrl/C, Shift, Esc, gamepad too. Touch: floating left stick (push to the edge to run), right side drag to look, buttons for use, torch, crouch, pause, thumb-sized, safe-area aware, multi-touch correct, landscape and portrait both playable.
`createPlayer(ctx) -> { position (feet), eye: Vector3, yaw, pitch, velocity, torchOn, battery 0..1, stamina 0..1, crouching, sprinting, hidden: Hide|null, noise, update(dt), spawn(pos, yaw), setTorch(bool), addBattery(0..1), enterHide(hide), leaveHide(), inventory: Set, frozen, lookAt(pos, seconds) -> Promise, shake(amount, seconds) }`
- Circle (r 0.28) against AABB colliders with sliding, head bob tied to steps, lean-in sway, breath sway, crouch blend. Battery lasts about 4 min of light and flickers under 15 %. Emits `noise` and `step`.
`createUI(ctx) -> { showMenu(), showIntro(lines) -> Promise, hud(bool), prompt(text|null), objective(text), subtitle(text, seconds=4), note(noteObj) -> Promise (closes on tap), fade(0..1, seconds) -> Promise, caught(n, line) -> Promise, ending(endingObj) -> Promise, pauseMenu(bool), setBattery(v), setStamina(v), setDanger(v), setLoading(0..1, label), update(dt) }`
- The interface is quiet and diegetic: almost nothing on screen while playing. Type and note paper should look like 1960s hospital print and handwriting (Google Fonts allowed). Notes readable on a phone. Works 360 px wide to desktop. Menu options: sensitivity, volume, brightness, quality, subtitles, camera shake.
- Hosting limits: runs in a sandboxed frame. No alert/confirm, no window.open; pointer lock and fullscreen only from a click and may be refused, so desktop also needs a drag-to-look fallback; localStorage only through `store`.

### 7. `src/render.js` + `src/atmosphere.js` — LIGHT, CAMERA LOOK, WEATHER
`createRenderer(canvas, { quality }) -> { renderer, setScene(scene, camera), render(dt), resize(), setBrightness(v), setFx({ danger 0..1, pain, glitch, blackout }), autoQuality: bool }`: ACES, sRGB, soft shadows, one post pass chain (grain, vignette, slight chromatic aberration, halation bloom, film-like grade, dither against banding) that also runs well on phones. autoQuality lowers the pixel ratio when frames are slow.
`createAtmosphere(ctx) -> { update(dt), setPower(bool), flickerRoom(id, seconds), lightning(strength), blackout(seconds), setFog(density) }`
- Torch: a shadow-casting SpotLight just off the camera's right hand with slight lag, a real torch beam cookie (hot spot, ring, dirt), distance falloff, plus a dim bounce light at the hit point so rooms fill softly. It follows `player.torchOn/battery`. When off the player must still just make out shapes near windows.
- Moonlight and lightning through `level.windows`, rain outside the glass, dust motes lit by the torch, thin floor mist, a pool of at most 4 real point lights assigned to the nearest live fixtures once the power is on (cold, buzzing, some flickering, some dead), a dim environment map so metal and wet floors reflect.

## Events (`ctx.events`)
`noise {pos, radius}` · `step {pos, surface, run, crouch}` · `door {door, action:'open'|'close'|'slam'|'locked'|'unlock'}` · `pickup {id, type}` · `torch {on}` · `hide {hide, inside}` · `creature:state {state, prev}` · `creature:step {pos}` · `creature:bell {pos}` · `creature:see` · `creature:lose` · `caught` · `fuse:installed {n}` · `power {on}` · `lightning {strength, distance}` · `scare {name}` · `phase {phase}`

## Budgets (a mid-range phone must hold 30+ fps)
- Frame: under 250 draw calls and 350k triangles from any spot, one shadow-casting light. Merge or instance repeated geometry. Dispose nothing per frame.
- Downloads, base64 included: materials 6 MB, building 1.5 MB, props 8 MB, creature 2.5 MB, audio 3.5 MB. Colour textures 1024, normal/ARM packed at 1024 or 512, webp quality about 80. Prop textures 512, 1024 only for hero props. Props 1k to 8k triangles each.
- The host serves only .html .js .css .json .webp .jpg .png .mp3 .svg. A .glb or .bin is refused: pack with `tools/pack-glb.mjs`.

## Outside assets
Only CC0 from these, and log each one in `credits/<your-module>.json` as `[{name, source, url, licence}]`: Poly Haven models (`tools/get-polyhaven.py`, ids at https://api.polyhaven.com/assets?t=models), ambientCG materials (`tools/get-ambientcg.py`), the MakeHuman GitHub repo's CC0 assets (makehumancommunity/makehuman), and CC0 or public-domain recordings on Wikimedia Commons. Anything else, make it yourself. Shrink models: `npx gltf-transform optimize in.gltf out.glb --compress meshopt --texture-compress webp --texture-size 512 --simplify true --simplify-ratio 0.3`. Raw downloads go in /tmp/raw/<agent>, never in the project.

## Testing
- `node tools/shot.mjs tests/<yours>.html <name> --eval '...'` renders headless and saves `shots/<name>-N.jpg`; then Read the jpg and look at it. Copy the import map from `tests/_head.html`. Set `window.READY=true` when loaded. Render only on demand, never a free loop.
- 2 CPU cores, no GPU, seven agents: one render at a time behind a lock. Use 960x540 or smaller, few shots per run, several camera angles in one run through repeated `--eval`. Do not run your own browser.
- Test against `src/layout.js` and whatever other modules exist by then. If a neighbour is missing, make a small fake inside your own test page.
- Judge pictures honestly: would someone think this is a photo or a shipped game? If it reads as grey boxes, keep going.

## Finish
Run `node --check` on your files. Report back in under 250 words: what is done, anything that differs from this contract, known weak spots, sizes, and the best screenshot path. No commits, no servers left running.
