# מבצע אות | Nitzanim race bonus

A standalone Hebrew/RTL phone game for 2–6 participants in the same room. A host starts an untimed practice relay; three live relays then progress from one to two to three signals per device, ending with every participant locking their relay. Every phone sees a clue for the next participant. Players can say or show it. No race progress, scoreboard, registration, personal names, chat, audio input, tracking scripts, or third-party font requests. Timer points are optional and never stop the game. The game needs an internet connection.

## Preview and verification

Requires Node 22, PostgreSQL server binaries (`PG_BIN` if not under `/usr/lib/postgresql`), and Chromium via Playwright. From `bonus-signal/`:

```sh
npm ci
npm run test:sql
npx playwright install chromium
npm test
npm run preview:signal
```

The preview runs temporary local Postgres and uses server-sent events to stand in for Supabase Broadcast. The browser adapter receives no game state from the notification; it requests a fresh room view from the database. `npm run vendor:signal` builds the checked-in, locally served Supabase Realtime bundle. License notices are included. For a remote smoke test use a dedicated game-only project and disposable test rooms, never the race project.

## Game-only Supabase release checklist

1. Use only the dedicated free game project. In that project's SQL editor apply `backend/schema.sql` as a single transaction. Do not apply it in the Hub/station project. Data API must be enabled, automatic table grants off, and private schema never API-exposed. The client uses the project URL and `sb_publishable_` browser key only, not a password, service role, or secret key.
2. Validate a cloud room with two isolated browser sessions: subscribe before joining, see the empty WebSocket notification and REST state update, finish all stages, refresh a phone midway, and check the no-timer setting and rematch. Repeat from physical iPhone and Android on separate networks at event rehearsal. A phone keeps its seat when it refreshes the same tab; if it is lost, the room host can return everyone to the lobby and remove the unused seat.
3. Make sure the free project is active immediately before event day. Supabase may pause unused free projects. Set up an authorized daily cleanup of expired `signal_private.rooms` rows on this project only if the game is used repeatedly. Current app enforces expiry at 4 hours and removes expired game rows when a later room is created; test rooms can be removed manually by their exact codes. No production race data is read or changed.
4. Do not merge or publicize without race owner review. The deliverable is a standalone bonus, not a new requirement for the race certificate. Keep it off the Hub roster until explicitly decided.

## Round observation

During a rehearsal, watch for late arrivals, whether participants know whose clue to share without a prompt, and whether the timer helps. Record only room-level operating notes, not player identities. After each event round, compare join failures, time to first accepted signal, and whether any phone was idle. Change one variable per round and run the room, reconnect and small-screen tests again.
