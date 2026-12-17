# Picklora — Product & Technical Spec

Picklora runs pickleball **sessions**: anyone creates one, players join, an organizer picks a tournament format, and the app handles schedule, court assignment, scoring, and standings. Singles and doubles are supported throughout. It works offline at the courts.

## 1. Concepts

| Term | Meaning |
|---|---|
| Session | An event at a venue with date/time, number of courts, and participants. May contain one or more events. |
| Participant | A signed-in user or a guest (name only) someone added. Records who added them. |
| Group | A saved set of players (accounts or guests) with a unique name, for adding everyone to a session at once. Not tied to any session. |
| Event | One format run within a session (e.g. "Advanced triple elim"). Has a play mode, format, scoring rules, and a random seed. |
| Play mode | `singles`, `doubles_fixed` (fixed teams), `doubles_rotating` (new partners each round). |
| Entry | What competes: a player (singles) or a team (fixed doubles). Rotating doubles has player entries and per-match pairings. |
| Round | A set of matches meant to be played together, plus byes. |
| Match | Court, sides, scoring target, status, and score saves. |
| Score save | One recorded result for a match. Never overwritten; history is kept. |

## 2. Roles & permissions

| Action | Who |
|---|---|
| Create a session | Any signed-in user (becomes organizer) |
| Add co-organizers | Organizers |
| Join a session | Any signed-in user: public sessions directly, private ones with the join code |
| Add players to a session (one at a time or a whole group) | Organizers and anyone playing in it |
| Remove a player from a session | Organizers; the player themselves; whoever added them. Not once they're in an event. |
| Edit session details (name, venue, start, courts, public/private) | Organizers. Courts can also be changed from event setup. Adding courts fills them with waiting matches right away. |
| Create/edit events, generate or reschedule, check-in, withdraw players | Organizers |
| Enter the first score for a match | Any joined participant |
| Edit a saved score / restore a previous save | Organizers only |
| View session, schedule, standings | Public: anyone signed in. Private: members and people who entered the code. |
| Create a group | Any signed-in user, from the Groups page (pick players first) or from the players of a session they're in |
| Rename a group, add/remove its members, delete it | The group's creator |
| Overwrite a group with a session's players (unticking anyone to leave out) | The group's creator |
| See a group | Its creator and members. Members can leave. |
| Save a copy of a group as your own (new random name, same players) | Anyone who can see it |

**Auth:** Google sign-in only, using Google's own button and One Tap (Google Identity Services) so the consent screen names picklora.com. The ID token goes to Supabase (`signInWithIdToken`, hashed nonce). "Use a different Google account" sends the user to Google's account chooser (`prompt=select_account`, `response_type=id_token`) and back to `/app`, which needs `<origin>/app` registered as a redirect URI. Signing out calls `disableAutoSelect` so One Tap doesn't sign the same account back in. Anonymous accounts from early testing are refused by restrictive RLS policies on every table.

**Public / private sessions:** private by default. Every session gets a server-assigned 4-character code (letters and digits without look-alikes, case-insensitive). Entering it (`join_with_code`, rate-limited to 10 tries per 10 minutes) unlocks the session. Share links for private sessions are `/app/j/<code>`, which join in one tap after sign-in. A session link alone doesn't open a private session.

**Groups:** a group always has at least one player; the owner doesn't have to be one of them. You can't create an empty group, and the owner can't remove the last player (delete the group instead). If the last member leaves, the server deletes the group. An owner can't have two groups with exactly the same people. Accounts match by Google account; guests match by exact spelling, ignoring case ("ANA" = "Ana", "Anna" ≠ "Ana"). Saving such a group (new, overwrite, copy, or a member edit) is refused, naming the existing group with a button to open it. Other people's groups don't count, which is why you can copy someone's group once. Names are unique across everyone, ignoring case and spacing.

**Group saves run on the server** (`0004_group_saves.sql`). `create_group(name, owner_name, members)` and `set_group_members(group_id, members)` check every rule in one transaction, under a per-owner lock so two devices can't save the same group at once. The app sends the full resulting player list for every change: create, overwrite, add, remove, copy. Refusals use their own error codes: `PGDUP`, where details and hint carry the existing group's id and name, and `PGEMP` for an empty group. Direct inserts into `groups` and `group_members` are closed. The only direct writes left are renaming and deleting a group (owner) and leaving it (member). A deferred trigger deletes groups left with no players. A new group gets a random pickleball name of up to five words (e.g. "Sneaky Kitchen Coyotes", "Bandits of the Baseline"). Groups need a connection, because uniqueness is checked by the server. Adding a group to a session copies in its members who aren't already there, matching accounts by id and guests by name; from then on they're ordinary players and work offline.

Permissions are enforced with Postgres row-level security, not only in the UI. Schema: `supabase/migrations/0001_init.sql` (core), `0002_accounts.sql` (visibility, join codes), `0003_groups.sql` (groups, `participants.added_by`), `0004_group_saves.sql` (server-side group saves).

## 3. Formats

| Format | Singles | Doubles fixed | Doubles rotating | Phase |
|---|---|---|---|---|
| Round robin | ✓ | ✓ | ✓ | 1 |
| Single elimination | ✓ | ✓ | — | 1 |
| Double elimination | ✓ | ✓ | — | 1 |
| Triple elimination | ✓ | ✓ | — | 1 |
| Pool play → elimination bracket | ✓ | ✓ | — | 2 |
| King/Queen of the Court | ✓ | ✓ | ✓ | 2 |
| Swiss | ✓ | ✓ | — | 2 |
| Ladder (across sessions) | ✓ | ✓ | — | 2 |

### 3.1 Round robin
- Full round robin, or a capped number of rounds when time is short.
- Pairing by the circle method, with byes for odd counts. Byes are rotated fairly.
- Rotating doubles: minimize repeated partners first, then repeated opponents. Player counts that are not a multiple of 4 get rotating sit-outs, spread evenly.

### 3.2 Changing players mid-session (round robin)
Players may withdraw or arrive late after matches have been played.

- **Completed matches are never altered or removed.** They stay in history and in standings.
- On a roster change, the organizer triggers a **reschedule**. Only `scheduled` (not started) matches are replaced. The new schedule:
  - uses the remaining/updated roster,
  - avoids pairings that already happened (opponents; for rotating doubles, also partners),
  - evens out games played across the remaining players as much as possible.
- **In-progress matches** involving a withdrawn player: organizer chooses **finish**, **void**, or **substitute** a player.
- Each reschedule creates a new **schedule revision**. Previous revisions stay visible in history.
- Standings with uneven games played rank by **win % → point differential per game → head-to-head → points scored**.
- Withdrawn players are shown as *withdrawn*. Their completed results count by default. The organizer can switch the event to exclude results against withdrawn players from standings.
- If an offline device submits a score for a match a reschedule cancelled, the save is kept and raised as a conflict for organizers to resolve.

### 3.3 Elimination (single / double / triple)
One generic engine: **an entry is eliminated after K losses** (K = 1, 2, 3).

- Brackets per loss level: winners (0 losses), Losers A (1), Losers B (2).
- Seeding: random, from the stored seed. Byes for non-power-of-2 fields go to top seeds.
- Losers are placed to avoid early rematches.
- Finals: bracket champions meet. Nobody is eliminated before K losses, so finals include reset matches where needed. The two champions with the most losses play first; the winner faces the next. Example (triple elim, favorites winning): 1-loss vs 2-loss (to 11), unbeaten vs 1-loss (to 15), then the same pair again (to 11) because the 1-loss champion now has only 2 losses.
- Mid-event withdrawal = forfeit (walkover) of that entry's remaining matches.
- Approximate match count: K × N − (K − 1) to K × N.

### 3.4 Scoring rules
Configured per event. Defaults:
- Game to 11, **win by 2**, optional point cap (e.g. 15).
- Best of 1 or best of 3.
- Optional time cap.

**Per-loss-level targets (elimination).** Each match's target is derived from its entries' loss counts. Triple elimination defaults:

| Losses | Game to |
|---|---|
| 0 | 21 |
| 1 | 15 |
| 2 | 11 |

When entries with different loss counts meet, the match uses the target of the entry with **more** losses (0 vs 1 → 15, 0 vs 2 → 11, 1 vs 2 → 11). Since loss counts update immediately, mixed matchups only occur in the finals. Targets are configurable per level, and the same rules apply to single and double elimination.

### 3.5 Time estimate
Before generating a schedule, show the estimated match count and total duration from entries, courts, and minutes per game (scaled by target points), so organizers can pick a format that fits.

## 4. Seeding & ratings
- Seeding, fixed-doubles teams and rotating partners are **random**, from a stored seed so schedules are reproducible.
- **DUPR is on hold.** DUPR sessions, ratings and DUPR IDs were removed from the app (December 2026). DUPR has no open API, so ratings can't be looked up without signing in to DUPR, and its official API is for approved partners only. Revisit with a partner integration: rating sync, result submission.
  - The engine still accepts optional ratings (seeding, partner balancing), ready for that.
  - The database keeps `sessions.is_dupr` (always false now) and the `rating` columns on `participants` and `group_members` (unused). They stay so older app versions keep working.
- **Other sessions:** random, from a stored seed so schedules are reproducible.

## 5. Offline & conflicts
- Installable PWA. All writes go to the local database (IndexedDB) first, then a sync queue pushes them to the server when online.
- **Last write wins.** Each save records the device time, corrected by the server clock offset measured at the last sync.
- Every save is stored in `score_saves`; nothing is overwritten.
- Matches with more than one save show an **Edited** or **Conflict** badge. Tapping it shows the save history: who, value, time, offline/online, and which save won. Organizers can restore any prior save.
- Concurrent conflicting saves from non-organizers are resolved by last write wins and flagged for organizer review.
- **Derived state:** brackets, standings, and advancement are recomputed from setup and match results. When a conflict flips a winner, the bracket corrects itself. If a downstream match has already started with the wrong entry, organizers get a **needs attention** alert instead of an automatic rewrite.

## 6. Architecture

```
picklora/
  apps/web/          Next.js (App Router), TypeScript, Tailwind, PWA
  packages/engine/   Pure TS: pairing, brackets, rescheduling, standings, estimates (Vitest)
  supabase/          Migrations, RLS policies, seed data
  docs/
```

npm workspaces, TypeScript strict, Vitest.

```
 Phone / browser (PWA)
   UI (Next.js + React + Tailwind)
     ├─ reads derived state ◄── Engine (pure TS) ◄── Local DB (IndexedDB / Dexie: data + outbox)
     └─ writes ──────────────────────────────────────► Local DB
                                                         │ ▲
                                    Sync engine: push outbox, pull changes, measure clock offset
                                                         ▼ │  HTTPS + Realtime websocket
 Supabase: Auth · Postgres + RLS · Realtime · RPCs (submit_score_save, reschedule_event)
```

- **Engine runs on the device**, so organizers can generate and reschedule with no signal. No UI or database dependencies. Deterministic: same inputs + seed → same output.
- **Store inputs, derive results.** The database holds setup, schedule revisions, and score saves. Standings, advancement, and per-match targets are recomputed.
- **Local-first.** Every write hits IndexedDB + outbox first; the UI updates immediately. Client-generated UUIDs avoid offline collisions.
- **Score permissions offline.** Each save carries `base_save_id` (the save the user saw). The `submit_score_save` RPC:
  - no base, match has no saves → accepted (first score)
  - no base, a save already exists (concurrent offline) → accepted, last write wins, flagged as conflict
  - has a base (an edit) → accepted only for organizers
- **Realtime:** live score and standings updates to everyone viewing a session.

### Engine modules (`packages/engine/src`)
| Module | Purpose |
|---|---|
| `rng` | Seeded random, shuffle |
| `scoring` | Validate game/match scores (win by, cap, best of), per-match target from loss counts |
| `roundRobin` | Circle method for singles / fixed doubles |
| `rotating` | Rotating doubles: minimize repeat partners, then opponents; fair sit-outs; optional rating balance (unused while DUPR is on hold) |
| `reschedule` | New unplayed schedule from kept matches + updated roster |
| `standings` | Win % → point diff per match → head-to-head → points scored |
| `elimination` | K-loss bracket builder, `advance` (replay results → state, finals), playable match counts |
| `estimate` | Match counts and duration |
| `dispatch` | Assign ready matches to free courts as they open |

## 6a. Design

- **Built for the courts:** one-handed, sunlight-readable, big tap targets, minimal typing.
- **Court board is the organizer's home screen.**
- **Sync status always visible:** Synced / Offline (n pending) / Conflict.
- **Nothing silent:** reschedules show a preview (kept / removed / new); conflicts show history.

- **Phones and tablets first:** most use is on iPhones, Android phones and iPads. Touch targets at least 44px, safe-area padding for notches, two-column court board on tablets. Test at phone (390px) and iPad (820px) widths.
- **Score entry without the keyboard:** tap who won, then tap the other side's score from a row of numbers (0 to target − 1). The winner's score fills in: the target, or win-by more in a longer game, within any cap. "Longer game?" shows scores past the target. "Exact scores" switches to − / + for anything unusual. In best-of-3, the next game opens when a game is done and the match isn't decided. Saved scores reopen the same way when an organizer edits them.
- **Every player has an icon:** an animal on a colored disc, picked from their account id (guests: their name), so the same person looks the same everywhere. 480 combinations.

Screens: Landing (Google sign-in, One Tap, "Have a code?") · Home (upcoming, open to everyone, past with results; links to Groups and Account) · New session (venue picker, private/public) · Session lobby (participants, join, add player, add a group, save players as a group, join code, share, Edit for organizers) · Groups list · Group (rename, members, add from people you've played with or a guest, delete / leave) · Event setup (format → mode → scoring → courts → estimate → generate) · Live event (Courts / Schedule / Bracket / Standings tabs) · Score entry sheet · Match history · Roster change + reschedule preview · Player view (my next match, court, standings) · Account (sign out).

**Venue picker:** a location button lists the nearest pickleball courts (Places Text Search, "pickleball courts", ranked by distance). Typing shows Google place suggestions (Places Autocomplete, US only, one session token per search). The user's three most recent past venues appear below a divider and work offline. Needs `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`: a browser key restricted to the site's domains, the Places API (New) only, and a daily quota cap. Without a key, only recent venues show.

Brackets show one tab per level (Winners / Losers A / Losers B / Finals) plus a "what's next for me" view.

## 6b. Hosting

Non-commercial use among friends for now, so free tiers:
- **Vercel** (Hobby) for the Next.js app, **Supabase** (free) for database/auth/realtime. Note: free Supabase projects pause after ~1 week idle.
- **Region:** Supabase in us-west-2 (Oregon), close to Phoenix. Phones talk to the database directly, so its region sets most of the latency.
- **picklora.com:** one app — landing at `/`, the signed-in app under `/app`. Session links are `/app/s/<id>`; join links are `/app/j/<code>`.
- **Environment:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or `..._ANON_KEY` from Vercel's Supabase integration), `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. All are public by design; secrets (Supabase access token, Google client secret) stay in the gitignored `.env.supabase` and Supabase's auth settings.
- **Google Cloud OAuth client:** JavaScript origins and `/app` redirect URIs for picklora.com, www.picklora.com, localhost:3210 and the Vercel URLs.
- Move to Vercel Pro + Supabase Pro if it goes commercial.

## 7. Data model

Synced to the device (Dexie, with an outbox), except where noted.

| Table | Key fields |
|---|---|
| `sessions` | id, name, venue, starts_at, courts, visibility (public / private), join_code (server-assigned), created_by |
| `session_organizers` | session_id, user_id (creator added by trigger) |
| `session_viewers` | session_id, user_id: people who entered a private session's code |
| `participants` | id, session_id, user_id (null for guests), name, added_by (server default `auth.uid()`) |
| `events` | id, session_id, name, format, mode, k, rules (json), targets, rounds, seed, entries (json), withdrawn, exclude_withdrawn, revision |
| `matches` | id, event_id, session_id, revision, round, position, side_a, side_b, cancelled |
| `court_slots` | match_id, session_id, event_id, court (unique per session + court), assigned_at |
| `score_saves` | id, match_id, side_a, side_b, games (json), saved_by, saved_by_user, device_time, base_save_id, offline. Append-only. |
| `join_attempts` | user_id, attempted_at (server only; rate limit) |
| `groups` | id, name (unique ignoring case), created_by, owner_name (lists show "by <first name>") (server only) |
| `group_members` | id, group_id, user_id (null for guests), name (server only) |

Standings, brackets, per-match targets and court assignments are derived on the device from these.

## 8. Build order (Phase 1)
1. Monorepo scaffold. Engine: round robin (3 play modes), standings, rescheduling after roster changes, K-loss elimination with per-level scoring, time estimate. Thorough tests.
2. Auth, create/join session, organizer roles, guest players.
3. Event setup, schedule generation, court view, score entry.
4. Offline sync, save history and conflict UI, organizer edits, "needs attention" alerts, withdraw/late-add + reschedule flow.
5. Live read-only player view: my next match, my court, standings.

## 9. Later
Pool play → bracket, King of the Court, Swiss, ladders, recurring sessions and calendar, DUPR API integration, installable offline PWA.
