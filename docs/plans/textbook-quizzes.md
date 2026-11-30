# PrepClutch textbook-aligned practice quizzes: plan

**Status:** research done, nothing built. Written 2026-11-29. The research was done in a BrainScribe session, and Robert then moved the feature here.
**Goal:** a high school student picks *their own* textbook and chapter, and gets practice quizzes on what that chapter teaches. Quizzes are built from openly licensed material, never from the publisher's text.

**Robert's product rule (2026-11-29):** the goal is learning the material.
- Adjacent content is fine as *source material*, but **quiz only the overlap** with the student's chapter.
- At most **one stretch question** per quiz, and it is labelled as one.
- **Show coverage honestly**, e.g. "your chapter covers 6 ideas; we can quiz 4 of them."
- Use **retrieval practice and spaced review**, not one-off quizzes.

Research scripts: `scripts/research/textbook-quiz/` (see its README). The gate is `match.py`.

---

## 0. Decide these first (blockers)

| # | Decision | Why it blocks |
|---|---|---|
| 1 | 🔴 **Licensing route.** (a) Build on the 3 CC BY books only, or (b) contact OpenStax / Rice first about the NonCommercial books. | Most of the useful subjects (Biology, Chemistry, Psychology, Gov, Calculus, US/World History) are CC BY-NC-SA. A product that might ever be paid can't build its question bank from them without a deal. See §2.1. **Robert hasn't chosen yet.** |
| 2 | 🔴 **The 2026-12-31 privacy promise.** It blocks this feature the same way it blocks the SAT track, and it adds two new disclosures. See §4. | Spaced review is the whole learning model, and it needs history that outlives Dec 31. |
| 3 | **Free or paid.** | If it is free forever, the NC books may be usable under their license as is. Have someone check that, because PrepClutch's other plans include paid tiers. It also decides how much of option (b) matters. |
| 4 | **Where the matcher runs.** | Today PrepClutch makes no Anthropic calls at all. There is no SDK in `package.json` and no key in `.env.local`. A live matcher is a new server-side dependency, a new cost line, and a new data processor (§4). Matching every curated TOC **offline** once avoids all three for the first slice. |

---

## 1. How it would work

1. **Student picks a textbook and edition.** Pick from a curated list, not free text (§2.2).
2. **Student confirms the TOC.** This step is required, because a catalog's TOC can be an older edition that looks right.
3. **Student picks a chapter.**
4. **Concept match.** The input is the chapter title plus the book's full TOC (for context on what the chapter does *not* cover). One model call maps it to the concepts the chapter teaches, then to open-book section ids, and marks each concept full, partial or none (§2.3).
5. **Quiz** is drawn only from questions tagged with those section ids. A concept with no open-book coverage is shown as a gap, never padded with off-topic questions.
6. **Review**: spaced resurfacing of missed or old items, using PrepClutch's existing session and history model.

---

## 2. Findings (2026-11-29)

### 2.1 🔴 OpenStax licensing: mostly NonCommercial

Read from each book's GitHub repo collection XML (`<license url=…>`). It was re-checked on 2026-11-29 against 9 collections in 6 repos.

| License | Books |
|---|---|
| ✅ **CC BY 4.0** (commercial use OK, with attribution) | HS **Physics** (`osbooks-physics`), HS **Statistics** (`osbooks-statistics`), HS **US History**, i.e. *Life, Liberty, and the Pursuit of Happiness* (`osbooks-life-liberty-and-pursuit-happiness`) |
| 🔴 **CC BY-NC-SA 4.0** | Biology 2e, **Biology for AP Courses 2e**, Concepts of Biology, Chemistry 2e, Chemistry: Atoms First 2e, Psychology 2e. The earlier session also found US/World History (college), American Government and Calculus to be NC. |

Those 3 are the only English CC BY high school books found. The College Board's AP subjects with the most students (Bio, Chem, Psych, APUSH-college, Gov) are all on the NC side.

### 2.2 TOC lookup: free catalogs are not enough on their own

- Across 10 widely used AP textbooks, a free lookup returned a **current-edition, chapter-level TOC for only 2 of the 10**. (Run `ol_check.py`, `loc_check.py` and `loc_dates.py`.)
- The **Library of Congress SRU catalog** (MARC 505 contents note) beats Open Library.
- 🔴 **Old editions look like success.** A record with a full TOC is often 2–4 editions old. Chapter numbers and titles drift between editions, so the student must **confirm the TOC** they see.
- **The practical route is curation.** The College Board's AP Course Audit pages list example textbooks for each course. A one-time hand curation of about **50 TOCs** (book, edition, chapter list) would cover most AP students. Re-check them once a year.

### 2.3 Concept matching works (on mainstream books)

`match.py` has 8 cases with labels written *before* running: 6 positives across Campbell Bio, Starnes Stats and Henretta US History, and 2 cross-subject negative controls. A positive passes when it gets at least 80% recall on must-have sections, hits no must-not section, and invents no ids. A negative passes when it selects nothing.

| Model | Result | Notes |
|---|---|---|
| **Sonnet 5.5** | **24/24** over 3 runs, plus **8/8** again on 2026-11-29 from this repo | 0 off-topic picks. Negatives returned `[]`. It correctly **reports gaps**, i.e. concepts the open book lacks (e.g. "transforming and combining random variables" in Starnes 6, "t interval for slope" in Starnes 12). |
| Haiku 5.5 | 22/24 over 3 runs | Both failures were on the long US History case (532 sections): one `max_tokens` truncation and one recall of 42/55. |

- **Cost:** about 75k input and 13k output tokens across the 8 cases, about $0.45 per run on Sonnet, assuming $3 in / $15 out per MTok (pricing not re-checked). One student match is about 1/8 of that, roughly 5¢. With prompt caching of the open-book section list, most of the input would be cached.
- **Selection size varies run to run.** For example, Starnes 12 picked 4 sections in one run and 1 in another; both passed. Quiz only from sections the model marked as matching *and* that were picked in more than one run, or let the student see and adjust the list.
- ⚠️ **Untested:** obscure or state-adopted editions, where the model has to *guess* what a chapter covers from its title. It marks those concepts "inferred", but a wrong guess there is the most likely way a match fails.
- ⚠️ 3 of the 8 cases (A, B, H) use *Biology for AP Courses*, which is NC. That case only proves the matcher works; it is not a book we can build on under option (a).

---

## 3. Proposed first slice

It is small and offline-first, and it touches no user data until §4 is settled.

1. **Scope: the 3 CC BY books only** (Physics, Statistics, US History), which is option (a). Biology waits on the licensing decision.
2. **Curate TOCs** for the 2–3 most common AP textbooks per subject: for Statistics, *The Practice of Statistics* (Starnes) and others; for US History, *America's History* (Henretta), *American Pageant* and others; for Physics, the common AP Physics 1 texts. Store them as JSON in the repo: book, edition, year, chapters.
3. **Match offline.** Run the matcher once per curated chapter and have a person review each chapter's section list. Commit the result as a static map from chapter to section ids, with coverage notes. **No model call in the app** in this slice.
4. **Question bank per open-book section**, written and verified the way the SAT and mock-test content is: a blind-solve verifier pass before anything ships. Store it in new `tbq_*` tables via a numbered migration, so the HSPT tables stay untouched.
5. **UI:** pick book → confirm TOC → pick chapter → a coverage card ("we can quiz 4 of your chapter's 6 ideas"; gaps listed) → a 10-question retrieval quiz with at most 1 labelled stretch question.
6. **Gate:** `match.py` stays green on any matcher change, plus a new check that every quiz item's section id is in its chapter's map.

**Not in slice 1:** free-text book entry, a live matcher, spaced-review scheduling across sessions (it needs §4), and NC books.

---

## 4. The 2026-12-31 data-deletion promise

`/privacy` §4 currently says: *"PrepClutch is in a testing period. We will remove all accounts and all data, including quiz and practice test history, by December 31, 2026."*

**It affects this feature the same way it blocks the SAT track, and more:**

- **Same blocker.** It covers every account and all quiz history. Spaced review is the learning model here, and it is worthless if the history is erased on Dec 31. The fix proposed in `sat-track.md` §0 also works here: keep the promise for accounts that exist today, and give accounts created after a set date their own retention period in a revised privacy page. **One privacy revision should cover SAT and textbook quizzes together.**
- **New: a new data category.** §2 "Information We Collect" lists account info, quiz activity and profile preferences. A student's **textbook, edition and chapter choice** is not listed. If slice 1 stores it, add it there.
- **New: a new third-party processor (only if the matcher runs live).** PrepClutch sends nothing to an AI provider today. A live match would send the book and chapter to Anthropic. It's not personal data in itself, but the privacy page should name it. Slice 1 avoids this by matching offline (§3.3).
- **Age.** `/privacy` §5 says "typically ages 12 and up". Robert has said all current HSPT students are 13 and older, and textbook-quiz users would be high schoolers. Nothing here needs the under-13 path, but don't let a textbook feature market to middle schoolers without revisiting §5.

---

## 5. Open questions

- Licensing route (a) or (b), and whether PrepClutch will be paid (§0).
- Should the TOC catalog grow by request ("my book isn't listed"), which is a curation queue, or only by our curation?
- Should coverage gaps link out to free, legal material, such as Khan Academy or the open book's own section?
