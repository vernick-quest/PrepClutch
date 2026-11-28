# Quantitative mock tests: notes

- 5 tests × 52 questions: 18 series, 9 geometric comparison, 9 non-geometric comparison, 16 number manipulation, in that block order.
- Difficulty labels follow the conductor's round-2 blind rating (typical 8th grader, ~35 s per question: 1 = 80%+ right, 2 = 55-80%, 3 = under 55%). Items replaced after that audit carry the author's estimate on the same scale. Every test averages 1.77-1.81 (t1 16/32/4, t2 17/29/6, t3 17/28/7, t4 15/32/5, t5 17/29/6).
- Figures are drawn for the app's dark theme (light #e4e4e7 strokes and labels). They would be hard to read on a light background.
- Answer letters: exactly 13 per letter in every test, never 3 of the same letter in a row.
- Comparison options use (a), (b), (c) in lowercase so they never collide with the answer letters A-D. Geometric items use "is more shaded than" / "are equally shaded" wording when the comparison is about shaded fractions.
- How the keys were checked: every answer was computed by a script, never typed. Series terms come from their generating rule, and manipulation items are solved from a predicate that mirrors the wording. Each comparison item evaluates every option statement against exact fractions and asserts that exactly one is true. Shaded fractions, perimeters, and areas come from the same geometry that draws the SVG. correct_index is derived from the computed answer.
- Figures are generated SVG (viewBox, #e4e4e7 strokes, #38bdf8 fills, transparent background, no scripts or external refs). All were rendered to PNG and inspected.
