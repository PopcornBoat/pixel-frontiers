# M0 and M1 verification

Run the format, lint, type, map, unit, production build and Chromium checks described in the [README](../README.md). GitHub Actions runs those checks and one verified match per scenario.

Vitest covers fixed-seed state hashes, deterministic routing, command ordering, both capture directions, contested and empty tiles, adjacency and same-tick capture ordering, construction rejections, building beyond three barracks, symmetric Supply accounting, income from every connected captured tile, troop caps, barracks disable and expiry, commander fairness, death, HQ victory and the time cap.

Playwright exercises the compiled Web build with desktop Chromium and a touch-enabled phone profile. It checks faction selection, bottom-side deployment, command descriptions, affordability of both extra barracks near the end of the construction cooldown, pause, queued commands, invalid and valid construction, visible ownership and income changes, and background suspension.

The benchmark runs 100 seeds per scenario by default. `forward-vs-rear` and `rear-vs-forward` compare placement in paired starts with the same map, costs and order policy. `counterattack` uses scripted legal orders to hold, capture, build, lose and then retake the same tile. `--trace` records every changed control value as a sparse, per-tick timeline. The seed, content hash, source revision, outcomes and command logs support repeat runs.

The M0–M1 build has no save slot. Save/restore acceptance, physical-device performance checks, and gameplay balance validation belong to later milestones.
