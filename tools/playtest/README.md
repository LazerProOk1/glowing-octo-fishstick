# Headless game playtest

Run from the repository root on macOS with Google Chrome installed in `/Applications`, Node.js 22+, and the game's dependencies already installed. No extra packages are needed for the harness.

```sh
tools/playtest/launch.sh
node tools/playtest/act.mjs wait 10000 -- text -- shot
tools/playtest/stop.sh       # Stop Chrome; leave Vite running
tools/playtest/stop.sh all   # Also stop the Vite launched by this harness
```

`launch.sh` prints `ready port=9333` when Chrome is ready. The game may still be generating its map; use `text` to check. Chrome and the game state persist between `act.mjs` calls. Launching again on the same port reuses that browser; to change its URL or start with a fresh profile, stop it first. `PT_PORT` selects the local debugging port and must match for launch, actions, and stop. `PT_URL` selects the starting page (default `http://127.0.0.1:5173/`). If it does not respond, launch starts local Vite on port 5173. For a different host or port, start your server before launching. PIDs, logs, Chrome profiles, and default screenshots are under `tools/playtest/out/`.

```sh
export PT_PORT=9334 PT_URL=http://127.0.0.1:5173/
tools/playtest/launch.sh
node tools/playtest/act.mjs text
tools/playtest/stop.sh all
```

## Commands

Append commands to `node tools/playtest/act.mjs`. Separate commands with a standalone `--`; they run in order. Quote text, JavaScript, and filenames with spaces as single shell arguments.

| Command | Example | What it does |
| --- | --- | --- |
| `shot [file]` | `shot` or `shot tools/playtest/out/map.png` | Saves a PNG and prints its path. Defaults to `tools/playtest/out/shot-<port>-<n>.png`, numbered across calls. |
| `text` | `text` | Prints visible DOM text, including Russian panels, up to 4,000 characters. Does not read the canvas map. |
| `click x y` | `click 800 450` | Left-clicks. |
| `rclick x y` | `rclick 800 450` | Right-clicks. |
| `dblclick x y` | `dblclick 800 450` | Double-clicks. |
| `move x y` | `move 800 450` | Moves the pointer without clicking; useful for tooltips. |
| `drag x1 y1 x2 y2` | `drag 800 450 650 500` | Drags with the left button held. |
| `wheel x y deltaY` | `wheel 800 450 -200` | Scrolls at the point. Negative scrolls up; positive scrolls down. |
| `key K` | `key Space`, `key KeyB`, `key b`, `key 1` | Presses and releases a key. Accepts `Space`, `Escape`, `Enter`, `Tab`, `ArrowUp/Down/Left/Right` (e.g. `ArrowUp`), `Digit0`–`Digit9`, `KeyA`–`KeyZ`, single letters/digits, and the extra named game keys below. |
| `type TEXT` | `type 'New settlement'` | Inserts text into the currently focused field. |
| `wait MS` | `wait 500` | Waits the specified number of milliseconds. |
| `eval JS` | `eval '({width: innerWidth, height: innerHeight})'` | Runs JavaScript in the page, awaits promises, and prints the JSON result (up to 4,000 characters). |
| `PT_W` / `PT_H` env | `PT_W=900 node tools/playtest/act.mjs shot` | Viewport size for this call (default 1600×900). |
| `reload` | `reload -- wait 10000 -- text` | Reloads the page and waits for the load event. Game initialization may continue afterward. |

```sh
node tools/playtest/act.mjs click 800 450 -- wait 500 -- text -- shot
```

Coordinates are CSS pixels, measured from the top-left `(0, 0)` of the **1600×900** viewport. Each screenshot is 1600×900 pixels, so use screenshot pixels directly as command coordinates. Call `text` often to read panels. After every meaningful action, take a screenshot and **look at it** before choosing your next action. Use short waits for transitions or tooltips instead of guessing where a control ended up.

## Game hotkeys

From [`src/ui/hotkeys.ts`](../../src/ui/hotkeys.ts) and its menu registry [`src/ui/menuModel.ts`](../../src/ui/menuModel.ts). Menu shortcuts toggle their respective panels.

| Key for `act.mjs key` | Game action |
| --- | --- |
| `Escape` | Close the current panel |
| `p` / `KeyP` | Provinces |
| `r` / `KeyR` | Scouts |
| `b` / `KeyB` | Armies |
| `c` / `KeyC` | Neighbours |
| `l` / `KeyL` | Chronicle |
| `j` / `KeyJ` | Journal |
| `F3` | Toggle the debug panel |
| `m` / `KeyM` | Cycle the map mode |
| `F4` | Toggle fog of war |
| `Space` | Pause or resume time |
| `1`–`5` / `Digit1`–`Digit5` | Set the time speed directly |
| `Equal` / `NumpadAdd` | Increase time speed |
| `Minus` / `NumpadSubtract` | Decrease time speed |

Most game shortcuts are ignored when a text field is focused. `Escape`, `F3`, and `F4` still work there.
