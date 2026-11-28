-- 085 - Student data: signed-in only
--
-- The site's public (anon) key, which is in every page, could read the whole
-- student list without signing in: every display name, class code and photo
-- (profiles, leaderboard_view, math_leaderboard_view) and every class name
-- and code (classes, which is all it takes to join a class). Nothing that
-- runs signed out reads any of them, so anon loses access to all four.
-- Signed-in students keep exactly what they had, including the global
-- leaderboard and other students' profiles.
--
-- Learning content (questions, cards, badge definitions, map places) stays
-- readable. It holds no student data. The tables that hold student activity
-- already refuse anon (RLS or 076-084 grants).
--
-- Additive and re-runnable. Text literals are kept free of semicolons,
-- dollar signs and double dashes.

REVOKE ALL ON profiles              FROM anon;
REVOKE ALL ON classes               FROM anon;
REVOKE ALL ON leaderboard_view      FROM anon;
REVOKE ALL ON math_leaderboard_view FROM anon;

-- Signed in: unchanged (already granted, restated so the result is certain).
GRANT SELECT ON profiles, classes, leaderboard_view, math_leaderboard_view TO authenticated;


-- Expected (one row):
--   anon_profiles false | anon_classes false | anon_leaderboard false | anon_math_leaderboard false
--   students_profiles true | students_classes true | students_leaderboard true | students_math_leaderboard true
SELECT
  has_table_privilege('anon', 'profiles', 'SELECT')                        AS anon_profiles,
  has_table_privilege('anon', 'classes', 'SELECT')                         AS anon_classes,
  has_table_privilege('anon', 'leaderboard_view', 'SELECT')                AS anon_leaderboard,
  has_table_privilege('anon', 'math_leaderboard_view', 'SELECT')           AS anon_math_leaderboard,
  has_table_privilege('authenticated', 'profiles', 'SELECT')               AS students_profiles,
  has_table_privilege('authenticated', 'classes', 'SELECT')                AS students_classes,
  has_table_privilege('authenticated', 'leaderboard_view', 'SELECT')       AS students_leaderboard,
  has_table_privilege('authenticated', 'math_leaderboard_view', 'SELECT')  AS students_math_leaderboard;
