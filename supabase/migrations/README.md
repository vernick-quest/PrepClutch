# Migration numbers

Migrations are applied **by hand** in the Supabase SQL editor — a pushed
migration is not a live one.

**Numbers are never reused, including by throwaway diagnostic queries.** Robert
names each Supabase SQL tab after the leading `-- NNN — Title` comment so he can
find it later, so a diagnostic labelled `010` and a migration labelled `010` are
indistinguishable to him. That exact collision once caused a read-only query to
be run in place of a migration, and the resulting "it didn't work" took three
rounds to diagnose.

**Before writing a new script — migration OR diagnostic — take the next number
from this ledger and add a row.** The files in this directory are not the
authority; numbers burned on diagnostics leave no file behind.

| # | Title | Kind | Applied |
|---|---|---|---|
| 001 | Initial schema | migration | ✅ |
| 002 | Badges | migration | ✅ |
| 003 | Classes | migration | ✅ |
| 004 | Class names | migration | ✅ |
| 005 | Leaderboard avatar_url | migration | ✅ |
| 006 | Engine refactor | migration | ✅ |
| 007 | Cumulative scoring | migration | ✅ |
| 008 | Backfill question history | migration | ✅ |
| 009 | Adopt sample reading questions | migration | ❌ superseded by 014 |
| 010 | Reading backfill diagnostic | diagnostic | ✅ read-only |
| 011 | Identify duplicate accounts | diagnostic | ✅ read-only |
| 012 | Remove duplicate account | migration | ✅ |
| 013 | Is the new reading flow live | diagnostic | ✅ read-only |
| 014 | Adopt legacy reading questions | migration | ✅ |
| 015 | Confirm answers map to live questions | diagnostic | ✅ read-only |
| 016 | Confirm legacy answers credited | diagnostic | ❌ not run |
| 017 | Fix double-escaped quotes in options | migration | ✅ |
| 018 | Fix defects found by the question-bank audit | migration | ✅ |
| 019 | Rebalance answer positions | migration | ✅ |
| 020 | Add 114 reading questions | migration | ✅ |
| 021 | Add 75 verbal questions | migration | ✅ |
| 022 | Add 72 quantitative questions | migration | ✅ |
| 023 | Add 57 math questions | migration | ✅ |
| 024 | Add 55 language questions | migration | ✅ |

| 025 | Spot-check 018 landed | diagnostic | ✅ read-only |

| 026 | Admin email lookup (get_admin_user_directory) | migration | ✅ |
| 027 | Check 026 function exists | diagnostic | ✅ read-only |

| 028 | Restore answer text in historical attempts | migration | ✅ |
| 029 | Section mastery badges (growing bicep) | migration | ✅ |

| 030 | Real titles for reading passages | migration | ✅ |
| 031 | Lengthen passages too short for their questions | migration | ✅ |

| 032 | Reword position-dependent reading questions | migration | ✅ |

| 033 | Deepen 25 reading passages to full HSPT length | migration | ✅ |
| 034 | Add 50 reading questions for the deepened passages | migration | ✅ |
| 035 | Add 50 verbal questions | migration | ✅ |
| 036 | Add 50 quantitative questions | migration | ✅ |
| 037 | Add 50 math questions | migration | ✅ |
| 038 | Add 50 language questions | migration | ✅ |

**Apply 032 → 033 → 034 in that order.** 032 unpins four question stems from
sentence position; 033 appends paragraphs that would otherwise break them. 034's
rows carry the deepened passage text, so running it before 033 would split each
passage into two in the quiz UI. 035-038 are independent of the others.

| 039 | Rationales: math | migration | ⚠️ applied, only ~71/250 matched — SUPERSEDED by 044 |
| 040 | Rationales: quantitative | migration | ❌ never run — SUPERSEDED by 045 |
| 041 | Rationales: verbal | migration | ❌ never run — SUPERSEDED by 046 |
| 042 | Rationales: reading | migration | ❌ never run — SUPERSEDED by 047 |
| 043 | Rationales: language | migration | ❌ never run — SUPERSEDED by 048 |
| 044 | Rationales: math (order-independent guard) | migration | ✅ |
| 045 | Rationales: quantitative | migration | ✅ |
| 046 | Rationales: verbal | migration | ✅ |
| 047 | Rationales: reading | migration | ✅ |
| 048 | Rationales: language | migration | ✅ |

| 049 | Find short explanations | diagnostic | ✅ read-only |
| 050 | Fix last two math rationales | migration | ✅ |
| 051 | Rewrite the last short explanations | migration | ✅ |
| 052 | Find exponent/radical wording + comparison-question layout | diagnostic | ✅ read-only |
| 053 | Exponents, radicals, one comparison item per line | migration | ✅ |
| 054 | Find multiplication/division wording and variable-x usage | diagnostic | ⏭️ never run — its checks were folded into 055 |
| 055 | Multiplication and division as symbols (× ÷) | migration | ✅ |
| 056 | Why a session served only already-mastered questions | diagnostic | ✅ read-only |
| 057 | Section mastery tier 6 (all 300) + reword tier 5 | migration | ✅ |
| 058 | Split the question bank by exam (HSPT / SSAT) | migration | ⏳ |
| 059 | Training questions table + 3-question verbal pilot | migration | ✅ |
| 060 | Training: concept labels + full 75-question bank (base64 content) | migration | ✅ |
| 061 | Class 36602 → LOS2027, student moves, classes.code to TEXT | migration | ✅ |
| 062 | Math Facts: fact_history, record_fact_answer, math_leaderboard_view | migration | ✅ |
| 063 | Math Facts badges (23) + award_fact_badges + backfill (generated by supabase/math-facts/badges.py) | migration | ✅ |
| 064 | Math Facts card catalogue as a table + equivalent fractions + fraction/decimal/percent topics + 4 badges (generated by supabase/math-facts/cards.mts) | migration | ✅ |

| 065 | profiles.home_track: HSPT or Math Facts, chosen at sign-up | migration | ✅ |

| 066 | Rename Flawless Twenty → Flawless Ten (rounds are now 10 cards) | migration | ✅ |

| 067 | Math Facts badge ladders on every tab (+20: ×/÷ 10 & 216, ÷ tables 1-12, ½ 10 & 152, % 10 & 45) | migration | ✅ |

| 068 | Math Facts round history (fact_rounds) + admins can read Math Facts | migration | ✅ |

| 069 | Geography: geo_cards (965 cards), geo_history, record_geo_answer, geo_leaderboard_view, geo_rounds, 19 badges + backfill (generated by supabase/geography/cards.mts) | migration | ✅ |
| 070 | Geography map + cities: 193 'Name that country' shape cards, 147 famous-city cards, 4 badges, Pin the map over 193 capitals + 147 cities (geo_pin_places keyed by place, geo_pin_rounds, record_geo_pin_round, leaderboard) (generated by supabase/geography/map-cards.mts) | migration | ✅ |

| 071 | Repair Geography badge emoji (23) and accented Pin the map names (17) garbled by a non-UTF-8 clipboard; pure-ASCII base64 values + md5 check (generated by supabase/geography/repair-071.py) | migration | ✅ |

| 072 | Geography continent animal ladders (+12: cub at 25, young at half; continent badges count capitals/flags/shapes/cities, not 'which continent') (generated by supabase/geography/continent-ladders.mts) | migration | ✅ |

| 073 | Geography: Pin the map, find the country (record_geo_country_round over 193 countries, 31 tiny-country rings, 21 disputed areas right for every party), places scored per continent (geo_pin_points, record_geo_pin_round replaced), geo_pin_percentile, one-time rescore of old places rounds (Robert approved) (generated by supabase/geography/pin-countries.mts) | migration | ✅ |

| 074 | Geography: Pin the map masters cards (+192 find + 340 pin cards, 15 points / 8 s each: catalogue 1819 cards, 21725 Explorer Points; geo_pin_grade + geo_pin_master; record_geo_pin_round / record_geo_country_round write geo_history in the same call, still return INT; geo_pin_rounds.mastery_at + idempotent backfill of every earlier round; +4 badges (find/pin 25 and all), continent halves/full and World Turtle re-totalled, old-rule badges awarded first) (generated by supabase/geography/pin-mastery.mts) | migration | ✅ |
| 075 | Rename profile 2391fcf4 (Sasha Gromyko) to Sasha; guarded on id + current name | data fix | ✅ |

| 076 | HSPT mock tests: schema (mock_passages, mock_questions with the key unreadable to students, mock_section_attempts; start/save/submit/review RPCs, server-side clock with 60 s grace, retakes; no Clutch Points, no user_question_history) | migration | ✅ 2026-11-28 |
| 077 | HSPT mock test 1: questions (generated by supabase/mock-tests/build.mts; needs 076) | migration | ✅ 2026-11-28 |
| 078 | HSPT mock test 2: questions (generated by supabase/mock-tests/build.mts; needs 076) | migration | ✅ 2026-11-28 |
| 079 | HSPT mock test 3: questions (generated by supabase/mock-tests/build.mts; needs 076) | migration | ✅ 2026-11-28 |
| 080 | HSPT mock test 4: questions (generated by supabase/mock-tests/build.mts; needs 076) | migration | ✅ 2026-11-28 |
| 081 | HSPT mock test 5: questions (generated by supabase/mock-tests/build.mts; needs 076) | migration | ✅ 2026-11-28 |
| 082 | HSPT mock tests: keep going after time is up (answers held at 0:00 frozen as the test-day `score`; `final_score` with extra time; an open sitting closed only after 30 min untouched past its deadline). Run BEFORE deploying the matching app | migration | ✅ 2026-11-28 |
| 083 | HSPT mock tests: extended time (a testing accommodation). Private `mock_settings` (only the student reads it) set from the profile toggle via `set_mock_time_factor` (1, 1.5 or 2), copied onto each sitting as `time_factor` at start, so the deadline and time-up count from THEIR clock. Also fixes `time_used_s` capping at the standard time. The app works before it (no toggle, standard time) | migration | ✅ 2026-11-28 |
| 084 | HSPT leaderboard: `hspt_leaderboard_view` = `leaderboard_view` limited to students with HSPT points OR a finished quiz OR a handed-in practice test section (class code plays no part). Signed-in only. The app falls back to points-only before it | migration | ✅ 2026-11-28 |
| 085 | Student data signed-in only: anon (the public key in every page) loses all access to `profiles`, `classes`, `leaderboard_view`, `math_leaderboard_view`. Signed-in access unchanged. Learning content stays readable | migration | ✅ applied 2026-11-28 |
| 086 | HSPT leaderboard lists every HSPT student (home_track = 'hspt'), 0 points included. Math Facts students appear only if they took an HSPT quiz or practice test. Nothing 084 listed is dropped | migration | ✅ applied 2026-11-28 |
| 087 | Practice tests earn Clutch Points: 25 per correct answer, best on-the-clock sitting of each section (max 37,250), added to aggregate_score (new practice_score + practice_parts columns, quiz points unchanged). Badges: Practice Tests category, one per test (all 5 sections handed in) + all five tests, awarded by a hand-in trigger that can never block a hand-in, backfilled | migration | ✅ applied 2026-11-29 |
| 088 | SAT section foundation (Reading and Writing): own tables (sat_skills, sat_questions, sat_players, sat_history, sat_answers, sat_sessions), server-graded record_sat_answer (answer key not readable by students), review queue (1/3/7 days), SAT Points + sat_leaderboard_view (signed-in only), 8 SAT badges. Touches no HSPT, Math Facts or Geography table | migration | ✅ applied 2026-11-29 |
| 089 | SAT Reading and Writing question bank: 275 original questions (Information and Ideas 75, Craft and Structure 75, Expression of Ideas 50, Conventions 75). Generated by `node supabase/sat/build.mts --migration 089` from supabase/sat/rw/*.json; upserts, deactivates instead of deleting, never lowers a difficulty. Needs 088 first | migration | ✅ applied 2026-11-29 |

**Apply 076 first.** 077-081 are independent of each other: each test goes
live in /hspt/tests the moment its own migration is applied ("Coming soon"
until then). 077-081 are generated: run `node supabase/mock-tests/build.mts`
after the content lands, never edit them by hand.

Next free number: **090**

**Why 039-043 failed:** they matched rows with `AND options = '[...]'::JSONB`, but
migration 019 shuffled every question's options in production. The snapshot's
ordering no longer describes the live rows, so the guard matched only questions
inserted after 019. 044-048 compare the options as a SORTED SET instead, which is
order-independent but still disambiguates the 63 rows that share a prompt.

## Rules

- Lead every script with `-- NNN — Title`.
- End every migration with a verification `SELECT` so a failed or partial apply
  is visible rather than silent.
- Use deterministic ids (`md5(<stable-key>)::UUID`) for inserted rows so a
  re-run is a no-op instead of a duplicate.
- **Never** re-run `seed_questions.sql` to add content. It now refuses to run
  against a non-empty `questions` table, because it opens with
  `delete from questions;` and regenerates every id. `user_question_history`
  cascades on that delete, so every student's history is DELETED, not orphaned,
  and every score goes to zero. Not recoverable — migration 008's rebuild-from-
  quiz_attempts matched on question_id, and re-seeding regenerates every id.
- Deliver SQL as a `.txt` file or an inline code block — never via the
  clipboard, which the next copied snippet silently overwrites.
