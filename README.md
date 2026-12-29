# AL · Last Savant of the World
### 世上最後的賢者

An orphan, a solar-powered robot, an aging dog and a traveler far from home all need to cross the same mountain pass.

AL is a short, bilingual, turn-based story RPG by Jolly Chubby Studio. Each traveler leads a prologue. The four meet at the inn in Al Aberat. Six decisions change what people remember, right up to the final scene. There are 28 optional discoveries along the way.

## Play

Choose **New Game** to begin at the orphanage. **Battle Practice** goes straight to a full-party roadside encounter and leaves the campaign save alone. Switch between English and Traditional Chinese with **繁** or **EN**. Travel advances the calendar, so reading and exploration never cost a day.

| Action | Keyboard | Mouse or touch |
| --- | --- | --- |
| Move | WASD or arrow keys | Choose a point on the ground |
| Interact | Enter, Space, E or Z | Select the character, glint or gold objective |
| Read the journal | Esc or X | Select the book |
| View the route | M | Select the compass |
| Choose a command | ↑ ↓ then Enter, or 1–4 | Select the command |
| Change the acting ally | ← → before committing | Select a ready party member |
| Back out of target selection | X or Esc | Select Back |
| Read battle help | H | Select the help prompt |

The gold marker advances the story. White glints mark optional stops. Use Grit before heavy hits, Solar to repair and prime a discharge, Stealth to evade and scout, and Analyze to remove shields and expose weak points. The amber segment of a health bar previews incoming damage.

Progress saves to the current browser after completed interactions. Settings include reduced motion and sound effects. If storage is unavailable, progress lasts only for the current session. A downloaded copy and a web-hosted copy normally use different saves.

## Run and build

Serve the project root as static files. No dependency installation, network services, API keys or asset downloads are required. The offline export is the easiest way to play directly from disk.

```sh
node build.mjs AL.html
node --test tests/*.cjs
```

Use Node.js 22 or later for the build and tests. Open the resulting HTML file in a current browser. The static entry point is `index.html`. When serving the source, keep `src/` and `assets/` alongside it.

## How the game is built

- `src/story.js` contains 14 scenes, the English and zh-TW script, world positions, encounters and callbacks to earlier choices.
- `src/game.js` manages scene changes, the map, saves, puzzles, menus and input.
- `src/field.js` handles grid pathfinding, the party trail, sprite frames, cast shadows and the minimap.
- `src/terrain.js` projects the illustrated environments onto a WebGL relief mesh. Material maps derived from each scene drive lighting, surface detail and depth of field. The camera lowers on the same mesh in combat. Canvas or flat artwork remains available without WebGL.
- `src/combat.js` resolves telegraphed attacks, turn order, signature abilities, field kits, defeat and retries.
- `src/sound.js` provides environmental wind, footfalls, interface sounds and action effects through Web Audio. There is no music track in this build.

The art was created for AL from the supplied design and visual references. The same character sprites appear in the field and battles. The map's polar station is joined to the main island by land.

Tests use Node's built-in runner. They check story branches, both complete journeys, the save and reload path, exploration objectives, combat outcomes and repeated inputs. They do not test a browser's final layout or audio output.
