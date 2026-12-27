# Dustline

Rally racing and cruising with friends, in the browser, with live voice chat.

- 15 cars (from a tiny city car to a jet-powered monster truck), 12 paints, your own race number
- 8 stages: desert, moorland, rainforest, pine ridge, and four in snow (mountain pass, frozen lake, night with northern lights, blizzard)
- FPV drone: any player can fly over the cars instead of driving, in races and cruises
- Full screen and landscape on phones
- Race (1 to 5 laps) or cruise (drift scores, join any time), up to 8 players per room
- Boost earned by drifting, jumping, slipstreaming, near misses, overtakes, clean laps and a perfect start
- Solo goals: bronze, silver and gold lap times on every stage, and a ghost of your best lap to race (saved in the browser)
- Public rooms or invite links, ready-up, host controls, text chat
- Voice between everyone in the room: mute anyone, open mic or push-to-talk
- Solo races against AI, no server needed
- Keyboard, gamepad and touch

![The cars](docs/cars.png)

## Run it locally

Needs Node 20 or newer. Use two terminals:

```sh
cd backend  && npm install && npm run dev   # http://localhost:3001
cd frontend && npm install && npm run dev   # http://localhost:5173
```

Open the site in two windows to try multiplayer. Browsers only allow the microphone on `localhost` or `https`, so testing voice from a phone needs the deployed site.

## Deploy

Push this folder to a GitHub repository, then:

**1. Backend on Render.** New > Blueprint, pick the repository. `render.yaml` sets everything up. Leave `CLIENT_ORIGIN` empty for now and copy the service URL.

**2. Frontend on Vercel.** Import the same repository, set **Root Directory** to `frontend`, and add the environment variable `VITE_SERVER_URL` with the Render URL. Deploy.

**3. Lock the backend to your site.** In Render, set `CLIENT_ORIGIN` to your Vercel URL. Several are allowed, separated by commas, and `https://*.vercel.app` style wildcards work for preview deployments.

### Good to know

- **Render's free plan sleeps** after about 15 minutes without visitors. The next player waits up to a minute; the menu says so, and solo play works meanwhile.
- **Voice needs a TURN relay for some players.** Audio goes directly between browsers, which some mobile and office networks block. Those players show "voice blocked by network". To fix it, get credentials from any TURN provider and set `TURN_URLS`, `TURN_USERNAME` and `TURN_CREDENTIAL` in Render.
- **Run one backend instance.** Rooms live in memory, so a restart or redeploy closes open rooms.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Drive | WASD or arrows | Triggers and left stick |
| Slide (handbrake) | Space | X |
| Boost | Shift or E | Right bumper |
| Back on the road | R | Back |
| Camera | C | Y |
| Mic / push to talk | M / V | |
| Chat | Enter | |
| Menu | Esc | Start |

Drone: WASD to fly and turn, Space to climb, Shift to descend, Q and E to strafe, R to jump to the next car, C to switch view. On a phone, the left stick climbs and turns and the right stick flies.

iPhones do not let websites go full screen or lock rotation, so the game turns itself sideways there. For true full screen on an iPhone, use Share > Add to Home Screen.

## Code map

- `frontend/src/sim`: tracks, physics, AI. No rendering, so it runs in Node tests. Add stages in `maps.js` (and `looks.js`), medal times in `medals.js`, cars in `cars.js`; ids must also be listed in `backend/src/rooms.js`.
- `frontend/src/game`: Three.js rendering, sound, input. `frontend/src/net`: server connection and voice. `frontend/src/ui`: React screens.
- `backend/src/rooms.js`: room and race rules. `backend/src/server.js`: socket events.
- `tools/build_cars.py`: generates the car models in Blender. Each one is then compressed with `npx @gltf-transform/cli meshopt in.glb out.glb`.

Tests: `npm test` in each folder. `node test/feel.mjs` in `frontend` prints how each car turns, which helps when tuning `physics.js`.
