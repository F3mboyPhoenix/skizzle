# Skizzle: API and Internals Reference

A complete, read-it-once guide to the Skizzle codebase (`skizzle_beacon.zip`). It covers every file, every sprite, every class, every function (including the file-local helpers), and what every variable and constant means. It was written by reading all ~8,200 lines of source, so numbers here are the numbers in the code.

**How to use this file:** read Parts 1 and 2 first (the mental model). Then jump to the file you are touching in Part 3. Part 4 explains the systems that cross files. Part 5 is "how do I add X". Part 6 lists quirks and stale comments I found. The appendices are lookup tables.

---

## Table of contents

1. Big picture
2. Conventions you must know
3. File-by-file reference
   - 3.1 `core.js`: namespace, constants, helpers
   - 3.2 `names.js`: bot names and VIPs
   - 3.3 `data.js`: blocks, upgrades, items, recipes, loot, actions
   - 3.4 `mapgen.js`: the maze arena
   - 3.5 `gfx.js`: canvas, camera, draw helpers
   - 3.6 `input.js`: keyboard, mouse, wheel, rebinding
   - 3.7 `sprites.js`: **how every sprite works** (deep dive)
   - 3.8 `tiles.js`: textured map blocks
   - 3.9 `world.js`: map, grid, teams, inventory, world
   - 3.10 `entities.js`: bullets, fighters, buildables, resources, animals
   - 3.11 `brain.js`: bot AI and navigation
   - 3.12 `needs.js`: bot hunger/thirst/warmth
   - 3.13 `hud.js`: HUD, minimap, death log
   - 3.14 `save.js`: versioned save
   - 3.15 `screens.js`: screen stack and every screen
   - 3.16 `tutorial.js`: the ponder-style tutorial
   - 3.17 `main.js`: boot and game loop
   - 3.18 `index.html`, `style.css`, `favicon.svg`, docs
4. Cross-cutting systems
5. Recipes: how to add things
6. Quirks, gotchas and stale comments
7. Appendices (lookup tables)

---

# Part 1. Big picture

**Skizzle** is a top-down 2D survival/war game on one HTML `<canvas>`. You are a blue tank (white rim) on the blue team with 200 bots, against 200 red bots, in a 153 x 113 cell maze arena. You shoot (bouncing bullets), earn upgrade points from kills, gather resources, craft and build (turrets, walls, traps, beds...), and survive hunger, thirst and night cold.

**Tech:** plain JavaScript in plain `<script>` tags. No modules, no bundler, no npm, no server, no tests. Double-click `index.html` and it runs from `file://`. Everything hangs off one global object `Skizzle` (aliased `S` inside every file).

**Run model:**
- A **fixed 50 Hz update** (`S.TICK_MS = 20`). Gameplay only changes inside `tick`.
- A **draw every animation frame** (`requestAnimationFrame`). Draw never mutates gameplay state.
- A **screen stack** (`Screens`): only the top screen gets `update()` and input. So when Pause, Inventory, Chest, Dev or Tutorial is on top, **the world is frozen** (it doesn't tick). Pause also draws the game underneath, dimmed.

**Shape of the data:**
- `world.entities` is one flat array of everything (player, bullets, bots, turrets, trees, rocks, lakes, bushes, animals, placed buildings). Creation order is also update order and draw order.
- Each team (`world.blue`, `world.red`) keeps `members` (fighters only) and a spatial `Grid` for fast "who is near here" queries.
- Everything visual comes from cached offscreen canvases ("sprites"), painted once.

**Deterministic vs random:** the map is deterministic (fixed seed). Bot personalities/names/styles are deterministic functions of (team, number). Animals use a seeded RNG. But combat, spawn corners, starting time of day, resource positions and many bot decisions use plain `Math.random()`.

---

# Part 2. Conventions you must know

## 2.1 Units
- **px** = world pixels. **Tick** = one 20 ms update step (50 per second).
- **Cell** = a 500 px map square (`S.BS`). Walls, paths, caves, bases, navigation and the minimap work per cell.
- **Fine block / tile** = 250 px (`S.BLOCK = BS / FINE`, `FINE = 2`). Each cell is drawn as 2 x 2 tiles.
- Map: 153 x 113 cells = **76,500 x 56,500 px**. In fine blocks: 306 x 226.
- Day/night: `world.time` runs 0..10000; **day while `< 5000`**. That is 100 s of day then 100 s of night (a 200 s cycle).

## 2.2 Coordinates and anchors
- World px. Screen position = `x + view.ox` (the camera offset is centred on the player).
- An entity's `(x, y)` is *not* always its visual centre. The draw code adds an offset. Memorise this:

| Thing | Where it is drawn relative to `(x, y)` |
|---|---|
| Trees, rocks, lakes, bushes, animals | centred exactly on `(x, y)` |
| Bots and the player | `(x + 5, y + 5)` |
| Bullets | `(x + 1.5, y + 1.5)` |
| Campfire, teleport pad, turret, decoy, bed, beacon, chest, farm, well, mine, traps | `(x + 16, y + 16)` |
| Walls, gates | centred on `(x, y)` (x, y is the slab centre) |

- **Hit and use ranges are independent of sprite size.** Resizing a sprite must never change them.
- `Input.mouseWorld(player)` converts the mouse to world coords. It divides by `S.ZOOM`.

## 2.3 Zoom
- `S.ZOOM = 1.5` magnifies the **world only** (not the HUD). `g.beginWorld(z)` ... `g.endWorld()` wrap `drawWorld`.
- Inside that window `view.w/h` are the *zoomed* (smaller, logical) size. Outside it they are the real canvas size.
- Anything needing the mouse in world space (the wall preview) must be computed **before** `beginWorld`.
- Use `g.circle`, never raw `setTransform`.

## 2.4 Cell ids
A cell id is `cx * h + cy` (column-major, `h` = map height in cells = 113). It indexes `map.cells`, `Nav.ok`, `Nav.fields[...]` and so on. `MAP_ROWS[x]` is actually a **column** (a string of length 113 for column x): the name "rows" is historical.

## 2.5 Teams and player
- `world.blue` = player's team (the player is `blue.members[0]`, plus blue bots and turrets). `world.red` = the enemy.
- Block ids: **0 wall, 1 path (grass), 2 cave, 3 red base, 4 blue base**.
- Bases: red top-left and bottom-right; blue bottom-left and top-right (5 x 5 cells each).

## 2.5b Upgrade indices (used everywhere as `upgrades[i]`)
| i | Name | Base | Used for |
|---|---|---|---|
| 0 | Speed | 10 | walking speed (scaled by PLAYER_SPEED / BOT_SPEED) |
| 1 | Max Health | 100 | max hp |
| 2 | Regeneration | 0 | hp per second = points x REGEN_PER_SEC |
| 3 | Bullet Damage | 3 | hp removed per bullet hit |
| 4 | Bullet Speed | 20 | px per tick |
| 5 | Bullet Bounces | 3 | bounces before a bullet returns |
| 6 | Max Bullets | 3 | how many bullets the shooter owns |
| 7 | Armor | 0 | subtracted from body (ram) damage only |
| 8 | Reload Speed | 10 | shot gap = `20 - upgrades[8]` ticks |
| 9 | Body Damage | 5 | damage per tick to an enemy within 20 px |

## 2.6 The hard rules (from `AGENTS.md`, worth obeying)
1. **Gameplay numbers are fixed** (speeds, damage, ranges, hit radii, loot, recipes, counts, hp, regen, timers, map, spawns) unless a task explicitly changes them. Visual work never touches them. Numbers live in `core.js` / `data.js`: grep them, don't guess.
2. **No new or reordered `Math.random()` in update paths.** Keep call order (for example `t.die(w)` then `s.awardKill(w)` in `Bullet.update`). Seeded RNGs exist: `S.critterRand`, the tiles' own RNG. New update code should not be random.
3. No ES modules, bundler or npm. New files go into `index.html` in load order.
4. **The save is versioned** (`skizzle.save`, `VERSION = 1`). Bots are matched by creation order per team, so don't change bot creation order. Never save draw-only or transient state (aim, `lastHit`, log, needs, brain style, names, herd). New save fields must be optional so old saves load. Bump `VERSION` and migrate only for breaking changes.
5. The player is a blue tank with a white rim. Keep it distinguishable.
6. **Tutorial:** a major new feature gets a `tutorial.js` chapter in the same change. After any gameplay change, check tutorial captions, keys and numbers still match.

## 2.7 Draw-only vs gameplay
Many things are explicitly "draw only": barrel aim memory (`this.aim`), `lastHit` display use, name tags, style marks, burn ring, torch light, sprites, tiles, HUD, minimap. They must never feed back into gameplay. (`lastHit`/`lastHitAt` is used by the death log and by `deathSweep` for grudge credit, but not for damage.)

## 2.8 Load order (matters at load time; runtime references to later files are fine)
`core` -> `names` -> `data` -> `mapgen` -> `gfx` -> `sprites` -> `tiles` -> `input` -> `world` -> `entities` -> `brain` -> `needs` -> `hud` -> `save` -> `screens` -> `tutorial` -> `main`.

Examples of why order matters: `data.js` builds `S.ITEMS` at load time and `world.js` reads `S.ITEMS.none` at load time. `data.js` item `use` callbacks call `S.deathLog` and `S.Farm` but only when pressed, which is long after everything has loaded. `screens.js` references `S.TutorialScreen` only inside `S.makeScreens()`, which `main.js` calls after everything is loaded.

---
# Part 3. File-by-file reference

Convention in this part: `S.x` = a property on the global namespace. "Local" = a function or variable inside a file's IIFE that is **not** exported.

---

## 3.1 `core.js`: namespace, constants, helpers

Creates the global `const Skizzle = {}` and fills it with constants. Nothing else is global. It contains almost no logic, only tuning numbers.

### World and timing
- `S.BS = 500`: size of one map cell in px.
- `S.FINE = 2`: each cell is drawn as FINE x FINE tiles.
- `S.BLOCK = 250`: tile size (`BS / FINE`).
- `S.TICK_MS = 20`: fixed update step.
- `S.DAY_LENGTH = 10000`: `world.time` wraps at this (it actually resets when `time > 10000`, so one lap is 10001 ticks).
- `S.DAY_END = 5000`: day is `time < DAY_END`.
- `S.INV_SIZE = 36`: starting inventory slots. **Not fixed**: a backpack adds more, so use `inv.slots.length`.
- `S.HOTBAR_SIZE = 10`: the first 10 inventory slots are the hotbar.

### Tuning knobs ("too small / too fast" fixes)
- `S.ZOOM = 1.5`: world magnification (HUD unaffected).
- `S.BOT_SPEED = 0.3`: multiplies every bot walk speed (bot speed upgrade 10 x 0.3 = 3 px/tick).
- `S.PLAYER_SPEED = 0.6`: multiplies the player's walk (10 x 0.6 = 6 px/tick; boots add 1.5 before scaling, so about 6.9).
- `S.SNEAK_SPEED = 1`: px per tick while Sneak is held (fixed: ignores speed upgrade and boots).
- `S.BOT_DODGE = 0.35`: multiplies every bot's chance to sidestep a bullet (1 = original odds).
- `S.PLAYER_HIT_RADIUS = 30`: how close a **player** bullet must pass to a bot's `(x,y)` to hit it. Bot bullets keep 10. Turrets use 50.
- `S.BOT_STRAFE_HOLD = 2.5`: how much longer a fighting bot keeps strafing one way.
- `S.SHOW_NAMES = true`: name tags over bots (draw only).

### Player survival numbers
- `S.REGEN_PER_SEC = 1`: hp regenerated per second for each Regeneration point (`regen()` does `u[2] * REGEN_PER_SEC * TICK_MS/1000` per tick).
- `S.BERRY_FOOD = 1`: hunger a berry restores (out of 100).
- `S.STAT_MAX = 100`: hunger and thirst range 0..STAT_MAX.
- `S.HUNGER_PER_STEP = 0.01`: hunger lost **per walking step, per axis** (so diagonal steps cost double).
- `S.THIRST_PER_TICK = TICK_MS/5000 = 0.004`: thirst lost per tick (1 point every 5 s, empty in ~500 s).
- `S.WATER_DRINK = 1`: thirst a water restores.
- `S.PRODUCE_TICKS = 150`, `S.PRODUCE_MAX = 30`: farm/well/mine/sapling make 1 unit per 150 ticks (3 s) up to 30 stored.

Note the player's **warmth** is a 0..5000 number kept on `Player` (not in `core.js`).

### Bases
- `S.BASE_BURN = 0.1`: an enemy tank standing in a team's base loses 10% of its **max** hp per second (dies in 10 s), ignoring armor and regen, and regen is blocked while inside.

### Gathering tools: `S.TOOL`
Lists are indexed by tier: `0` no tool, `1` basic, `2` gold.
- `rockRolls: [1,2,3]` loot rolls per E on a rock.
- `treeRolls: [1,2,3]` loot rolls per E on a tree.
- `extraBerries: [0,1,2]` extra berries per E on a bush (hoe).
- `extraWater: [0,1,2]` extra water per E on a lake (bucket).
- `produceBonus: [0,0.5,1]` extra share of a Farm (hoe) / Well (bucket) / Mine (pickaxe) / Sapling (axe) collection.
- `fishChance: [0,0.25,0.4]` chance per E on a lake with a rod to get a Fish instead of water.
- `fishFood: 3`, `fishHeal: 3`: a raw Fish restores 3 hunger and 3 hp.

### Bot survival: `S.BOT_NEEDS` and `S.BN`
- `S.BOT_NEEDS = true`: master switch. `false` and bots behave as if the needs system didn't exist. The dev menu can toggle it.
- `S.BN` (all per **tick** unless noted):
  - `hunger: 0.0025` (100 to 0 in ~13 min), `thirst: 0.004` (~8 min).
  - `nightCold: 0.016` warmth lost per tick at night outside a cave/own base (a full night costs ~80).
  - `dayWarm: 0.05` warmth regained per tick by day.
  - `fireWarm: 0.25` warmth per tick within `fireR` of a lit campfire (applied as 8x every 8 ticks).
  - `fireR: 100` campfire warmth radius.
  - `starveDmg: 0.05` hp per tick while any stat is 0 (regen paused).
  - `seekAt: 45` go looking for food/water below this.
  - `coldAt: 55` at night go looking for warmth below this.
  - `takeBelow: 75` eat/drink on the spot below this, otherwise carry it.
  - `berry: 25`, `drink: 30` stat restored per berry / drink.
  - `carryMax: 3` berries and water carried, each.
  - `stockUp: 2` a bot keeps harvesting until topped up AND carrying this many.
  - `takeTicks: 40` ticks to harvest one unit.
  - `bushStock: 4`, `bushRegrow: 1500`: berries a bush holds / ticks to regrow one.
  - `lakeStock: 12`, `lakeRegrow: 200`: drinks a lake holds / ticks to refill one.

### Counts and animals
- `S.COUNTS = { blueBots: 200, redBots: 200, trees: 400, rocks: 2000, lakes: 400, bushes: 400 }`.
- `S.CRITTERS = { cow: 30, pig: 20, chicken: 20 }` (counts per species).
- `S.CRITTER_RESPAWN = 3000` ticks (60 s) for a killed animal to reappear.
- `S.MEAT = { food: 5, heal: 5 }` raw meat.
- `S.critterRand()`: a **seeded mulberry32** generator (`critterSeed = 0x5eed1234`) used only for animal placement and behaviour, so animals never disturb the `Math.random()` sequence of anything else.

### Buildables and gear
- `S.WALL = { len: 200, thick: 30, hp: 300, reach: 50 }`: a slab 200 x 30 px; `reach` is how far in front of the player it appears.
- `S.HAMMER = { reach: 40, repair: 0.25 }`: F with a hammer heals 25% of max hp of a damaged wall/turret within 40 px.
- `S.CHEST_SLOTS = 30`.
- `S.GOLD_TURRET = { hp: 1500, reload: 8, view: 1.5 }`: hp, extra reload-speed (added to upgrade slot 8, base turret 0), and sight multiplier.
- `S.GEAR = { bootsSpeed: 1.5, backpackSlots: 14 }`.
- `S.SPIKE = { radius: 24, damage: 15, every: 20, hits: 40 }`: radius px, damage per trigger, rest ticks between triggers, uses before it wears out.
- `S.MINE = { trigger: 36, blast: 70, damage: 80, boom: 18 }`: trigger radius, blast radius, damage, ticks of explosion drawing.
- `S.GATE = { hp: 300 }`, `S.WOOD_WALL = { hp: 100 }`, `S.GOLD_WALL = { hp: 900 }`.
- `S.DECOY = { hp: 500, pull: 120 }`: `pull` is subtracted from a bot's target score for the decoy (makes bots prefer it).

### Food and survival items
- `S.COOK = { meat: {food:10, heal:10}, fish: {food:6, heal:6} }` cooked values.
- `S.JERKY = { food: 6, heal: 5 }`, `S.BANDAGE = { heal: 20 }`.
- `S.TORCH = { warmth: 0.5, light: 110 }`: while selected at night, cuts the player's warmth loss by 0.5 per tick and draws a glow of radius 110.

### Helpers
- `S.dist(a, b)`: Euclidean distance between two objects with `x, y`. Note it measures raw `(x, y)` of both, not visual centres.
- `S.rollLoot(table)`: picks a key from `[[key, weight], ...]` (weights sum to 100). Uses `Math.random()`. Falls back to the last key.
- `S.byIdx(a, b)`: sort comparator by `.idx` (used to order enemies lowest-index first).

---

## 3.2 `names.js`: bot names and VIPs

Purely cosmetic. Nothing in the simulation reads names.

### Locals
- `ADJ`, `NOUN`: big word lists (95 adjectives, 98 nouns).
- `NA`, `NN`, `N = NA * NN`: list sizes and grid size (95 x 98 = 9,310 distinct pairs, far more than the 400 bots).
- `STEP`: starts at 7919 and increases by 2 until `gcd(STEP, N) === 1`. Walking the (adjective, noun) grid with a step coprime to N visits every pair once before repeating and looks shuffled.
- `gcd(a, b)`: Euclid.
- `mix(x)`: integer hash (two rounds of multiply-xorshift) giving a uint32.
- `LEET`: map `a->4 e->3 i->1 o->0 s->5 t->7`.
- `leet(str, h)`: replaces each of `a e i o s t` with its leet digit unless a hash bit says to keep it.

### Exports
- `S.botName(team, num)`: index `i = (num * STEP + (team==='red' ? N/2 : 0)) % N`, so the two teams start half a lap apart and **every tag within a team is unique**. Then `h = mix(i+1)` and `h % 13` picks one of 13 styles: `AdjNoun`, `Adj_Noun`, `AdjNoun##`, `xXAdjNounXx`, leet, lowercase, `xxAdjNounxx`, `ItsAdjNoun`, `AdjNounTTV`, `Adj_Noun_##`, UPPERCASE, `AdjNoun2k#`, `NounAdj##`. Same bot always gets the same name.
- `S.NAME_COUNT = N`.
- `S.VIPS`: named bots that are in every match:
  - `F3mboyPhoenix`: blue bot 77, look `phoenix`
  - `ApolloX939`: red bot 123, look `spaceship`
  - `Spooky`: red bot 31, look `bat`
  They keep the **normal behaviour of their number**. Only name and look (hull + barrel sprite) differ.
- `S.vipFor(team, num)`: returns the VIPS row or `null`.

Where it is used: `World.addBot` sets `b.name = S.botName(...)`; if a VIP row matches it overrides `b.name` and sets `b.vip = vip.look`.

---

## 3.3 `data.js`: all game content as tables

### `S.BLOCKS`
Index = block id. Each: `{ id, name, solid, color, nightColor?, cave?, mini }`.
- 0 Wall: solid, `rgb(100,100,100)`
- 1 Path: not solid, `rgb(0,200,0)`, night colour `rgb(0,50,25)`
- 2 Cave: not solid, `cave: true`, `rgb(200,200,200)` (caves are painted black unless you are in that cell)
- 3 Red base, 4 Blue base
`mini` is a legacy string; the minimap actually uses its own `MM_COL` array in `hud.js`. `color`/`nightColor` are used as tile base colours (tiles.js) and by the title-screen backdrop.

### `S.UPGRADES` and `S.newUpgrades()`
The 10 upgrade rows (see Part 2.5b). `newUpgrades()` returns a fresh array of the `base` values. Used by `Fighter`, `Player.die`, `Bot.die`.

### Item definition helpers (file-local)
- `note(t, c)`: pushes a one-line message onto `S.deathLog` (the same on-screen log as pickups). Default colour green `#8fe3a0`.
- `eat(w, food, heal)`: raises player hunger (capped at `STAT_MAX`) and hp (capped at `upgrades[1]`); returns `true` (consume one).
- `rawFood(cookedKey, food, heal)`: returns a `use(w, slot)` for raw Meat/Fish. `food` and `heal` are **functions** so live constants are read at use time. Logic:
  - `w.fireNear === 2` (an unlit fire was just relit): print "Campfire relit: press E again to cook", keep the food, return `false`.
  - `w.fireNear !== 1` (no lit fire in reach): eat it raw via `eat`.
  - otherwise (a lit fire in reach): try to add the cooked item; if the pack is full and this was the last raw unit, swap the stack in place; else print "Backpack full" and keep it. Returns `true` so the caller consumes one raw unit.

### `defs` and `S.ITEMS` / `S.ITEM_BY_ID`
`defs` is a list of 48 item objects `{ key, id, name, icon, use?, tool?, hint? }`. The loop at the bottom builds:
- `S.ITEMS[key]` (e.g. `S.ITEMS.wood`)
- `S.ITEM_BY_ID` (a `Map` from id to item), used by the save and restore code.

Fields:
- `key`: stable string used in code and as the sprite icon key.
- `id`: stable integer saved in saves. **Never reuse or renumber an id.**
- `icon`: legacy list of draw ops. The real icons live in `sprites.js` `ICONS`.
- `use(world, stack)`: runs on E when the item is the selected hotbar slot. Return `true` to consume **one** unit.
- `tool: { kind, tier }`: a tool works while **selected**, has no `use`, and never wears out.
- `hint`: tooltip/HUD text.

The full item list is in Appendix A. In brief:
- Materials (no use): stick, wood, stone, salt, coal.
- Instant use: leaf (+1 hp), berry, water, gold (+1 upgrade point), jerky, cooked meat/fish, bandage.
- Placeables (use places something): sapling, teleportPad, campfire, turret, farm, well, wall, chest, goldTurret, spikeTrap, landmine, gate, woodWall, goldWall, decoy, bed, stoneMine, beacon.
- Wearables: boots, backpack (`Player.equip`).
- Tools (kind/tier): pickaxe/goldPickaxe, axe/goldAxe, hoe/goldHoe, bucket/goldBucket, fishingRod (kind `rod`)/goldFishingRod, hammer, torch.
- Raw food: fish, meat (cook at lit campfire).

### `S.SPECIES`
Animal table: `{ name, hp, speed, walk:[min,max], idle:[min,max], drop:[itemKey, count], points }`.
- cow: hp 30, speed 1.0, drops 3 meat
- pig: hp 20, speed 1.3, drops 2 meat
- chicken: hp 6, speed 1.8, drops 1 meat
`hp` is in bullet-damage units (base bullet = 3). `speed` is px/tick. `walk`/`idle` are tick ranges. `points` = upgrade points for a kill.

### `S.toolTier(w, kind)`
Returns 0/1/2: the tier of the tool of that `kind` in the **currently selected hotbar slot** (0 if the slot is empty or a different tool). This is what gates every tool bonus.

### `S.itemEffect(item)` and `effectOf`
`effectOf` maps item keys (`leaf`, `berry`, `water`, `fish`, `meat`, `cookedMeat`, `cookedFish`, `jerky`, `bandage`) to functions returning `[hunger, thirst, hp]` read from the same constants the `use` callbacks use. `S.itemEffect(item)` turns that into tooltip lines like `['+5 hunger', '+5 HP']`, or `null` for items that restore nothing. Used by the inventory tooltip.

### `S.RECIPES`
Array of `{ product: [item, count], ing: [[item, n], ...] }` (see Appendix B). Order = order shown in the crafting list. `I = S.ITEMS` is a local shorthand.

### `S.TREE_LOOT`, `S.ROCK_LOOT`
`[[key, weight]...]` summing to 100.
- Tree: leaf 10, wood 35, stick 54, sapling 1.
- Rock: salt 10, coal 35, stone 54, gold 1.

### `S.ACTIONS`
Rebindable keyboard actions `{ id, label, def }` (default key is `KeyboardEvent.key` lowercased):
`up w, down s, left a, right d, sneak shift, use e, pickup f, stats c, inventory q, autofire tab, craft enter, map m, hotbarNext x, hotbarPrev z, dev `` ` ``.
Fixed (not rebindable): mouse fire, scroll wheel hotbar, `0-9` upgrades, `Escape`.

---

## 3.4 `mapgen.js`: the maze arena

Builds `S.MAP_ROWS` once from a **fixed seed** (`SEED = 20261206`), so every session has the same map.

### Locals
- `W = 153, H = 113`: cells. Both odd so the maze fits exactly.
- `mulberry32(a)`: seeded RNG factory (same algorithm as in `brain.js`).
- `generate(seed)`: does everything; returns an array of W strings, one per column x, each a string of H digits.

### Inside `generate`
- `R`: the seeded RNG. `rint(a, b)`: inclusive random int.
- `g`: array of W `Uint8Array(H)`, `g[x][y]` is the block id.
- **Maze:** junctions live on **odd** cells. `mw = 76`, `mh = 56` junctions. A randomized **depth-first search** (explicit `stack`, `seen`, `DIRS`) carves corridors one cell wide: each step opens the wall cell between two junctions (`g[i*2+1+dx][j*2+1+dy] = 1`) and the new junction.
- **Loops:** each interior wall between two open junctions is knocked out with probability 0.11.
- **Dead ends:** `openCount(i, j)` counts open sides. Dead ends (exactly 1 open side) get a second exit with probability 0.65.
- **Bases:** `base(x0, y0, type)` fills a 5x5 square. Red (type 3) at `(1,1)` and `(W-6,H-6)`; blue (type 4) at `(1,H-6)` and `(W-6,1)`.
- `keepClear(cx0, cy0, cx1, cy1)`: stops rooms being placed over the corner bases (junction coordinates).
- **Rooms:** `room(i0, j0, rw, rh, type)` fills a rectangle of junctions with open ground or cave. 190 attempts; 30% are caves (`rint(2,5)` x `rint(2,4)`), the rest `rint(2,7)` x `rint(2,6)` open rooms.
- **Central cave complex:** a 7x5 junction cave room in the middle (`ci`, `cj`).
- **Solid border** around the edge.

The result is `S.MAP_ROWS`. `GameMap` turns the strings into a flat `Uint8Array` where `cells[x * h + y] = digit`.

---

## 3.5 `gfx.js`: canvas, camera, draw helpers

### Locals
- `canvas`, `ctx`: `#canvas` and its 2D context.
- `view`: the camera. Fields: `w`, `h` (canvas size, or zoomed size while in the world window), `ox`, `oy` (world->screen offset), `zoom`.
  - `view.follow(p)`: centres on `p`: `ox = round((w/2 - p.x) * z) / z` (and y). It snaps to whole **screen** pixels so tile seams don't show.
  - `view.visible(x, y, margin)`: is the screen position of world `(x,y)` within `margin` px of the view? Entities use it to skip drawing off screen.
- `resize()`: sets `view.w/h` and the canvas size to the window, sets `ctx.font = '10px sans-serif'` and `imageSmoothingEnabled = false`. Bound to `resize`.
- `circlePaths` and `circlePath(r)`: the original game drew circles as **3 x 3 px blocks**; this builds (and caches per radius) one `Path2D` of those blocks.

### `S.gfx = g`
- `g.canvas`, `g.ctx`, `g.view`.
- `g.color(c)`: sets both fill and stroke style.
- `g.rect(x,y,w,h)`: `fillRect`. `g.outline(...)`: `strokeRect`. `g.text(s,x,y)`: `fillText`.
- `g.circle(x, y, r)`: draws a blocky circle using `circlePath` under a temporary transform that respects zoom.
- `g.beginWorld(z)`: sets `view.zoom`, `view.w/h = canvas / z`, and the canvas transform to `scale(z)`.
- `g.endWorld()`: resets zoom to 1, `view.w/h` to the canvas, transform to identity.
- `g.sprite(img, x, y)`: draws a cached sprite so its anchor `(img.ax, img.ay)` lands on `(x, y)` (rounded to whole px).
- `g.icon(item, x, y)`: draws an item's 32x32 icon with its top-left at `(x, y)`; draws nothing for the `none` item.

---

## 3.6 `input.js`: keyboard, mouse, wheel, rebinding

### Locals
- `REPEAT_DELAY = 12`, `REPEAT_EVERY = 3`: a held key starts repeating after 12 ticks, then every 3 ticks.
- `down` (Set): keys currently held. `counts` (Map): ticks each key has been held. `queued` (Set): keys pressed since the last tick. `fresh` (Set): keys pressed **this** tick.
- `queuedWheel`, `wheelAcc`: scroll notches queued, and pixels accumulated toward the next notch.
- `HANDLED`: keys the browser must never act on (`tab`, `enter`, `escape`, `0-9`), in addition to whatever is bound.
- `STORE = 'skizzle.controls'`: the localStorage key (separate from the game save, so **Reset Save keeps controls**).
- `binds`: `{ actionId: key }`, the live bindings.
- `isReserved(k)`: `escape`, `dead`, `unidentified`, `process`, or a digit are not bindable.
- `NAMES`: pretty names for special keys (Space, Up, ...).
- `setDefaults()`: fills `binds` from `S.ACTIONS`.
- `loadBinds()`: reads and validates the stored controls (`version === 1`). For an action added *after* the save was made, it uses the default key unless that key is taken, then picks a spare from `'mnbvcxzjkl'`. Any malformed entry aborts and keeps defaults. Also loads `invertScroll`.

### `S.Input`
State: `events` (`[{key, repeat}]` for this tick), `clicks` (queued `{x,y}`), `mouse {x,y,down}`, `shift`, `capture` (true while the Controls screen is waiting for a key), `invertScroll`.
- `key(action)`: key bound to an action id. **Always look keys up this way; never hard-code letters** (exceptions: 0-9, Esc, Enter in title/crafting).
- `isDown(action)`: is that action's key held.
- `keyName(k)`: display name.
- `setBind(action, key)`: rebinds; if another action already uses `key`, **swaps** (that action gets this action's old key). Returns `{ ok, swapped }`; saves immediately.
- `resetBinds()`, `saveBinds()`.
- `held(k)`: `down.has(k) || fresh.has(k)`.
- `tick()`: called once per tick by `Screens.tick`. Moves `queued` to `fresh`, drops counters of released keys, emits `events` for fresh keys (`repeat:false`) and for held keys on the repeat schedule (`repeat:true`).
- `takeWheel()`: returns and clears queued notches (+ = scroll down).
- `takeClicks()`: returns and clears queued clicks.
- `mouseOver(x, y, w, h)`: is the mouse in that rect (screen px).
- `mouseWorld(player)`: world coordinates under the mouse for a camera centred on `player`: `player.x + (mouse.x - view.w/2) / ZOOM`. Only valid on the game screen.

### Event wiring (anonymous listeners)
- `keydown` (capture): tracks shift; ignores Ctrl/Meta/Alt combos; `preventDefault` for bound/handled keys (also on repeats so holding Tab doesn't move focus); adds to `down` and `queued`.
- `keyup`: removes from `down`. `blur`: clears everything.
- `setMouse(e)`: converts client coords to canvas pixels (accounts for CSS scaling).
- Mouse down (left button, on canvas) queues a click and sets `mouse.down`; mouse up clears it. Context menu disabled.
- `wheel` (non-passive): accumulates `deltaY` (normalising line/page modes); one notch per 50 px; **Ctrl+wheel left to the browser**.

---
## 3.7 `sprites.js`: how every sprite works (deep dive)

This is the biggest visual file (~1,170 lines) and the one with the most moving parts. Read this section carefully if you want to change how anything looks.

### 3.7.1 The core idea
**Every sprite is painted once into an offscreen `<canvas>`, stored in a `Map` cache under a string key, and then blitted with `drawImage` forever after.** Drawing the map therefore costs a handful of image copies, not hundreds of path fills. Rules:
- A sprite is a `<canvas>` with two extra properties: **`.ax` and `.ay`**, the **anchor**: the point inside the sprite that maps to the entity's world anchor. `g.sprite(img, x, y)` draws it at `x - ax, y - ay`.
- Sprites are **never repainted per frame.** Animation = a few cached frames chosen with `sprites.frame(n, seed)`.
- Variants (three tree looks, three rock looks) are chosen by `hash(x, y)` of the entity's position, so an object keeps its look.
- **Add a sprite** = one cached builder + one `g.sprite(...)` call in the entity's `draw`.
- Some parts are **drawn live** instead of cached because they rotate or change every frame: tank barrels (`drawTankTop`), turret barrels (`drawTurretTop`). The static hull/base is cached; the barrel is painted straight onto the main canvas with a rotation.
- The cache is **never evicted**. Keys are bounded (finite sizes/variants), so it stays small.

### 3.7.2 Local helpers (top of the file)
- `TAU = 2*PI`.
- `make(w, h, ax, ay, paint)`: creates the offscreen canvas of size w x h, sets `c.ax = ax; c.ay = ay`, gets its context with round line joins/caps, calls `paint(ctx)`, returns the canvas. **Every sprite goes through this.**
- `rng(seed)`: tiny LCG (`s = s*1664525 + 1013904223`) returning 0..1. Used for deterministic randomness *inside painters* (rock outlines, coal lumps, cracks). Never `Math.random()`.
- `hash(x, y)`: integer hash of a position, `>>> 0`. Used to pick a variant.
- `shadow(c, x, y, rx, ry, a)`: a translucent black ellipse (default alpha 0.28), the ground shadow under most sprites.
- `blobs(c, list, dx, dy, dr)`: builds one path from several circles `[[x,y,r],...]`, optionally shifted by `dx,dy` and grown by `dr`. Used to build tree crowns and bushes in layers (outline, base, highlight).
- `radial(c, x, y, r0, r1, stops)` and `linear(c, x0, y0, x1, y1, stops)`: build gradients from `[[offset, colour], ...]`.
- `poly(c, pts)`: begins a closed path through `[[x,y],...]`.
- `at(c, x, y, s, fn)`: `save`, `translate(x,y)`, `scale(s)`, `fn(c)`, `restore`. It lets one painter be reused at another size, which is how item icons reuse world art (e.g. the turret icon is the turret painters at scale 0.84).
- `cached(key, build)`: **the cache.** Looks `key` up in the `cache` Map; if absent calls `build()` and stores the result.

### 3.7.3 Painters (draw around the origin, or in a fixed canvas)
These are plain functions that draw into a context; they are not cached themselves. The cached sprites below call them.
- `paintRock(c, r, seed)`: a 9-point irregular polygon (points jittered by `rng(seed)`), gradient fill, outline, a lit facet (if `r >= 4`) and a crack (if `r >= 7`). `r` is the radius.
- `flame(c, x, baseY, w, h, lean, fill)`: one bezier flame shape.
- `paintCampfire(c, lit, f, noGlow)`: shadow, optional orange glow, a ring of 9 stones, two crossed logs, then either 4 stacked flames (`f % 3` picks lean/height to flicker; colours red, orange, yellow, cream) or a dark ash patch with a smoke wisp when unlit. `noGlow` is used for the item icon.
- `paintPad(c, phase)`: round stone disc, purple glowing centre (glow pulses with `phase`, 4 phases), a hexagram.
- `paintTurretBase(c, gold)`: octagonal base (brown/bronze or gold gradient) with four corner studs.
- `paintTurretTop(c, angle, gold)`: barrel (rotated) and a dome. Called **live** by `drawTurretTop`, and also baked into the turret item icon.
- `paintVipHull(c, vip, hi, mid, lo, edge)`: the three named-bot hulls, painted in hull space (centre 14,13). `mir()` mirrors points around x=14; `both()` paints a polygon and its mirror. Variants:
  - `phoenix`: flame-coloured tail feathers, symmetric wings, golden body, beak, crest, eyes, a team-coloured chest mark (`hi`).
  - `spaceship`: swept wings in the team gradient, silver fuselage, team stripe, cyan cockpit, engine flames.
  - `bat` (the else branch): purple wings with bone lines, ears, body, red eyes, fangs, a team mark on the belly.
- `paintVipTop(ctx, vip)`: matching barrels (beak cannon with flame hub; twin lasers with glowing hub; fanged barrel with red-eye hub). Called from `drawTankTop`.
- Tool painters: `metal(c, gold, x0,y0,x1,y1)` (metal gradient + stroke colour, silver or gold), `handle(c, x0,y0,x1,y1)` (a wooden handle line with highlight), then `paintPickaxe`, `paintAxe`, `paintHoe`, `paintBucket`, `paintRod` (each takes `gold`), `paintHammer`.
- `paintChest(c)`, `paintBoots(c)`, `paintBackpack(c)`: 32x32 icons (the chest is also the world sprite).
- `paintWallIcon(c, kind)`: the 32 px wall icon from the `WALL_PAL` palette.
- `paintDecoy(c)`: training dummy on a post (about 28 wide, 40 tall; head at y -23, foot at y 17).
- `paintBed(c)`: bed from above (about 38x24).
- `paintBeacon(c)`: stone plate, post, glowing cyan crystal.
- Wall/gate/trap painters (defined lower in the file): `paintWall`, `paintGate`, `paintSpike`, `paintSpikes`, `paintMine`.
- `limbs(c, list, f, col, w)`: draws animal legs as short strokes; `f` (0/1) swaps which legs are forward.

### 3.7.4 The `sprites` object: every cached sprite

Each row is: **name(args)** -> cache key, canvas size, anchor, and where the entity draws it.

**World objects**
- `tree(x, y)`: key `tree0|1|2` (variant = `hash%3` -> `TREE_PAL`, three green palettes), **46x48, anchor (23,22)**. Trunk, a 4-blob crown painted in an outline, base, mid and highlight layer. Drawn at the entity centre. Planted `Sapling` uses it too.
- `rock(size, x, y)`: `r = max(2, size + 1)`, key `rock<r>:<v>`, w = `ceil(r*2.4)+8`, h = `ceil(r*2.2)+8`, anchor `(w/2, h/2 - r*0.1)`. A rock shrinks as you mine it (`size` 11 down to 1) so it uses progressively smaller sprites. 3 variants.
- `lake()`: `'lake'`, **40x32, anchor (20,16)**: sand ring, blue gradient water, highlights.
- `bush()`: `'bush'`, **38x34, anchor (19,17)**: four-blob bush with 5 red berries.
- `campfire(lit, frame)`: key `fire<lit><f>`, **48x48, anchor (24,24)**. 3 lit frames (0..2) plus 1 unlit. Draw frame = `sprites.frame(3, this.x * 0.013)` so neighbouring fires aren't in sync.
- `pad(frame)`: key `pad<f>` (4 frames), **40x40, anchor (20,20)**. Draw uses `frame(4, 0)`.
- `turretBase(tier)`: `'turret'` or `'turretGold'` (tier 2 only), **40x40, anchor (20,20)**. Barrel drawn live on top with `drawTurretTop(ctx, sx, sy, angle, gold)`.
- `decoy()`: **44x52, anchor (22,30)**. `beacon()`: **48x48, anchor (24,24)**. `bed()`: **48x36, anchor (24,18)**. `chest()`: **32x32, anchor (16,16)**.
- `farm()`, `well()`, `stoneMine()`: **32x32, anchor (16,16)**, drawn flat with canvas calls (not through helper painters). Producers draw `sprites[this.key]()`. These double as their own inventory icons.
- `wall(vert, tier, kind)`: key `wall<kind><vert><tier>`, size `(len+4) x (thick+4)` = **204 x 34** (rotated to 34 x 204 for vertical), anchor at the centre. `kind` is `'stone'` (default), `'wood'`, `'gold'` -> `WALL_PAL` palettes. `tier` 0/1/2 = wear (adds 4 or 9 fixed cracks via `rng(7)`). A vertical wall is painted rotated 90 degrees.
- `gate(vert, tier)`: same size/anchor/wear tiers; wooden planks between iron posts with a blue team plate.
- `spikes(wear)`: `spikes<wear>`, **52x52, anchor (26,26)**: wood disc with iron pyramids; wear 1 rusts them, wear 2 also drops some.
- `mine()`: **40x40, anchor (20,20)**: steel disc, rivets, red pressure dome.
- `critter(kind, dir, frame)`: key `crit<kind><dir><frame>`, **40x30, anchor (20,17)**. Painted **facing right**; `dir < 0` mirrors with `translate(40,0); scale(-1,1)`. 2 frames (legs swap).
- `playerBullet()`: `'bulletMine'`, **13x13, anchor (6.5,6.5)**: white ring with gold core (player shots stand out).
- `bullet(team)`: `bullet<team>`, **11x11, anchor (5.5,5.5)**: red or blue glow with a dark core and white pip.

**Tanks (the most complex sprite)**
- `tank(team, isPlayer, arch, vip)`: key `'tank' + team + (isPlayer ? 'P' : '') + (arch || '') + (vip ? '#'+vip : '')`, **32x32, anchor (16,15)**. The painter does `c.translate(2,2)` so hull space is 28x28 with the hull centre at (14,13). Team colours: `hi`, `mid`, `lo`, `edge` for red or blue. A shadow is always drawn. Then:
  - `vip` set: `paintVipHull` and stop.
  - `isPlayer`: first a white rounded rect (the white rim), then the arch body on top.
  - `arch` decides hull shape: **rusher** arrowhead hull with two orange chevrons; **sniper** slim hull with dark camo panels; **tank** wide hull with treads, a steel plate and rivets; **scavenger** plain cube; **balanced** cube with teal corner trim; **no arch** (the player, or a bot whose brain isn't ready) the original plain cube.
- `drawTankTop(ctx, sx, sy, angle, arch, vip)`: **drawn live** onto the main canvas: `translate(sx,sy)`, `rotate(angle)`, then draws barrel + hub by arch (rusher short wide cannon + orange muzzle; sniper long barrel + muzzle brake + scope; tank thick banded barrel + octagon hub; scavenger brass barrel + gold hub; balanced/player grey barrel (balanced adds a teal muzzle band); VIPs via `paintVipTop`). Barrels are drawn live so they can swing toward targets.
- `turn(cur, target, step)`: **not a sprite**: rotate angle `cur` toward `target` by at most `step` the short way round (wraps via atan2). Used by the brain to ease barrel rotation.

**Animation**
- `frame(n, seed)`: `floor(performance.now()/130 + seed) % n`. A frame changes every 130 ms. Seeds de-sync neighbours.

**Icons**
- `icon(key)`: key `icon<key>`, **32x32, anchor (0,0)**, built by `ICONS[key]` (a painter) via `make`. For `farm`, `well`, `stoneMine` it returns the world sprite instead. If `ICONS[key]` is missing it makes an empty canvas. **A new item needs one `ICONS` entry.**

### 3.7.5 `ICONS` painters (32x32 icon art)
One function per item key, painted around a 32x32 area. The set: sapling, stick, leaf, wood, berry, water, teleportPad (the pad painter at scale 0.84), campfire (lit, no glow, 0.88), stone (a rock painter, r=11.5), salt, coal, gold, turret and goldTurret (base + a barrel at -45 degrees), hammer, chest, boots, backpack, spikeTrap (0.66 scale), landmine (1.2 scale), gate, the 10 tools, wall/woodWall/goldWall, decoy (0.62), bed (0.8), beacon (0.85), meat, fish, cookedMeat, cookedFish, jerky, bandage, torch.

### 3.7.6 Wall palettes and builders
- `WALL_PAL`: `{ stone, wood, gold }` each `{ base, a, b, mortar, edge, hi, rows, bw, irow, istep }`: brick colours, mortar/edge colours, highlight, and brick row counts/widths for the world sprite (`rows`, `bw`) and the 32 px icon (`irow`, `istep`).
- `paintWall(c, len, th, tier, kind)`: shadow offset (+2,+3), base fill, staggered bricks alternating `a`/`b`, top highlight, bottom shade, edge, gold glints, and `tier` cracks.
- `paintGate(c, len, th, tier)`: planks, iron bands, two iron posts, team plate, cracks.
- `sprites.wall` and `sprites.gate` are attached after `sprites` is created (`sprites.wall = function ...`), as are `sprites.spikes`, `sprites.mine`, `sprites.critter`, `sprites.icon`.

### 3.7.7 Animals
- `CRITTERS` painters `cow(c, f)`, `pig(c, f)`, `chicken(c, f)`: each draws a 40x30 right-facing animal, body centre at (20,17). **To add an animal: add a painter here** (also `S.CRITTER_PAINT` exposes the table), plus a `S.SPECIES` row and a `S.CRITTERS` count.
- Unknown species fall back to the cow painter.

### 3.7.8 Export
`S.sprites = sprites`.

---

## 3.8 `tiles.js`: textured map blocks

Draw-only. It paints the ground and walls from **cached textures**, using its **own seeded RNG** (`rng`), never `Math.random`.

### Concepts
- Each block is drawn as 250 px tiles (`S.BLOCK`). Each texture is built from the block's own colour plus translucent black/white detail, so the day and night versions of a colour share one painter.
- Textures **wrap around their edges** (anything crossing an edge is drawn again on the opposite side), so neighbouring tiles join without seams.
- Two kinds: **SEAMLESS** (grass and cave: one 500 px texture = 2x2 tiles, sampled by world position so it flows) and **variant** (wall and bases: 4 variants of 250 px).

### Locals
- `SZ = 250` (tile), `TAU`, `VARIANTS = 4`, `cache` (Map), `rng(seed)` (same LCG as sprites).
- `W(a)` / `K(a)`: build `rgba(255,255,255,a)` / `rgba(0,0,0,a)` strings. (The first parameter of `W(a, b)` is the only one used.)
- `N`: current texture size being painted (250 or 500). `wrapped(c, x, y, w, h, paint)`: run `paint(c, dx, dy)` at the origin and the wrapped offsets so spills reappear on the opposite side.
- `tileCanvas(paint)`: helper that makes an NxN canvas (defined but `tile()` builds its own canvas inline).
- `speckle(c, R, n, light, dark, size)`: chunky 3 px light/dark dots.
- `paintWall(c, color, v)`: 4 rows of staggered 125-px bricks, each with its own lightness, pits, lit top-left edge, shaded bottom-right, mortar; in some variants cracks, chipped corners and moss.
- `paintGrass(c, color, v)`: soft light/dark patches, speckle, 168 three-blade grass tufts, 18 flowers (white/yellow with orange centre), 14 pebbles.
- `paintCave(c, color, v)`: darker/lighter blobs, speckle, 50 loose rocks with lit top and dark underside, 10 hairline cracks.
- `paintBase(c, color, v)`: 4x4 laid slabs in the team colour with bevels.
- `PAINT = [paintWall, paintGrass, paintCave, paintBase, paintBase]` indexed by block id. `SEAMLESS = [false, true, true, false, false]`.
- `tile(block, variant, color)`: returns the cached tile canvas, key `blockId:variant:color`, building it at size 500 if seamless else 250. (The variant is forced to 0 for seamless.) Note: both `variant` and the `color` string are part of the key, so day and night colours are separate cached textures.
- `LIP = 9`, `SHADOW = [0.26, 0.18, 0.11, 0.06]`: edge-shading sizes/alphas (light from the top-left).
- `solidAt(map, fx, fy)`: is the fine block solid (out of bounds counts as solid).
- `draw(ctx, map, fx, fy, sx, sy, day, block)`:
  - picks `variant = hash(fx, fy) % 4`; colour is `nightColor` at night if the block has one.
  - Seamless blocks draw their 250 px slice `(fx&1, fy&1)` of the 500 px texture, **+1 px overlap** to hide sub-pixel gaps under zoom. Others draw the variant tile.
  - Solid blocks get a lit lip on top/left sides and a dark one on bottom/right if the neighbour is open.
  - Open ground right of or below a wall gets a cast shadow (4 stripes of 8 px; weaker at night).
- `S.tiles = { draw, tile, VARIANTS }`. `screens.js` `drawWorld` calls `S.tiles.draw` (its header comment omits the final `block` parameter).

---
## 3.9 `world.js`: map, spatial grid, teams, inventory, world

Exports: `S.GameMap`, `S.Grid`, `S.Team`, `S.Inventory`, `S.World`. Locals: `BS`, `NONE` (= `S.ITEMS.none`).

### 3.9.1 `GameMap`
Holds the terrain and the placed walls.

Fields:
- `w`, `h`: cells along x and y (153, 113).
- `cells`: `Uint8Array(w*h)`, block id per cell, index `x*h + y`. Filled from `MAP_ROWS` char codes minus 48.
- `walls`: `Map` of `cellKey -> [Wall...]` where `cellKey = cx*4096 + cy`. Every wall is listed in **each cell its rectangle touches**.
- `wallCount`: number of placed walls (fast "any walls at all?" check; most methods return immediately when it is 0).

Methods:
- `blockAt(px, py)`: the `S.BLOCKS` entry at a pixel; **out of bounds or NaN is a wall** (`BLOCKS[0]`).
- `solidAt(px, py, pass)`: is this point solid: terrain wall **or** a placed wall. `pass = true` means "the player's team": gates don't count as solid.
- `_wallCells(wl, fn)`: runs `fn(cellKey)` for each cell the wall's rectangle overlaps (uses `wl.x/y`, `wl.hw/hh`).
- `addWall(wl)` / `removeWall(wl)`: register/unregister in every touched cell, and update `wallCount`. Always register through `World.addWall` and remove with `Wall.remove(w)`.
- `wallAt(px, py, pass)`: the wall whose rectangle contains the point, else `null`. Skips gates when `pass`.
- `wallBox(x0, y0, x1, y1, pass)`: any wall overlapping that box.
- `wallSeg(ax, ay, bx, by, pass)`: does the segment A-B cross any wall? Steps along the segment every ~100 px visiting each distinct cell, then does an exact **slab test** (ray vs rectangle) against that cell's walls, so thin walls can't be skipped. Used for line of sight.

### 3.9.2 `Grid`
A spatial hash to avoid scanning 400+ bots. **It only narrows candidates; callers must still filter by exact distance.**
- Constructor `(cell, width, height)`: `cols`, `rows`, `buckets` (array of arrays, created lazily).
- `_cx(x)`, `_cy(y)`: clamped bucket coordinates.
- `move(e)`: insert or re-bucket after a position change. Uses `e._cell` and `e._slot` (the entity's bucket and index within it) so removal is O(1) (swap-with-last).
- `remove(e)`: swap-remove from its bucket; sets `_cell = -1`.
- `query(x0, y0, x1, y1, out)`: fills the caller-provided `out` array (cleared first) with every entity in the touched buckets and returns it. Callers pass a module-level scratch array to avoid allocation.

Team grids use 250 px buckets, and `critterGrid` too.

### 3.9.3 `Team`
- `name`, `members` (fighters in creation order; each member's `idx` is its position), `mapW`, `mapH`, `grid`, `enemy` (set by World), `homeBlock` (blue 4, red 3), `nextNum` (bot counter, used to number bots and names).
- `add(f)`: sets `f.idx`, pushes to `members`, puts it in the grid.
- `spawn(f)`: picks one of the team's two base corners at random (`Math.random`) and calls `f.setPos(...)`. Blue: bottom-left or top-right. Red: top-left or bottom-right. The player also uses this.
- `firstWithin(x, y, r)`: the **lowest-index** member within `r` px (exact distance) or `null`. This is the bullet hit test: "one bullet hits the first enemy in range".
- `compact()`: removes `gone` members and renumbers `idx`.
- Local `hitScratch`: shared scratch array for `firstWithin`.

### 3.9.4 `Inventory`
Slots are `{ item, count }`. Empty = `{ item: NONE, count: 0 }`. Slots `0..9` are the hotbar. No stack cap, no durability, no spoilage.
- `slots`, `hotbar` (selected hotbar index 0..9).
- `grow(n)`: appends `n` empty slots (the backpack).
- `count(item)`, `has(item, n)`.
- `add(item, n)`: `addAt(...) >= 0`.
- `addAt(item, n)`: adds to an existing stack of that item **anywhere first**, else the first empty slot; returns the slot index, or -1 if full. (`S.gain` uses the index to say "hotbar" vs "backpack".)
- `remove(item, n)`: all-or-nothing across stacks, then `normalize()`.
- `swap(i, j)`, `normalize()` (clears slots with count <= 0), `snapshot()` / `restore(snap)`, `selected()` (the selected hotbar slot).
- `craft(recipe)`: needs every ingredient; snapshots, removes ingredients, adds the product; if the product doesn't fit it **restores the snapshot (refund)** and returns false.

### 3.9.5 `World`
Fields:
- `map`, `time` (random start `0..10000`), `entities`, `blue`, `red`, `dirty` (something was removed; compact at end of tick), `critters`, `critterGrid`, `player`.
- `chestOpen`, `bedUsed`: one-tick flags set by `Chest.use` / `Bed.use`, consumed by `GameScreen.use`.
- `beacon`: the one active respawn beacon or `null`.
- `fireNear`: set by `Campfire.use` and read by raw food (0 none, 1 lit fire in reach, 2 an unlit fire was just relit).
- `upgradedText`: name of the last upgrade (shown on the HUD).
- Local `critScratch`.

Methods:
- `isDay()`: `time < DAY_END`. `add(e)`: push and return `e`.
- `randomSpawn(e)`: re-roll a random position inside the map border until it's not solid (terrain or placed wall). Bases and caves are allowed.
- `build()`: creates the player (added to the entity list and `blue`, 3 starting bullets), then `blueBots` blue bots, `redBots` red bots, trees, rocks, lakes, bushes, then critters **last** ("so nothing above changes"; that order protects the random sequence).
- `critterAt(x, y, r)`: nearest living animal within `r` (via `critterGrid`) or `null`.
- `addBot(team)`: `new Bot(team)`; `num = ++team.nextNum`; `name = botName(...)`; if a VIP matches set the VIP name and `vip` look; `team.spawn`, add to entities and team, fill 3 bullets. **Creation order = save matching order.**
- Placement helpers called by item `use`:
  - `plantTree(x,y)` -> `Sapling`; `placeCampfire`; `placeTurret(x,y,tier)` (adds to entities and `blue`, fills bullets); `placeChest`; `placeDecoy` (a tier 3 turret).
  - `placeWall(kind)`: calls `S.wallPlan`; if not `ok` returns false; builds `Gate` (`true`/`'gate'`), `WoodWall`, `GoldWall`, or `Wall` and registers it with `addWall`.
  - `placeBed()`: refused on rock, in the **red** base, or inside a wall (your own base is fine).
  - `placeBeacon()`: only one at a time; refused on rock, in either base, or in a wall.
  - `placeTrap(kind)`: `'spike'` or `'mine'`; refused on rock, in either base, or in a wall. Placement tests the block at `(p.x+16, p.y+16)`.
  - `addWall(wl)`: `map.addWall` + `add`.
  - `placePad()`: target = `Input.mouseWorld(player)`; refused if the target is solid; creates a `TeleportPad` at the player's position.
- `update()`: updates every non-`gone` entity in list order (the loop reads `list.length` live, so entities added during the tick, like new bullets, are updated the same tick), then `time++` (wrap to 0 when `> DAY_LENGTH`), then `deathSweep()`, then `compact()` if dirty.
- `deathSweep()`: for each team, any member with `hp <= 0`: if `lastHit` is an object and within 150 death-log ticks, call `S.noteDeath` (grudge credit); call `S.deathLog.death(f)` **before** `f.die(this)`.
- `compact()`: filters `gone` entities, compacts both teams, clears `dirty`.

---

## 3.10 `entities.js`: everything that lives in the world

Every entity has `update(world)` and `draw(g, view)`; resources/buildables may have `use(world)` (the player pressing E; the file header says "R", which is stale).

### 3.10.1 Locals and small exports at the top
- `BS`, `view`, `byIdx`.
- `cellOf(v)`: `floor(v/BS)`. **Unused.**
- `S.riskColor(v)`: stat colour (`>100 blue`, `<0 black`, `<25 red`, `<50 orange`, `<75 yellow`, else green). Used for bot hp bars.
- Scratch arrays: `fightScratch`, `bodyScratch`, `trapScratch`, `padScratch`.

### 3.10.2 `Entity`
Base class: `x`, `y`, `gone` (true = removed at end-of-tick compaction), no-op `update`, `draw`, `use`. **To delete an entity:** set `gone = true` and `world.dirty = true` (walls also go through `Wall.remove`).

### 3.10.3 `Bullet extends Entity`
Each fighter **owns** its bullets (`fighter.bullets`), created at spawn and kept as entities forever; a bullet that isn't `fire`d sits on its shooter. Fields: `s` (shooter), `fire` (in flight), `bounces`, `vx`, `vy`.
- `launch(target)`: refuses unless `s.reload >= 20 - s.upgrades[8]`. Computes a velocity of length `upgrades[4]` toward `target` ({x,y}); resets `s.reload = 0`, sets `fire = true`, `bounces = 0`. Returns whether it launched.
- `recall()`: `fire = false` and snap back to `shooter + (3,3)`.
- `update(w)`: strict order (do not reorder):
  1. If the shooter is `gone`, the bullet is `gone` too.
  2. Not in flight: follow the shooter at `+3,+3` and return.
  3. Move by `(vx, vy)`; if the position became non-finite, `recall()`.
  4. **Enemy base is a safe zone:** if the bullet is over the shooter's *enemy* `homeBlock`, `recall()`.
  5. **Placed wall:** `wallAt(x, y, own)` where `own = (shooter team === blue)` so blue bullets pass blue gates. On hit: `pw.hurt(w, damage)`, step back to where it entered, flip `vx` if it came through a side face else flip `vy`, `bounces++`, recall at the bounce cap. Return.
  6. **Hit the first enemy** within `s.range` (`team.enemy.firstWithin`): `t.hp -= damage` (`upgrades[3]`), `fire = false`. If lethal: remember position, `S.noteDeath(t, s)` (grudges), `t.die(w)`, `s.awardKill(w)`, `S.deathLog.kill(...)`. If not lethal: set `t.lastHit = s` and `lastHitAt`, and call `t.brain.onHit(s)` for bots. Return.
  7. **Animals:** only if the shooter is a `Player` or `Turret`: `w.critterAt(x, y, s.range)`; on hit `c.hurt(...)`, bullet stops. (This happens **after** the team hit check.)
  8. **Terrain:** if `solidAt(x, y, own)`: look at the position inside the 500 px cell; if within 125 px of a vertical cell edge flip `vx`; if within 125 px of a horizontal edge flip `vy`; `bounces++`; recall at the cap.
- `draw`: only when `fire`; player bullets use `playerBullet`, others `bullet(team)`, at `+1.5,+1.5`.

### 3.10.4 `Fighter extends Entity` (shared by Player, Bot, Turret)
Fields: `team`, `hp = 100`, `upgrades` (array of 10), `bullets`, `reload` (ticks since last shot), `range = 10` (bullet hit radius for this shooter's bullets), `idx` (index in `team.members`), `_cell`, `_slot` (grid bookkeeping).
- `setPos(x, y)`: moves and re-buckets in the team grid (if registered). **Always use this to move fighters** (teleports, spawns, brain movement).
- `fillBullets(w, n=3)`, `newBullet(w)`, `addBullet(w)` (adds one if below `upgrades[6]`), `firstFreeBullet()`.
- `regen()`: `hp += upgrades[2] * REGEN_PER_SEC * TICK_MS/1000` per tick, capped at max (hp can be fractional).
- `baseBurn(w)`: if standing on the **enemy** home block: `hp -= maxHp * BASE_BURN * TICK_MS/1000`, record `lastBurn`, return true (callers then skip regen). Turrets never call it.
- `burning()`: was `lastBurn` within the last 3 log ticks (drives the burn ring).
- `bodyDamage()`: every enemy within **20 px** (exact distance) takes `max(0, upgrades[9] - their upgrades[7])` hp that tick (armor reduces body damage **only**, never bullets). Sets their `lastHit` for the death log.
- `enemiesOnScreen(k=1)`: enemies inside a rectangle of `view.w*k x view.h*k` around the fighter (queried through the enemy grid, then exactly filtered), sorted by `idx` ascending. Turrets use this. **Note:** during `update`, `view.w/h` is the real canvas size, not zoomed, so turret sight depends on the window size.
- `awardKill(w)`, `die(w)`: overridden.

### 3.10.5 `Player extends Fighter`
Constructor: `range = PLAYER_HIT_RADIUS (30)`, `hunger = thirst = STAT_MAX`, `warmth = 5000`, `kills = 2` (**unspent upgrade points**; the name is misleading), `totalKills = 0` (the HUD "Kills" counter), `autofire`, `inv = new Inventory()`, `gear = { boots, pack }`, then `team.spawn(this)`.
- `equip(kind)`: `'boots'` sets `gear.boots` (speed bonus applied in `GameScreen.update`); anything else is the backpack: `inv.grow(14)`. Refuses a duplicate. Returns `true` when the item is used up. Gear **survives death** and is saved.
- `update(w)` per tick: `reload++`; if not burning `regen()`; `addBullet`; thirst `-= THIRST_PER_TICK`; at night `warmth -= 1 - (torch selected ? 0.5 : 0)`, by day `warmth = min(warmth + 1, 5000)`; `inv.normalize()`; any of warmth/thirst/hunger below 0 costs 1 hp per tick and clamps to 0; `bodyDamage()`.
- `spendPoint(w, n)`: if `kills > 0`: sets `upgradedText`, `upgrades[n]++`, `kills--`.
- `awardKill()`: `kills++; totalKills++`.
- `die(w)`: `hp = 100`, full hunger/thirst/warmth, `upgrades` reset. **Unspent `kills` are NOT reset.** If a beacon is active: `setPos` to it, mark it gone, clear `world.beacon`, log "Your respawn beacon broke". Otherwise `team.spawn`.
- `draw`: cached `tank(team, true)` (the white-rim cube) at `+5,+5`; barrel drawn live toward the mouse (`atan2(m.y/zoom - cy, m.x/zoom - cx)`); `drawBurn`.

### 3.10.6 Exported draw helpers (all draw-only)
- `S.drawTorchLight(g, w, v)`: at night with a torch **selected**: soft additive (`'lighter'`) radial glow of radius `S.TORCH.light` with a clock-based flicker (never `Math.random`), plus a small flame by the tank. Called from `GameScreen.draw` inside the zoom window.
- `S.drawBurn(ctx, cx, cy, f)`: pulsing red ring while `f.burning()`.
- `S.drawBarBadges(ctx, cx, cy, armor, regen)`: marks on a bot's hp bar: silver frame + shield with a number for **Armor**, green `+` with a number for **Regeneration**.
- `S.drawStyle(ctx, cx, cy, style)`: bot style marking: yellow spikes = rammer, dashed sandbag ring = camper, white speed stripes = runner, white flag = coward.

### 3.10.7 `Bot extends Fighter`
A bot owns **only tick order and stats**; behaviour lives in `brain.js`.
- Constructor: `brain = new BotBrain(this)`, `needs = new BotNeeds(this)`. Later `num`, `name`, `vip` are added by `World.addBot`.
- `update(w)`: **tick order**: `move` (brain.update), needs update, `baseBurn`, `regen` only if not burning and not starving, `fight` (brain.fight), `addBullet`, `reload++`.
- `move(w)` -> `brain.update(w)`. `fight(w)` -> `brain.fight(w)`.
- `awardKill(w)`: `brain.pickUpgrade(w)` chooses an upgrade index (a weighted pick from the bot's build), applies it, returns the index (for the death log).
- `die()`: upgrades reset, `hp = 100`, `team.spawn`, `needs.reset()`, `brain.respawn()`.
- `draw(g, v)`: skip if off screen (margin 20). Hull from `tank(team, false, archName, vip)`; barrel at `brain.face`; style marks; burn ring; the rammer's wind-up ring (flashes when `brain.windup > 0`, style rammer, state 3 `ENGAGE`); hp bar (0..101 hp scaled by /5 into a 22px bar, colour by `riskColor`); armor/regen badges; name tag; dev info overlay.
- `drawName(ctx, cx, cy)`: 7px name tag above the hp bar. **Gold text with a red target mark** means the bot holds a grudge against **you**.
- `drawInfo(g, cx, cy)`: dev overlay: brain state name (plus `:need kind` in NEED, plus `(hunting)`/`(grudge)`), then `H T W` stats and carried `b`erries/`w`ater.

### 3.10.8 `Turret extends Fighter` (turret, gold turret, decoy)
- Constructor `(w, x, y, tier)`: tier 1 normal, 2 gold, 3 decoy. `upgrades = [0,1000,0,3,20,3,3,0,0,0]` (hp 1000, damage 3, bullet speed 20, bounces 3, no armor). Gold: hp 1500 and `upgrades[8] = 8` (reload 12 ticks). `hp = upgrades[1]`, `range = 50` (hit radius), `bulletCount = decoy ? 0 : player.upgrades[6]` (it gets as many bullets as the player had at placement). A decoy has hp 500 (`S.DECOY.hp`).
- `update`: decoys do nothing. Otherwise when `reload > 20 - upgrades[8]` and a bullet is free, target `enemiesOnScreen(gold ? 1.5 : 1)[0]` (the **lowest-index** enemy, not the nearest); launch and reset reload.
- `awardKill(w)`: `w.player.kills++` (the player gets the point).
- `repair(frac)`: hammer heal.
- `die(w)`: `gone = true`, removed from grid, its bullets `gone`, `dirty`.
- `draw`: decoy sprite or base + live barrel (aim = direction of any bullet in flight, else last aim; `this.aim` is draw-only memory), plus a small hp bar when damaged.

### 3.10.9 Pickup notices: `S.gain` and `S.flushGains`
- `S.gainPending`: Map of pending notices keyed `itemKey:where`.
- `S.gain(w, item, n)`: **the path for all world pickups** (trees, rocks, lakes, bushes, animal drops, producers). Adds to the player's inventory via `addAt`; records `where` as `'hotbar'`, `'backpack'` or `'full'`; merges counts per key. Returns whether anything was added.
- `S.flushGains()`: once per tick (from `GameScreen.update`) shows only the **latest** pending notice through `S.pickupNote` ("+3 Wood", "(backpack)", or "Backpack full: could not take N X") and clears the map.
- Crafting, chests, the dev menu and F pickup have their own messages.

### 3.10.10 Resources
- `Resource extends Entity`: `usable = true`; constructor calls `w.randomSpawn(this)`.
- `Tree.use`: one loot roll from `TREE_LOOT`, plus extra rolls = `TOOL.treeRolls[axeTier] - 1`. Infinite. Draw: `tree(x, y)` centred.
- `Rock.use`: `size` starts 11. Each use `size--`. At 0 the rock **relocates** (`randomSpawn`) with `size = 11` and gives no loot that press; otherwise one loot roll plus extra rolls from `rockRolls[pickaxeTier]`. So a rock yields **10** loot presses. Sprite size follows `size`.
- `Stocked extends Resource`: base for Lake and Bush. `max`, `stock`, `every`, `regrow`. **Only bots draw the stock down**; the player's `use` is unlimited. `update`: when below max, every `every` ticks `stock++` (no randomness). `drawStocked(g, v, img)`: draws at 40% alpha when `BOT_NEEDS` and `stock <= 0`.
- `Lake` (max 12, regrow 200): `use`: if a rod is selected and `Math.random() < fishChance[tier]` -> 1 Fish; else water `1 + extraWater[bucketTier]`. (Rod **replaces** the water drop; they can't combine.)
- `Bush` (max 4, regrow 1500): `use`: berries `1 + extraBerries[hoeTier]`.

### 3.10.11 `Critter extends Entity` (cow, pig, chicken)
Constants: `CR = 10` (body radius for wall checks). Not on a team; in `world.entities` **and** `world.critters` / `critterGrid`. Only Player/Turret bullets hit them. All randomness from `S.critterRand`.
- Fields: `kind`, `sp` (species row), `dir` (1 right / -1 left, draw only), `hp`, `dead`, `walking`, `timer`, `heading`, `step` (walk-cycle distance), `flash` (hit flash ticks).
- `ok(w, x, y)`: the four body corners are all free of solid terrain, **both bases** and placed walls.
- `respawn(w)`: random valid position (seeded), full hp, idle with a random starting timer, re-bucket.
- `update`: dead animals count down `timer` then respawn. Alive: alternate idle/walk with seeded durations; walk in `heading` at `sp.speed`, checking X and Y moves separately with `ok`; if blocked on both, pause 20-60 ticks and pick a new heading; update `dir` and `step`; re-bucket.
- `hurt(w, dmg, shooter)`: `hp -= dmg`, `flash = 8`; on death: `dead`, `timer = CRITTER_RESPAWN`, remove from grid, `S.gain(drop)` (lost if backpack full), `shooter.awardKill(w)` x `points`.
- `draw`: `critter(kind, dir, walkFrame)` where the frame is `floor(step/6) & 1`; a red flash circle; hp bar when damaged.

### 3.10.12 Walls
- `Wall extends Entity`: `(x,y)` is the **centre**. `vert` (long side runs up/down), `hw` / `hh` (half extents: horizontal `100 x 15`, vertical `15 x 100`), `hp`, `maxHp` (= `S.WALL.hp` = 300).
  - `hurt(w, dmg)`: lose hp; at <= 0 `remove`. `remove(w)`: `map.removeWall`, `gone`, `dirty`. `repair(frac)`: hammer heal (returns false when full). `distTo(px, py)`: distance from a point to the rectangle (0 inside).
  - `draw`: wear tier from hp fraction (`>0.66` tier 0, `>0.33` tier 1, else 2); gates use `sprites.gate`, others `sprites.wall(vert, wear, kind)`.
- `Gate extends Wall`: `gate = true`, `maxHp = S.GATE.hp`. Passed by blue bots/player/blue bullets (`pass` flag).
- `WoodWall extends Wall` (`kind='wood'`, hp 100) and `GoldWall extends Wall` (`kind='gold'`, hp 900).
- **Subclass checks must test `Gate`, `GoldWall`, `WoodWall` before plain `Wall`** (they are all `instanceof Wall`). Save, pickup and hammer code do this.

### 3.10.13 `Bed`, `Beacon`, traps
- `Bed`: `usable`. `use`: sets `w.bedUsed = true` (so `GameScreen.use` skips the selected item); by day it logs "You can only sleep at night"; at night sets `world.time = 0` (and `S.dev.frozenAt = 0` if time is frozen) and logs "You slept until morning".
- `Beacon`: only draws. `Player.die` consumes it. Not usable with E; F picks it up.
- `S.trapHurt(w, t, dmg, what)`: damages red tank `t` (ignores armor). If it survives, sets `lastHit = what` (a **string** like `'a spike trap'`, which the death log accepts). If lethal: `noteDeath(t, player)`, `t.die`, `player.awardKill`, `deathLog.kill(...)`. This mirrors a turret kill.
- `SpikeTrap`: `flat = true` (drawn under tanks), `hits` (uses left; `S.SPIKE.hits` default), `cool`, `flash`. `update`: if resting, count down. Else query red units within `radius + 6`; every red tank within `radius` (measured from `(t.x+5, t.y+5)` to `(x+16, y+16)`) takes `SPIKE.damage`. If any were hit: rest `SPIKE.every` ticks, `flash = 10`, `hits--`; at 0 hits the trap is `gone`. Draw: wear tier from hits, plus an expanding red ring while flashing.
- `Landmine`: `flat`, `boom`. `update`: while exploding count `boom` down then vanish. Otherwise if any red unit is within `MINE.trigger`, set `boom = MINE.boom` and damage every red unit within `MINE.blast` by `MINE.damage` (works from a **copy** of the scratch array since `trapHurt` can mutate grids). Draw: the mine, or an expanding explosion circle during `boom`.

### 3.10.14 Wall placement: `S.wallPlan(w)` and `S.drawWallGhost(g, pl)`
- `wallPlan(w)`: player centre `(p.x+5, p.y+5)`; mouse direction; `sideways = |dx| >= |dy|`; `vert = sideways` (look left/right -> an up/down wall). Centre = player centre + `WALL.reach (50)` px along the dominant axis. `ok` is false if any of 9 sample points along the centre line and both long edges hit rock or a base (block 3/4), if `map.wallBox` (with +1 px margin) overlaps another wall, or if **any tank of either team** is within the wall plus a 16 px margin. Returns `{ x, y, vert, hw, hh, ok }`.
- `drawWallGhost(g, pl)`: translucent green (ok) or red preview rectangle with a dashed border. Draw-only. Shown by `GameScreen.draw` while a wall/gate/wood/gold wall is the selected item.

### 3.10.15 Chest
`Chest extends Entity`: `usable`, own `Inventory(CHEST_SLOTS = 30)`. `use`: `w.chestOpen = this` (GameScreen.use then opens `ChestScreen`). `isEmpty()`. Not solid; bots ignore it. F picks it up only while empty.

### 3.10.16 `Campfire`
`usable`, `lit = true`, `timer = 0`.
- `use(w)`: if lit -> `w.fireNear = 1`; else if no fire noted yet -> `fireNear = 2`. Then `lit = true` (relight).
- `update`: `timer >= 1000` -> `lit = false; timer = 0`, else `timer++`. **The timer keeps counting even while unlit and relighting does not reset it**, so a relit fire burns only the remainder of its current 1000-tick window. If lit and `player.warmth < 5000`: within **10 px** the player loses 1 hp/tick (`lastHit = 'campfire'`); within **100 px** warmth `+10` per tick.
- Draw: `campfire(lit, frame(3, x*0.013))`.

### 3.10.17 Producers: `Producer`, `Farm`, `Well`, `Mine`, `Sapling`
`Producer(x, y, key, gives, tool)`: `usable`, `key` (sprite key), `gives` (item key), `tool` (kind that boosts it), `stock`, `timer`.
- `update`: if below `PRODUCE_MAX` and `++timer >= PRODUCE_TICKS` -> `timer = 0; stock++`.
- `use(w)`: bonus = `floor(stock * produceBonus[toolTier])`; `S.gain(w, item, stock + bonus)`; stock zeroes **only if everything fit**.
- `draw`: sprite plus a stock number above it.
- `Farm` (berry, hoe), `Well` (water, bucket), `Mine` (stone, pickaxe). `Sapling` (wood, axe) draws as a **tree** with a counter; saved under the old type `'tree'`. A Sapling is not a `Tree`, so it no longer rolls random loot.

### 3.10.18 `TeleportPad`
`target {x,y}` (copied). `update`: for both teams, query within 30 px; every member within 30 px of the pad is `setPos`'d to the target (**enemy bots too**, not just the player). One-way. Draw: `pad(frame(4, 0))`.

### 3.10.19 Exports
`Object.assign(S, { Wall, Gate, WoodWall, GoldWall, Bed, Beacon, SpikeTrap, Landmine, Chest, Critter, Entity, Bullet, Fighter, Player, Bot, Turret, Tree, Rock, Lake, Bush, Campfire, TeleportPad })` and, separately, `S.Farm`, `S.Well`, `S.Mine`, `S.Sapling`.

---
## 3.11 `brain.js`: bot AI and navigation

The brain only decides **what a bot does** (where to step, when and where to launch a bullet). Every gameplay number (speed, damage, reload, hit radii) still comes from the bot's upgrades and the existing `Bullet`/`Fighter` code. Hooks into other files: `Bot.update`, `Bot.awardKill`, `Bot.die`, and the non-lethal branch of `Bullet.update` (`brain.onHit`).

The brain contains about 28 `Math.random()` calls. That is fine; it is the one place randomness is expected, but **do not add or reorder calls in an existing path** without a reason.

### 3.11.1 Top-of-file constants
- `SIGHT_X = 560`, `SIGHT_Y = 360`: what a bot can see (about one screen) around it.
- `MAX_SHOT = 720`: never opens fire beyond this distance.
- `AVOID_R = 110`: keeps this far from enemies it isn't deliberately ramming.
- `GATHER_SCALE = 0.12`: chance multiplier for choosing to gather rather than roam (because roam legs are short now, `pickActivity` runs far more often).
- `ROAM_PULL = 40`: how many cells of walking a never-visited cell is worth.
- `ROAM_HORIZON = 15000`: ticks (5 min) until a cell counts as fully stale.
- `FIELD_CAP = 2600`: BFS fields cached per Nav (about 35 KB each, so up to ~90 MB per team Nav).
- `GRUDGE_TICKS = 18000`: a bot remembers who killed it for 6 minutes.
- `HUNT_CELLS = 250`: only hunts a killer within this many cells of walking.
- `MAX_AVENGERS = 5`: most bots that hunt one killer at once.
- `HALF = 11`: body half-size used for wall checks.
- **States:** `ROAM = 0, IDLE = 1, GATHER = 2, ENGAGE = 3, CHASE = 4, FLEE = 5, NEED = 6`; `STATE_NAMES` (exported as `S.BOT_STATE_NAMES`). Note `Bot.draw` compares `brain.state === 3` directly (a magic number for ENGAGE).
- `lerp(a,b,t)`, `between(r, range)` (random value in `[range[0], range[1]]` using RNG `r`), `mulberry32(a)` (seeded RNG).

### 3.11.2 Personality tables
- `UPGRADE_CAP = [16, 400, 3, 40, 20, 6, 8, 5, 14, 14]`: a bot never takes an upgrade past its cap. **Bullet Speed is capped at 20 (its base), and its build weight is 0, so bots never pick it**: bullets already move 20 px/tick and a hit needs a sample inside the radius, so faster bullets would skip targets.
- `ARCHETYPES`: five types, each `{ name, p, aggr, range, flee, curious, skill, build }` where `p` is the share of the army, `aggr/range/flee/curious/skill` are `[min, max]` ranges, and `build` is 10 upgrade weights:
  - **rusher** 16%: aggr 0.8-1.0, range 110-190, flee 0.10-0.22, curious 0.05-0.20, skill 0.35-0.80. Likes Body Damage and Armor.
  - **sniper** 18%: aggr 0.35-0.6, range 380-480, flee 0.30-0.45, skill 0.60-1.00. Likes Bullet Damage, Reload.
  - **tank** 14%: aggr 0.55-0.8, range 230-320, flee 0.10-0.20, skill 0.30-0.70. Likes Max Health, Armor, Regen.
  - **scavenger** 20%: aggr 0.15-0.4, range 300-400, flee 0.40-0.60, curious 0.45-0.75, skill 0.25-0.65. Likes Speed.
  - **balanced** 32%: aggr 0.45-0.8, range 220-360, flee 0.20-0.35, skill 0.30-0.85. A bit of everything. This is also the fallback.
- `SWITCH`: what style a bot tries instead after its current style gets it killed: `rammer: [runner, '', camper, '']`, `camper: [rammer, '', runner, '']`, `runner: [camper, '', coward, '']`, `coward: [runner, '']`, `'': [camper, runner, coward, rammer]` (`''` = normal fighter).

### 3.11.3 `Nav`: cell-level pathfinding
One `Nav` per team (via `S.getNav(world, team)`), cached on `S._navs`, rebuilt if the map object changes. Cell ids are `cx*h + cy`.

Constructor `(map, avoid)`: `avoid` is a block id the nav treats as **a wall** (the *enemy* base: bots never plan a route into it).
- `ok`: `Uint8Array` per cell: 0 blocked, 1 walkable, **2 walkable cave**.
- `walk`: array of walkable cell ids. `caves`: cave cell ids.
- `homes {blue, red}`: base cell ids per team (warm shelter). `base`: 1 = blue base cell, 2 = red base cell.
- `fields`: array of BFS distance fields by goal cell; `nFields` count; `stamp` (LRU counter); `queue` (shared `Int32Array`).
- `res`: gatherable resources on walkable ground; `bushes`, `lakes`, `fires` (fires include unlit ones); `resIn` (refresh countdown).

Methods:
- `cellOf(x, y)`: clamped cell id of a pixel. `cx(id)`, `cy(id)`: pixel centre of a cell.
- `field(goal)`: returns the BFS distance field to `goal` (an `Int16Array`, -1 = unreachable), computing and caching it on demand (**the map never changes, so fields are reusable**). Marks `f.used = ++stamp`. Evicts when `nFields >= FIELD_CAP`.
- `evict()`: drops the least-recently-used 40% of cached fields.
- `step(from, f, rot)`: the neighbour with a lower distance number, or `from` if none. `rot` rotates the order the four neighbours are tried, so different bots take different equally-short routes.
- `refresh(world)`: every 500 ticks (a countdown, `--resIn`), rescans `world.entities` for `usable` things on walkable cells. Campfires go into `fires` (`e._nc` caches their cell); bushes and lakes go into their own lists **and** `res`; trees/rocks/other usable things go into `res`. It is refreshed lazily because rocks relocate and the player plants saplings.

**Nav does not know about placed walls, gates, decoys or beds.** Bots bump into walls; `unstick` re-picks a plan.

### 3.11.4 Brain-level shared state
- `SEP_R = 140`: teammates closer than this push each other apart.
- `senseScratch`, `sepScratch`, `friendScratch`, `fleeScratch`: scratch arrays.
- `teamVisit`: `{ teamName: Int32Array }` shared per team: **when each cell was last visited (or claimed as a roam goal)** by anyone on the team, so bots head for places their side hasn't been lately.
- `byScore(a, b)`: descending score comparator.

### 3.11.5 `BotBrain` fields (set in `init` and `resetMind`)
Identity/derived (set once in `init`, stable per team+number):
- `bot`, `ready` (false until `init`), `world`, `map`, `pass` (true for blue: walks and sees through gates), `nav`.
- `visit`: this bot's own `Int32Array` of last-visit ticks (about 69 KB per bot). `tv`: the shared team visit map.
- `arch`, `style` (`'rammer' | 'camper' | 'runner' | 'coward' | ''`), `aggr`, `range` (preferred fight distance), `fleeAt` (hp fraction where it backs off), `curious` (gather frequency), `skill`, `build`, `baseRange`, `baseFlee`.
- `deaths`, `switchedAt`.
- Skill-derived: `sigma = lerp(0.030, 0.007, skill)` aim error (radians); `react = round(lerp(32, 10, skill))` ticks before opening fire on a new target; `lead = lerp(0.55, 1, skill)` share of the needed lead applied; `dodgeP = lerp(0.08, 0.60, skill)`; `turn = lerp(0.14, 0.35, skill)` barrel radians/tick; `gapMin = round(lerp(18, 10, skill))` and `gapVar = round(lerp(26, 14, skill))` ticks between shots; `maxFoes = round(1 + aggr*2 + skill*0.6)` how many at once it will take on; `rot = (num + (red ? 1 : 2)) & 3` neighbour-order rotation for pathing.
- Grudge fields: `holds` (can hold a grudge), `hunts` (will go hunting), `grudge`, `grudgeUntil`, `huntAt`, `hunting`, `revenge`.
- Coward fields: `openAt`, `openV`, `pounceUntil`.
- Movement: `t` (brain tick counter, starts at `(num*7) % 50` so bots don't think in lockstep), `cell`, `vx`, `vy`, `face` (barrel angle), `lookAt`, `lookTo`, `lx`, `ly` (lane offset inside corridors), `sepX`, `sepY` (separation vector).

Transient (reset by `resetMind`, also on respawn):
- `state`, `stateAt` (tick the state was entered), `idleT`, `useT` (countdown while using a resource).
- `goal` (cell id or -1), `gx`, `gy` (pixel target).
- Targeting: `target`, `los` (clear line to it), `acq` (tick it was acquired), `foes` (visible enemies within 500).
- `rollUntil`, `rollOk`: cached "do I want this fight" roll (kept 150 ticks).
- Target tracking: `tpx`, `tpy`, `tpt` (its last position and time), `tvx`, `tvy` (its estimated velocity).
- `seenAt`, `lsx`, `lsy` (last time/place it had line of sight).
- `chaseEnd`, `fleeEnd`, `noFlee` (until this tick don't flee), `shy` (until this tick fight less eagerly).
- `alertAt`, `alertX`, `alertY` (hit by something unseen), `hurtAt`.
- `fireCd`, `strafe` (+1/-1), `strafeT`.
- `dodgeT`, `dodgeCd`, `dodgeX`, `dodgeY`, `ramTarget`.
- `dx`, `dy` (desired velocity this tick), `boost`, `windup`, `backoff`, `touch`.
- `stuckAt`, `stuckX`, `stuckY`, `stuckN`, `nudgeT`, `nudgeX`, `nudgeY`.
- `near` (visible enemy list), `nres` (resource being fetched), `nkind` (`'water' | 'berry' | 'warm'`), `gres` (resource being gathered), `needCd` (cooldown before looking again).

### 3.11.6 Methods

**Lifecycle**
- `init(w)`: creates the personality. RNG seeded from `num` and team; two initial draws are discarded; archetype chosen by walking the cumulative `p` list; style from `k = (num + (red ? 0 : 5)) % 10` -> 0 rammer, 1-2 camper, 3-4 runner, 5 coward, 6-9 normal (so per 10 bots: 1/2/2/1/4); the `between()` draws for `aggr, range, fleeAt, curious, skill`; derived skill values; `resetMind()`; `ready = true`; `pickActivity(true)`. Runs lazily the first time `update` or `pickUpgrade` is called.
- `resetMind()`: clears all transient state (see list above).
- `setStyle(st)`: sets `style` and everything derived: cowards get `range >= 380` and `fleeAt >= 0.35`; `holds = aggr >= 0.4 && not coward`; `hunts = holds && style != camper`; if it no longer holds a grudge, clear it.
- `adapt()`: on each death `deaths++`; a hash of `(num, deaths, team)` is turned into 0..1; below 0.4 (about 4 deaths in 10) the style switches via `SWITCH`. **No random calls, nothing saved.**
- `respawn()`: if ready: `adapt()`, `resetMind()`, zero velocity, re-read cell, `pickActivity(true)`.
- `onHit(shooter)`: called when this bot **survives** a bullet: `hurtAt = t`; remembers where the shooter is (`alertAt/X/Y`).

**Grudges**
- `noteKiller(k)`: called with the killer before this bot respawns. Only if it `holds` a grudge, killer is a Bot or the Player, and fewer than `MAX_AVENGERS` teammates already target that killer: `grudge = k`, `grudgeUntil = t + GRUDGE_TICKS`.
- `settled(victim)`: this bot just killed `victim`: if that was its grudge target, `revenge = true` (the log shows "revenge!") and the grudge is cleared.
- `hunt()`: runs from `decide` while a grudge exists. Drops it if the target is `gone` or expired. Only for `hunts` bots in ROAM/IDLE/GATHER (or already hunting in CHASE), re-aimed every 100 ticks: if the killer is reachable within `HUNT_CELLS` path cells, set it as goal and enter CHASE (`chaseEnd = t + 200`, `hunting = true`).
- `opening(tg)`: for cowards: true when the target is below 50% hp, or a teammate is already shooting at it, or the target is busy engaging someone else; re-evaluated every 8 ticks and cached in `openV`.

**Upgrades**
- `pickUpgrade(w)`: weighted pick over the 10 upgrades using `build` weights, zero for capped upgrades. Uses `Math.random()`. Falls back to 1 (Max Health).

**Helpers**
- `free(x, y)`: can the body stand here? Tests the 4 corners at `HALF` around `(x+5, y+5)` with `solidAt(..., pass)`.
- `clear(ax, ay, bx, by)`: line of sight: samples terrain every ~90 px **and** `map.wallSeg(...)` for placed walls. **Anything needing LOS must use `clear`.**
- `setState(s)`: sets `state` and `stateAt`.
- `go(tx, ty)` / `goDir(ux, uy)`: set desired velocity (`dx, dy`) toward a point / along a unit vector at `upgrades[0]` speed.
- `follow(goal, gx, gy)`: follows the BFS path to the goal cell (`nav.step`), heading to the lane offset inside each cell; once inside the goal cell it heads for `(gx, gy)`. Returns true when within 30 px of it (900 = 30^2).

**Choosing what to do**
- `pickActivity(first)`: picks the next peaceful activity.
  1. Random lane offset `lx, ly` (+-125 px) inside the cell.
  2. `nav.refresh(w)`.
  3. Unless `first`, with probability `curious * GATHER_SCALE` try to **gather**: sample 5 random resources, choose the nearest by path distance, set goal there, state GATHER.
  4. Otherwise **roam**: score every reachable cell with `cost = d - teamAge*ROAM_PULL - selfAge*4 - crowd*min(d,20)*0.3` (rushers also `- 6*nearEnemyBase`). `d` = path distance; `teamAge` is 1.5 if the team never visited, else staleness 0..1; `selfAge` the same for this bot; `crowd` rises with teammates nearby (up to 12). Cells within 1 step are skipped. A random 0-3 is added to break ties. The cheapest cell is the goal; it is **claimed** (`tv[best] = t`) so teammates look elsewhere. State ROAM. If nothing is reachable it idles for 30 ticks.
- `nearEnemyBase(id)`: 0..1 how close a cell's y is to the enemy side (rushers like it). It assumes red bases are high on y and blue low (each team actually has a top and a bottom base, so this is only a rough bias).
- `wantsFight(hpf)`: rolled when it first sees someone and kept 150 ticks: `p = aggr * (0.35 + 0.65*hpf)`, halved while `shy`, divided by `1 + 0.6*friendsFighting()`; `rollOk = Math.random() < p`.
- `friendsFighting()`: teammates within 450 px currently in ENGAGE.

**Seeing**
- `sense(w)`: runs every 4 ticks. Queries the enemy grid in a `SIGHT_X x SIGHT_Y` box and fills `near`, skipping enemies **inside a cave that is not this bot's own cell** (caves hide fighters from outsiders). Then scores up to the first 8: `score = d - (los ? 200 : 0) - (hp<40 ? 60 : 0) - (current target ? 150 : 0) - (grudge ? 300 : 0) - (decoy ? DECOY.pull : 0)`; lowest wins. Sets `foes` (enemies in LOS within 500), `target`, `los`. When the target is unchanged it estimates velocity (`tvx/tvy`, smoothed 50/50) from movement over <= 12 ticks. If LOS, records `lsx/lsy/seenAt`.

**Main entry (movement), called from `Bot.move`**
- `update(w)`: per tick: `init` if needed; `t++`; update `cell`; mark `visit[cell]` and `tv[cell]` = `t`; every 4 ticks `sense()` and `sepScan()`; drop a dead target; clear `dx/dy/ramTarget/boost`; `decide()`; every 16 ticks (if `BOT_NEEDS`) `needsCheck()`; `act()`; **campers sit still** (`sit`: camper in ROAM/IDLE/GATHER, and `(t + num*97) % 1500 > 300`, i.e. 24 of every 30 s) by zeroing `dx/dy`; then the steering layers **in this order**: `avoid()`, `separate()` (skipped if sitting), `dodge()`, `unstick()`, `applyMove()`.
- `decide(w)`: the state machine's transitions:
  - Run `hunt()` if there is a grudge.
  - **Hit by an unseen shooter** (`alertAt >= 0`): if it has no target and isn't fleeing: flee if hp is low or it's a coward; else (probability `aggr / (1 + 0.6*friendsFighting)`) CHASE toward the shooter's last position (`chaseEnd = t + 250`).
  - `seen = target && los`. **Rammers and campers** commit to any fight they see (ENGAGE with `windup = 35`).
  - **Cowards**: if hp >= fleeAt and `opening(tg)`, ENGAGE and `pounceUntil = t + 200`; keep shooting until the pounce runs out; otherwise flee.
  - **Everyone else**: `crowded = foes > maxFoes`. In ENGAGE: flee if hp below `fleeAt` (x0.4 if it's the grudge target: revenge makes it braver) or crowded. If not fighting: ENGAGE if not crowded, hp ok and (grudge target or `wantsFight`), else flee. If fleeing: after cooldown and healing (`hpf >= fa + 0.25`, 90+ ticks in the state) fight again.
  - **Lost the line while engaged**: non-cowards that saw the target within 200 ticks may CHASE its last seen position (probability `0.1 + aggr*0.4`, always for the grudge target); otherwise IDLE 10-40 ticks.
- `startFlee(fx, fy)`: finds spots it can reach in 2-16 steps **before the threat can** (`theirs >= mine`), scored `(theirs-mine) + away*0.5 - mine*0.2 + (cave ? 3 : 0) + random*1.5`; picks the first of the best 10 whose **first step leads away**. If none (cornered): `noFlee = t + 40` and fight if it has a target in LOS. Otherwise goal = that cell +-150 px jitter, `fleeEnd = t + 150..300`, `shy = t + 500`, state FLEE.
- `act(w)`: runs the current state:
  - IDLE: count down `idleT`, then `pickActivity`.
  - ROAM: `follow`; on arrival 50% idle 20-120 ticks, else pick again.
  - GATHER: walk to the resource; once there `useT = 50..180` while looking at it; at 0 `gatherTake()` then `pickActivity`.
  - NEED: `needAct`.
  - CHASE: follow until arrival or `chaseEnd`, then idle 20-60.
  - FLEE: follow; on arrival hide idle 100-260; on `fleeEnd` re-pick; if still stuck with a target, fight (`noFlee = t + 200`).
  - ENGAGE: `engage()`.

**Needs (hunger/thirst/warmth)**
- `gatherTake()`: ordinary gathering at a bush/lake really takes from it (`needs.take`, `stock--`).
- `sheltered()`: on a cave cell or on its **own** base: no night-cold loss.
- `needsCheck(w)`: every 16 ticks, only in ROAM/IDLE/GATHER (**never mid-fight**), respecting `needCd`. Picks the neediest: water if `thirst < seekAt (45)` and carrying none; berry if `hunger < 45` and carrying none and hungrier than the thirst; warmth if night and `warmth < coldAt (55)` and not sheltered and lower than the others. If already sheltered and cold it stays idle. If `seek` fails it waits 150 ticks.
- `seek(kind)`: chooses the **nearest by path** source and goes (state NEED, `nkind`, `nres`): for `'warm'` the nearest lit campfire, or a cave/own-base cell if closer (the closest of all wins); for water/berry the nearest lake/bush with `stock > 0`. Returns false if none reachable.
- `needAct(w)`: the NEED state. For warmth: walk there, then wait 30-tick blocks, re-checking whether it should keep waiting (fire lit, night, warmth < 90); hunger/thirst interrupts it; a fire going out re-picks. For water/berries: walk there, spend `takeTicks (40)` per unit, `needs.take(kind)` (decrementing the stock); keeps taking until topped up and carrying `stockUp (2)`.

**Combat**
- `engage()`: movement during ENGAGE (shooting is separate, in `fight`):
  - No LOS: do nothing (`decide` sends it after the target).
  - **Camper**: stand and shoot.
  - **Rammer**: wind up (`windup`), then charge (`boost = 1.8`); on contact (`d < 20`, 2 touches) back off 50 ticks. It never shoots (`fight` skips rammers).
  - **Runner**: strafes at `boost = 1.7` with a bias toward/away depending on range; after 200 ticks in the state it flees.
  - **Others**: if it can finish the target by ramming (`dmgOut > 0`, within 250 px, would die in <= 7 ticks, and it'd keep > 40 hp) it rams. Otherwise strafe: switch direction every `(12-52) * BOT_STRAFE_HOLD` ticks; too far (> 1.3 x range) close in; too near (< 0.65 x range or < 100) back off while strafing; else strafe. The strafe flips when the next step would hit a wall.
- `avoid()`: pushes away from any visible enemy within `AVOID_R` (110) (except its ram target), blending into `dx, dy`. (Touching an enemy hurts, so nobody walks into one on purpose.)
- `dodge()`: scans enemy bullets in flight for ones that will pass within (their hit radius + 20) in 1-22 ticks; **one decision per bullet** (`dodgeCd = 25`); with probability `dodgeP * BOT_DODGE` sidesteps for 6-10 ticks, preferring the side it's already on and checking `free`. While `dodgeT > 0` it overrides velocity.
- `sepScan()`: every 4 ticks, sums push vectors away from teammates within `SEP_R` (the **player counts** as a teammate). Two bots exactly overlapping (spawn) each use their own angle `num * 2.399963` (golden angle).
- `separate()`: drift along that vector at up to 70% weight, unless ENGAGE.
- `unstick()`: every 30 ticks compares movement to the last sample. If it wants to move but covered `< 60 * BOT_SPEED` px: `stuckN++`, nudge a random direction for 12 ticks, and re-pick a plan after 2 strikes (unless ENGAGE). Moving `> 200 * BOT_SPEED` resets `stuckN`. While a nudge is active it overrides velocity.
- `applyMove()`: velocity easing: `v += (desired*k - v) * 0.45`, `k = BOT_SPEED * boost`, clamped to `upgrades[0] * k`; X and Y moves tested separately against `free` (or just `solidAt` if the bot is already overlapping a wall margin, e.g. after a teleport); finally `bot.setPos`.
- `fight(w)`: called from `Bot.fight` every tick: decrement `fireCd`. If it has a living target and isn't GATHER/NEED: estimate the **lead** point iteratively (3 passes) from `tvx/tvy * lead`; `face = turn(face, want, turnRate)`; **fires** only if: LOS, not a rammer, `fireCd <= 0`, within `MAX_SHOT`, barrel within 0.12 rad of the aim, `t - acq >= react`, shooter's `reload` ready, and `clear` line. Launches the first free bullet with aim error `(rand + rand - 1) * sigma`, then `fireCd = gapMin + floor(rand * gapVar)`. With no target it looks where it walks (`lookTo`), and glances around randomly when still. Always ends with `bot.bodyDamage()`.

### 3.11.7 Exports
`S.BotBrain`, `S.BOT_STATE_NAMES`, `S.getNav`, and:
- `S.noteDeath(victim, killer)`: **call it BEFORE `victim.die()`**. Tells the victim's brain who killed it (`noteKiller`) and lets the killer's brain settle a grudge (`settled`). Called from exactly two places: the lethal branch of `Bullet.update`, and `World.deathSweep`. (Plus `S.trapHurt` for trap kills.)

---

## 3.12 `needs.js`: bot hunger, thirst, warmth

`S.BotNeeds` (one per bot, created in `Bot`'s constructor). Everything is transient: **not saved, reset on death**. `S.BOT_NEEDS = false` disables it. **No `Math.random()`.** The brain decides where to go; this file only holds numbers.

Fields: `bot`, `inited`, `hunger`, `thirst`, `warmth` (all 0..100), `berries`, `water` (carried), `starving`.
- `reset()`: deterministic from the bot number so bots aren't all hungry at once: `hunger = 70 + (n*29 % 31)`, `thirst = 70 + (n*53 % 31)`, `warmth = 100`, carrying nothing, `inited = true`.
- `take(kind)`: harvest one unit. `'water'`: if `thirst <= takeBelow` drink now (+drink, cap 100) else carry (if below `carryMax`). Berries likewise. Returns false if it can't.
- `update(w)` each tick: `thirst -= BN.thirst`, `hunger -= BN.hunger`. **Warmth:** by day `+dayWarm`; at night `-nightCold` unless `brain.sheltered()`. Every 8 ticks (offset by `t + num`) if warmth < 100 and a lit campfire is within `fireR`, `+= fireWarm*8`. Uses carried supplies when below `seekAt` (`water--`/`berries--` and restore). Clamps to 100. `starving = any stat <= 0`; clamps at 0; if starving `bot.hp -= starveDmg` (regen is also blocked in `Bot.update`).

---
## 3.13 `hud.js`: HUD, minimap, death log

Everything here is **draw-only**. The death log is fed by two small hooks and never feeds back into the game.

### 3.13.1 Death log: `S.deathLog`
Locals: `TEAM_TXT` (red `#ff7b72`, blue `#7fb0ff`), `GREY`, `PANEL`, `PANEL_EDGE`, `MAX_ENTRIES = 8`, `LIFE = 520` ticks, `FADE = 110`, `RECENT = 150` (a hit counts as the death cause for this long).
- `nameOf(f)`: `{t, c}` for a fighter or string. A string (e.g. `'a spike trap'`) is orange. Player = "You" (white); turret = "Turret"/"Decoy"; bots use `name` (else `"team bot num"`).
- `mine(f)`: is it the Player or a Turret.

Object `deathLog`:
- `now`: a tick counter. **It only advances while `GameScreen.update` runs**, and everything time-based in the log, grudge credit and burn ring uses it.
- `entries`: newest first `{ segs:[{t,c}], born, w }`.
- `tick()`: `now++`, expire old entries.
- `relevant(victim, vx, vy, killer)`: log only if it involves the player/turret or is within a screen of the player (otherwise 200 bots dying would flood it).
- `push(segs)`: add a line (also the generic on-screen message channel used by pickups, errors, "Picked up X").
- `kill(victim, killer, upgrade, vx, vy)`: bullet kill line: "X killed by Y", plus " revenge!", plus " chose <Upgrade> upgrade" for bots or "+1 upgrade point" for player/turret. Position passed is from **before respawn**. If not relevant it still clears the killer's `revenge`.
- `death(f)`: non-bullet death ("crushed by" if a recent `lastHit`, "destroyed in the enemy base", "died of thirst", "starved", "froze to death", else "died"). Called **before** `f.die()`.
- `draw()`: right-aligned rounded boxes with a red cross, per-segment colours, fade-out.

The two hooks: `Bullet.update` lethal hit -> `kill(...)`, and `World.deathSweep` -> `death(f)`. (`trapHurt` also calls `kill`.)

### 3.13.2 Icons and helpers
- `icon(size, paint)`: paints a small canvas (cached once). `ICONS`: `health`, `hunger` (drumstick), `thirst`, `warmth`, `sun`, `moon` (16 px each). (Different from sprites.js `ICONS`.)
- `panel(x,y,w,h)`: translucent rounded box. `label(s,x,y,color,align)`: outlined text. `bar(x,y,w,h,frac,color,text,warn)`: gradient bar with gloss, red pulsing border when `warn`.

### 3.13.3 Sections (called from `S.hud.draw`)
- `stats(w, p)`: top-left panel (226x124): Health, Hunger, Thirst, Warmth bars (warmth bar = `warmth/5000`; hunger/thirst `/STAT_MAX`; bar warns below 25%) and a time-of-day row with a sun/moon, `Time:<world.time>` and a day/night strip with a marker.
- `bottomLeft(w, p)`: chips above the hotbar (`SelSlot`, `Kills`, selected-tool name+hint), the `ammo` panel, the **Upgrade Points** panel (shows the 0-9 list when `kills > 0` or `S.hud.showStats`).
- `ammo(p, x)`: one pip per bullet (gold ready, dark in flight with bounces left), "Ready N, Out M", an arrow when auto-fire is on, and a thin reload bar (`reload / (20 - upgrades[8])`). At most 12 pips shown.
- `notice(place)`: factory for one-message boxes with `show(text, color)`, `tick()`, `draw()`; lifetime `NOTE_TICKS = 150`, fade `NOTE_FADE = 40`. Two instances: `S.pickupNote` (right of the hotbar) and `S.topNote` (top centre, under the DEV tag; used for "Auto fire on/off").
- `hotbar(p)`: panel at `(6, H-44)`; 10 slots of 36 px; selected slot purple; item icon + count.

### 3.13.4 Minimap
Constants: `MM_CELLS = 23`, `MM_PX = 7` (23x23 cells, 7 px each), `MM_FAR_CELLS = 61` (zoomed out, 3-6 px per cell), `MM_EVERY = 400` ms, `MM_COL` (wall, path, cave, red base, blue base).
- `makeMM(cells, px)`, `sizeMM(m, px)`: create/resize a minimap record `{ cv, at, cx, cy, scratch, cells, px, size }`. `mmNear`, `mmFar`; `full` (dev whole map cache).
- `devOn()`: `S.dev.enabled`.
- `paintMinimap(mm, w, p)`: paints a window of cells around the player, then team dots (3x3; turrets 5x5) via the team grids. **Red units in caves are hidden** unless in the player's own cell. The player is a white dot. **The picture is cached and repainted only every 400 ms**, like a radar.
- `mapMode()`: `'near'`, or while the map key is held `'far'`, or `'full'` in dev mode.
- `fullPx()`, `farPx()`: pixel sizes that fit the window.
- `minimap(w, p)`: draws the panel (hidden if the window is under 520x430, to leave room for the death log).
- `fullMap(w, p)`: dev only: terrain cached once per size, dots redrawn every frame (caves included), plus a rectangle for the camera view.
- `S.hud = { showStats, draw(w, p) }`: `draw` runs the sections in order and **restores `10px sans-serif`, left, alphabetic, alpha 1**. Any new drawing code must do the same.

---

## 3.14 `save.js`: versioned save

localStorage key `skizzle.save`, `VERSION = 1`. Controls are stored separately (`skizzle.controls`), so wiping the save keeps them.

### Format
```
{ version: 1,
  gear: [boots 0/1, pack 0/1],
  inventory: [[itemId, count], ...],   // one per slot
  upgrades: [10 numbers],
  kills: <unspent points>,
  placed: [ ... see below ... ],
  bots: { blue: [upgrades...], red: [upgrades...] } }
```
**Not saved:** the player's position, hp, hunger/thirst/warmth, `totalKills`, world time, bot positions/needs/styles/names, animals, resources.

`placed` entries are `[type, x, y, a, b, c]`:
- `['turret', x, y, hp, bulletCount, tier]` (tier 1/2/3; decoys are tier 3)
- `['chest', x, y, 0, 0, [[id, n], ...]]`
- `['campfire', x, y, lit 0/1, timer]`, `['pad', x, y, targetX, targetY]`
- `['farm'|'well'|'stonemine'|'tree', x, y, stock, timer]` (`'tree'` = planted sapling)
- `['wall'|'woodwall'|'goldwall'|'gate', x, y, vert 0/1, hp]`
- `['bed', ...]`, `['beacon', ...]`, `['spike', x, y, hitsLeft, 0]`, `['mine', x, y, 0, 0]` (not while exploding)

### Locals
- `validUpgrades(a)`: array of the right length of finite non-negative numbers, else `null`.
- `placed(w)`: walks `w.entities` and builds the list. **Order of `instanceof` tests matters** (Turret, Chest, Campfire, TeleportPad, Farm, Well, Mine, Sapling, then Gate, GoldWall, WoodWall, Bed, Beacon, then plain Wall, SpikeTrap, Landmine).
- `restore(w, list)`: recreates each entry, skipping malformed ones. Turret restore relies on the new turret being the **last** `blue.members` element. Beacon restore also teleports the player onto it (reload starts at the beacon). Values are clamped (stock, timers, hp, spike hits).

### `S.Save`
- `enabled`: false while resetting so the page-unload autosave can't rewrite.
- `write(world)`: serialises and writes (try/catch for full/unavailable storage).
- `load(world)`: returns true if a save was applied. Order: **gear first** (a backpack must grow the inventory before items are placed), inventory, placed buildings, upgrades, kills, bot upgrades (matched by **creation order** per team: don't change bot creation order).
- `peek()`: `{ kills, placed, items }` for the Reset screen, or null.
- `clear()`: disables saving and removes the key.

Autosave triggers (in `main.js`): `pagehide`, `beforeunload`, tab hidden, and "Quit to Title".

---

## 3.15 `screens.js`: screen stack and every screen

### 3.15.1 Core
- `Screen` base: `enter, exit, update, draw(g), onKey(key, repeat), onClick(x, y), onWheel(dir)`.
- `Screens` (`S.Screens`): `stack`, `top()`, `push(s)` (calls `enter`), `pop()` (calls `exit`), `set(s)` (pop everything, push).
  - `tick()`: `Input.tick()`, deliver key events, clicks, wheel to the **top** screen, then `top.update()`.
  - `draw()`: `top.draw(g)`. Screens that sit on others call the lower screen's draw themselves (Pause draws the game).
- Colours `BG`, `BTN`, `BTN_HOVER` (legacy).
- `btn(...)`, `drawButtons(list)`, `clickButtons(list, x, y)`: simple button helpers.
- `darkBox(b, hot, active)`: the shared dark panel style (gold when active, green when hovered).

### 3.15.2 `drawWorld(g, w, cellX, cellY)`
1. White background.
2. Compute visible cell range and fine-block range.
3. For each visible fine block: `S.tiles.draw(...)`.
4. Draw every entity with `flat` (traps) first, then all others, in list order.
5. **Cave blackout:** paint every visible cave cell black unless it's `(cellX, cellY)`, the player's own cell. This is why caves hide things.

### 3.15.3 `TitleScreen`
`layout()` (buttons Play, Tutorial, Controls, Reset Save). `draw`: whole map drifting zoomed-out behind a tint, team dots, a pixel-block logo (`GLYPHS` 5x7 letters for S K I Z L E, `LOGO = 'SKIZZLE'`, `drawLogo` with a gentle wave), tagline. Enter plays. The world does not tick here.

### 3.15.4 `ControlsScreen`
Click an action, press a key. `listen` (action being bound), `note`. `layout`, `startListen`/`stopListen` (toggle `Input.capture`), `onKey` (Esc cancels; reserved keys rejected; swap message), invert-scroll toggle, "Reset to Defaults", "Back".

### 3.15.5 `ResetScreen`
Shows `Save.peek()` info, what is erased and what is kept (controls). Default (Esc/Enter) = keep. "Wipe save" calls `Save.clear()` then `location.reload()`.

### 3.15.6 `PauseScreen`
Resume, Controls, Dev Menu (only while dev is on), Quit to Title (writes the save). Draws the frozen game dimmed.

### 3.15.7 `InventoryScreen` (the only inventory/crafting UI)
Constants: `SLOT = 40`, `SGAP = 4`, `COLS = 10`, `GRID_W`, `HOT_GAP = 26`, `CRAFT_W = 300`.
- State: `held` (stack on the cursor), `from`, `dragging`, `recipe` (selected), `scroll`, `note`.
- `exit`: anything on the cursor returns to the backpack.
- `clickSlot(i)`: Minecraft-style: click picks up a stack; click a slot drops (empty = place, same item = merge, other = swap).
- `update`: drag support: release over a slot drops there; released outside returns it.
- `putBack()`, `layout()` (wide windows side by side, narrow stacked; recipe cards with scrolling clip; slot count is `inv.slots.length` so a backpack adds rows), `slotAt`, `canCraft`, `craft(r)` (messages "Crafted X", "Inventory full", "Missing ingredients"), `draw` (slots, scrolling recipe list with have/need colours, tooltip with `itemEffect`, held stack), `onWheel` scrolls recipes, `onKey` (Q/Esc close, Enter crafts selected), `onClick`.

### 3.15.8 `ChestScreen`
`open(chest)` returns the screen. Chest slots on top, backpack below. Same pick/drop rules; **Shift+click** quick-moves a stack across (`Input.shift`). `exit` returns the held stack (origin, else backpack, else chest). Closed by Esc, the inventory key or the use key.

### 3.15.9 Dev mode
- `S.dev = { enabled, god, freeze, frozenAt, botInfo }` (never saved). Toggled by the dev key (`` ` ``) on the game screen.
- `setGod(on)`: replaces the player's `hp` with a getter (returns `upgrades[1]`) whose setter ignores writes, so damage code runs untouched but can't kill. Turning it off restores a normal property.
- `setDev(on)`: turning off clears god, freeze, botInfo.
- `DevScreen.items()`: the cheat list: upgrade points, heal/refill, material/buildable/gear/tool/food/cooking kits, god, freeze time, bot info overlay, bot needs toggle, set day/night, teleport to nearest animal / named bot / base. Each `act` returns a note string. **Add new cheats here.** Cheats only touch player state, inventory and `world.time`, never update logic.

### 3.15.10 `GameScreen`
- `update()` per tick: `world.update()`, tick the notes, `flushGains`, `deathLog.tick`; freeze time if dev says so; **fire** at the mouse if the button is held or auto-fire is on; **move**: speed `(upgrades[0] + boots) * PLAYER_SPEED` (or `SNEAK_SPEED` px with whole-pixel steps while sneaking). `step(nx, ny)` refuses if `solidAt(...,true)` at the **top-left point** or a placed wall overlaps a box `(nx-6..nx+16)`; else `setPos`, `hunger -= HUNGER_PER_STEP`, `warmth = min(warmth+1, 10000)`. Axes are applied separately (left, up, down, right), so diagonals are faster. (Known quirk.)
- `onKey(key, repeat)`: digits spend upgrade points; Esc pauses; then bound actions: use (E), pickup (F), stats (C), auto-fire (Tab), inventory/craft (Q/Enter), hotbar prev/next, dev.
- `onWheel(n)`, `scrollHotbar(n)`: wraps the selected hotbar slot (honours `invertScroll`).
- `pickup(w)`: with a hammer selected, first tries `hammer(w)`. Else finds the nearest pickable thing (turret/gold/decoy, chest, campfire, bed, beacon, pad (reach 60), farm, well, mine, sapling, gate, gold/wood/stone wall, spike, un-exploded mine; reach 40) and puts the matching item in the inventory. A chest must be empty. Walls use `distTo`. Removal differs by type (turret `die`, wall `remove`, trap `gone`, others `gone`+unlit; clears `world.beacon`).
- `hammer(w)`: repairs the nearest damaged wall/turret within `HAMMER.reach` by `HAMMER.repair`; logs it.
- `use(w)` (E): reset `fireNear`; call `use` on **every usable entity within 40 px**; if a chest was in reach open `ChestScreen` and stop; if a bed was used stop; otherwise use the **selected item** (`item.use(w, slot)`; if it returns true `count--`); normalise.
- `draw(g)`: compute the wall ghost **before** `beginWorld` (needs real mouse coords), then `beginWorld(ZOOM)`, `view.follow`, `drawWorld`, torch light, ghost, `endWorld`, then HUD and the DEV tag.
- `hud(g, w, p)`: `S.hud.draw`, plus the DEV/GOD/TIME FROZEN tag.

### 3.15.11 Registration
`S.Screens`, `S.screens = {}`, and `S.makeScreens()` (called by `main.js` once the world exists): creates `title, controls, reset, game, pause, inventory, chest, dev, tutorial`.

---

## 3.16 `tutorial.js`: the "ponder"-style tutorial

Draw-only: never touches the world, the save or gameplay numbers. Each chapter is a small animated scene drawn with the game's **own sprites** on a **400 x 205** stage, driven purely by a tick counter `t` (50/s). Because a scene is a **pure function of `t`**, pausing, replaying and seeking are free.

### Helpers (locals)
`W=400, H=205, CELL=23`; math: `clamp`, `ease` (cubic ease-out), `pop(t, t0, d)` (0->1 after t0), `hash(i,j)`, `path(t, pts)` (keyframes `[[t,x,y]...]` -> position, linear and clamped), `val(t, pts)` (scalar keyframes); drawing: `put(img,x,y,p)` (drop-in sprite), `tank(team,x,y,aim,p,you,arch)`, `FALLBACK` (stone/campfire/pad world sprites, now stale since icons exist), `item(key,x,y,p,sz)`, `tag(s,x,y,col,a,px)` (outlined label), `ring`, `cursor`, `keycap(label,x,y,h,down)` (returns width), `ePress(t, times, x, y)`, `panel`, `backdrop`, `ground(night,x0,y0,cols,rows)` (floating ground slab), `full(night)` (the standard 16x7 slab), `wall`, `base`, `hotbar(t,x,y,slots,sel)`, `bar`, `hpbar`, `scaled`, `wallAt`, `wallGhost`, `wallT`, `wallK`, `gateT`, `turretAt`, `craftCard`, `dashRing`, bot-scene helpers `MAZE`, `cc`, `route`, `walker`, `goalRing`. Text helpers `recipeText(k)`, `recipeYield(k)`, `need(k)` read `S.RECIPES` so captions always show live recipe numbers. Data tables: `DROPS`, `TSLOT`, `TEV`, `ANI`, `ARCH` (mirrors `ARCHETYPES`; **update both together**), `ANG`, `shots(k)`.

### Chapter structure
`CH` is an array of `{ title, short, len (ticks), steps: [{ t, text, keys?, hl? }], draw(t) }`. `hl` = `[x,y,w,h]` highlight on the stage; `keys` show key caps.

The 18 chapters, in order: 1 The Goal, 2 Move & Shoot, 3 Upgrades, 4 Gathering, 5 Survival, 6 Craft & Build, 7 Tools, 8 Animals, 9 Food/Bandage/Torch, 10 Walls, 11 Hammer/Chest/Gear, 12 Traps & Gate, 13 Wall Types/Decoy/Bed, 14 Bots: Movement, 15 Bots: Combat, 16 Bots: Needs, 17 Bots: Types, 18 Map & Tips.

**Gaps:** the **Respawn Beacon** and the **Sneak** key have no tutorial coverage (AGENTS rule 6 asks for it).

### `TutorialScreen` (a plain class, not extending `Screen`)
`enter` (go to chapter 0), `update` (advance `t` unless paused), `go(i)`, `stepAt(t)`, `next/prev/replay`, `maxLines(textW)` (cached; sizes the caption card for the longest caption), `layout()` (chapter chips, scaled stage, timeline, caption card, 5 buttons), `draw` (title, chips with shrinking labels, clipped scene, highlight, timeline with step notches, typed-out caption, buttons), `onKey` (Esc, arrows/Enter, Space pause, R replay), `onClick` (buttons, chips, click timeline to seek). Exported as `S.TutorialScreen`.

---

## 3.17 `main.js`: boot and loop

1. `S.world = new S.World()` (random time of day, random bot spawn corners, random resource positions).
2. `S.Save.load(S.world)`.
3. `S.makeScreens()`, `Screens.set(title)`.
4. Autosave on `pagehide`, `beforeunload`, tab hidden.
5. Loop `frame(now)`: accumulator `acc += min(now - last, 250)`; run `Screens.tick()` while `acc >= 20 ms`, **max 5 catch-up steps** per frame (if still behind, `acc = 0` so it doesn't spiral); then `Screens.draw()`; request the next frame.

## 3.18 Other files
- `index.html`: one `<canvas id="canvas">` and the 17 script tags in load order (plain scripts so it works from `file://`).
- `style.css`: removes page margins/scroll; canvas is `display: block`.
- `favicon.svg`: blue tank icon.
- `README.md`: short file list. `AGENTS.md`: the hard rules and architecture notes. `docs/bots.md`, `docs/buildings.md`: deeper notes (this file supersedes them in detail but they state the rules).

---
# Part 4. Cross-cutting systems

## 4.1 One tick, start to finish
`frame` -> `Screens.tick()`:
1. `Input.tick()` builds this tick's key events.
2. Top screen gets `onKey` per event, `onClick` per click, `onWheel`.
3. Top screen `update()`. For the game screen:
   - `world.update()`: every entity `update` in list order -> `time++` -> `deathSweep` -> `compact` if dirty.
   - HUD notices tick, pickups flush, death-log clock ticks.
   - Player fire and movement.
4. Then `Screens.draw()` runs once per frame (possibly several ticks per frame, or none).

Entity order inside the list: player, its 3 bullets, bot 1, its bullets, bot 2, ... blue then red, then trees, rocks, lakes, bushes, animals, then anything placed or added later (bullets added by upgrades are appended).

## 4.2 A bullet's life
Created owned by a fighter and parked on it. `launch` (needs reload ready) -> flies at `upgrades[4]` px/tick -> each tick: enemy-base kill-zone, placed walls, enemy hit (radius `shooter.range`), animals (player/turret only), terrain bounce -> after `upgrades[5]` bounces or any hit it returns to the shooter and can be fired again. A fighter has at most `upgrades[6]` bullets, so Max Bullets is also its max shots in flight.

Hit radius: player 30, bots 10, turrets 50, measured from the bullet to the enemy's `(x, y)` (not its drawn centre).

## 4.3 Death flow
- Bullet kill: `noteDeath` (grudges) -> `victim.die(w)` -> `killer.awardKill(w)` -> `deathLog.kill`. **Order is fixed.**
- Other deaths (ram, starvation, cold, base burn, campfire): hp reaches 0 and `deathSweep` catches it: grudge credit if a recent `lastHit` exists -> `deathLog.death` -> `die`.
- Trap kills: `S.trapHurt` does the same sequence as a bullet kill with the player credited.
- Respawn: bots reset upgrades, hp 100, new base corner, needs reset, brain `respawn` (style may adapt). Player resets hp/stats/upgrades (keeps unspent points and gear) and goes to base or the beacon.

## 4.4 Upgrades and kills
Player: kills give points; `0-9` spends one on that upgrade (`spendPoint`). Gold nuggets also give a point. Turret and trap kills give the player a point. Bots: each kill triggers `pickUpgrade` automatically (weighted by archetype build, capped).

## 4.5 Day, night, survival (player)
- `world.time` 0..10000; day < 5000.
- Hunger: `-0.01` per walking step per axis. Thirst: `-0.004` per tick. Warmth (0..5000): night `-1` per tick (torch makes it `-0.5`), day `+1` per tick. Walking also adds `+1` per step (cap 10000, a quirk).
- Any stat below 0: clamp to 0 and lose 1 hp **per tick**.
- Warmth sources: day, campfire within 100 px (`+10`/tick), torch (slows loss), bed (skips night).
- Food: berry (+1 hunger, +1 hp), water (+1 thirst), meat (+5/+5), cooked meat (+10/+10), fish (+3/+3), cooked fish (+6/+6), jerky (+6/+5), leaf (+1 hp), bandage (+20 hp, not used at full hp).

## 4.6 Bases as safe zones
Block 3 = red home, 4 = blue home (`Team.homeBlock`). An enemy bullet entering a base is recalled in `Bullet.update` **before** any hit test. Enemy tanks inside lose 10% max hp per second (`Fighter.baseBurn`), ignoring armor/regen. `S.getNav` treats the enemy base as walls. Nothing can be placed in bases (bed allowed in your own base).

## 4.7 Walls, gates and the `pass` flag
Every "can this fighter stand/see/shoot here" function takes `pass`. It is `true` for the blue side (player, blue bots via `brain.pass`, blue bullets). It makes gates transparent. Red and animals never pass gates. New code of this kind must pass the fighter's side the same way. Bullets inside a wall back out, flip an axis, bounce and damage it **before** the enemy hit test.

## 4.8 Caves
Caves (block 2) are drawn black unless you stand in that exact cell; bots can't target enemies inside a cave unless in the same cell; the minimap hides red units in caves (except in dev); caves count as shelter from night cold for bots; fleeing bots prefer caves.

## 4.9 Placement rules summary
- Turret/chest/campfire/farm/well/mine/sapling: placed at the player's feet by `use` (no placement checks).
- Teleport pad: at feet; target is the mouse; refused if the target is solid.
- Walls/gates: `wallPlan` (see 3.10.14).
- Trap/beacon: refused on rock, in either base, in a wall.
- Bed: refused on rock, in the red base, in a wall.

## 4.10 Producers and tools
Only the **selected** hotbar tool counts (tier 0/1/2). Tools never wear out. Bonus matrix: pickaxe -> rock loot rolls and Mine; axe -> tree rolls and Sapling; hoe -> bush berries and Farm; bucket -> lake water and Well; rod -> fish chance at lakes; hammer -> F repairs; torch -> night warmth/light.

## 4.11 Save/restore flow
Write on pagehide/unload/hidden/quit. Load at boot after the world is built (so bots exist to receive upgrades): gear -> inventory -> placed -> upgrades -> kills -> bot upgrades. Beacon in the save moves the player there.

## 4.12 Randomness map (for the "don't add Math.random" rule)
Seeded/deterministic: map (`SEED`), animal behaviour (`critterRand`), tile and sprite RNGs, names, personality, style, adapt, bot needs, VIPs. `Math.random()` is used by: initial time, spawn corner, resource placement, loot rolls, fishing, Team.spawn, wall/other brain decisions (about 28 in brain.js), pickUpgrade, and `S.rollLoot`.

---

# Part 5. Recipes: how to add things

**New item** (`data.js`): append to `defs` with the next unused `id` (never renumber); add `use` or `tool`; add an `ICONS.<key>` painter in `sprites.js` (32x32); add a recipe to `S.RECIPES` if craftable; add an `effectOf` entry if it restores stats; give it a dev "Give" entry; mention it in a tutorial chapter.

**New placeable building:** item `use` calls a `World.place...` helper; add an entity class in `entities.js` (with `draw` via a cached sprite); export it on `S`; add to `save.js` `placed()` **and** `restore()`; add to `GameScreen.pickup` (and `hammer` if repairable); add a dev entry and a tutorial mention. Subclass `Wall` types must be tested before `Wall`.

**New sprite:** write a painter, add a `sprites.<name>` builder using `cached(key, () => make(w, h, ax, ay, paint))`, call `g.sprite(...)` in the entity `draw` at the right anchor offset. Never repaint per frame.

**New animal:** `S.SPECIES` row, `S.CRITTERS` count, a painter in `CRITTERS` (sprites.js; right-facing, 40x30, centre 20,17), optional `ANI` entry in the tutorial. It must be created last in `World.build` (already is).

**New archetype:** add to `ARCHETYPES` (keep `p` summing to 1), a hull branch in `sprites.tank` and a barrel branch in `drawTankTop`, update `ARCH` in `tutorial.js`.

**New VIP:** add a row to `S.VIPS`, a branch in `paintVipHull` and `paintVipTop`.

**New bot style:** extend `setStyle`, `SWITCH`, `decide`/`engage`, `S.drawStyle`, and the tutorial.

**New key binding:** add to `S.ACTIONS`; read with `Input.key('id')`; handle in `GameScreen.onKey`.

**New cheat:** add to `DevScreen.items()`.

**New tutorial chapter:** `CH.push({...})` in logical order (later numbers shift); read numbers from `S.*` constants so captions stay correct.

**New screen:** extend `Screen`, register in `S.makeScreens`, push with `Screens.push`.

**Verify:** no tests. Use headless Playwright, clear localStorage, drive with `Screens.tick()`/`draw()`, `node --check src/*.js`, watch console errors, crop-zoom small sprites.

---

# Part 6. Quirks, gotchas and stale comments

**Real behaviour quirks (leave unless asked)**
1. Player movement checks only the **top-left point** per axis, and each axis is applied separately: diagonals are faster; the body is not centred on that point.
2. No hotbar mouse-click handling.
3. Turret sight uses `view.w/h` during `update`, which is the **real window size** (not zoomed), so a turret watches an area the size of your window.
4. Turrets shoot the **lowest-index** enemy on screen, not the nearest.
5. Campfire `timer` keeps running while unlit and is not reset on relight.
6. `Player.die` does not reset unspent `kills`; only `upgrades` reset.
7. Player warmth is capped 5000 in `Player.update` but walking can push it to 10000.
8. Bullets hit an enemy based on its `(x, y)`, but it's drawn at `(x+5, y+5)`.
9. Teleport pads teleport **enemy** bots too.
10. A rock gives 10 loot presses; the 11th press relocates it.
11. Resource spawns can land inside bases or caves.
12. Nav ignores walls/gates/decoys/beds; bots bump and `unstick` re-plans.
13. `nearEnemyBase` assumes one base per side of the map.
14. `Bot.draw` hard-codes `state === 3` for ENGAGE.
15. Inventory and Chest screens pause the whole world (only the top screen updates).
16. Memory: up to 2,600 BFS fields per team (~90 MB each) plus ~69 KB of visit map per bot.

**Stale or inaccurate comments / dead code**
- `entities.js` header says use is on "R" (it's E).
- `tiles.js` header omits the `block` parameter of `draw`.
- `sprites.js`: the "player's own shots" comment sits above `farm()`; `playerBullet` is defined later.
- `tutorial.js` `FALLBACK` comment (no icons for stone/campfire/pad) is out of date.
- `hud.js` says "500 red bots" (now 200). `screens.js` says "36-slot backpack" (can be 50).
- `save.js` header lists fewer things than it now saves.
- `data.js` item `icon` op lists are legacy; real icons are in `sprites.js`. `BLOCKS[].mini` is unused.
- Unused: `cellOf` in entities.js, `tileCanvas` in tiles.js, `S.BERRY_FOOD` comment is misplaced under the regen comment in core.js.
- Missing tutorial coverage: Respawn Beacon, Sneak key.

---

# Part 7. Appendices

## A. Items (id, key, name, how it's used)
0 none · 1 sapling (plant) · 2 stick · 3 leaf (+1 hp) · 4 wood · 5 berry · 6 water · 7 teleportPad · 8 campfire · 9 stone · 10 salt · 11 coal · 12 gold (+1 upgrade point) · 13 turret · 14 farm · 15 well · 16 pickaxe · 17 goldPickaxe · 18 axe · 19 goldAxe · 20 hoe · 21 goldHoe · 22 bucket · 23 goldBucket · 24 fishingRod · 25 goldFishingRod · 26 fish · 27 meat · 28 wall · 29 hammer · 30 chest · 31 goldTurret · 32 boots · 33 backpack · 34 spikeTrap · 35 landmine · 36 gate · 37 woodWall · 38 goldWall · 39 decoy · 40 bed · 41 cookedMeat · 42 cookedFish · 43 jerky · 44 bandage · 45 torch · 46 stoneMine · 47 beacon.

## B. Recipes
- Campfire: 10 coal, 10 stone, 20 wood, 40 stick
- Teleport Pad: 10 stone, 30 wood
- Turret: 50 stone, 100 wood
- Farm: 40 wood, 20 berry. Well: 60 stone, 20 wood
- Pickaxe: 20 stick, 15 stone. Axe: 20 stick, 15 wood, 10 stone. Hoe: 10 stick, 10 wood, 5 stone. Bucket: 15 wood, 5 coal. Fishing Rod: 20 stick, 10 leaf, 5 salt
- Gold Pickaxe: 3 gold, 40 stone, 20 wood. Gold Axe: same. Gold Hoe: 3 gold, 20 wood, 20 stick. Gold Bucket: 3 gold, 30 wood, 10 coal. Gold Rod: 3 gold, 30 stick, 20 leaf, 10 salt
- Wall: 20 stone, 10 wood. Hammer: 20 stick, 10 stone. Chest: 40 wood, 10 stick. Gold Turret: 3 gold, 50 stone, 100 wood
- Boots: 30 leaf, 10 wood, 5 coal. Backpack: 50 leaf, 30 stick, 5 salt
- Spike Trap: 20 wood, 20 stone. Landmine: 10 coal, 10 salt. Gate: 20 stone, 20 wood
- Wood Wall: 15 wood. Gold Wall: 2 gold, 20 stone, 10 wood. Decoy: 30 wood, 30 stick, 10 leaf. Bed: 20 wood, 10 stick, 15 leaf
- Jerky (x2): 1 meat, 1 salt. Bandage: 5 leaf, 5 stick. Torch: 5 stick, 2 coal
- Mine: 40 wood, 30 stick, 10 coal. Respawn Beacon: 30 stone, 10 coal, 20 wood

## C. Default controls
W A S D move · Shift sneak (hold) · E use · F pick up / repair · C stats · Q or Enter inventory+crafting · Tab auto-fire · hold M minimap zoom-out · X/Z or wheel hotbar · 0-9 spend upgrade points · `` ` `` dev menu · Esc pause · mouse hold = fire. Stored under localStorage `skizzle.controls`; save under `skizzle.save`.

## D. Key numbers cheat sheet
Cell 500 px · tile 250 px · map 153x113 cells · tick 20 ms · day 5000 ticks · bots 200+200 · player speed 6 px/tick · bot speed 3 · bullet speed 20 · reload gap `20 - upgrades[8]` ticks · ram range 20 px · bot sight 560x360 · max shot 720 · zoom 1.5 · wall 200x30, 300 hp · spike 15 dmg · mine 80 dmg, blast 70 · base burn 10%/s · animals 30 cows, 20 pigs, 20 chickens, respawn 60 s.

## E. Glossary
**Anchor** point in a sprite that maps to an entity's position. **Archetype** bot personality type (rusher, sniper, tank, scavenger, balanced). **Style** overlay behaviour (rammer, camper, runner, coward). **Field** a cached BFS distance map for one goal cell. **Gain** the pickup path `S.gain`. **Pass** the "blue team walks through gates" flag. **Tier** tool/turret level (0/1/2, turret 1/2/3). **Flat** entity drawn under tanks. **Grudge** a bot's memory of its killer. **VIP** a named bot with a special look. **Dev mode** testing cheats, never saved.
