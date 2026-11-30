-- 088 - SAT section foundation: Reading and Writing (tables, scoring, review queue, board, badges)
--
-- A separate section at prepclutch.com/sat, built like Geography (069): its
-- own tables, its own points and its own leaderboard. Nothing here reads or
-- writes questions, user_question_history, leaderboard_view, Clutch Points,
-- or any HSPT, Math Facts or Geography table. Plan: docs/plans/sat-track.md.
--
--   sat_skills            the 10 Reading and Writing skills, grouped into
--                         4 domains (Math comes in a later migration)
--   sat_questions         the question bank (data_table: an optional table for
--                         data questions, as {title, columns, rows}). Students can read every column
--                         EXCEPT correct_index and explanation: the answer is
--                         only revealed by record_sat_answer, after answering.
--                         Questions are never deleted (set active = false),
--                         so no student can lose points to a removed question.
--   sat_players           who has started SAT prep. The SAT board lists them.
--   sat_history           one row per student per question: first_correct_at
--                         (the points, never cleared) and the review queue
--   sat_answers           one row per answer ever given: correct, seconds,
--                         when, and from which kind of session. Feeds timing
--                         and the weak-skills report.
--   sat_sessions          one row per finished session, display only
--   Both record functions take an optional client id (p_attempt,
--   p_session): a retry after a lost reply is recognised, not logged twice.
--   record_sat_answer     the ONLY way to write sat_history and sat_answers.
--                         It grades on the server and returns the answer.
--   record_sat_session    records a finished session and awards badges
--   sat_leaderboard_view  SAT Points per SAT student, signed-in readers only
--   8 badges              category SAT
--
-- Points: a question pays 10 / 20 / 35 (easy / medium / hard) the first time
-- it is answered correctly, as in HSPT quizzes. Later answers pay nothing new,
-- and nothing ever takes points away.
--
-- Review queue (sat_history.review_stage, review_due_at): a wrong answer puts
-- the question at stage 1, due in 1 day. A correct answer ON OR AFTER the due
-- time moves it on: stage 1 to 2 (due in 3 days), 2 to 3 (due in 7 days), and
-- 3 to 0 (out of the queue). A correct answer before it is due changes
-- nothing. A wrong answer at any stage starts it over at stage 1.
--
-- Additive and safe to re-run: CREATE IF NOT EXISTS, upserts, ON CONFLICT DO
-- NOTHING. Nothing is ever deleted.


-- 1. Skills ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sat_skills (
  skill_key TEXT PRIMARY KEY,
  section   TEXT NOT NULL CHECK (section IN ('rw', 'math')),
  domain    TEXT NOT NULL,
  label     TEXT NOT NULL,
  sort      INT  NOT NULL
);

INSERT INTO sat_skills (skill_key, section, domain, label, sort) VALUES
  ('central_ideas',        'rw', 'info_ideas',      'Central Ideas and Details',        11),
  ('evidence_textual',     'rw', 'info_ideas',      'Command of Evidence: Textual',     12),
  ('evidence_quant',       'rw', 'info_ideas',      'Command of Evidence: Quantitative', 13),
  ('inferences',           'rw', 'info_ideas',      'Inferences',                       14),
  ('words_in_context',     'rw', 'craft_structure', 'Words in Context',                 21),
  ('text_structure',       'rw', 'craft_structure', 'Text Structure and Purpose',       22),
  ('cross_text',           'rw', 'craft_structure', 'Cross-Text Connections',           23),
  ('rhetorical_synthesis', 'rw', 'expression',      'Rhetorical Synthesis',             31),
  ('transitions',          'rw', 'expression',      'Transitions',                      32),
  ('boundaries',           'rw', 'conventions',     'Boundaries',                       41),
  ('form_structure_sense', 'rw', 'conventions',     'Form, Structure, and Sense',       42)
ON CONFLICT (skill_key) DO UPDATE SET
  section = EXCLUDED.section, domain = EXCLUDED.domain, label = EXCLUDED.label, sort = EXCLUDED.sort;

ALTER TABLE sat_skills ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sat_skills_readable" ON sat_skills;
CREATE POLICY "sat_skills_readable" ON sat_skills FOR SELECT TO authenticated USING (TRUE);
REVOKE ALL ON sat_skills FROM anon, authenticated;
GRANT SELECT ON sat_skills TO authenticated;


-- 2. Questions --------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sat_questions (
  id            UUID        PRIMARY KEY,
  content_id    TEXT        NOT NULL UNIQUE,
  skill         TEXT        NOT NULL REFERENCES sat_skills(skill_key),
  difficulty    INT         NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
  passage       TEXT        NOT NULL,
  prompt        TEXT        NOT NULL,
  options       JSONB       NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4),
  correct_index INT         NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation   TEXT        NOT NULL,
  figure_svg    TEXT,
  data_table    JSONB       CHECK (data_table IS NULL OR jsonb_typeof(data_table) = 'object'),
  active        BOOLEAN     NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sat_questions_skill ON sat_questions (skill) WHERE active;

ALTER TABLE sat_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sat_questions_readable" ON sat_questions;
CREATE POLICY "sat_questions_readable" ON sat_questions FOR SELECT TO authenticated USING (TRUE);

-- Column grants: the answer and explanation are not readable directly.
-- A client select must list its columns: select('*') is refused.
REVOKE ALL ON sat_questions FROM anon, authenticated;
GRANT SELECT (id, content_id, skill, difficulty, passage, prompt, options, figure_svg, data_table, active)
  ON sat_questions TO authenticated;


-- 3. Players, history, answers, sessions ----------------------------------

CREATE TABLE IF NOT EXISTS sat_players (
  user_id    UUID        PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sat_history (
  user_id          UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id      UUID        NOT NULL REFERENCES sat_questions(id) ON DELETE RESTRICT,
  times_correct    INT         NOT NULL DEFAULT 0,
  times_wrong      INT         NOT NULL DEFAULT 0,
  first_correct_at TIMESTAMPTZ,
  last_answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  review_stage     INT         NOT NULL DEFAULT 0 CHECK (review_stage BETWEEN 0 AND 3),
  review_due_at    TIMESTAMPTZ,
  PRIMARY KEY (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS sat_history_due ON sat_history (user_id, review_due_at) WHERE review_stage > 0;

CREATE TABLE IF NOT EXISTS sat_answers (
  id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id UUID        NOT NULL REFERENCES sat_questions(id) ON DELETE RESTRICT,
  choice      INT         NOT NULL CHECK (choice BETWEEN 0 AND 3),
  correct     BOOLEAN     NOT NULL,
  ms          INT         NOT NULL CHECK (ms BETWEEN 0 AND 3600000),
  source      TEXT        NOT NULL CHECK (source IN ('domain', 'mixed', 'review', 'weak', 'skill')),
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The id the app gives this answer, so a retry after a lost reply is
  -- recognised instead of logged twice, plus what the first call returned.
  attempt_id      UUID,
  points_earned   INT NOT NULL DEFAULT 0,
  stage_after     INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS sat_answers_user_time ON sat_answers (user_id, answered_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS sat_answers_attempt ON sat_answers (user_id, attempt_id) WHERE attempt_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS sat_sessions (
  id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT        NOT NULL CHECK (kind IN ('domain', 'mixed', 'review', 'weak', 'skill')),
  domain      TEXT,
  total       INT         NOT NULL CHECK (total BETWEEN 1 AND 50),
  correct     INT         NOT NULL CHECK (correct BETWEEN 0 AND 50),
  seconds     INT         NOT NULL CHECK (seconds BETWEEN 0 AND 86400),
  test_pace   BOOLEAN     NOT NULL DEFAULT FALSE,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  session_id  UUID
);

CREATE INDEX IF NOT EXISTS sat_sessions_user_time ON sat_sessions (user_id, finished_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS sat_sessions_once ON sat_sessions (user_id, session_id) WHERE session_id IS NOT NULL;

-- Read policies only: every write goes through the functions below.
ALTER TABLE sat_players  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sat_history  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sat_answers  ENABLE ROW LEVEL SECURITY;
ALTER TABLE sat_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sat_players_select_own" ON sat_players;
CREATE POLICY "sat_players_select_own" ON sat_players FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin));
DROP POLICY IF EXISTS "sat_history_select_own" ON sat_history;
CREATE POLICY "sat_history_select_own" ON sat_history FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin));
DROP POLICY IF EXISTS "sat_answers_select_own" ON sat_answers;
CREATE POLICY "sat_answers_select_own" ON sat_answers FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin));
DROP POLICY IF EXISTS "sat_sessions_select_own" ON sat_sessions;
CREATE POLICY "sat_sessions_select_own" ON sat_sessions FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.is_admin));

REVOKE ALL ON sat_players, sat_history, sat_answers, sat_sessions FROM anon, authenticated;
GRANT SELECT ON sat_players, sat_history, sat_answers, sat_sessions TO authenticated;


-- 4. Answering --------------------------------------------------------------

CREATE OR REPLACE FUNCTION sat_points(p_difficulty INT)
RETURNS INT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_difficulty WHEN 1 THEN 10 WHEN 2 THEN 20 WHEN 3 THEN 35 ELSE 0 END
$$;

-- Grades one answer, records it, moves the review queue, and returns the
-- answer and explanation for the feedback screen.
CREATE OR REPLACE FUNCTION record_sat_answer(
  p_question UUID,
  p_choice   INT,
  p_ms       INT,
  p_source   TEXT,
  p_attempt  UUID DEFAULT NULL
)
RETURNS TABLE (correct BOOLEAN, correct_index INT, explanation TEXT, points_earned INT, review_stage INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid      UUID := auth.uid();
  q        RECORD;
  h        RECORD;
  ok       BOOLEAN;
  ms       INT;
  stage    INT;
  due      TIMESTAMPTZ;
  prev     RECORD;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'record_sat_answer requires a signed-in user';
  END IF;
  IF p_choice IS NULL OR p_choice NOT BETWEEN 0 AND 3 THEN
    RAISE EXCEPTION 'choice must be 0 to 3';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('domain', 'mixed', 'review', 'weak', 'skill') THEN
    RAISE EXCEPTION 'unknown session kind %', p_source;
  END IF;

  SELECT sq.difficulty, sq.correct_index, sq.explanation INTO q
    FROM sat_questions sq WHERE sq.id = p_question AND sq.active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown SAT question %', p_question;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = uid) THEN
    RAISE EXCEPTION 'finish setting up your profile first';
  END IF;

  -- A retry of an answer already recorded: return what the first call
  -- returned and change nothing.
  IF p_attempt IS NOT NULL THEN
    SELECT a.question_id, a.correct, a.points_earned, a.stage_after INTO prev
      FROM sat_answers a WHERE a.user_id = uid AND a.attempt_id = p_attempt;
    IF FOUND THEN
      IF prev.question_id <> p_question THEN
        RAISE EXCEPTION 'attempt id already used for another question';
      END IF;
      correct       := prev.correct;
      correct_index := q.correct_index;
      explanation   := q.explanation;
      points_earned := prev.points_earned;
      review_stage  := prev.stage_after;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  INSERT INTO sat_players (user_id) VALUES (uid) ON CONFLICT (user_id) DO NOTHING;

  ok := (p_choice = q.correct_index);
  ms := LEAST(GREATEST(COALESCE(p_ms, 0), 0), 3600000);

  SELECT sh.first_correct_at, sh.review_stage, sh.review_due_at INTO h
    FROM sat_history sh WHERE sh.user_id = uid AND sh.question_id = p_question
    FOR UPDATE;

  IF NOT ok THEN
    stage := 1;
    due   := now() + INTERVAL '1 day';
  ELSIF FOUND AND h.review_stage > 0 AND h.review_due_at <= now() THEN
    stage := CASE h.review_stage WHEN 1 THEN 2 WHEN 2 THEN 3 ELSE 0 END;
    due   := CASE stage WHEN 2 THEN now() + INTERVAL '3 days'
                        WHEN 3 THEN now() + INTERVAL '7 days' END;
  ELSIF FOUND THEN
    stage := h.review_stage;
    due   := h.review_due_at;
  ELSE
    stage := 0;
    due   := NULL;
  END IF;

  INSERT INTO sat_history AS sh
    (user_id, question_id, times_correct, times_wrong, first_correct_at, last_answered_at, review_stage, review_due_at)
  VALUES
    (uid, p_question,
     CASE WHEN ok THEN 1 ELSE 0 END,
     CASE WHEN ok THEN 0 ELSE 1 END,
     CASE WHEN ok THEN now() END,
     now(), stage, due)
  ON CONFLICT (user_id, question_id) DO UPDATE SET
    times_correct    = sh.times_correct + CASE WHEN ok THEN 1 ELSE 0 END,
    times_wrong      = sh.times_wrong   + CASE WHEN ok THEN 0 ELSE 1 END,
    first_correct_at = COALESCE(sh.first_correct_at, CASE WHEN ok THEN now() END),
    last_answered_at = now(),
    review_stage     = stage,
    review_due_at    = due;

  correct       := ok;
  correct_index := q.correct_index;
  explanation   := q.explanation;
  points_earned := CASE WHEN ok AND (h.first_correct_at IS NULL) THEN sat_points(q.difficulty) ELSE 0 END;
  review_stage  := stage;

  INSERT INTO sat_answers (user_id, question_id, choice, correct, ms, source, attempt_id, points_earned, stage_after)
  VALUES (uid, p_question, p_choice, ok, ms, p_source, p_attempt, points_earned, stage);

  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION record_sat_answer(UUID, INT, INT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_sat_answer(UUID, INT, INT, TEXT, UUID) TO authenticated;

-- Opening the SAT page counts as starting SAT prep, so a new student is on
-- the board (at 0) before their first answer.
CREATE OR REPLACE FUNCTION start_sat()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO sat_players (user_id)
  SELECT auth.uid() WHERE EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid())
  ON CONFLICT (user_id) DO NOTHING
$$;

REVOKE ALL ON FUNCTION start_sat() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION start_sat() TO authenticated;


-- 5. Leaderboard ------------------------------------------------------------

CREATE OR REPLACE VIEW sat_leaderboard_view AS
SELECT
  p.id AS user_id,
  p.display_name,
  p.avatar_color,
  p.avatar_url,
  p.class_code,
  COALESCE(SUM(sat_points(q.difficulty)) FILTER (WHERE h.first_correct_at IS NOT NULL), 0)::INT                     AS points,
  COALESCE(SUM(sat_points(q.difficulty)) FILTER (WHERE h.first_correct_at IS NOT NULL AND s.section = 'rw'), 0)::INT   AS rw_points,
  COALESCE(SUM(sat_points(q.difficulty)) FILTER (WHERE h.first_correct_at IS NOT NULL AND s.section = 'math'), 0)::INT AS math_points,
  COUNT(h.first_correct_at)::INT                                                                                     AS mastered
FROM sat_players sp
JOIN profiles p           ON p.id = sp.user_id
LEFT JOIN sat_history h   ON h.user_id = sp.user_id
LEFT JOIN sat_questions q ON q.id = h.question_id
LEFT JOIN sat_skills s    ON s.skill_key = q.skill
GROUP BY p.id, p.display_name, p.avatar_color, p.avatar_url, p.class_code;

REVOKE ALL ON sat_leaderboard_view FROM anon;
GRANT SELECT ON sat_leaderboard_view TO authenticated;


-- 6. Badges -----------------------------------------------------------------

INSERT INTO achievement_definitions (key, label, icon_emoji, description, rarity, creature, category, lore, threshold) VALUES
('sat_first_session', 'SAT Kickoff', chr(128640), 'Finished your first SAT training session.', 'Common', 'Launchpad Lemur', 'SAT',
 'Ten questions down. The lemur has already started telling people it is basically in college.', 1),
('sat_dom_info_ideas', 'Information and Ideas Mastered', chr(128269), 'Answered every Information and Ideas question correctly at least once.', 'Epic', 'Evidence Owl', 'SAT',
 'It reads the passage, then the question, then the passage again. It has never once picked an answer the text did not support.', 2),
('sat_dom_craft_structure', 'Craft and Structure Mastered', chr(127959), 'Answered every Craft and Structure question correctly at least once.', 'Epic', 'Blueprint Beaver', 'SAT',
 'It does not just read a text. It takes it apart to see how it was built, then puts it back together with no pieces left over.', 3),
('sat_dom_expression', 'Expression of Ideas Mastered', chr(128483), 'Answered every Expression of Ideas question correctly at least once.', 'Epic', 'Segue Swan', 'SAT',
 'However, therefore, meanwhile. The swan glides from one idea to the next without a ripple.', 4),
('sat_dom_conventions', 'Conventions Mastered', chr(9999), 'Answered every Standard English Conventions question correctly at least once.', 'Epic', 'Comma Crocodile', 'SAT',
 'It knows exactly where a comma goes and where a semicolon does not. Run-on sentences cross the river somewhere else.', 5),
('sat_review_3', 'Comeback Kid', chr(128257), 'Did review questions three days in a row.', 'Rare', 'Boomerang Bat', 'SAT',
 'Every question it missed came back. So did the bat, three days running, and this time it caught them.', 6),
('sat_review_7', 'Review Machine', chr(129504), 'Did review questions seven days in a row.', 'Epic', 'Memory Mammoth', 'SAT',
 'A mammoth never forgets. Seven straight days of review, and it is not about to start forgetting now.', 7),
('sat_test_pace_5', 'Beat the Clock', chr(9201), 'Finished five SAT sessions at test pace.', 'Rare', 'Metronome Mantis', 'SAT',
 'Tick, answer, tick, answer. The mantis has found the rhythm of test day and is not letting go of it.', 8)
ON CONFLICT (key) DO UPDATE SET
  label = EXCLUDED.label, icon_emoji = EXCLUDED.icon_emoji, description = EXCLUDED.description,
  rarity = EXCLUDED.rarity, creature = EXCLUDED.creature, category = EXCLUDED.category,
  lore = EXCLUDED.lore, threshold = EXCLUDED.threshold;

-- Gives a student every SAT badge they have earned and do not hold yet.
-- Only ever adds. Returns the keys newly given, for the results screen.
-- A domain badge needs at least 20 active questions in that domain, so a
-- small early bank cannot hand it out for a handful of answers.
-- Review days are counted in San Francisco time.
CREATE OR REPLACE FUNCTION award_sat_badges_for(p_user UUID)
RETURNS TEXT[]
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH dom AS (
    SELECT s.domain,
           COUNT(*) AS total,
           COUNT(h.first_correct_at) AS done
    FROM sat_questions q
    JOIN sat_skills s       ON s.skill_key = q.skill
    LEFT JOIN sat_history h ON h.question_id = q.id AND h.user_id = p_user
    WHERE q.active
    GROUP BY s.domain
  ),
  days AS (
    SELECT DISTINCT (answered_at AT TIME ZONE 'America/Los_Angeles')::DATE AS d
    FROM sat_answers WHERE user_id = p_user AND source = 'review'
  ),
  runs AS (
    SELECT COUNT(*) AS len
    FROM (SELECT d, d - (ROW_NUMBER() OVER (ORDER BY d))::INT AS grp FROM days) x
    GROUP BY grp
  ),
  earned AS (
    SELECT 'sat_first_session' AS k WHERE EXISTS (SELECT 1 FROM sat_sessions WHERE user_id = p_user)
    UNION ALL
    SELECT 'sat_dom_' || domain FROM dom WHERE total >= 20 AND done = total
    UNION ALL
    SELECT 'sat_review_3' WHERE COALESCE((SELECT MAX(len) FROM runs), 0) >= 3
    UNION ALL
    SELECT 'sat_review_7' WHERE COALESCE((SELECT MAX(len) FROM runs), 0) >= 7
    UNION ALL
    SELECT 'sat_test_pace_5' WHERE (SELECT COUNT(*) FROM sat_sessions WHERE user_id = p_user AND test_pace) >= 5
  ),
  ins AS (
    INSERT INTO user_achievements (user_id, achievement_key)
    SELECT p_user, e.k FROM earned e
    WHERE EXISTS (SELECT 1 FROM profiles p WHERE p.id = p_user)
      AND EXISTS (SELECT 1 FROM achievement_definitions d WHERE d.key = e.k)
    ON CONFLICT (user_id, achievement_key) DO NOTHING
    RETURNING achievement_key
  )
  SELECT COALESCE(array_agg(achievement_key ORDER BY achievement_key), ARRAY[]::TEXT[]) FROM ins
$$;

REVOKE ALL ON FUNCTION award_sat_badges_for(UUID) FROM PUBLIC, anon, authenticated;

-- Records a finished session (display only) and returns newly earned badges.
-- Totals are what the client reports, so nothing here affects points.
CREATE OR REPLACE FUNCTION record_sat_session(
  p_kind      TEXT,
  p_domain    TEXT,
  p_total     INT,
  p_correct   INT,
  p_seconds   INT,
  p_test_pace BOOLEAN,
  p_session   UUID DEFAULT NULL
)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'record_sat_session requires a signed-in user';
  END IF;
  -- A retry with the same p_session is not logged twice.
  INSERT INTO sat_sessions (user_id, kind, domain, total, correct, seconds, test_pace, session_id)
  VALUES (uid, p_kind, p_domain, p_total, LEAST(p_correct, p_total),
          LEAST(GREATEST(COALESCE(p_seconds, 0), 0), 86400), COALESCE(p_test_pace, FALSE), p_session)
  ON CONFLICT (user_id, session_id) WHERE session_id IS NOT NULL DO NOTHING;
  RETURN award_sat_badges_for(uid);
END;
$$;

REVOKE ALL ON FUNCTION record_sat_session(TEXT, TEXT, INT, INT, INT, BOOLEAN, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_sat_session(TEXT, TEXT, INT, INT, INT, BOOLEAN, UUID) TO authenticated;


-- 7. Verify -----------------------------------------------------------------
--
-- Expected, right after applying:
--   skills = 11, rw_domains = 4, badge_definitions = 8,
--   answer_hidden_from_students = true, board_readable_by_students = true,
--   board_readable_by_anon = false, record_fn_for_students = true,
--   award_fn_private = true, hspt_untouched = true

SELECT
  (SELECT COUNT(*) FROM sat_skills)                                         AS skills,
  (SELECT COUNT(DISTINCT domain) FROM sat_skills WHERE section = 'rw')      AS rw_domains,
  (SELECT COUNT(*) FROM achievement_definitions WHERE category = 'SAT')     AS badge_definitions,
  NOT has_column_privilege('authenticated', 'sat_questions', 'correct_index', 'SELECT')
    AND NOT has_column_privilege('authenticated', 'sat_questions', 'explanation', 'SELECT')
    AND has_column_privilege('authenticated', 'sat_questions', 'prompt', 'SELECT') AS answer_hidden_from_students,
  has_table_privilege('authenticated', 'sat_leaderboard_view', 'SELECT')    AS board_readable_by_students,
  has_table_privilege('anon', 'sat_leaderboard_view', 'SELECT')             AS board_readable_by_anon,
  has_function_privilege('authenticated', 'record_sat_answer(uuid, integer, integer, text, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'record_sat_answer(uuid, integer, integer, text, uuid)', 'EXECUTE') AS record_fn_for_students,
  NOT has_function_privilege('authenticated', 'award_sat_badges_for(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'award_sat_badges_for(uuid)', 'EXECUTE') AS award_fn_private,
  NOT EXISTS (SELECT 1 FROM information_schema.view_table_usage
              WHERE view_name = 'leaderboard_view' AND table_name LIKE 'sat%') AS hspt_untouched;
