-- 084 - HSPT leaderboard: everyone who has taken a quiz or a practice test
--
-- The HSPT leaderboards (class and global) listed only students with Clutch
-- Points above 0, so Math Facts and Geography players would not sit at the
-- bottom with 0. That also hid real HSPT students: one who only took a
-- practice test (those give no Clutch Points, by design) or finished a quiz
-- without a correct answer yet.
--
-- hspt_leaderboard_view is leaderboard_view (unchanged, every column and
-- every number the same) limited to students with HSPT points OR a finished
-- quiz OR a handed-in practice test section. Class code plays no part: a
-- student without a class is on the global board like everyone else.
--
-- The view runs as its owner, so it can see who has finished something
-- without opening anyone's quizzes or tests to other students. It shows only
-- what leaderboard_view already shows. Signed-in students only (no anon).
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
              WHERE ma.user_id = lv.user_id AND ma.submitted_at IS NOT NULL);

REVOKE ALL ON hspt_leaderboard_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON hspt_leaderboard_view TO authenticated;


-- Expected (one row):
--   view_exists true | readable_by_students true | readable_by_anon false
--   every_scorer_listed true | listed_at_least_scorers true
--   (listed minus with_points = students who took a quiz or test but have 0 points)
SELECT
  (to_regclass('public.hspt_leaderboard_view') IS NOT NULL)                         AS view_exists,
  has_table_privilege('authenticated', 'hspt_leaderboard_view', 'SELECT')          AS readable_by_students,
  has_table_privilege('anon', 'hspt_leaderboard_view', 'SELECT')                   AS readable_by_anon,
  NOT EXISTS (SELECT 1 FROM leaderboard_view lv WHERE lv.aggregate_score > 0
              AND lv.user_id NOT IN (SELECT user_id FROM hspt_leaderboard_view))  AS every_scorer_listed,
  (SELECT COUNT(*) FROM hspt_leaderboard_view)
    >= (SELECT COUNT(*) FROM leaderboard_view WHERE aggregate_score > 0)           AS listed_at_least_scorers,
  (SELECT COUNT(*) FROM leaderboard_view WHERE aggregate_score > 0)                AS with_points,
  (SELECT COUNT(*) FROM hspt_leaderboard_view)                                     AS listed;
