# Hunter Sub — Periscope Tactical Command

A first-person 3D submarine naval combat game built for the browser. Command a submerged attack submarine strictly from the periscope viewpoint: scan the horizon and hydrophone plot for distant shipping, maneuver into firing position, launch torpedoes, and watch surface vessels take hull damage, catch fire, and sink—culminating in catastrophic cargo-bunker explosions on Heavy Oil Tankers. Hunter Sub is not a strict simulation. It is a homage to the original Silent Service from Microprose, built to provide a fun and entertaining experience.

This is a work in progress! Use at your own risk! 


## Gameplay & Features

- **Title Screen & 3-Step Scenario Configurator:**
  - Launches on the **Hunter Sub by Gary Lucero** title screen over a live 3D ocean viewport (*press any key or click to start*).
  - **Step 1 — Category Selector:** Choose from `Civilian`, `Transport`, `Military`, or `Mixed` theater operations, with intel notes on boxed patrol objectives.
  - **Step 2 — Target Ship Selector:** Pick one or more specific ship classes from the chosen category (or from all 9 classes in `Mixed`) using checkboxes with quick `Select All` / `Clear` helpers.
  - **Step 3 — Difficulty & Scenario Briefing:** Displays live `PATROL AREA`, `TARGET SHIPS`, `DESTROYER DENSITY` (`1` to `4` escort/hunter-killer warships), and `ASW DEADLINESS` metrics alongside a dynamic **Scenario Description & Winning Conditions** briefing and ASW tactical impact summary—ranging from *"Once you submerge, destroyers will abandon the search."* at minimum difficulty to *"Destroyers will relentlessly pursue you until you are dead."* at maximum lethality.
- **Boxed Scenarios, Red Radar Bearing Guidance & Victory Screen:**
  - Every patrol is a bounded, winnable scenario within a tactical patrol box (visible as a dashed boundary on the radar when approached) with a finite roster of mission target ships (`[TARGET]`) and destroyer escorts (`[ESCORT]`):
    - **Easy Modes (`0–37`):** Compact `6×6 km` local patrol box with `2`–`3` target ships all operating in your **immediate vicinity** (within the `2.8 km` radar scope)—no outer-sector exploration required.
    - **Harder Modes (`38–100`):** Extended `15×15 km` to `16.4×16.4 km` theater patrol box with `4`, `6`, or `8` target ships (`2` in your immediate vicinity and `2`–`6` stationed across `1`–`3` distant outer sectors beyond `2.8 km`, each screened by escort destroyers).
  - **Flashing Red Directional Radar Guidance:** Vessels outside your `2.8 km` immediate radar range remain off-scope until discovered. Once all target ships in your immediate area are destroyed and more remain further out, both the periscope-depth radar (`45 ft`) and full-screen submerged hydrophone plot (`200 ft`) **flash red** with a pulsing directional sector wedge, outer rim arc, outward chevron pointer, and live compass bearing (`MORE SHIPS: BRG XXX°`) showing where to explore next.
  - **Winning Screen:** Destroying all mission target ships triggers a synthesized victory fanfare and opens the **Victory — Sector Cleared** screen with patrol statistics (targets destroyed, total ships sunk, tonnage sunk, and remaining hull integrity). Press **any key or mouse button** on the winning screen to return to the start screen.
- **Authentic Periscope Optics, Deep-Dive Plot & HUD:**
  - Circular optical viewport with stadia rangefinder reticle, sliding compass bearing tape, and 3-stage magnification (`1.0x WIDE`, `2.5x MED`, `5.0x TELE`).
  - **Mission Console & Optical Target Telemetry:** Live `TARGET SHIPS` progress bar (`X / Y`) and `LOCAL CONTACTS` counter on the attack console; aiming near a vessel displays its name, ship class, `[TARGET]` / `ASW ESCORT` role, live range (`m`), dimensions/displacement, speed/course, fire-control lead indicator, and hull integrity.
  - **North-Up Hydrophone & Surface Plot (`45 ft` & `200 ft`):** `2.8 km` tactical sonar/surface scope displaying your submarine's live heading, course-over-ground drift vector, periscope viewing cone, active torpedoes, local contacts, patrol box boundaries, flashing red distant-target bearing arcs, hostile ASDIC sonar pulses, `[TARGET]` / `[ESCORT]` / `[PURSUING]` / `[SEARCHING]` tags, and depth-charge / collision shockwave rings. Diving to `200 ft` switches to a full-center tactical hydrophone station with a live depth & pressure-hull gauge.
- **Submarine Hydrodynamic Handling:**
  - **Angular Inertia:** Hydraulic rudder travel combined with hull rotational damping resists instant rotation, requiring time to build turn rate and carrying rotational momentum briefly after centering the helm.
  - **Speed-Dependent Turning:** Water flow over the stern rudder dictates turning authority—zero rotation when dead in the water (`0.0 kts`), building through steerageway, and linking forward velocity to turning radius (tighter tactical circles at slow/standard speeds, wider arcs at flank speed, and reduced reverse rudder efficiency).
  - **Leeway & Drift:** 2D horizontal hull momentum with lateral broadside water resistance, outward stern-rudder kick, and induced rudder drag causes the hull to slide slightly outward through turns instead of pivoting on a single point.
- **9 Detailed Procedural 3D Ship Classes (Across 3 Categories):**
  - **Civilian:**
    - **Coastal Fishing Trawler** (`54m` | `1,250t` | `12 kts` | 1 hit) — Forward wheelhouse, winch drum, and stern A-frame trawl gantry.
    - **Passenger Steam Ferry** (`92m` | `4,600t` | `15 kts` | 2 hits) — Twin-deck white passenger promenades, twin funnels, and lifeboat davits.
    - **Grand Ocean Liner** (`196m` | `28,500t` | `19 kts` | 3 hits) — Three-tier promenade superstructure, three raked buff/black funnels, and full boat-deck lifeboat rows.
  - **Transport:**
    - **Cargo Freighter** (`114m` | `7,400t` | `11 kts` | 2 hits) — Midship bridge, cargo hatches, deck containers, and derrick cranes.
    - **Naval Supply Transport** (`146m` | `12,800t` | `14 kts` | 3 hits) — Heavy liberty/victory transport with twin stacks, kingpost cranes, and deck supply cargo.
    - **Heavy Oil Tanker** (`172m` | `18,500t` | `9.5 kts` | 3 hits) — Aft multi-tier bridge house, elevated catwalk, crude-oil pipelines, and volatile cargo bunkers that cook off and detonate in a massive mushroom-cloud explosion after heavy damage.
  - **Military:**
    - **Patrol Corvette** (`48m` | `950t` | `19 kts` | 1 hit) — Fast coastal warship escort with fore deck gun and depth-charge racks.
    - **Fleet Destroyer** (`128m` | `2,650t` | `22+ kts` | 2 hits) — Superfiring twin-gun turrets, torpedo banks, twin funnels, tripod radar mast, and active anti-submarine AI.
    - **Dreadnought Battleship** (`220m` | `42,000t` | `16 kts` | 4 hits) — Armored capital warship with four triple-barrel main battery turrets, secondary batteries, and pagoda superstructure.
- **Enemy Destroyer ASW Combat, Ramming & Submarine Survival:**
  - Patrolling **Fleet Destroyers** spot exposed periscopes, react to torpedo launches/detonations and hull collisions, and track underwater hull/propeller noise using audible hostile ASDIC sonar pings.
  - Alerted destroyers shell your periscope with main battery gunfire at medium range and charge in to drop multi-charge depth-charge patterns—or ram an exposed submarine—at close range.
  - **Shallow-Depth Hull Collisions & Ramming:** At periscope or shallow depth, ramming a surface vessel or being rammed deals pressure-hull damage (`5%–100%`) scaled by relative impact speed and ship tonnage (with an extra bow-stem multiplier when struck by a charging bow), physically rebounding and deflecting the sub with synthesized steel-crunch audio and surface plumes while alerting nearby escorts. Diving deep (`200 ft`) lets you pass safely beneath surface ship keels.
  - Submarine **Hull Integrity (`100%`)** and **ASW Threat Status** (`CLEAR` / `SONAR SEARCH` / `PURSUED!`) are tracked live on the HUD, with retry and scenario-reconfiguration options on pause or destruction.
- **Torpedo Combat, Damage & Sinking Physics:**
  - 4 torpedo tubes with individual reload timers; torpedoes launch straight down the periscope optical line leaving a foamy surface cavitation trail.
  - Impacts create water geyser plumes, shockwave rings, flying debris, and persistent 3D scorched hull breaches that burn with flames and rising oil-smoke columns as damaged vessels list and sink.

## Controls

| Input | Action |
| :--- | :--- |
| `W` / `S` | Increase Ahead Throttle / Reduce Speed & Reverse (`ALL STOP` detent at `0.0 kts`) |
| `X` | Instant `ALL STOP` (`0.0 kts`) |
| `A` / `D` | Steer Submarine Rudder Left / Right *(speed-dependent rudder authority, angular inertia & leeway drift)* |
| `↓` / `↑` (`Down` / `Up` Arrow) | Dive to `200 ft` *(Full-Screen Hydrophone Plot & safe keel clearance under ships)* / Return to Periscope Depth (`45 ft`) |
| `Enter` | Fire Torpedo (straight ahead along periscope crosshairs) |
| `Space` | Tactical Pause / Resume (with option to launch a `New Scenario`) |
| 'H' | Zoom Hydrophone (4 levels) |
| `Esc` | Confirm Quit / Restart to Start Screen (`Yes` / `Y` quits to title screen; `No` / `N` / `Esc` resumes scenario) |
| `Z` / Mouse Wheel | Cycle Periscope Optical Zoom (`1.0x` / `2.5x` / `5.0x`) |
| `←` / `→` or Mouse Drag | Pan Periscope Independently (`C` to re-center on bow) |
| `P` | Manual Sonar Ping |
| Any Key / Mouse Button *(on Start or Victory Screen)* | Begin Scenario Setup *(from Start Screen)* / Return to Start Screen *(from Victory Screen)* |

## Tech Stack

- **Vite** — Dev server and production ES module bundler
- **Vanilla JavaScript (ES Modules)** — Core game loop, hydrodynamic submarine handling (angular inertia, speed-dependent rudder flow, leeway/drift), shallow-depth ramming & torpedo collision physics, boxed scenario configurator, patrol-sector steering, and Destroyer ASW AI
- **Three.js (WebGL) & Custom GLSL Shaders** — Multi-wave ocean surface shader with CPU-matched buoyancy, atmospheric sky/cloud dome, procedural lofted `BufferGeometry` ship hulls, and `CanvasTexture` steel plating, decks, portholes, and hull numbers
- **HTML5 / CSS3 / SVG / 2D Canvas** — Title, scenario briefing & victory overlays, periscope stadia reticle, telemetry panels, compass strip, and North-Up hydrophone/radar plots with directional bearing guidance
- **Web Audio API** — 100% procedural real-time synthesized audio (engine rumble, friendly & hostile ASDIC sonar pings, radar bearing alerts, victory fanfare, ballast dive alarms, pneumatic torpedo launches, shell splashes, steel-on-steel hull collisions, underwater depth-charge blasts, hull groans, and multi-layered explosions)

## Getting Started

```bash
# Install dependencies
npm install

# Start development server (http://localhost:5173)
npm run dev

# Build for production
npm run build
```
