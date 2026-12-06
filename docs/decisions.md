# Architecture decisions

## 001 — Keep the headless core independent

The browser imports `core/` and renders authoritative battle state on a 384 × 384 Canvas. Node runs the same core directly. One package is enough for these entry points. The core stores integer positions, fixed-point Supply, and signed integer control with an exact remainder. The state identifies its schema, seeded PRNG, and map/config content hash.

External orders queue for the next tick and receive a monotonic sequence number. A tick processes queued orders, commander evaluations when due, automatic combat, capture, territory loss, and HQ income and production. Combat chooses targets from the same positions before committing movement and damage. Capture computes pressure against pre-capture ownership and commits flips in row-major order.

The authored map has no obstacles. Walking directly to a target on that terrain preserves continuous travel. On obstructed maps the core uses deterministic, cached four-neighbor A* waypoints. Optional tick and event observers serve benchmark tooling and have no effect on gameplay.

## 002 — Resolve barracks loss through territory

The v0.3 capture and melee radii are both 0.65 tiles. Allowing melee against a full 220 HP barracks would remove it earlier than a full 200-point ownership reversal at every supported pressure count. Ashigaru automatically strike nearby soldiers and the hostile HQ. Barracks retain their configured HP in state. Their loss follows the tile flip, immediate disable, and grace expiry rules. The counterattack scenario tests that sequence end to end.

The authored values give three soldiers a maximum capture rate of 20 points per second. Reversing a freshly lost tile therefore takes at least 10 seconds, twice the five-second grace. The restore transition is tested with a preloaded capture meter. Both timing values follow v0.3.

## 003 — Fund a third barracks during active training

The v0.3 income of 4 Supply per second exactly funded one barracks training a 20-Supply Ashigaru every five seconds. After a player bought the first extra barracks, automatic training absorbed incoming Supply before it could reach the 60-Supply construction cost.

Both factions now receive 9 Supply per second from HQ. This is the lowest whole-number income that leaves a surplus with two barracks training at full speed. Three barracks training at full speed average 12 Supply per second, so the third increases burst production and competes for Supply as the opening stock runs down. Build and training costs and the build cooldown retain their v0.3 values. The HUD shows both income and training costs. The config version and content hash identify the new economy.
