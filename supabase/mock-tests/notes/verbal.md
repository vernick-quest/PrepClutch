# Verbal mock tests: authoring notes

- 5 tests × 60 questions, mix per test: 15 synonym, 10 antonym, 10 analogy, 10 logic, 15 classification, shuffled so no subtype runs longer than 3.
- Difficulty is on the calibrated rubric (typical 8th grader, 16 s per item): 1 = 80%+ correct, 2 = 55–80%, 3 = under 55%. Every test is 18/24/18 and each subtype is balanced on its own (synonym 5/5/5, antonym 3/4/3, analogy 3/4/3, logic 3/4/3, classification 4/7/4; test 1 logic 2/5/3 and classification 5/6/4). Test 1 uses the conductor's blind ratings for the items it kept.
- Hard items use grade 9–11 words with near-miss or sound-alike distractors; degree, tool:user and cause:effect analogies; logic built on negation, "only" or a four-way order, where the tempting verdict is wrong; and classification that turns on connotation, degree or part of speech.
- Logic items have exactly 3 options (True/False/Uncertain). Verdicts across all 50: 16 True, 17 False, 17 Uncertain. Each explanation gives the set or order reasoning.
- Classification items all share the real HSPT prompt "Which word does not belong with the others?", so duplicates are judged by the option set, not the prompt text.
- No word is the target of more than one synonym/antonym item across the 5 tests, and none is a synonym/antonym target in the existing bank. No prompt, logic statement or 4-of-4 classification set matches the bank (seed_questions.sql, reading_passages.sql, training/, migrations/). Sets that overlapped a bank item 3-of-4 were replaced.
- Answer letters are 14–16 per letter in every test, with no run longer than 3.
