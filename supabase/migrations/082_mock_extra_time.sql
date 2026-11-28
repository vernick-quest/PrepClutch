-- 082 - HSPT mock tests: keep going after time is up
--
-- Until now the clock ended a section: at 0:00 it handed itself in, and an
-- answer that arrived after the 60 s grace was stored but never scored. Now a
-- student can FINISH the section after time is up, and gets two scores:
--
--   score        the TEST-DAY score: the answers they had when the clock hit
--                0:00 (plus the 60 s grace for a slow network). This is the
--                number that predicts the real HSPT, so it stays the headline
--                everywhere (tests grid, profile, retake labels).
--   final_score  the score WITH EXTRA TIME: every answer they finished with.
--                NULL when they handed in before time was up.
--
-- HOW THE TEST-DAY ANSWERS ARE KEPT. The first save or submit that reaches the
-- server after the deadline freezes timed_answers (and stamps time_up_at):
-- inside the grace it freezes the answers that call sent (the page sends one
-- the moment its clock reaches 0:00), past the grace it freezes the last
-- answers the server took in time. Nothing after that can change them.
--
-- WALKING AWAY. A sitting nobody has touched for 30 minutes past its deadline
-- is closed by finish_expired_mock_sections (run whenever a student opens
-- their tests): test-day score from the answers saved in time, extra-time
-- score from anything saved after.
--
-- Rows scored before this migration keep their numbers (final_score NULL, and
-- finish 'late' stays valid). Additive and re-runnable. Text literals are
-- kept free of semicolons, dollar signs and double dashes.


-- 1. Columns -------------------------------------------------------------------

ALTER TABLE mock_section_attempts ADD COLUMN IF NOT EXISTS timed_answers JSONB;
ALTER TABLE mock_section_attempts ADD COLUMN IF NOT EXISTS time_up_at    TIMESTAMPTZ;
ALTER TABLE mock_section_attempts ADD COLUMN IF NOT EXISTS final_score   INT;
ALTER TABLE mock_section_attempts ADD COLUMN IF NOT EXISTS overtime_s    INT;

ALTER TABLE mock_section_attempts DROP CONSTRAINT IF EXISTS mock_section_attempts_finish_check;
ALTER TABLE mock_section_attempts ADD CONSTRAINT mock_section_attempts_finish_check
  CHECK (finish IN ('on_time', 'late', 'expired', 'overtime'));


-- 2. Helpers -------------------------------------------------------------------

-- How long an open sitting past its deadline may sit untouched before it is
-- closed for the student. lib/mock-tests.ts MOCK_IDLE_CLOSE_MIN must agree.
CREATE OR REPLACE FUNCTION mock_idle()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$ SELECT INTERVAL '30 minutes' $$;

-- Closes one open sitting. p_answers NULL = a sitting the student walked away
-- from: score what the server already holds.
CREATE OR REPLACE FUNCTION mock_close(p_attempt UUID, p_answers JSONB, p_flags JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a        mock_section_attempts%ROWTYPE;
  v_final  JSONB;
  v_timed  JSONB;
  v_done   TIMESTAMPTZ;
  v_finish TEXT;
  v_total  INT;
BEGIN
  SELECT * INTO a FROM mock_section_attempts WHERE id = p_attempt FOR UPDATE;
  IF a.submitted_at IS NOT NULL THEN
    RETURN jsonb_build_object('id', a.id, 'score', a.score, 'final_score', a.final_score,
      'overtime_s', a.overtime_s, 'total', a.total, 'late_count', a.late_count, 'finish', a.finish,
      'attempt_no', a.attempt_no, 'already', true);
  END IF;

  IF p_answers IS NULL THEN
    v_final  := a.answers;
    v_done   := COALESCE(a.saved_at, a.started_at);
    v_finish := 'expired';
  ELSE
    v_final  := mock_clean_answers(a.test, a.section, p_answers);
    v_done   := now();
    v_finish := CASE WHEN now() <= a.deadline_at + mock_grace() THEN 'on_time' ELSE 'overtime' END;
  END IF;

  -- The test-day answers: frozen already, or (no call has come in since the
  -- deadline) the answers sent now if still inside the grace, else the last
  -- ones the server took in time.
  v_timed := CASE
    WHEN a.time_up_at IS NOT NULL THEN COALESCE(a.timed_answers, '{}'::JSONB)
    WHEN p_answers IS NOT NULL AND now() <= a.deadline_at + mock_grace() THEN v_final
    ELSE a.answers
  END;

  SELECT COUNT(*)::INT INTO v_total FROM mock_questions WHERE test = a.test AND section = a.section;

  UPDATE mock_section_attempts SET
    answers       = v_final,
    timed_answers = v_timed,
    time_up_at    = COALESCE(a.time_up_at, CASE WHEN v_done > a.deadline_at THEN now() END),
    flags         = CASE WHEN p_flags IS NULL THEN a.flags ELSE mock_clean_flags(a.test, a.section, p_flags) END,
    late_answers  = NULL,
    late_count    = NULL,
    finish        = v_finish,
    submitted_at  = now(),
    score         = mock_score(a.test, a.section, v_timed),
    final_score   = CASE WHEN v_done > a.deadline_at THEN mock_score(a.test, a.section, v_final) END,
    overtime_s    = GREATEST(0, CEIL(EXTRACT(EPOCH FROM (v_done - a.deadline_at))))::INT,
    total         = v_total,
    time_used_s   = LEAST(
                      GREATEST(0, CEIL(EXTRACT(EPOCH FROM (LEAST(now(), a.deadline_at) - a.started_at))))::INT,
                      mock_section_seconds(a.section))
  WHERE id = a.id
  RETURNING * INTO a;

  RETURN jsonb_build_object('id', a.id, 'score', a.score, 'final_score', a.final_score,
    'overtime_s', a.overtime_s, 'total', a.total, 'late_count', a.late_count, 'finish', a.finish,
    'attempt_no', a.attempt_no, 'already', false);
END;
$$;


-- 3. What students call --------------------------------------------------------

-- Closes the caller's sittings that are past their deadline AND untouched for
-- mock_idle(). One still being worked on in extra time is left open.
CREATE OR REPLACE FUNCTION finish_expired_mock_sections()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  r     RECORD;
  n     INT := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  FOR r IN
    SELECT id FROM mock_section_attempts
    WHERE user_id = v_uid AND submitted_at IS NULL
      AND now() > deadline_at + mock_grace()
      AND now() > GREATEST(deadline_at, COALESCE(saved_at, started_at)) + mock_idle()
  LOOP
    PERFORM mock_close(r.id, NULL, NULL);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

-- Autosave, accepted at any time while the sitting is open. The first save
-- after the deadline freezes the test-day answers (see the top of this file).
CREATE OR REPLACE FUNCTION save_mock_answers(p_attempt UUID, p_answers JSONB, p_flags JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    UUID := auth.uid();
  a        mock_section_attempts%ROWTYPE;
  v_ans    JSONB;
  v_freeze BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  SELECT * INTO a FROM mock_section_attempts WHERE id = p_attempt AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown mock attempt'; END IF;
  IF a.submitted_at IS NOT NULL THEN
    RETURN jsonb_build_object('saved', false, 'submitted', true, 'server_now', now());
  END IF;
  v_ans    := mock_clean_answers(a.test, a.section, p_answers);
  v_freeze := a.time_up_at IS NULL AND now() > a.deadline_at;
  UPDATE mock_section_attempts SET
    timed_answers = CASE
                      WHEN NOT v_freeze THEN a.timed_answers
                      WHEN now() <= a.deadline_at + mock_grace() THEN v_ans
                      ELSE a.answers
                    END,
    time_up_at    = CASE WHEN v_freeze THEN now() ELSE a.time_up_at END,
    answers       = v_ans,
    flags         = mock_clean_flags(a.test, a.section, p_flags),
    saved_at      = now()
  WHERE id = a.id;
  RETURN jsonb_build_object('saved', true, 'submitted', false,
    'overtime', now() > a.deadline_at, 'server_now', now());
END;
$$;


-- 4. Privileges ----------------------------------------------------------------
-- CREATE OR REPLACE keeps the grants 076 set. The new helper: nobody.

REVOKE ALL ON FUNCTION mock_idle() FROM PUBLIC, anon, authenticated;


-- Expected (one row):
--   new_columns 4 | overtime_allowed true | helpers 7 | helpers_callable_by_students 0
--   entry_points_callable_by_anon 0 | entry_points_callable_by_students 7
--   attempts_writable_by_students false
SELECT
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public'
     AND table_name = 'mock_section_attempts'
     AND column_name IN ('timed_answers', 'time_up_at', 'final_score', 'overtime_s'))             AS new_columns,
  (SELECT pg_get_constraintdef(oid) LIKE '%overtime%' FROM pg_constraint
     WHERE conname = 'mock_section_attempts_finish_check')                                         AS overtime_allowed,
  (SELECT COUNT(*) FROM pg_proc WHERE proname IN ('mock_section_seconds', 'mock_grace', 'mock_idle',
     'mock_clean_answers', 'mock_clean_flags', 'mock_score', 'mock_close'))                        AS helpers,
  (SELECT COUNT(*) FROM pg_proc WHERE proname IN ('mock_section_seconds', 'mock_grace', 'mock_idle',
     'mock_clean_answers', 'mock_clean_flags', 'mock_score', 'mock_close')
     AND has_function_privilege('authenticated', oid, 'EXECUTE'))                                  AS helpers_callable_by_students,
  (SELECT COUNT(*) FROM pg_proc WHERE proname IN ('mock_catalog', 'finish_expired_mock_sections',
     'start_mock_section', 'get_mock_section', 'save_mock_answers', 'submit_mock_section', 'get_mock_review')
     AND has_function_privilege('anon', oid, 'EXECUTE'))                                           AS entry_points_callable_by_anon,
  (SELECT COUNT(*) FROM pg_proc WHERE proname IN ('mock_catalog', 'finish_expired_mock_sections',
     'start_mock_section', 'get_mock_section', 'save_mock_answers', 'submit_mock_section', 'get_mock_review')
     AND has_function_privilege('authenticated', oid, 'EXECUTE'))                                  AS entry_points_callable_by_students,
  (has_table_privilege('authenticated', 'mock_section_attempts', 'INSERT')
     OR has_table_privilege('authenticated', 'mock_section_attempts', 'UPDATE'))                   AS attempts_writable_by_students;
