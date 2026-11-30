# PrepClutch SAT section: plan

**Status:** proposal, written 2026-11-29. Nothing is built yet.
**Goal:** an SAT section inside PrepClutch, with full adaptive practice tests as the end state.

**Decided (Robert, 2026-11-29):** SAT is **its own section** of PrepClutch, like HSPT and Math Facts. It has **its own scoring and its own leaderboard**. Users are PrepClutch users.

**Facts from Robert (2026-11-29):**
- **School emails stop working after graduation.** An 8th grader's HSPT account (Google sign-in with a school email) will not be usable years later for the SAT. A student who "moves up" will in practice **sign up again with a new email**, so SAT must work well for a brand-new account and must not depend on HSPT history.
- **All the 8th graders doing HSPT are 13.** SAT students (high schoolers) are older still. No PrepClutch student is under 13, so the under-13 parent-consent path does not apply to SAT.

**Design pillars (Robert, 2026-11-29): repetition, timing, and knowing your weak areas.** Every feature below has to serve at least one of them, and each one ships in phase 1, not as a later add-on. See 3.2b.

---

## 0. Decide these first (blockers)

| # | Decision | Why it blocks |
|---|---|---|
| 1 | **The privacy promise.** `/privacy` publicly says all accounts and all data will be removed by **December 31, 2026**. | That promise fits the HSPT class, whose school emails stop working after graduation anyway. But as written it covers every account, so an SAT account made now would be deleted too. Simplest fix: keep the promise for accounts that exist today, and give accounts created after a set date (or SAT accounts) their own retention period in a revised privacy page. |
| 2 | ~~Audience and brand~~ | ✅ **Decided:** its own section in this app, the same accounts, and HSPT students move up into it. See 3.1. |
| 3 | **Calculator.** The real test has Desmos built in. | Embedding Desmos needs an API key from Desmos; their terms are not checked yet. The fallback is "use your own calculator", which the real SAT also allows. |
| 4 | **Math notation.** SAT Math needs exponents, fractions, radicals and function notation. | HSPT prompts are plain text. Pick a renderer (KaTeX is the usual choice) before writing any content, because it decides how questions are typed. |

---

## 1. The test we are modelling

Digital SAT, the only version since 2024. **Check every number here against the College Board's current test specifications before writing content**; these are from memory.

| Section | Modules | Questions per module | Time per module | Total |
|---|---|---|---|---|
| Reading and Writing (R&W) | 2 | 27 | 32 min | 54 questions, 64 min |
| Math | 2 | 22 | 35 min | 44 questions, 70 min |

- A 10-minute break between the sections. Total time is about 2 h 14 min.
- **Adaptive by module.** Module 1 is a mixed-difficulty set. Module 2 is an easier or a harder set, depending on how the student did on module 1. Only the hard route can reach the top scores.
- Each section is scored 200 to 800; the total is 400 to 1600.
- R&W: every question has its **own short passage** (about 25 to 150 words). Some have two short texts, or a table or graph. This is unlike the HSPT, where many questions share one long passage.
- Math: about a quarter of the questions are **typed-in answers** (student-produced responses), not multiple choice. A calculator is allowed throughout.
- The real test includes a few unscored trial questions per module. We score every question, which is simpler and fairer for practice.

---

## 2. Domains and skills (how the content is organised)

The College Board groups every question into a **domain** (4 per section) and a **skill** inside it. We use the same tags. They drive the quiz menus, the badges and the per-skill report.

### Reading and Writing (54 questions)

| Domain | Share | Skills |
|---|---|---|
| Information and Ideas | ~26% (12-14 q) | Central Ideas and Details · Command of Evidence: Textual · Command of Evidence: Quantitative · Inferences |
| Craft and Structure | ~28% (13-15 q) | Words in Context · Text Structure and Purpose · Cross-Text Connections |
| Expression of Ideas | ~20% (8-12 q) | Rhetorical Synthesis · Transitions |
| Standard English Conventions | ~26% (11-15 q) | Boundaries · Form, Structure, and Sense |

### Math (44 questions)

| Domain | Share | Skills |
|---|---|---|
| Algebra | ~35% (13-15 q) | Linear equations in one variable · Linear equations in two variables · Linear functions · Systems of two linear equations · Linear inequalities |
| Advanced Math | ~35% (13-15 q) | Equivalent expressions · Nonlinear equations and systems · Nonlinear functions |
| Problem-Solving and Data Analysis | ~15% (5-7 q) | Ratios, rates, proportions, units · Percentages · One-variable data (center and spread) · Two-variable data and scatterplots · Probability and conditional probability · Inference from samples and margin of error · Evaluating statistical claims |
| Geometry and Trigonometry | ~15% (5-7 q) | Area and volume · Lines, angles, and triangles · Right triangles and trigonometry · Circles |

That makes 8 domains and 29 skills.

---

## 3. Architecture

### 3.1 A section of its own, one account
- SAT lives at `/sat`, next to `/hspt` and Math Facts, with the same login and the same profile (name, avatar, class).
- **Moving up from HSPT** (only while a student still has the same account, for example a student who takes both in the same year; most will sign up fresh, see above): an HSPT student taps "Start SAT prep". That records `profiles.sat_started_at` and adds `'sat'` to the allowed `home_track` values (migration 065 made them `'hspt' | 'math'`; drop and re-add the CHECK), so the app opens on SAT from then on. Their HSPT points, badges and leaderboard place **stay exactly where they are**: nothing is moved, reset or taken away, and they can still open `/hspt`.
- **New students** who come straight to SAT pick it at onboarding, which sets the same two fields.
- **Who counts as an SAT student** is `sat_started_at IS NOT NULL`, not `home_track`. `home_track` only decides which page the app opens on, and a student may switch it back and forth, so it must never decide who is on a leaderboard.

### 3.2 Keep SAT data in its own tables (recommended)
The HSPT bank, its scoring and its leaderboard views are live, and students' points depend on them. Several views filter on the five HSPT sections, but not every query does (for example `get_section_mastery` groups by every section it finds). Putting SAT questions into `questions` would put SAT sections into HSPT screens and risk HSPT points.

So SAT gets its own tables, and the HSPT ones stay untouched:

| Table | Holds |
|---|---|
| `sat_questions` | id, section (`rw` / `math`), domain, skill, difficulty (1-3), stimulus (passage, table or graph), prompt, answer_type (`mc` / `spr`), options, correct_index, accepted_answers, explanation, figure_svg |
| `sat_question_history` | per user per question: times seen, times correct (same idea as `user_question_history`) |
| `sat_tests` | one row per practice test, plus the module 1 cut-offs that pick the module 2 route |
| `sat_module_questions` | test, section, module (1 or 2), route (`base` / `easy` / `hard`), position, question |
| `sat_module_attempts` | user, test, section, module, route, answers, timing, started_at, submitted_at, raw score |
| `sat_score_tables` | test, section, route, raw score, estimated scaled score |

Row-level security follows 085: signed-in users only, each student sees only their own attempts, and no anon access.

### 3.2a Training sessions: 10 questions per domain (decided 2026-11-29)
The SAT version of the HSPT 10-question section quizzes (`QUESTIONS_PER_SESSION = 10`, `app/quiz/[section]/page.tsx`).

- **One session type per domain:** 8 in all, 4 under Reading and Writing and 4 under Math.
- **The same selection rules as HSPT:** 3 easy, 4 medium and 3 hard per session; within each difficulty, unseen first, then previously wrong, then already mastered. Points work the same way: a question counts the first time it is answered correctly.
- **Spread across skills.** A domain session draws from several of the domain's skills, not ten of one skill, so an Algebra session mixes linear equations, systems and inequalities. When picking, prefer the skill the student has seen least.
- **Plus one "Mixed" session per section:** 10 questions across all 4 domains, weighted like the real test. It is a small taste of a module.
- **Plus "Review" and "Work on my weak spots"** sessions (3.2b), and single-skill drills launched from the skill report ("Practise Boundaries").
- **Timing:** every answer is timed, with an optional "Test pace" countdown (3.2b).

**Bank sizes at launch, weighted like the test:**

| Domain | Questions | About how many fresh sessions |
|---|---|---|
| Algebra | 100 | 10 |
| Advanced Math | 100 | 10 |
| Problem-Solving and Data Analysis | 50 | 5 |
| Geometry and Trigonometry | 50 | 5 |
| Information and Ideas | 75 | 7 |
| Craft and Structure | 75 | 7 |
| Expression of Ideas | 50 | 5 |
| Standard English Conventions | 75 | 7 |
| **Total** | **575** | |

Each domain needs at least 30 per difficulty level in the end, but a domain can open with fewer and grow.

**Long-term growth target (2026-11-29):** "5× the real exam" (the HSPT ratio: 1,500 vs 298) would be only ~490 for the SAT, because the SAT is 98 questions split into 8 domains. Measure freshness instead: HSPT gives **30 fresh sessions per section** (300 / 10). The SAT equivalent is 300 per domain:

| Stage | Questions | Per domain |
|---|---|---|
| Launch | ~575 | 50-100 (5-10 sessions) |
| Growth | ~1,500 | at least 150 |
| Full, matching HSPT freshness | ~2,400 | 300 (30 sessions) |

Grow by usage, not evenly: the domains students run out of first get new questions first. Practice-test questions (~735 for 5 tests) are separate and come on top. Badges: "<Domain> Mastered" when every question in a domain has been answered correctly at least once, mirroring HSPT Section Mastery.

### 3.2b The three pillars

All three run on one new table, **`sat_answers`**: one row for every answer ever given, holding user, question, domain, skill, difficulty, correct (true or false), seconds taken, answered_at, and source (`session`, `review`, `mixed` or `practice_test`). `sat_question_history` only says *whether* a question was ever answered correctly; this log also says *when* and *how fast*, which all three pillars need. Write it in the same call that scores the answer, never as a separate fire-and-forget request.

**1. Repetition: missed questions come back until they stick**
- Every missed question goes into the student's **review queue**. It comes back after about 1 day, then 3 days, then 7. One correct answer moves it to the next gap; a miss sends it back to the start. After a correct answer at 7 days it leaves the queue.
- **"Review" session:** 10 questions from the queue that are due today. It is on the SAT home page with a count ("6 questions due").
- Domain sessions keep the HSPT order (unseen, then wrong, then mastered), so new material and repetition both happen.
- Points: a question still pays out only the first time it is answered correctly. Review earns **streak badges** (for example "Reviewed 5 days in a row") rather than repeat points, so it is rewarded without points becoming farmable.

**2. Timing: practise at test pace**
- Each answer records its seconds. The results screen shows the student's average per question next to the real test's pace (about 71 s for Reading and Writing, about 95 s for Math).
- **A "Test pace" toggle** on every session: a countdown for the whole session at real pace (about 12 minutes for 10 R&W questions, about 16 for Math). Off by default at first, and recommended once a domain is mostly right. Questions answered after time runs out still count for practice, but are marked "over time", as on the HSPT tests.
- Practice tests are always timed (3.4).

**3. Weak areas: the app tells you what to work on**
- **Skill report** on the SAT home page: for each of the 29 skills, accuracy over the student's last 20 answers in that skill, and their average time. A skill is **weak** if accuracy is below 70%, or if it is right but slow (more than 1.5× test pace). Being slow counts, because on test day slow costs as much as wrong.
- **"Work on my weak spots" button:** a 10-question session from the 2 or 3 weakest skills, which includes their due review questions.
- Practice-test results end with "your 3 weakest skills on this test", each linking to a session.
- Until a skill has at least 5 answers, show it as "not enough practice yet", never as weak or strong.

The 70% and 1.5× cut-offs are starting guesses. Check them against real data once students have used it for a few weeks.

### 3.3 Typed-in answers (the one new answer model)
- `answer_type = 'spr'` questions store `accepted_answers` (for example `{'3/4', '.75', '0.75'}`).
- One checker normalises the input: trims spaces, compares fractions and decimals by value, rejects mixed numbers (the SAT does too), and enforces the SAT's length limits (5 characters for a positive answer, 6 for a negative one).
- The checker runs **in two places**: in TypeScript for instant feedback in quizzes, and in SQL for the authoritative score on practice tests. **Both run against one shared list of test cases**, so the two can never disagree about whether `0.750` is right.

### 3.4 Adaptive practice tests
1. The student starts a section and gets module 1 (route `base`).
2. On hand-in, the **server** scores module 1 and picks the route using the cut-off stored on `sat_tests`. The client never chooses the route, so a student cannot pick the hard module.
3. Module 2 (easy or hard) runs with its own timer.
4. Between sections: an optional 10-minute break screen.
5. Extra time reuses the existing `mock_settings.time_factor`.

### 3.5 Score estimate
- `sat_score_tables` maps raw score plus route to an estimated 200-800 per section. The easy route is capped below 800.
- **It is labelled "estimated" everywhere it appears.** The College Board's real scoring method is not public, and a student who sees an inflated number here and a lower one on test day will stop trusting the app.
- Write the tables when the first test is written, and keep them conservative.

### 3.6 Points, badges and leaderboard (same rules as HSPT)
- **Quizzes:** each question counts once, the first time it is answered correctly, at 10 / 20 / 35 points by difficulty.
- **Practice tests:** 25 points per correct answer, with only the best try at each module counting (the 087 rule).
- **Points are never taken away.** Any later change to these numbers may only add points.
- **Badges:** an "SAT" category with one badge per domain mastered, one per practice test completed, and one for all tests.
- **Scoring is completely separate.** SAT points come only from SAT tables. They are never added to HSPT Clutch Points, and HSPT points never count on the SAT board. An HSPT student who moves up starts the SAT board at 0, while keeping their HSPT total.
- **Leaderboard:** `sat_leaderboard_view`. It lists everyone with `sat_started_at` set, including those with 0 points (the 086 pattern), and is readable only when signed in (the 085 pattern). It has class and global views, like the HSPT board.
- **Profile page:** shows HSPT and SAT side by side, each with its own total and badge shelf.

### 3.7 Content pipeline
Copy the HSPT practice-test pipeline (`supabase/mock-tests/build.mts` + `validate.mts`):
- `supabase/sat/test<N>/{rw,math}.json` plus a quiz-bank folder.
- The validator refuses to build unless:
  - each module's domain counts are within spec;
  - the difficulty mix is right for its route (easy module 2 easier than base, hard module 2 harder);
  - the answer key is balanced;
  - every typed-in question has accepted answers that pass the shared checker;
  - there are no duplicate questions across tests;
  - the generated SQL is pure ASCII with no `;`, `$` or `--` inside string literals.
- Like the existing pipeline, the generator writes migrations that Robert applies by hand, each ending in a verification row.

**All questions are written from scratch.** College Board questions, including its free Bluebook practice tests, are copyrighted. The app can point students to Bluebook for official practice, but it never copies from it.

---

## 4. Build order

| Phase | Ships | Done when |
|---|---|---|
| **1. Section and quizzes** | `/sat` section, "Start SAT prep" for HSPT students, `sat_questions` and history, 10-question domain sessions plus a Mixed session per section (3.2a), **the answer log, review queue, pace timing and skill report (3.2b)**, points, badges, SAT leaderboard | A signed-in SAT student can practise any skill, earn SAT points and see the SAT board; an HSPT student who moves up keeps every HSPT point and badge; HSPT points are unchanged (proven by the 087-style before/after snapshot) |
| **2. Math realism** | Typed-in answers, math notation, calculator (Desmos or bring-your-own) | Every typed-in test case passes in TypeScript and SQL; notation renders at 375 px with no sideways scroll |
| **3. Practice tests** | Adaptive runner, server-side routing, score tables, review page, practice points and badges | A full test runs both routes end to end in the PGlite harness, a student cannot force the hard route, and every score shows as "estimated" |
| **4. Smarter weak areas** | Tune the 70% and 1.5× cut-offs on real data, add trends over time ("Boundaries: 55% → 80% this month"), and a parent/teacher view | The cut-offs are checked against at least a few weeks of real answers |

Each phase is its own migration set. Each one gets a PGlite harness with mutation tests before Robert applies it.

---

## 5. Content volume

| Item | Questions |
|---|---|
| One practice test: R&W (27 base + 27 easy + 27 hard) | 81 |
| One practice test: Math (22 + 22 + 22) | 66 |
| **One full practice test** | **147** |
| Five practice tests | ~735 |
| Quiz bank for domain sessions (see 3.2a) | ~575 |

---

## 6. Risks

- **HSPT regressions.** Separate tables are the main safeguard. Still, grep every query on `questions`, `leaderboard_view` and `home_track` before shipping phase 1. In particular, the HSPT board (086) includes everyone with `home_track = 'hspt'`, so a student who moves up and switches to `'sat'` would vanish from it unless they have HSPT points. 086's other condition (any HSPT activity, from 084) keeps every mover who ever practised HSPT, so their place and points stay. Only a student with no HSPT activity at all would drop off, and they have nothing there to lose. Prove this with a mover fixture in the phase 1 PGlite harness.
- **Migration 058 must never be applied as written.** It drops `leaderboard_view` and predates 084-087.
- **Score credibility.** Covered in 3.5.
- **Content quality at this volume.** Every question needs an explanation. Review the content per domain, not all at the end.
- **Older students.** No student is under 13 (all HSPT 8th graders are 13; SAT students are older), so the under-13 parent-consent path does not apply. They are still minors: keep student data readable only when signed in (the 085 pattern), and settle data retention (decision 1).
