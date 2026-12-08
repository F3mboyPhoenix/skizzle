# Skizzle (remake)

Open `index.html` by double-click. No server or build step.

- `src/core.js` namespace and constants
- `src/data.js` blocks, upgrades, items (incl. gathering tools), recipes, loot tables
- `src/names.js` generated bot names (unique per team, stable)
- `src/mapgen.js` generates the maze arena from a fixed seed
- `src/gfx.js`, `src/input.js` canvas and input (rebindable keys, scroll wheel; bindings saved under `skizzle.controls`)
- `src/sprites.js` cached offscreen-canvas sprites for map objects, fighters, bullets and item icons
- `src/tiles.js` textured map blocks (stone brick walls, grass, cave rock, base slabs) with edge lighting
- `src/world.js` map, spatial grid, teams, inventory, world tick
- `src/entities.js` bullets, player, bots, turrets, resources, wandering animals, campfire, teleport pad
- `src/brain.js` bot AI (movement, aiming, personalities)
- `src/hud.js` in-game HUD (survival bars, upgrades, hotbar) and the death log
- `src/save.js` versioned JSON save (localStorage key `skizzle.save`)
- `src/screens.js` screen stack and all screens
- `src/tutorial.js` the ponder-style tutorial (animated, step-by-step chapters), opened from the title screen
- `src/main.js` fixed 50 Hz loop
