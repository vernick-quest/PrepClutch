-- 083 - HSPT mock tests: extended time (a testing accommodation)
--
-- Some students are approved for extended time on the real HSPT, most often
-- time and a half. They set it on their profile (standard, 1.5x or 2x) and
-- every practice test section they START from then on runs on their clock:
-- Verbal 16 minutes becomes 24 at 1.5x. The moment time is up, the test-day
-- score and the extra-time score (082) all count from THEIR deadline, so a
-- student with an accommodation is never shown as late for time they are
-- entitled to.
--
-- PRIVATE. The setting lives in its own table that only the student can read,
-- not on profiles (which every signed-in user can read), because it can hint
-- at a learning accommodation. Admins see it only on a sitting (time_factor),
-- through the attempts policy 076 already has.
--
-- The factor is copied onto each sitting when it starts, so changing the
-- setting never moves the clock of a sitting already running, and every
-- result says which clock it was taken on. Sittings from before this
-- migration are standard time (1).
--
-- Also fixes mock_close capping time used at the standard section time.
--
-- Additive and re-runnable. Text literals are kept free of semicolons,
-- dollar signs and double dashes.


-- 1. The setting and the sitting's copy of it ----------------------------------

CREATE TABLE IF NOT EXISTS mock_settings (
  user_id     UUID         PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  time_factor NUMERIC(3,2) NOT NULL DEFAULT 1 CHECK (time_factor IN (1, 1.5, 2)),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

ALTER TABLE mock_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mock_settings_select_own" ON mock_settings;
CREATE POLICY "mock_settings_select_own" ON mock_settings FOR SELECT
  USING (auth.uid() = user_id);

-- Read-only to students: the toggle saves through set_mock_time_factor.
REVOKE ALL ON mock_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON mock_settings TO authenticated;

ALTER TABLE mock_section_attempts ADD COLUMN IF NOT EXISTS time_factor NUMERIC(3,2) NOT NULL DEFAULT 1;

DO $$ BEGIN
  ALTER TABLE mock_section_attempts
    ADD CONSTRAINT mock_section_attempts_time_factor_check CHECK (time_factor IN (1, 1.5, 2));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- 2. What the profile toggle calls ---------------------------------------------

CREATE OR REPLACE FUNCTION set_mock_time_factor(p_factor NUMERIC)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF p_factor IS NULL OR p_factor NOT IN (1, 1.5, 2) THEN
    RAISE EXCEPTION 'extended time must be 1, 1.5 or 2';
  END IF;
  INSERT INTO mock_settings (user_id, time_factor, updated_at)
  VALUES (v_uid, p_factor, now())
  ON CONFLICT (user_id) DO UPDATE SET time_factor = EXCLUDED.time_factor, updated_at = now();
  RETURN p_factor;
END;
$$;


-- 3. Starting a section uses the student's clock -------------------------------

-- Starts the section's clock, or returns the sitting already open (resuming
-- never restarts the clock). A section already submitted needs p_retake, so a
-- stale page cannot start a retake by accident.
CREATE OR REPLACE FUNCTION start_mock_section(p_test INT, p_section TEXT, p_retake BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_n    INT;
  v_last INT;
  v_factor NUMERIC;
  a      mock_section_attempts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF mock_section_seconds(p_section) IS NULL OR p_test IS NULL OR p_test NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'unknown mock section';
  END IF;
  SELECT COUNT(*) INTO v_n FROM mock_questions WHERE test = p_test AND section = p_section;
  IF v_n = 0 THEN RAISE EXCEPTION 'mock section not available yet'; END IF;

  -- One start at a time per student and section (a double tap).
  PERFORM pg_advisory_xact_lock(hashtext('mock:' || v_uid::TEXT || ':' || p_test::TEXT || ':' || p_section));
  PERFORM finish_expired_mock_sections();

  SELECT * INTO a FROM mock_section_attempts
  WHERE user_id = v_uid AND test = p_test AND section = p_section AND submitted_at IS NULL;
  IF FOUND THEN
    RETURN to_jsonb(a) || jsonb_build_object('resumed', true, 'server_now', now());
  END IF;

  SELECT MAX(attempt_no) INTO v_last FROM mock_section_attempts
  WHERE user_id = v_uid AND test = p_test AND section = p_section;
  IF v_last IS NOT NULL AND NOT COALESCE(p_retake, false) THEN
    RAISE EXCEPTION 'mock section already submitted';
  END IF;

  -- The student's clock, copied onto the sitting: changing the setting later
  -- never moves the deadline of a sitting already running.
  SELECT time_factor INTO v_factor FROM mock_settings WHERE user_id = v_uid;
  v_factor := COALESCE(v_factor, 1);

  INSERT INTO mock_section_attempts (user_id, test, section, attempt_no, started_at, deadline_at, total, time_factor)
  VALUES (v_uid, p_test, p_section, COALESCE(v_last, 0) + 1, now(),
          now() + make_interval(secs => (mock_section_seconds(p_section) * v_factor)::DOUBLE PRECISION), v_n, v_factor)
  RETURNING * INTO a;
  RETURN to_jsonb(a) || jsonb_build_object('resumed', false, 'server_now', now());
END;
$$;


-- 4. Time used is capped at THIS sitting's time, not the standard time ---------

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
                      CEIL(EXTRACT(EPOCH FROM (a.deadline_at - a.started_at)))::INT)
  WHERE id = a.id
  RETURNING * INTO a;

  RETURN jsonb_build_object('id', a.id, 'score', a.score, 'final_score', a.final_score,
    'overtime_s', a.overtime_s, 'total', a.total, 'late_count', a.late_count, 'finish', a.finish,
    'attempt_no', a.attempt_no, 'already', false);
END;
$$;


-- 5. Privileges ----------------------------------------------------------------
-- CREATE OR REPLACE keeps the grants 076 set. The new entry point: signed-in
-- students only.

REVOKE ALL ON FUNCTION set_mock_time_factor(NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_mock_time_factor(NUMERIC) TO authenticated;


-- Expected (one row):
--   settings_table true | settings_private true | settings_writable_by_students false
--   sitting_column true | start_uses_factor true | close_cap_fixed true
--   setter_callable_by_students true | setter_callable_by_anon false | sittings_all_standard true
SELECT
  (to_regclass('public.mock_settings') IS NOT NULL)                                                AS settings_table,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.mock_settings'::regclass)
     AND NOT has_table_privilege('anon', 'mock_settings', 'SELECT')                                AS settings_private,
  (has_table_privilege('authenticated', 'mock_settings', 'INSERT')
     OR has_table_privilege('authenticated', 'mock_settings', 'UPDATE'))                           AS settings_writable_by_students,
  (SELECT COUNT(*) = 1 FROM information_schema.columns WHERE table_schema = 'public'
     AND table_name = 'mock_section_attempts' AND column_name = 'time_factor')                     AS sitting_column,
  (SELECT pg_get_functiondef(oid) LIKE '%v_n, v_factor)%' FROM pg_proc
     WHERE proname = 'start_mock_section')                                                         AS start_uses_factor,
  (SELECT pg_get_functiondef(oid) NOT LIKE '%mock_section_seconds(a.section)%' FROM pg_proc
     WHERE proname = 'mock_close')                                                                 AS close_cap_fixed,
  (SELECT has_function_privilege('authenticated', oid, 'EXECUTE') FROM pg_proc
     WHERE proname = 'set_mock_time_factor')                                                       AS setter_callable_by_students,
  (SELECT has_function_privilege('anon', oid, 'EXECUTE') FROM pg_proc
     WHERE proname = 'set_mock_time_factor')                                                       AS setter_callable_by_anon,
  (SELECT COUNT(*) = COUNT(*) FILTER (WHERE time_factor = 1) FROM mock_section_attempts)           AS sittings_all_standard;
