# Cycle 2 regression results

| Check | Result |
| --- | --- |
| Progression rules | Node tests passed for blank versus zero effort, confirmed versus missing sets, earned increases, recovery loads, accessory increments, power exercises, and skips. |
| Mobile workout entry | Chromium with the iPhone SE viewport and touch profile passed blank defaults and final-set RIR, draft recovery after reload and changing sessions, partial finish, same-ID edit, reschedule, skip, archive, and provisional TM confirmation. |
| Historical compatibility | Imported a sanitized copy of a Cycle 1 backup with 35 workouts across two lifters. Compared imported workout records to the fixture and checked that archiving retained the original entries. The fixture is excluded from this repository. |
| Offline and account isolation | Browser tests passed offline reload, pending sync after a simulated network failure, automatic reconnect, recovery from a lost acknowledgment, account separation, and local recovery from a conflicting revision. The cloud transport was simulated. |
| PostgreSQL | Isolated PGlite tests applied the schema and passed ownership checks, stale revision rejection, legacy data preservation, group membership checks, and exclusion of unconfirmed sets from group estimates. |
| Supabase diagnosis | Read-only management SQL authenticated successfully and confirmed the existing tables. A recent log aggregate returned zero matching password/authentication messages in the queried window. The original app login and direct database connection were outside that verification. |
| Physical phone | The owner confirmed that a draft survived reopening and that main-lift warm-ups appeared after the update. |
| Hosted Supabase | Passed actual email/password sign-in against an isolated free project, saving a finished workout in one browser and loading it from a fresh signed-in browser, isolation from a second account, and equality of 35 sanitized historical workouts before and after sync. The browser used the workspace HTTPS relay for live test API requests. |

## Repeat the automated checks

```sh
node --test tests/model.test.cjs
npm install --prefix /tmp/strength-test playwright@1.65.1 @electric-sql/pglite@0.6.1
/tmp/strength-test/node_modules/.bin/playwright install chromium
NODE_PATH=/tmp/strength-test/node_modules node tests/mobile.cjs
NODE_PATH=/tmp/strength-test/node_modules node tests/database.cjs
```

Set `CHROMIUM_PATH` to use an installed Chromium binary. Set `CYCLE2_FIXTURE` to a sanitized full-backup JSON file to repeat the historical import test with it. The default test uses a small synthetic legacy record.

For the phone smoke test, finish and edit a workout on a separate HTTPS origin, reopen an unfinished workout after signing out and back in, turn airplane mode on and resume a draft, then reconnect and check `Cloud confirmed` and the copied history on a second signed-in device.

The development branch uses an empty cloud configuration by default. Production credentials, schema, and workout records were untouched.
