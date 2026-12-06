# Pixel Frontiers

Pixel Frontiers is a real-time territory strategy game for the browser. This build contains one battlefield, the Ashigaru, one resource, and two global orders. The rules and milestone scope follow the Pixel Frontiers GDD/TDD v0.3.

## Play locally

With Node.js 20.17 or newer and npm installed:

```sh
npm ci
npm run build
npm run preview
```

Open the local URL printed by Vite. To work on the game with hot reload, run `npm run dev`. The production site is in `dist/` and can be served by a static HTTP server. It uses local assets and has no backend.

- Choose **Play Blue** or **Play Red** to start. Your army deploys from the bottom of the map. After a match, **Play again** opens faction selection.
- **Attack HQ** directs your army at the enemy HQ. **Capture land** sends troops to a neutral or enemy tile touching territory you own.
- **Hold ground** keeps soldiers near defensible ground close to their current positions. Nearby combat is automatic.
- **Build barracks** spends 30 Supply to build on a vacant, buildable tile owned by your faction and connected to your HQ. Eligible sites, available Supply, and the build cooldown determine how many you can build. Placement previews show any Supply shortfall or remaining cooldown.
- Each HQ earns 9 Supply per second. Every new tile connected to its faction's HQ adds 1 Supply per second to that faction's income. Each training order spends 20 Supply.
- **Pause** freezes the battle. You can still give orders, which take effect in the order received on the next tick after resuming.
- The map supports mouse, touch, and arrow keys with Enter. Capture pressure appears on the tile that is under pressure. Its base color changes at full capture.

## Verify

```sh
npm run format:check
npm run lint
npm run typecheck
npm run validate:map
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm run simulate -- --seed 3172 --scenario counterattack --trace
npm run benchmark -- --count 100 --seed 1 --verify --trace --output benchmark-results/m0-m1.jsonl
```

The benchmark records match outcomes, stamped orders, commander decisions, control changes, stalls and tick timings. Verification replays the recorded inputs and compares state and telemetry with timings excluded. See [test plan](docs/test-plan.md) for scope and [architecture](docs/decisions.md) for timing and rules.

## Source and attribution

Keep the GitHub repository private. The project has no public license at this stage. Battlefield graphics and UI marks are drawn in project code. No external art, font, or audio assets are bundled. Development dependencies retain their respective upstream licenses.
