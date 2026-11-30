# Strength Cycle

A phone-first, 12-week strength app with workout recovery, individual load recommendations, functional strength training, and a group scoreboard.

## Run the Cycle 2 build

From this checkout, run `python3 -m http.server 8000` and open [localhost:8000](http://localhost:8000). The development branch starts in device-only mode. The live release uses the existing Strength Cycle Supabase project. Use **Profile → Backup / Move Data** to import an export as separate local lifters. Use **Stats → Finish Cycle & Start Next** to keep the current cycle as history and open Week 0. Confirm the suggested Cycle 2 training maxes individually or calibrate them.

A phone can reach the test computer's LAN IP on port 8000 for entry and layout checks. Offline installation and reload on a physical phone require an HTTPS preview. Use a fresh browser profile or a separate origin from the production app during testing.

## Isolated Supabase testing

Use a separate Supabase test project and test accounts. Install the existing SQL files in this order for an empty test project:

1. `SUPABASE_SETUP.sql`
2. `SUPABASE_GRANTS.sql`
3. `SUPABASE_CYCLES.sql`
4. `SUPABASE_STATS.sql`
5. `SUPABASE_GROUP_REQUESTS.sql`
6. `SUPABASE_CYCLE_2.sql`

Set the test project's URL and publishable key in a local copy of `cloud-config.js`. The initial sign-in reads existing account history into a device cache. Subsequent confirmed cloud saves use the separate Cycle 2 state table. Local lifters stay separate from signed-in accounts. An account conflict keeps the newer server revision and lets the user keep the device edits as a separate recovery profile.

See [Cycle 2 regression results](CYCLE_2_TEST_RESULTS.md) for the test coverage and release gates.

The web app bundles the pinned Supabase SDK from npm in `vendor/` so sign-in does not depend on a separate CDN, and the service worker can cache the SDK for offline use.
