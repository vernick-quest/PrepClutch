# SAT question files: format and writing rules

Reading and Writing questions live in `supabase/sat/rw/<domain>.json`, one
file per domain. `supabase/sat/build.mts` validates them and generates the
migration that loads them into `sat_questions` (migration 088).

Domains and skills come from `lib/sat.ts` (`SAT_DOMAINS`, `SAT_SKILLS`). Plan:
`docs/plans/sat-track.md`.

## File shape

```json
{
  "domain": "conventions",
  "questions": [
    {
      "id": "rw-conv-001",
      "skill": "boundaries",
      "difficulty": 2,
      "passage": "The marine biologist Dana Okafor spent three summers tracking ______ she found that the turtles returned to the same beach every year.",
      "prompt": "Which choice completes the text so that it conforms to the conventions of Standard English?",
      "options": ["loggerhead turtles,", "loggerhead turtles;", "loggerhead turtles", "loggerhead turtles, and"],
      "correct_index": 1,
      "explanation": "Two complete sentences ... The comma alone (A) creates a comma splice.",
      "data_table": null
    }
  ]
}
```

| Field | Rule |
|---|---|
| `id` | `rw-<prefix>-<NNN>`, unique forever. Prefixes: `info` (info_ideas), `craft` (craft_structure), `expr` (expression), `conv` (conventions). Never reuse or renumber an id: it is what keeps a student's points attached to the question. |
| `skill` | A key from `SAT_SKILLS` whose domain matches the file. |
| `difficulty` | 1 easy, 2 medium, 3 hard. |
| `passage` | 25-150 words. Plain text, `\n` for line breaks. **Cross-Text Connections:** two texts, starting `Text 1\n` and `\nText 2\n`, 250 words total at most. **Rhetorical Synthesis:** starts `While researching a topic, a student has taken the following notes:` then one note per line, each starting `- `. |
| blanks | A blank is written `______` (six underscores), and a passage has **at most one**. **Required** for Words in Context, Transitions, Boundaries, and Form, Structure, and Sense. **Allowed** for Inferences and Command of Evidence: Quantitative and Textual (a passage that ends in a blank, with "Which choice most logically completes the text?" or "...most effectively uses data from the table to complete the statement?"). **Not allowed** for Central Ideas and Details, Text Structure and Purpose, Cross-Text Connections, and Rhetorical Synthesis. |
| `prompt` | The question, in the SAT's usual wording for that skill. |
| `options` | Exactly 4, all different. No "A)" letters: the app adds them. |
| `correct_index` | 0-3. Across each file, every position should be the answer 20-30% of the time. |
| `explanation` | At least 2 sentences: why the answer is right, and why the most tempting wrong choice is wrong (name it by letter). |
| `data_table` | Only for Command of Evidence: Quantitative (and optional there): `{"title": "...", "columns": ["Year", "Visitors"], "rows": [["2019", "1,200"], ...]}`. All cells are strings. At most 6 columns and 8 rows. Otherwise `null`. |

## Writing rules

1. **Every question is original.** Never copy or closely paraphrase College Board, Bluebook, Khan Academy, or any published prep book or test.
2. **No real people's invented findings.** Researchers, studies and authors in passages are fictional (invented names), and the passage reads as about them. General background facts (what photosynthesis does, when the Civil War ended) must be TRUE. If you are not sure a fact is true, leave it out.
3. **No real literature quoted.** Literary passages are original prose written in the style of a novel or poem.
4. **Mix topics** as the real test does: natural science, social science, history, the arts and humanities, and literature.
5. **One defensible answer.** The right answer must be clearly best on a careful read. Every wrong answer must be wrong for a reason you can state, not just "less good".
6. **Wrong answers must be tempting.** Use the classic traps: true but off-topic, too extreme, the reverse of the text, a word that fits a different meaning, a comma splice, the wrong transition direction.
7. **Difficulty should be real.** Easy questions use a short passage and plain words. Hard ones use a denser passage, subtler distinctions, and close wrong answers. Do not make a question hard by making it ambiguous.
8. **No tells.** The correct option must not usually be the longest one. Keep all four options a similar length and grammatical form.
9. **Characters:** plain text. Straight quotes and the em dash (—) are fine. No HTML, no Markdown.
10. Keep it school-appropriate: no violence, romance, politics or anything a parent would object to.
