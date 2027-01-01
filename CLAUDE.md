# Training app

Wayson's personal training app. Open it and today's workout is fully lined up; log what you hit set by set; see every past and future day; track 17 feats (315 bench, 315 squat, 405 deadlift, dunks, sub-6:00 mile, front lever, planche, splits, pancake and more) with ladders, photos, video and progress charts. Claude reads and edits the same Supabase database from chat, so the plan can be reviewed and improved based on what he actually hits.

- Program and feats: [docs/training-plan.md](docs/training-plan.md)
- Product plan, screens, build phases, open questions: [docs/app-plan.md](docs/app-plan.md)
- Setup steps for a fresh Supabase project: [README.md](README.md)

## Commands

```bash
npm run dev            # Vite dev server
npm run build          # type-check + production build
npm run lint           # oxlint
npm test               # vitest unit tests (src/**/*.test.ts)
npm run db:test        # runs every migration + seed in in-memory Postgres (PGlite) and checks generation, deloads, RLS
npm run seed:generate  # rebuild supabase/seed.sql from data/program.json
npm run check          # all of the above; run before every commit
```

## Stack

React 19 + TypeScript + Vite, React Router (data router in `src/main.tsx`), Tailwind CSS v4, `@supabase/supabase-js`. Supabase provides Postgres, auth, and the private `media` storage bucket. Hosted on Vercel (`vercel.json` rewrites every path except `/assets/` and `/api/` to the SPA, and runs the daily keep-alive cron). Mobile-first: it's used on a phone at the gym and added to the home screen.

## Layout

```
src/main.tsx              router and screen list; registers public/sw.js in production: offline app shell, plus a saved copy of every Supabase read, served when there's no signal or it's too slow (4 s)
src/components/           Layout (auth gate, tab bar, sync banner), DayView (a day's sessions: logging, edits),
                          SessionOptions, PrescriptionForm, MediaGallery, LineChart, RestTimer, SignIn
src/routes/               one file per screen: Today, Day, Calendar, Feats, Progress, Media, Search, Review, Plan, Exercises, Notes, Overview (/week: week and month plan)
src/lib/supabase.ts       client; null until .env.local is filled in
src/lib/types.ts          row types + the Prescription jsonb shape
src/lib/api.ts            day loading/caching, set logging, one-off session edits (each writes a changes row)
src/lib/offline.ts        queue for sets logged without signal; SyncBanner sends them when back online
src/lib/outbox.ts         other changes made without signal (set edits, RPE, skip, start/finish, training max after finish), sent after the set queue
src/lib/prefetch.ts       loads the next week of days and this week's plan while there's signal
src/lib/finish.ts         training max changes after a finished session (now, or later for one finished offline)
src/lib/plan.ts           template edits + regenerate_sessions, cycles, change log
src/lib/feats.ts, media.ts, progress.ts, calendar.ts, search.ts, review.ts, library.ts, muscles.ts, notes.ts, sections.ts, overview.ts   data for those screens
src/lib/prescription.ts   ladder loads from training max, set expansion, one-line summaries
src/lib/logging.ts        what a tap logs per measure, hit_target, set labels, rest after a set
src/lib/dates.ts          local-date helpers (sessions are keyed by local date)
supabase/migrations/      schema; never edit an applied migration, add a new file
supabase/seed.sql         generated; initial exercises, template and feats
data/program.json         source for the seed only; after setup the database is the source of truth
scripts/                  seed generator and the PGlite database test
docs/                     training plan and app plan
```

## Data model

Every table has `user_id` (defaults to `public.current_owner()`) and a row-level security policy `user_id = auth.uid()`, except `muscle_ref`, a read-only anatomy reference.

| Table | One row is |
| --- | --- |
| exercises | A movement in the library: `slug`, `area`, `measure` (which fields to log), `cues` (full how-to; folded in the card's history sheet and on the exercise's glossary page), `muscles` (text[]: what it works, plain words), optional `feat_id` (the ladder it practises), optional `group_name` (drills that belong together, e.g. "Foot work"; consecutive drills of a group fold under one header on the day view), `muscle_detail` (text[]: specific muscles from `muscle_ref`, main movers first) |
| exercise_feats | Which feats an exercise builds toward (many to many); shown on cards, the calendar and the exercise library |
| cycles | A training cycle: `start_date`, `weeks` (12), `deload_weeks` ({6,12}), `status` |
| template_slots | One weekday of the weekly plan (ISO weekday, 1 = Monday): name, `day_type`, mobility label |
| template_items | One exercise in a template day: `position`, `block`, `prescription`, optional `min_week`/`max_week`/`week_parity` |
| sessions | One dated day, generated from the template or added by hand (`slot_id` null). `status`, `is_deload`, `customized`, `moved_from` (original date when moved; that date isn't regenerated) |
| session_exercises | One exercise in a session, with its own copy of the prescription; `skipped_sets` lists set numbers swiped away that day |
| sets | One logged set: reps, `load_lb`, seconds, `distance_m`, contacts, optional rpe, `hit_target`, note |
| feats | A feat: `stage` (now, next, background, achieved), target, unlock condition |
| feat_steps | Ladder steps for a feat; `is_goal` marks the feat itself, `achieved_on` when hit, `how` (how to do the step). An exercise with `feat_id` shows the first unachieved step and follows its `target.sets`/`target.reps` |
| milestones | Anything hit worth recording: a ladder step, a PR, a time trial. Links to feat, step, session, set |
| media | A photo or video in the `media` bucket at `<user_id>/<file>`, tagged to session, exercise, feat or milestone |
| metrics | A measurement: `training_max` (with `exercise_id`), `bodyweight`, `touch_height`, `mile_time`, `5k_time` |
| changes | The change log: who (`user`, `claude`, `app`), summary, reason, `affects_from`, details |
| muscle_ref | Anatomy reference shared by everyone (no `user_id`): `name`, `part` > `grp` > muscle, `side` (front/back), `half` (upper/core/lower), `ppl`, `position` (head to toe). `exercises.muscle_detail` uses its names |
| note_status | Whether a note (on a session, set or milestone) is handled: `source`, `source_id`, `done_on`, `response`, `handled_text` (the note as it read when marked done; text added since is open). No row = open. The note itself is never edited |
| trash | A deleted row, or the old version of a changed row, kept for undo (written by a trigger; read-only) |

Safety net: a trigger copies every deleted row, and the old version of every changed row, into `trash` (`table_name`, `op`, `old_row`), except planned untouched sessions that regeneration rebuilds. Restore with `insert into <table> select * from jsonb_populate_record(null::<table>, old_row)`. Never delete from `trash`. More → Your data downloads a full JSON backup or a CSV of every logged set.

Views: `session_log` (one row per logged set, or per planned exercise with no sets) and `feat_progress` (each feat with its current step).

Functions (all default `p_user` to `current_owner()`, so they work from the SQL editor or the Supabase connector):

- `start_cycle(name, start_date, weeks = 12)`: closes the active cycle, opens a new one, generates its first 4 weeks.
- `generate_sessions(from, to)`: creates missing planned sessions from the template inside the active cycle. Applies deload weeks (sets and contacts halved, the ladder becomes 3 x 3 at 70%), `min_week`/`max_week` gating and odd/even weeks. Idempotent.
- `regenerate_sessions(from, to)`: deletes and rebuilds planned future sessions after a template change. Never touches sessions that started, have logged sets, or are `customized`.

Logged sets reference `session_exercises` with `on delete restrict`, so a session with sets can't be deleted by accident.

## Prescriptions

`prescription` is jsonb. Keys (all optional): `sets`, `sets_max`, `reps`, `reps_max`, `per_side`, `pct_tm` (percent of the exercise's training max), `load_lb`, `seconds`, `seconds_max`, `minutes`, `minutes_max`, `distance_m`, `target_seconds` (goal time per rep), `contacts`, `contacts_max`, `rest_s`, `intensity` (free text, e.g. "light"), `deload` (set by the generator), `added_sets` (sets added that day with "+ Add set" under a card's sets: copies of the last work set, logged like any other; queued without signal).

Heavy lifts use `{"scheme": "ladder", "warmups": [{"pct": 33, "reps": 10}, {"pct": 56, "reps": 10}], "steps": [{"pct": 79, "reps": 5}, {"pct": 86, "reps": 3}, {"pct": 91, "reps": 1}, {"pct": 96, "reps": 1}, {"pct": 91, "reps": 1}, {"pct": 91, "reps": 1}], "rest_s": 180}` (from Dec 21, 2026: bench Sun and Fri full heavy ladder, Wed light (79x5, 86x3, then three singles at 91%, no 96%, so it leaves the training max alone); squat Sun; deadlift Sat. On weekdays Tue has single-leg RDLs and Wed single-leg squats instead, 4 sets per side in the strength block). A light ladder that stops at 91% (no 96%) leaves the training max alone. Loads come from the latest `metrics` row with `kind = 'training_max'` for that exercise, rounded to 5 lb (`src/lib/prescription.ts`). Progression is adaptive (`src/lib/progression.ts`). When a session with a ladder is finished, the app moves that lift's training max by the top set (the first set at the ladder's highest percentage, the 96% single; a light ladder that never reaches 95%, like Tuesday's 3 singles at 91%, leaves it alone): RPE ≤ 7 a full step (+5 lb bench, +10 lb squat/deadlift), RPE 7.5–8.5 half a step, RPE 9–9.5 hold, RPE 10 or a missed rep down half a step, no RPE logged but hit half a step up; never in deload weeks. The new `metrics` row is dated the next day and gets a `changes` row (author `app`). Accessories with a load use double progression: every work set at the top of the rep range last time means +5 lb next time. Skill ladders prompt a move up after 3 sessions in a row on target. Every work set asks for RPE (`sets.rpe`). The rule's wording on Plan → Cycle comes from `TRAINING_MAX_RULE` in the same file, so change both together; `cycles.notes` is free text Wayson edits in the app.

## Rules for changing the plan or the data

These apply to every Claude, whether in a coding session or in chat through the Supabase connector:

0. Call `execute_sql` at most once per request. Wayson approves each call, so look things up from the code and this file first, then put every read, write, `changes` row, `note_status` row and the final check into that one call: let each statement find its rows itself (`update ... from ... where slug = ...`, `insert ... select`) instead of looking up ids in an earlier call, and end with one `select json_build_object(...)` that shows the result. A schema change also needs `apply_migration`; that's the only other call.

1. Never edit or delete past logs (sessions before today, any `sets` row) unless Wayson explicitly asks for that specific correction.
2. Lasting change → edit `template_slots`/`template_items`, then `select regenerate_sessions(<today>, <end of generated range>)`. One-off change → edit that session's `session_exercises` and set `sessions.customized = true`.
3. Write one `changes` row for every edit: `author = 'claude'`, a one-line `summary`, the `reason`, and `affects_from`.
4. Ask before deleting anything.
5. Dates are local (America/New_York). Pass explicit dates to functions; don't rely on `current_date`, which is UTC on the server.
6. Weights in pounds, distances in meters, times in seconds.
7. Wayson's notes (`sessions.notes`, `sets.note`, `milestones.note`) are requests. Check them at the start of a review; when one is handled, insert a `note_status` row with `done_on`, a one-line `response` saying what was done and `handled_text` set to the note's text as it is now (More → Notes shows open and done). A day's notes grow: anything added after `handled_text` shows as open again, so when checking for open notes compare the note with `handled_text`, and when marking a grown note done update `handled_text` and `response` on the existing row.

## Writing for the Today screen

Wayson should never have to leave the Today screen to know what to do. Every exercise's `cues` says how to do it (setup, form, what to log) in plain words, and every ladder step's `how` says how to do that step and when to move up. Don't write "current ladder step" or similar without the app showing the step: link the exercise with `feat_id` instead.

## Working on the code

- Schema changes: add `supabase/migrations/<timestamp>_<name>.sql`, extend `scripts/test-db.mjs` to cover it, keep `src/lib/types.ts` in sync, run `npm run check`.
- The PGlite test stubs Supabase's `auth` and `storage` schemas; anything else Supabase-specific needs a stub there too.
- Progress → Feat outlook: each feat's history plus a dashed projection to the goal and its date. Pace per feat lives in `FEAT_MODELS` (`src/lib/outlook.ts`): measured feats (training max, mile/5K time, touch height) gain less each month; ladder feats use the fast end of their usual range, or Wayson's own pace once two steps are done and it's faster.
- The More screen is kept short: this week's training-balance body map at the top (taps through to `/week`; its face sours with days since the last logged set, `daysSinceTraining`/`moodFor` in `src/lib/overview.ts`: flat at 3 days, frowning at 5, red and angry from 7, with a "N days since your last workout" line from 3), then a grid of icon tiles with one-word labels, then backup and sign out. No descriptions under links.
- More → Week and month plan (`/week`): estimated minutes per day by block, a training-balance body map (sets per region against `REGION_TARGET` in `src/lib/overview.ts`, red to green), a muscle tree from `muscle_ref` and feats in sets or minutes. A muscle in `muscle_ref` needs a body-map region in `REGION_OF` there and, if it's on the surface, a shape in `src/lib/anatomy.ts` (the outlined front/back anatomy map; deep muscles go in `NOT_DRAWN`).
- Today and Day detail share `DayNav` (`src/components/DayNav.tsx`): the ‹ date › bar and "Back to today" on any other day. No swiping between days (Wayson found it too easy to trigger by accident). Under the day's name only small chips: week, deload, done, ⇄ Change day, 💬 notes and ★ feats; the day's notes and the feats it builds fold behind their chips.
- ↺ Undo start shows on a day that was started or finished with nothing logged; `resetSession` puts it back to planned (no times, nothing skipped) so it can be started again or swapped. Needs signal.
- ⇄ Change day (next to a day's badges, on a planned day with no sets) first offers "Do a different workout": the seven weekly workouts; tapping one runs `use_template_day(session, slot)` (migration `20261214000000_use_template_day.sql`), which replaces just that day's exercises with a fresh copy of that weekday's template (its week, deload and parity rules) and marks it customized; no other day moves. Below that, "Or trade with another day" lists the days from 2 before to 7 after; tapping one trades the two sessions' dates (`swapSessions` in `src/lib/api.ts`: both become customized with `moved_from` set, and a session back on its own day clears it). A day without a session takes this one as a plain move. Needs signal. The month calendar starts on Sunday (`monthGrid`); plan weeks (`startOfWeek`, /week, review) still run Monday to Sunday.
- The day view groups exercises into folding sections by block (open until every set in it is logged), and drills sharing `exercises.group_name` into a folding group inside.
- A day left open finishes itself just after midnight New York time: `finish_open_days(today)` (migration `20261218000000_finish_open_days.sql`, a pg_cron job `finish-open-days` at 05:15 UTC) sets done or partial, skips untouched exercises, takes times from the sets and writes a `changes` row by `app` with `details.tm_pending`; the app moves the training max for those the next time it's opened (`finishPastDays`). As a fallback, once a day, when the app has signal and nothing is waiting to send (also on returning to the app), `finishPastDays` (`src/lib/finish.ts`, run from SyncBanner) finishes sessions from the past 7 days that were started or have sets but weren't finished. It does what the Finish button does: done or partial (`sessionComplete`), untouched exercises skipped, training max moved by the top sets, times taken from the logged sets, and a `changes` row by `app`. Older open days are past logs and are left alone.
- Works offline: reads come from the service worker's saved copy; writes on the Today/Day screen go to the set queue or the outbox. A new write elsewhere should either queue the same way or say plainly that it needs signal.
- Keep the UI mobile-first, thumb-reachable and fast to log with one hand. Big tap targets on the Today screen. The first set of the exercise you're on is open on its card with ± buttons (tap its header to fold it); once a set is checked nothing opens by itself, and every other open set is one line with weight/reps boxes, an RPE picker and ✓. Tapping ✓ on a logged set unchecks it (the row goes to the trash, so it can be restored). Tapping a logged set's text opens it for editing; tapping the editor's header closes it. Warm-up sets fold behind one line and don't count toward sets left or the next set. Swiping an open set left skips it for that day (`session_exercises.skipped_sets`; queued without signal): a skipped set shows as one struck-through line (tap to bring it back) and doesn't count toward sets left, the next set or finishing; a skipped ladder top set leaves the training max alone. Ladder cards show a TM chip; tapping it sets the training max by hand from that day (`setTrainingMax`, a `metrics` row plus a `changes` row; needs signal). Tapping an exercise's name folds its card; a card folds itself once every work set is logged. Folded or opened sections and cards are remembered on the phone (`src/lib/remember.ts`, keys `folds:<session id>` and `card:<session exercise id>`). The weight − button goes below zero for assisted work (an assisted pull-up is logged as −160 lb). Saving a training max updates the day's loads in place, without waiting on a reload (which on weak signal can return the phone's saved copy). Edit opens a highlighted panel under the card and scrolls to it. Swap opens the same kind of panel listing exercises that share the card's main muscles (`src/lib/swap.ts`, from `muscle_detail`; the same movement pattern by name, e.g. a row for a row, ranks first, and a different movement is only offered when its first muscle is one of this exercise's two main movers), with a search box over the whole library; a search with no exact match offers "+ Add … as a new exercise" (`createExerciseLike` in `src/lib/plan.ts`: saved to the library with the replaced exercise's area, measure, muscles, `muscle_detail` and feats, placeholder cues, and a `changes` row, then swapped in; needs signal). Give such exercises real cues when you see them, for that day only or, ticked, every week from there on (edits the template item and regenerates); it's refused while the exercise has logged sets and needs signal. A swap option only appears once the library has an exercise with matching `muscle_detail`, so give new exercises accurate main movers. A card shows only its name, prescription, today's load suggestion, any ladder step and the sets: the clock icon opens a sheet over the workout (`HistorySheet` in `src/components/PastSessions.tsx`) with the last 12 sessions, every work set, and the how-to (`cues`) folded underneath; muscles, feats and everything else about an exercise are only in the searchable glossary (More → Exercises), since Wayson wants no explaining text on the cards, the note box behind the speech bubble, and Skip/Swap/Edit/Drop behind ⋯ (Drop takes two taps: `dropEveryWeek` pauses the template item with `max_week = 0`, rebuilds later planned days, skips it that day and logs a change; needs signal; bring one back by clearing `max_week` and regenerating). The note box ("Note for Claude…") is where a note goes; a note typed there or in the Edit form is appended to the day's notes as "Exercise: note" (so it shows in Notes) and shows on the card. The rest timer's beep is off by default (🔔 on the timer bar turns it on): on iPhone any web audio can pause music from other apps, so it uses Safari's `ambient` audio session and suspends the audio context between beeps and in the background.
- "+ Add exercise" sits under a day's last section (`AddExercise` in DayView): search the library, tap one and it's added at the end of the day with the block and prescription it has in the weekly plan, or `defaultPrescription`/`defaultBlock` (`src/lib/prescription.ts`); a name with no match is saved as a new load-and-reps exercise with placeholder cues (write real ones). Needs signal.
- Runs read and log in miles (`formatDistance`; distances under 800 m, like sprints, stay in meters); `sets.distance_m` is still meters.
- A new exercise needs `cues`, `muscles`, `muscle_detail` and its `exercise_feats` rows, or the card, library and muscle map will have gaps.
- Don't add a dependency when a few lines will do.
- Don't commit `.env.local` or any key. The browser only ever gets the publishable (anon) key.

## Status

- Live: Supabase project `ucctcbocfoietldrrqea` (connected to claude.ai), deployed on Vercel. Cycle 2 ("pancake") runs Mon 2027-01-04 to 2027-03-28 and is fully generated (Cycle 1 was 2026-10-12 to 2027-01-03); start the next cycle before it ends, or the app has no workouts. Wayson wants no deload weeks: this cycle has `deload_weeks = '{}'`, and since `start_cycle` defaults to weeks 6 and 12, clear it on the next cycle and regenerate those weeks. Its focus is chest-to-floor pancake by the end of March with active flexibility, not passive holds: all pancake work sits right after the warm-up, before jumps, lifting and running (Wayson's call), in the mobility block: `pancake-active-reps` every day, hard Mon and Thu and easy (2 x 8 at about 50%) the other five (active reps, not timed holds, at Wayson's request: 2 s pause at the deepest point, 3 s press, then deeper; `front-split-active-reps` and `pike-active-reps` work the same way and replaced the timed `pancake-end-range`, `front-split-pnf` and `pike-pnf`; only `bridge-hold` is still timed), `seated-pancake-good-morning` Wed and Thu, `straddle-good-morning` Sat, `straddle-compression-lift` Tue, Thu, Fri and Sun. Passive splits/pancake/fold/straddle holds and all handstand work are paused (`max_week = 0`; ids in that day's `changes` row). Stop cues for sciatica are in the exercises. The free Supabase project pauses after about a week without use, and then the app can't load: `api/keepalive.js`, a daily Vercel cron in `vercel.json`, makes one small read to keep it awake. If the app won't load, check the project's status first and restore it if it's paused.
- Built: phase 1 (sign-in, Today with set logging and rest timer, Calendar, Day detail with one-off edits and moving, offline set queue and app shell), phase 2 (Feats with ladders and milestones, photo and video uploads, Progress charts with target lines, Media timeline and compare), phase 3 (Search, Plan editor with regeneration, change log, cycle controls, Week review with a summary for Claude).
- The database is ahead of `data/program.json`: mobility blocks are now specific exercises, zone 2 has a 156 bpm cap (Wayson is 24, 5 ft 9, 160 lb), the week is a 5-day split (Tue and Sat posterior, Sun and Wed anterior, Fri arms, shoulders, traps and bench, runs on Mon (sprints), Sat (intervals) and Sun (long zone 2), Thu active flexibility; from Jan 1, 2027 Wayson wants each day to be only active flexibility and pancake work (first, in the mobility block), then jumps (kept at his request, all four categories each week, named in `intensity`: light 5/10, medium 7/10, ping 10/10, deep 5/10; Mon reactivity, Wed elasticity, with less volume in weeks 1 and 2), lifting, then running: no warm-up drills, pelvic reset, sciatica care, free movement, jump rope, activation, balance or foot work, backflip or handstand (all paused with `max_week = 0`; ids in the Jan 1 `changes` rows; don't add them back unasked), weighted pull-ups on both posterior days, lifting comes before running on Sat and Sun, Sunday runs lengthen over the cycle, bench training max is 215, and feats carry ETAs in `rough_time`. Read the database, not the seed, for the current plan.
- Open decisions are listed at the end of docs/app-plan.md.
