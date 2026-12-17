# Picklora — Product & Technical Spec

Picklora runs pickleball **sessions**: anyone creates one, players join, an organizer picks a tournament format, and the app handles schedule, court assignment, scoring, and standings. Singles and doubles are supported throughout. It works offline at the courts.

## 1. Concepts

| Term | Meaning |
|---|---|
| Session | An event at a venue with date/time, number of courts, and participants. May contain one or more events. |
| Participant | A signed-in user or an organizer-added guest (name only). Optional DUPR rating. |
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
| Join a session | Any signed-in user. Organizers can add guest players. |
| Create/edit events, generate or reschedule, check-in, withdraw players | Organizers |
| Enter the first score for a match | Any joined participant |
| Edit a saved score / restore a previous save | Organizers only |
| View session, schedule, standings | Anyone with the link (read-only) |

Auth: name-only accounts (Supabase anonymous sign-in): type a name, get a real account. Chosen because Supabase's built-in email allows only a few emails per hour; email can be linked to accounts later. Opening a session link registers the person as a viewer (`view_session`), so sessions can't be listed by strangers. Permissions are enforced with Postgres row-level security, not only in the UI; schema in `supabase/migrations/0001_init.sql`.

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
- Seeding: by DUPR in DUPR sessions, otherwise random (stored seed). Byes for non-power-of-2 fields go to top seeds.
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
- **DUPR sessions:** seeding and rotating-partner balancing use participants' DUPR ratings (entered manually in Phase 1; DUPR API sync and result submission later, pending partner access).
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
| `rotating` | Rotating doubles: minimize repeat partners, then opponents; fair sit-outs; rating balance |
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

Screens: Home (my sessions) · New session · Session lobby (participants, join, guests, events, share link) · Event setup (format → mode → scoring → estimate → generate) · Live event (Courts / Schedule / Bracket / Standings tabs) · Score entry sheet · Match history · Roster change + reschedule preview · Player view (my next match, court, standings).

Brackets show one tab per level (Winners / Losers A / Losers B / Finals) plus a "what's next for me" view.

## 6b. Hosting

Non-commercial use among friends for now, so free tiers:
- **Vercel** (Hobby) for the Next.js app, **Supabase** (free) for database/auth/realtime. Note: free Supabase projects pause after ~1 week idle.
- **Region:** Supabase in us-west-2 (Oregon), close to Phoenix. Phones talk to the database directly, so its region sets most of the latency.
- **picklora.com:** one app — landing at `/`, public session links at `/s/<id>`, signed-in app under `/app`.
- **Email:** Resend from `noreply@picklora.com` for magic links (Supabase's built-in email is heavily rate-limited).
- Move to Vercel Pro + Supabase Pro if it goes commercial.

## 7. Data model (initial)

| Table | Key fields |
|---|---|
| `profiles` | id, name, avatar, dupr_rating |
| `sessions` | id, name, venue, starts_at, court_count, is_dupr, created_by |
| `session_organizers` | session_id, user_id |
| `participants` | id, session_id, user_id (nullable for guests), display_name, dupr_rating, status (joined / checked_in / withdrawn) |
| `events` | id, session_id, format, play_mode, scoring_rules (json), elimination_k, standings_policy, random_seed |
| `entries` | id, event_id, participant_ids, seed |
| `schedule_revisions` | id, event_id, revision, reason, created_by, created_at |
| `matches` | id, event_id, revision_id, round, court, side_a, side_b, bracket_level, target_points, status (scheduled / in_progress / completed / void / cancelled) |
| `score_saves` | id, match_id, scores (json), saved_by, device_time, server_time, was_offline, superseded_by |

## 8. Build order (Phase 1)
1. Monorepo scaffold. Engine: round robin (3 play modes), standings, rescheduling after roster changes, K-loss elimination with per-level scoring, time estimate. Thorough tests.
2. Auth, create/join session, organizer roles, guest players.
3. Event setup, schedule generation, court view, score entry.
4. Offline sync, save history and conflict UI, organizer edits, "needs attention" alerts, withdraw/late-add + reschedule flow.
5. Live read-only player view: my next match, my court, standings.

## 9. Later
Pool play → bracket, King of the Court, Swiss, ladders, recurring sessions and calendar, DUPR API integration.
