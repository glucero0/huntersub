# Sub Hunter — Periscope Tactical Command

A first-person 3D submarine naval combat game built for the browser. Command a submerged attack submarine strictly from the periscope viewpoint: scan the horizon and hydrophone plot for distant shipping, maneuver into firing position, launch torpedoes, and watch surface vessels take hull damage, catch fire, and sink—culminating in catastrophic cargo-bunker explosions on Heavy Oil Tankers. Sub Hunter is not a strict simulation. It is a homage to the original Silent Service from Microprose, built to provide a fun and entertaining experience.

This is a work in progress! Use at your own risk! 


## Gameplay & Features

- **Authentic Periscope Optics & HUD:**
  - Circular optical viewport with stadia rangefinder reticle, sliding compass bearing tape, and 3-stage magnification (`1.0x WIDE`, `2.5x MED`, `5.0x TELE`).
  - **Optical Target Telemetry:** Aiming near a vessel displays its name, ship class, category, live range (`m`), dimensions/displacement, speed/course, fire-control lead indicator, and hull integrity.
  - **North-Up Hydrophone & Surface Plot:** `2.8 km` tactical sonar/surface radar displaying your submarine's live heading, periscope viewing cone, active torpedoes, and distant contacts across open ocean.
- **5 Detailed Procedural 3D Ship Classes:**
  - **Patrol Corvette** (`48m` | `950t` | 1 hit) — Fast coastal warship escort.
  - **Cargo Freighter** (`114m` | `7,400t` | 2 hits) — Midship bridge, cargo hatches, deck containers, and derrick cranes.
  - **Fleet Destroyer** (`128m` | `2,650t` | 2 hits) — Superfiring twin-gun turrets, torpedo banks, twin funnels, and tripod radar mast.
  - **Heavy Oil Tanker** (`172m` | `18,500t` | 3 hits) — Aft multi-tier bridge house, elevated catwalk, crude-oil pipelines, and volatile cargo bunkers that cook off and detonate in a massive mushroom-cloud explosion after heavy damage.
  - **Dreadnought Battleship** (`220m` | `42,000t` | 4 hits) — Armored capital ship with four triple-barrel main battery turrets, secondary batteries, and pagoda superstructure.
- **Torpedo Combat, Damage & Sinking Physics:**
  - 4 torpedo tubes with individual reload timers; torpedoes launch straight down the periscope optical line leaving a foamy surface cavitation trail.
  - Impacts create water geyser plumes, shockwave rings, flying debris, and persistent 3D scorched hull breaches that burn with flames and rising oil-smoke columns as damaged vessels list and sink.

## Controls

| Input | Action |
| :--- | :--- |
| `W` / `S` | Increase Ahead Throttle / Reduce Speed & Reverse (`ALL STOP` detent at `0.0 kts`) |
| `X` | Instant `ALL STOP` (`0.0 kts`) |
| `A` / `D` | Turn Submarine Left / Right |
| `↓` / `↑` (`Down` / `Up` Arrow) | Dive to `200 ft` (Full-Screen Hydrophone & Surface Plot) / Return to Periscope Depth (`45 ft`) |
| `Enter` | Fire Torpedo (straight ahead along periscope crosshairs) |
| `Space` | Tactical Pause / Resume |
| `Z` / Mouse Wheel | Cycle Periscope Optical Zoom (`1.0x` / `2.5x` / `5.0x`) |
| `←` / `→` or Mouse Drag | Pan Periscope Independently (`C` to re-center on bow) |
| `P` | Manual Sonar Ping |

## Tech Stack

- **Vite 6** — Dev server and production ES module bundler
- **Vanilla JavaScript (ES Modules)** — Core game loop, physics, collision detection, and AI patrol logic
- **Three.js (WebGL) & Custom GLSL Shaders** — Multi-wave ocean surface shader with CPU-matched buoyancy, atmospheric sky/cloud dome, procedural lofted `BufferGeometry` ship hulls, and `CanvasTexture` steel plating, decks, portholes, and hull numbers
- **HTML5 / CSS3 / SVG / 2D Canvas** — Periscope stadia reticle, telemetry panels, compass strip, and North-Up radar plot
- **Web Audio API** — 100% procedural real-time synthesized audio (engine rumble, sonar pings, pneumatic torpedo launches, hull groans, and multi-layered explosions)

## Getting Started

```bash
# Install dependencies
npm install

# Start development server (http://localhost:5173)
npm run dev

# Build for production
npm run build
```
