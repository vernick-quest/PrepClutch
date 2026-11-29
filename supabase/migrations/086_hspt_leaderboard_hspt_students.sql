-- 086 - HSPT leaderboard: every HSPT student, including 0 points
--
-- 084 listed students who had HSPT points, a finished quiz or a handed-in
-- practice test section. Robert: show the zeros too, but only for HSPT
-- students, not the Math Facts students.
--
-- Who counts as an HSPT student: profiles.home_track = 'hspt' (picked at
-- setup, migration 065, and the default for everyone who joined before
-- Math Facts existed). A Math Facts student who has taken an HSPT quiz or
-- practice test is still listed, exactly as under 084.
--
-- Nothing that 084 listed is dropped, and every number shown is still
-- leaderboard_view unchanged. Students with 0 points sort to the bottom
-- (the app orders by points, then name). Signed-in students only (no anon).
--
-- Additive and re-runnable. Text literals are kept free of semicolons,
-- dollar signs and double dashes.

CREATE OR REPLACE VIEW hspt_leaderboard_view AS
SELECT lv.*
FROM leaderboard_view lv
WHERE lv.aggregate_score > 0
   OR EXISTS (SELECT 1 FROM quiz_attempts qa
              WHERE qa.user_id = lv.user_id AND qa.completed_at IS NOT NULL)
   OR EXISTS (SELECT 1 FROM mock_section_attempts ma
              WHERE ma.user_id = lv.user_id AND ma.submitted_at IS NOT NULL)
   OR EXISTS (SELECT 1 FROM profiles p
              WHERE p.id = lv.user_id AND p.home_track = 'hspt');

REVOKE ALL ON hspt_leaderboard_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON hspt_leaderboard_view TO authenticated;


-- Expected (one row):
--   view_exists true | readable_by_students true | readable_by_anon false
--   every_hspt_student_listed true | no_math_only_listed true
--   listed = hspt_students + math_students_who_took_hspt
SELECT
  (to_regclass('public.hspt_leaderboard_view') IS NOT NULL)                AS view_exists,
  has_table_privilege('authenticated', 'hspt_leaderboard_view', 'SELECT') AS readable_by_students,
  has_table_privilege('anon', 'hspt_leaderboard_view', 'SELECT')          AS readable_by_anon,
  NOT EXISTS (SELECT 1 FROM profiles p WHERE p.home_track = 'hspt'
              AND p.id NOT IN (SELECT user_id FROM hspt_leaderboard_view))  AS every_hspt_student_listed,
  NOT EXISTS (SELECT 1 FROM hspt_leaderboard_view h
              JOIN profiles p ON p.id = h.user_id
              WHERE p.home_track = 'math' AND h.aggregate_score = 0
                AND NOT EXISTS (SELECT 1 FROM quiz_attempts qa
                                WHERE qa.user_id = p.id AND qa.completed_at IS NOT NULL)
                AND NOT EXISTS (SELECT 1 FROM mock_section_attempts ma
                                WHERE ma.user_id = p.id AND ma.submitted_at IS NOT NULL)) AS no_math_only_listed,
  (SELECT COUNT(*) FROM profiles WHERE home_track = 'hspt')               AS hspt_students,
  (SELECT COUNT(*) FROM hspt_leaderboard_view h JOIN profiles p ON p.id = h.user_id
   WHERE p.home_track = 'math')                                           AS math_students_who_took_hspt,
  (SELECT COUNT(*) FROM hspt_leaderboard_view)                            AS listed;
