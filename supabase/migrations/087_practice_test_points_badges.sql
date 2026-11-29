-- 087 - Practice tests earn Clutch Points (25 per correct) + a badge per test
--
-- Robert: practice tests are an investment, so they should count. Two parts.
--
-- 1. Clutch Points. Each part of each practice test (5 tests x 5 parts) adds
--    25 points for every correct answer, using the student's BEST sitting of
--    that part. The score used is the on-the-clock score (mock_section_
--    attempts.score: the answers in at time up, with the student's own
--    extended time from 083). Answers given in extra time after the clock
--    (082 final_score) do not count, so the points match test day.
--    Only handed-in sittings count. A retake can raise a part's points but
--    never lower them (best sitting), so no student ever loses points.
--    A perfect set of all 25 parts = 298 x 5 x 25 = 37,250 points.
--
--    leaderboard_view keeps every column it had, with the same meaning,
--    except aggregate_score, which now adds practice_score. Two columns are
--    added at the end: practice_score and practice_parts (parts handed in).
--    total_xp and the five section columns stay quiz-only. Quiz points are
--    computed exactly as before (007: mastered questions, 10/20/35).
--
-- 2. Badges. New category Practice Tests: one badge for handing in all five
--    parts of Test N (mock_test_1 .. mock_test_5), and one for all five tests
--    (mock_all_tests). Awarded by a trigger when a sitting is handed in, so
--    every path that hands one in (submit, time up, auto-close) is covered.
--    The trigger can never block a hand-in: any failure becomes a warning.
--    Students who already finished a test get the badge now (backfill).
--
-- Re-runnable. Text literals are kept free of semicolons, dollar signs and
-- double dashes. Pure ASCII: badge emoji are written as chr() code points.


-- 0. Snapshot, so the check at the end can prove nobody lost points ----------

DROP TABLE IF EXISTS cp_before_087;
CREATE TEMP TABLE cp_before_087 AS
SELECT user_id,
       aggregate_score,
       (verbal_score + quantitative_score + reading_score + math_score + language_score) AS quiz_score
FROM leaderboard_view;


-- 1. Clutch Points from practice tests ----------------------------------------

CREATE OR REPLACE VIEW leaderboard_view AS
WITH mastery AS (
  SELECT
    uqh.user_id,
    q.section,
    SUM(
      CASE q.difficulty WHEN 1 THEN 10 WHEN 2 THEN 20 WHEN 3 THEN 35 ELSE 20 END
    )::INT AS section_score
  FROM user_question_history uqh
  JOIN questions q ON q.id = uqh.question_id
  WHERE uqh.times_correct > 0
    AND q.section IN ('verbal', 'quantitative', 'reading', 'math', 'language')
  GROUP BY uqh.user_id, q.section
),
best_part AS (
  SELECT user_id, test, section, MAX(COALESCE(score, 0)) AS best
  FROM mock_section_attempts
  WHERE submitted_at IS NOT NULL
  GROUP BY user_id, test, section
),
practice AS (
  SELECT user_id, SUM(best)::BIGINT AS correct, COUNT(*)::INT AS parts
  FROM best_part
  GROUP BY user_id
)
SELECT
  p.id           AS user_id,
  p.display_name,
  p.avatar_color,
  p.avatar_url,
  p.class_code,
  COALESCE(SUM(m.section_score), 0) + COALESCE(MAX(pr.correct), 0) * 25     AS aggregate_score,
  COALESCE(MAX(CASE WHEN m.section = 'verbal'       THEN m.section_score END), 0) AS verbal_score,
  COALESCE(MAX(CASE WHEN m.section = 'quantitative' THEN m.section_score END), 0) AS quantitative_score,
  COALESCE(MAX(CASE WHEN m.section = 'reading'      THEN m.section_score END), 0) AS reading_score,
  COALESCE(MAX(CASE WHEN m.section = 'math'         THEN m.section_score END), 0) AS math_score,
  COALESCE(MAX(CASE WHEN m.section = 'language'     THEN m.section_score END), 0) AS language_score,
  COALESCE(SUM(m.section_score), 0)                                          AS total_xp,
  COALESCE(MAX(pr.correct), 0) * 25                                          AS practice_score,
  COALESCE(MAX(pr.parts), 0)                                                 AS practice_parts
FROM profiles p
LEFT JOIN mastery m   ON m.user_id = p.id
LEFT JOIN practice pr ON pr.user_id = p.id
GROUP BY p.id, p.display_name, p.avatar_color, p.avatar_url, p.class_code;

REVOKE ALL ON leaderboard_view FROM anon;
GRANT SELECT ON leaderboard_view TO authenticated;

-- The HSPT board (084, 086) is leaderboard_view filtered. Recreated so it
-- carries the two new columns. Same rule as 086. A student whose only points
-- are from practice tests was already listed (084: a handed-in sitting).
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


-- 2. Badges -----------------------------------------------------------------

INSERT INTO achievement_definitions (key, label, icon_emoji, description, rarity, creature, category, lore, threshold) VALUES
('mock_test_1', 'Test 1 Conquered', chr(128221), 'Handed in all five parts of Practice Test 1.', 'Epic', 'Pencil Gremlin', 'Practice Tests',
 'It sat through all five parts of Test 1 without once asking for a bathroom break. Its pencil is now a stub. It is very proud of the stub.', 1),
('mock_test_2', 'Test 2 Conquered', chr(128293), 'Handed in all five parts of Practice Test 2.', 'Epic', 'Bubble Sheet Salamander', 'Practice Tests',
 'Every bubble on Test 2 was filled in so neatly that the scanner sent a thank-you note. The salamander framed it.', 2),
('mock_test_3', 'Test 3 Conquered', chr(9889), 'Handed in all five parts of Practice Test 3.', 'Epic', 'Scantron Wyvern', 'Practice Tests',
 'Test 3 is done. The wyvern has stopped flinching at reading passages and started correcting their grammar.', 3),
('mock_test_4', 'Test 4 Conquered', chr(127939), 'Handed in all five parts of Practice Test 4.', 'Epic', 'Stopwatch Troll', 'Practice Tests',
 'All of Test 4, start to finish. The troll no longer watches the clock. The clock watches the troll, nervously.', 4),
('mock_test_5', 'Test 5 Conquered', chr(127919), 'Handed in all five parts of Practice Test 5.', 'Epic', 'Proctor Phoenix', 'Practice Tests',
 'Test 5 is complete. The phoenix rose from a pile of eraser crumbs and asked whether there was a Test 6.', 5),
('mock_all_tests', 'Grand Proctor', chr(127942), 'Handed in every part of all five practice tests.', 'Legendary', 'The Grand Proctor', 'Practice Tests',
 'Every part of every practice test, handed in. Twenty-five sittings, thousands of bubbles, one very tired pencil hand. Test day has heard about you and is a little nervous.', 25)
ON CONFLICT (key) DO UPDATE SET
  label = EXCLUDED.label, icon_emoji = EXCLUDED.icon_emoji, description = EXCLUDED.description,
  rarity = EXCLUDED.rarity, creature = EXCLUDED.creature, category = EXCLUDED.category,
  lore = EXCLUDED.lore, threshold = EXCLUDED.threshold;

-- Gives a student every Practice Tests badge they have earned and do not
-- hold yet. Only ever adds.
CREATE OR REPLACE FUNCTION award_mock_test_badges(p_user UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH done AS (
    SELECT test
    FROM mock_section_attempts
    WHERE user_id = p_user AND submitted_at IS NOT NULL
    GROUP BY test
    HAVING COUNT(DISTINCT section) = 5
  ),
  earned AS (
    SELECT 'mock_test_' || test AS achievement_key FROM done
    UNION ALL
    SELECT 'mock_all_tests' WHERE (SELECT COUNT(*) FROM done) = 5
  )
  INSERT INTO user_achievements (user_id, achievement_key)
  SELECT p_user, e.achievement_key
  FROM earned e
  WHERE EXISTS (SELECT 1 FROM profiles WHERE id = p_user)
    AND EXISTS (SELECT 1 FROM achievement_definitions d WHERE d.key = e.achievement_key)
  ON CONFLICT (user_id, achievement_key) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION mock_attempt_badges_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM award_mock_test_badges(NEW.user_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'practice test badge not awarded: %', SQLERRM;
  END;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION award_mock_test_badges(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION mock_attempt_badges_trg() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mock_attempt_badges ON mock_section_attempts;
CREATE TRIGGER mock_attempt_badges
  AFTER UPDATE OF submitted_at ON mock_section_attempts
  FOR EACH ROW
  WHEN (OLD.submitted_at IS NULL AND NEW.submitted_at IS NOT NULL)
  EXECUTE FUNCTION mock_attempt_badges_trg();

-- Backfill: students who already handed in a whole test.
SELECT COUNT(*) AS students_checked
FROM (SELECT award_mock_test_badges(d.user_id)
      FROM (SELECT DISTINCT user_id FROM mock_section_attempts WHERE submitted_at IS NOT NULL) d) x;


-- Expected (one row):
--   view_ok true | readable_by_students true | readable_by_anon false
--   quiz_points_unchanged true | no_one_lost_points true | board_has_practice true
--   badge_definitions 6 | trigger_exists true | award_fn_private true
--   points_added = practice points added by this run (0 on a re-run)
SELECT
  (SELECT COUNT(*) = COUNT(practice_score) FROM leaderboard_view)                AS view_ok,
  has_table_privilege('authenticated', 'leaderboard_view', 'SELECT')            AS readable_by_students,
  has_table_privilege('anon', 'leaderboard_view', 'SELECT')                     AS readable_by_anon,
  NOT EXISTS (SELECT 1 FROM leaderboard_view lv JOIN cp_before_087 b ON b.user_id = lv.user_id
              WHERE lv.aggregate_score - lv.practice_score <> b.quiz_score)       AS quiz_points_unchanged,
  NOT EXISTS (SELECT 1 FROM leaderboard_view lv JOIN cp_before_087 b ON b.user_id = lv.user_id
              WHERE lv.aggregate_score < b.aggregate_score)                      AS no_one_lost_points,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_name = 'hspt_leaderboard_view' AND column_name = 'practice_score') AS board_has_practice,
  (SELECT COUNT(*) FROM achievement_definitions WHERE category = 'Practice Tests') AS badge_definitions,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'mock_attempt_badges')        AS trigger_exists,
  NOT has_function_privilege('authenticated', 'award_mock_test_badges(uuid)', 'EXECUTE') AS award_fn_private,
  (SELECT COUNT(*) FROM leaderboard_view WHERE practice_score > 0)              AS students_with_practice_points,
  (SELECT COALESCE(SUM(lv.aggregate_score - b.aggregate_score), 0)
     FROM leaderboard_view lv JOIN cp_before_087 b ON b.user_id = lv.user_id)    AS points_added,
  (SELECT COUNT(*) FROM user_achievements WHERE achievement_key LIKE 'mock%')    AS practice_badges_held;
