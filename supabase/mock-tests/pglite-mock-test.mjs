// PGlite run of migrations 076 (HSPT mock tests: schema), 082 (keep going
// after time is up) and 083 (extended time) plus the fixture's content
// migration, each applied twice, against a stub of the Supabase
// schema (auth.users, auth.uid(), profiles with is_admin, roles anon and
// authenticated, and Supabase's default grants to both on every new table
// and function, which 076 must take back).
//
// PGlite is not a dependency of the app. Install it OUTSIDE the repo:
//
//   mkdir /tmp/geo-pglite && cd /tmp/geo-pglite && npm i @electric-sql/pglite@0.2
//   cp <repo>/supabase/mock-tests/pglite-mock-test.mjs run-mock.mjs
//   REPO=<repo> node run-mock.mjs
//
// The fixture migration is generated fresh by
//   node supabase/mock-tests/build.mts --fixture --out <tmp>
// so this also proves the generator's SQL runs. Covers: both migrations
// idempotent with their verification rows as commented; the key hidden before
// submit (no table, column or RPC path) and returned after; scoring from the
// key, with junk answers dropped; the clock (082: the answers held at 0:00
// frozen as the test-day score, extra-time answers scored separately, a
// sitting left untouched past its deadline closed, one still being worked on
// left open); extended time (083: a private per-student setting, copied onto
// each sitting at start, the deadline and time-up counted from it); retakes labelled; RLS (own
// attempts, admins all, anon nothing); privileges; nothing written to
// user_question_history or quiz_attempts. Expected numbers come from the
// fixture JSON and lib/mock-tests.ts, never typed in.
import { PGlite } from '@electric-sql/pglite'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const REPO = process.env.REPO ?? '/Users/robert/PrepClutch'
const read = f => fs.readFileSync(`${REPO}/supabase/migrations/${f}`, 'utf8')
// SQL076=<file> runs a mutated copy (to prove these checks can fail).
const SQL076 = process.env.SQL076 ? fs.readFileSync(process.env.SQL076, 'utf8') : read('076_mock_tests.sql')
const SQL082 = process.env.SQL082 ? fs.readFileSync(process.env.SQL082, 'utf8') : read('082_mock_extra_time.sql')
const SQL083 = process.env.SQL083 ? fs.readFileSync(process.env.SQL083, 'utf8') : read('083_mock_extended_time.sql')
const fxOut = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mock-fx-')), 'fixture.sql')
execFileSync(process.execPath, ['--no-warnings', `${REPO}/supabase/mock-tests/build.mts`, '--fixture', '--out', fxOut], { stdio: 'pipe' })
const SQLFX = fs.readFileSync(fxOut, 'utf8')
const lib = await import(`${REPO}/lib/mock-tests.ts`)
const FX = Object.fromEntries(lib.MOCK_SECTIONS.map(s =>
  [s, JSON.parse(fs.readFileSync(`${REPO}/supabase/mock-tests/fixtures/test1/${s}.json`, 'utf8'))]))
const uuid = s => { const h = crypto.createHash('md5').update(s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` }

const A = '11111111-1111-1111-1111-111111111111'   // student
const B = '22222222-2222-2222-2222-222222222222'   // student
const D = '44444444-4444-4444-4444-444444444444'   // admin

let fails = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  ' + extra : ''}`); if (!ok) fails++ }

const db = new PGlite()
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated;
  GRANT USAGE ON SCHEMA public TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
  CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  CREATE TABLE profiles(id uuid primary key references auth.users(id), display_name text, is_admin boolean not null default false);
  ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
  CREATE POLICY p ON profiles FOR SELECT USING (true);
  GRANT SELECT ON profiles TO authenticated;
  -- The practice bank's history and attempts, to prove mocks never touch them.
  CREATE TABLE user_question_history(user_id uuid, question_id uuid, times_correct int, times_wrong int);
  CREATE TABLE quiz_attempts(id uuid primary key default gen_random_uuid(), user_id uuid, score int);
  INSERT INTO auth.users VALUES ('${A}'), ('${B}'), ('${D}');
  INSERT INTO profiles VALUES ('${A}','Ana',false), ('${B}','Ben',false), ('${D}','Dee',true);
  INSERT INTO user_question_history VALUES ('${A}', gen_random_uuid(), 1, 0);
  INSERT INTO quiz_attempts(user_id, score) VALUES ('${A}', 7);
`)
const as = async (uid, role = 'authenticated') => {
  await db.exec(`RESET ROLE; SELECT set_config('t.uid', '${uid ?? ''}', false); SET ROLE ${role}`)
}
const su = () => db.exec(`RESET ROLE; SELECT set_config('t.uid', '', false)`)
const q = async (uid, sql, params = [], role = 'authenticated') => {
  await as(uid, role); try { return (await db.query(sql, params)).rows } finally { await su() }
}
const refused = async (uid, sql, params = [], role = 'authenticated') => {
  try { await q(uid, sql, params, role); return '' } catch (e) { return e.message || 'error' }
}
const rpc = async (uid, fn, args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ')
  return (await q(uid, `SELECT ${fn}(${ph}) AS r`, args))[0].r
}
const verification = res => res.filter(x => x.rows.length).at(-1).rows[0]
const expectedComment = sql => {
  const lines = sql.split('\n'); const i = lines.findIndex(l => l.startsWith('-- Expected'))
  const out = {}
  for (const l of lines.slice(i + 1).filter(l => l.startsWith('--   '))) {
    for (const part of l.slice(5).split('|')) {
      const m = part.trim().match(/^(\S+) (\S+)$/)
      if (m) out[m[1]] = m[2]
    }
  }
  return out
}

// ── 1. 076, twice ────────────────────────────────────────────────────────────
let r = await db.exec('BEGIN;\n' + SQL076 + '\nCOMMIT;')
const v076 = verification(r)
console.log('076 verification:', JSON.stringify(v076))
const want076 = {
  tables: 3, rls_on: 3, policies: 1, entry_points: 7, helpers: 6,
  questions_readable_by_students: false, key_readable_by_students: false, attempts_writable_by_students: false,
  attempts_readable_by_anon: false, entry_points_callable_by_anon: 0, entry_points_callable_by_students: 7,
  helpers_callable_by_students: 0,
}
check('076: verification row as commented', Object.entries(want076).every(([k, v]) => (typeof v === 'number' ? Number(v076[k]) === v : v076[k] === v)))
const c076 = expectedComment(SQL076)
check('076: the comment above the SELECT says the same', Object.entries(want076).every(([k, v]) => c076[k] === String(v)), JSON.stringify(c076))
r = await db.exec('BEGIN;\n' + SQL076 + '\nCOMMIT;')
check('076: re-run gives the identical verification', JSON.stringify(verification(r)) === JSON.stringify(v076))
check('076: mock_section_seconds = lib MOCK_SECTION_SPEC', (await Promise.all(lib.MOCK_SECTIONS.map(async s =>
  Number((await db.query('SELECT mock_section_seconds($1) AS n', [s])).rows[0].n) === lib.MOCK_SECTION_SPEC[s].minutes * 60))).every(Boolean))
check('076: mock_grace = lib MOCK_GRACE_S', Number((await db.query(`SELECT EXTRACT(EPOCH FROM mock_grace()) AS n`)).rows[0].n) === lib.MOCK_GRACE_S)

// ── 1b. 082, twice ───────────────────────────────────────────────────────────
r = await db.exec('BEGIN;\n' + SQL082 + '\nCOMMIT;')
const v082 = verification(r)
console.log('082 verification:', JSON.stringify(v082))
const want082 = {
  new_columns: 4, overtime_allowed: true, helpers: 7, helpers_callable_by_students: 0,
  entry_points_callable_by_anon: 0, entry_points_callable_by_students: 7, attempts_writable_by_students: false,
}
check('082: verification row as commented', Object.entries(want082).every(([k, v]) => (typeof v === 'number' ? Number(v082[k]) === v : v082[k] === v)), JSON.stringify(v082))
const c082 = expectedComment(SQL082)
check('082: the comment above the SELECT says the same', Object.entries(want082).every(([k, v]) => c082[k] === String(v)), JSON.stringify(c082))
r = await db.exec('BEGIN;\n' + SQL082 + '\nCOMMIT;')
check('082: re-run gives the identical verification', JSON.stringify(verification(r)) === JSON.stringify(v082))
check('082: mock_idle = lib MOCK_IDLE_CLOSE_MIN', Number((await db.query(`SELECT EXTRACT(EPOCH FROM mock_idle()) AS n`)).rows[0].n) === lib.MOCK_IDLE_CLOSE_MIN * 60)
check('082: pure ASCII (the SQL editor paste)', !/[^\x00-\x7f]/.test(SQL082))

// ── 1c. 083, twice ───────────────────────────────────────────────────────────
r = await db.exec('BEGIN;\n' + SQL083 + '\nCOMMIT;')
const v083 = verification(r)
console.log('083 verification:', JSON.stringify(v083))
const want083 = {
  settings_table: true, settings_private: true, settings_writable_by_students: false,
  sitting_column: true, start_uses_factor: true, close_cap_fixed: true,
  setter_callable_by_students: true, setter_callable_by_anon: false, sittings_all_standard: true,
}
check('083: verification row as commented', Object.entries(want083).every(([k, v]) => v083[k] === v), JSON.stringify(v083))
const c083 = expectedComment(SQL083)
check('083: the comment above the SELECT says the same', Object.entries(want083).every(([k, v]) => c083[k] === String(v)), JSON.stringify(c083))
r = await db.exec('BEGIN;\n' + SQL083 + '\nCOMMIT;')
check('083: re-run gives the identical verification', JSON.stringify(verification(r)) === JSON.stringify(v083))
check('083: pure ASCII (the SQL editor paste)', !/[^\x00-\x7f]/.test(SQL083))
check('083: factors = lib MOCK_TIME_FACTORS', (await Promise.all(lib.MOCK_TIME_FACTORS.map(async f =>
  !(await refused(A, 'SELECT set_mock_time_factor($1)', [f]))))).every(Boolean)
  && /must be 1, 1.5 or 2/.test(await refused(A, 'SELECT set_mock_time_factor($1)', [1.25])))
await db.query('DELETE FROM mock_settings')
check('before content: catalogue is empty (UI says "Coming soon")', (await q(A, 'SELECT * FROM mock_catalog()')).length === 0)
check('before content: start refused', /not available/.test(await refused(A, 'SELECT start_mock_section(1, $1)', ['verbal'])))

// ── 2. Fixture content, twice ────────────────────────────────────────────────
r = await db.exec(SQLFX)
const vfx = verification(r)
const cfx = expectedComment(SQLFX)
console.log('fixture verification:', JSON.stringify(vfx))
check('fixture: counts and text_md5 match the comment (built from the JSON)',
  lib.MOCK_SECTIONS.every(s => Number(vfx[s]) === FX[s].questions.length && cfx[s] === String(FX[s].questions.length))
  && Number(vfx.passages) === FX.reading.passages.length && vfx.text_md5 === cfx.text_md5, JSON.stringify(cfx))
r = await db.exec(SQLFX)
check('fixture: re-run gives the identical verification', JSON.stringify(verification(r)) === JSON.stringify(vfx))
{
  // A question this test no longer has is removed by the next run.
  await db.query(`INSERT INTO mock_questions (id, content_id, test, section, seq, subtype, difficulty, prompt, options, correct_index, explanation)
    VALUES (md5('t1-verbal-099')::UUID, 't1-verbal-099', 1, 'verbal', 99, 'synonym', 1, 'x', '["a","b","c","d"]', 0, 'x')`)
  r = await db.exec(SQLFX)
  check('fixture: a stale row is removed on re-run', JSON.stringify(verification(r)) === JSON.stringify(vfx))
}
const texts = (await db.query(`SELECT content_id, prompt, options, figure_svg FROM mock_questions`)).rows
const byId = new Map(texts.map(t => [t.content_id, t]))
check('fixture: UTF-8 text intact (×, −, $, quotes, newlines, SVG)', lib.MOCK_SECTIONS.every(s => FX[s].questions.every(x => {
  const t = byId.get(x.id); return t && t.prompt === x.prompt && JSON.stringify(t.options) === JSON.stringify(x.options) && (t.figure_svg ?? undefined) === x.figure_svg
})))
const cat = await q(A, 'SELECT * FROM mock_catalog()')
check('catalogue: one row per fixture section with its count', cat.length === 5 && cat.every(c => c.test === 1 && c.questions === FX[c.section].questions.length))

// ── 3. Privileges and the hidden key ─────────────────────────────────────────
check('anon: cannot read mock_questions', /permission denied/.test(await refused(null, 'SELECT * FROM mock_questions', [], 'anon')))
check('anon: cannot read attempts', /permission denied/.test(await refused(null, 'SELECT * FROM mock_section_attempts', [], 'anon')))
check('anon: cannot call the catalogue or start', /permission denied/.test(await refused(null, 'SELECT * FROM mock_catalog()', [], 'anon'))
  && /permission denied/.test(await refused(null, "SELECT start_mock_section(1, 'verbal')", [], 'anon')))
check('student: cannot read mock_questions', /permission denied/.test(await refused(A, 'SELECT correct_index FROM mock_questions')))
check('student: cannot read mock_passages', /permission denied/.test(await refused(A, 'SELECT * FROM mock_passages')))
check('student: cannot call the scoring helpers', /permission denied/.test(await refused(A, "SELECT mock_score(1, 'verbal', '{}')"))
  && /permission denied/.test(await refused(A, "SELECT mock_close(gen_random_uuid(), '{}', '[]')")))
check('student: cannot insert or update attempts directly',
  /permission denied/.test(await refused(A, `INSERT INTO mock_section_attempts (user_id, test, section, attempt_no, deadline_at) VALUES ('${A}', 1, 'verbal', 1, now())`))
  && /permission denied/.test(await refused(A, `UPDATE mock_section_attempts SET score = 99`)))
check('student: questions refused before starting the section', /start the section first/.test(await refused(A, "SELECT get_mock_section(1, 'verbal')")))

// ── 4. A sitting, on time ────────────────────────────────────────────────────
const V = FX.verbal.questions
const a1 = await rpc(A, 'start_mock_section', [1, 'verbal'])
const startedAt = new Date(a1.started_at).getTime(), deadline = new Date(a1.deadline_at).getTime()
check('start: attempt 1, deadline = start + 16 min, total = fixture count',
  a1.attempt_no === 1 && deadline - startedAt === 16 * 60_000 && a1.total === V.length && a1.resumed === false && a1.submitted_at === null)
const again = await rpc(A, 'start_mock_section', [1, 'verbal'])
check('start again while open: resumes the same sitting, clock not restarted', again.id === a1.id && again.started_at === a1.started_at && again.resumed === true)
const sec = await rpc(A, 'get_mock_section', [1, 'verbal'])
check('questions: all of them, in order, no key or explanation anywhere',
  sec.questions.length === V.length && sec.questions.every((x, i) => x.seq === i + 1 && x.id === uuid(V[i].id))
  && !JSON.stringify(sec).includes('correct_index') && !JSON.stringify(sec).includes('explanation')
  && !V.some(x => JSON.stringify(sec).includes(x.explanation.slice(0, 30))))
check('review: refused while the sitting is open', /review not available/.test(await refused(A, 'SELECT get_mock_review($1)', [a1.id])))

// Answers: first half right, then wrong ones, one skipped, plus junk.
const pick = {}
V.forEach((x, i) => { if (i === 2) return; pick[uuid(x.id)] = i < 4 ? x.correct_index : (x.correct_index + 1) % x.options.length })
const expectScore = V.filter((x, i) => i !== 2 && i < 4).length
const junk = { ...pick, [uuid('t1-math-001')]: 0, 'not-a-question': 1, [uuid(V[2].id)]: 7 }
const saved = await rpc(A, 'save_mock_answers', [a1.id, JSON.stringify(junk), JSON.stringify([uuid(V[1].id), 'nope'])])
const row1 = (await q(A, 'SELECT answers, flags FROM mock_section_attempts WHERE id = $1', [a1.id]))[0]
check('autosave: accepted, junk dropped (other section, unknown id, out-of-range choice)', saved.saved === true
  && JSON.stringify(Object.keys(row1.answers).sort()) === JSON.stringify(Object.keys(pick).sort())
  && JSON.stringify(row1.flags) === JSON.stringify([uuid(V[1].id)]))
const sub = await rpc(A, 'submit_mock_section', [a1.id, JSON.stringify({ ...junk, [uuid(V[3].id)]: '1' }), JSON.stringify([uuid(V[1].id)])])
const scoreWithStringDropped = expectScore - 1   // the string "1" for V[3] is dropped, so it counts as unanswered
check(`submit: scored on the server from the key (${scoreWithStringDropped}/${V.length})`, sub.score === scoreWithStringDropped && sub.total === V.length && sub.finish === 'on_time' && sub.late_count === null
  && sub.final_score === null && sub.overtime_s === 0)
const sub2 = await rpc(A, 'submit_mock_section', [a1.id, JSON.stringify(Object.fromEntries(V.map(x => [uuid(x.id), x.correct_index]))), '[]'])
check('submit twice: the second returns the first result, nothing re-scored', sub2.already === true && sub2.score === sub.score)
const rev = await rpc(A, 'get_mock_review', [a1.id])
check('review after submit: every key and explanation, matching the fixture',
  rev.questions.length === V.length && rev.questions.every((x, i) => x.correct_index === V[i].correct_index && x.explanation === V[i].explanation)
  && rev.attempt.score === sub.score)
check('time used: recorded and within the limit', rev.attempt.time_used_s >= 0 && rev.attempt.time_used_s <= 16 * 60)
check('save after submit: refused politely', (await rpc(A, 'save_mock_answers', [a1.id, '{}', '[]'])).submitted === true)

// ── 5. Retakes ───────────────────────────────────────────────────────────────
check('retake: refused without p_retake (a stale page cannot start one)', /already submitted/.test(await refused(A, "SELECT start_mock_section(1, 'verbal')")))
const a2 = await rpc(A, 'start_mock_section', [1, 'verbal', true])
check('retake: attempt 2, a fresh clock', a2.attempt_no === 2 && a2.id !== a1.id && a2.submitted_at === null)
await rpc(A, 'submit_mock_section', [a2.id, JSON.stringify(Object.fromEntries(V.map(x => [uuid(x.id), x.correct_index]))), '[]'])
const mine = await q(A, 'SELECT attempt_no, score FROM mock_section_attempts WHERE test = 1 AND section = $1 ORDER BY attempt_no', ['verbal'])
check('retake: both kept, attempt 1 still the official score', mine.length === 2 && mine[0].score === sub.score && mine[1].score === V.length
  && lib.officialAttempts(await q(A, 'SELECT * FROM mock_section_attempts')).get('1:verbal').attempt_no === 1)
check('retake: labels', lib.attemptLabel({ attempt_no: 1 }) === 'Official attempt' && lib.attemptLabel({ attempt_no: 2 }) === 'Retake 1 (practice)')

// ── 6. The clock (082: keep going after time is up) ─────────────────────────
const L = FX.language.questions
const ans = n => Object.fromEntries(L.slice(0, n).map(x => [uuid(x.id), x.correct_index]))
const allRight = ans(L.length)
// Moves a sitting's clock so its deadline was `secondsPastDeadline` ago. A
// save already made moves with it, to just before the deadline.
const shift = async (id, secondsPastDeadline) => db.query(
  `UPDATE mock_section_attempts SET started_at = now() - make_interval(secs => mock_section_seconds(section) + $2),
     deadline_at = now() - make_interval(secs => $2),
     saved_at = CASE WHEN saved_at IS NULL THEN NULL ELSE now() - make_interval(secs => $2 + 1) END WHERE id = $1`, [id, secondsPastDeadline])
const rowOf = async (uid, id) => (await q(uid, 'SELECT * FROM mock_section_attempts WHERE id = $1', [id]))[0]
const same = (x, y) => JSON.stringify(Object.entries(x ?? {}).sort()) === JSON.stringify(Object.entries(y ?? {}).sort())
{
  // Handed in just after 0:00, inside the grace, nothing changed since: all of it is the test-day score.
  const b = await rpc(B, 'start_mock_section', [1, 'language'])
  await shift(b.id, lib.MOCK_GRACE_S - 20)
  const s = await rpc(B, 'submit_mock_section', [b.id, JSON.stringify(allRight), '[]'])
  check(`clock: submitted ${lib.MOCK_GRACE_S - 20}s after 0 (inside the grace) counts in full`, s.score === L.length && s.finish === 'on_time')
  const t = await rowOf(B, b.id)
  check('clock: time used capped at the section limit', t.time_used_s === 25 * 60)
  check('clock: a few seconds over with nothing gained is not shown as extra time', lib.extraTime(t) === null && t.final_score === L.length)
}
{
  // The page saves at 0:00 (the checkpoint), then the student keeps going.
  const b = await rpc(B, 'start_mock_section', [1, 'language', true])
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(ans(2)), '[]'])
  let row = await rowOf(B, b.id)
  check('clock: a save before 0:00 freezes nothing', row.time_up_at === null && row.timed_answers === null)
  await shift(b.id, 3)
  const cp = await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(ans(3)), '[]'])
  row = await rowOf(B, b.id)
  check('clock: the first save after 0:00 (inside the grace) freezes what it sent as the test-day answers',
    cp.saved === true && cp.overtime === true && row.time_up_at !== null && same(row.timed_answers, ans(3)))
  const later = await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(allRight), '[]'])
  row = await rowOf(B, b.id)
  check('clock: saves in extra time are accepted but never touch the test-day answers',
    later.saved === true && same(row.timed_answers, ans(3)) && same(row.answers, allRight))
  await shift(b.id, 600)
  const s = await rpc(B, 'submit_mock_section', [b.id, JSON.stringify(allRight), '[]'])
  row = await rowOf(B, b.id)
  check(`clock: finished 10 min over: test-day score 3, with extra time ${L.length}`,
    s.score === 3 && s.final_score === L.length && s.finish === 'overtime' && row.overtime_s >= 600 && row.overtime_s <= 605)
  const x = lib.extraTime(row)
  check('clock: results show the extra-time score and the gain', x && x.final === L.length && x.gain === L.length - 3 && x.overtimeS === row.overtime_s)
  check('clock: review keeps both sets of answers', same(row.answers, allRight) && same(row.timed_answers, ans(3)))
}
{
  // Offline through 0:00: the first save arrives after the grace, so the
  // test-day answers are the last ones the server took in time.
  const b = await rpc(B, 'start_mock_section', [1, 'language', true])
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(ans(2)), '[]'])
  await shift(b.id, lib.MOCK_GRACE_S + 30)
  const late = await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(allRight), '[]'])
  const row = await rowOf(B, b.id)
  check('clock: a first save past the grace freezes the answers saved in time, not the ones it sent',
    late.saved === true && same(row.timed_answers, ans(2)) && same(row.answers, allRight))
  const s = await rpc(B, 'submit_mock_section', [b.id, JSON.stringify(allRight), '[]'])
  check('clock: test-day 2, with extra time all of them', s.score === 2 && s.final_score === L.length && s.finish === 'overtime')
}
{
  // Offline through 0:00 and the first thing to arrive is the submit.
  const b = await rpc(B, 'start_mock_section', [1, 'language', true])
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(ans(2)), '[]'])
  await shift(b.id, lib.MOCK_GRACE_S + 30)
  const s = await rpc(B, 'submit_mock_section', [b.id, JSON.stringify(allRight), '[]'])
  check('clock: a submit past the grace with no save since 0:00 scores the in-time answers for test day',
    s.score === 2 && s.final_score === L.length && s.finish === 'overtime')
}
{
  // Walked away before time was up.
  const M = FX.math.questions
  const b = await rpc(B, 'start_mock_section', [1, 'math'])
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify({ [uuid(M[0].id)]: M[0].correct_index }), JSON.stringify([uuid(M[1].id)])])
  await shift(b.id, lib.MOCK_GRACE_S + 5)
  check('clock: not closed just after time is up (they may come back to finish)', (await rpc(B, 'finish_expired_mock_sections', [])) === 0)
  await shift(b.id, lib.MOCK_IDLE_CLOSE_MIN * 60 - 60)
  check(`clock: not closed ${lib.MOCK_IDLE_CLOSE_MIN - 1} min after the deadline`, (await rpc(B, 'finish_expired_mock_sections', [])) === 0)
  await shift(b.id, lib.MOCK_IDLE_CLOSE_MIN * 60 + 60)
  check(`clock: closed once untouched ${lib.MOCK_IDLE_CLOSE_MIN} min past the deadline`, (await rpc(B, 'finish_expired_mock_sections', [])) === 1)
  const row = await rowOf(B, b.id)
  check('clock: abandoned sitting scored from its autosave, flags kept, no extra-time score',
    row.score === 1 && row.total === M.length && row.finish === 'expired' && row.flags.length === 1 && row.submitted_at && row.final_score === null)
}
{
  // Working in extra time, long after the deadline: left open.
  const Q = FX.quantitative.questions
  const b = await rpc(B, 'start_mock_section', [1, 'quantitative'])
  await shift(b.id, lib.MOCK_IDLE_CLOSE_MIN * 60 + 600)
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify({ [uuid(Q[0].id)]: Q[0].correct_index }), '[]'])
  check('clock: a sitting saved in extra time just now stays open, however late', (await rpc(B, 'finish_expired_mock_sections', [])) === 0)
  const s = await rpc(B, 'submit_mock_section', [b.id, JSON.stringify({ [uuid(Q[0].id)]: Q[0].correct_index }), '[]'])
  check('clock: nothing saved before 0:00 = test-day 0, extra time 1', s.score === 0 && s.final_score === 1 && s.finish === 'overtime')
}
{
  // Walked away IN extra time: test-day from 0:00, extra time from the last save.
  const R = FX.reading.questions
  const one = { [uuid(R[0].id)]: R[0].correct_index }
  const two = { ...one, [uuid(R[1].id)]: R[1].correct_index }
  const b = await rpc(B, 'start_mock_section', [1, 'reading'])
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(one), '[]'])
  await shift(b.id, lib.MOCK_GRACE_S + 10)
  await rpc(B, 'save_mock_answers', [b.id, JSON.stringify(two), '[]'])
  await db.query(`UPDATE mock_section_attempts SET deadline_at = now() - interval '45 minutes',
    started_at = now() - interval '45 minutes' - make_interval(secs => mock_section_seconds(section)),
    saved_at = now() - interval '36 minutes' WHERE id = $1`, [b.id])
  check('clock: left in extra time and untouched since: closed', (await rpc(B, 'finish_expired_mock_sections', [])) === 1)
  const row = await rowOf(B, b.id)
  check('clock: ...test-day score from 0:00, extra-time score from the last save, 9 min over',
    row.score === 1 && row.final_score === 2 && row.finish === 'expired' && row.overtime_s === 540)
  check('clock: start after that does not reopen it', /already submitted/.test(await refused(B, "SELECT start_mock_section(1, 'reading')")))
}

// ── 7. Who sees what ─────────────────────────────────────────────────────────
const seenByA = await q(A, 'SELECT DISTINCT user_id FROM mock_section_attempts')
const seenByB = await q(B, 'SELECT DISTINCT user_id FROM mock_section_attempts')
const seenByD = await q(D, 'SELECT DISTINCT user_id FROM mock_section_attempts')
check('RLS: each student sees only their own attempts', seenByA.length === 1 && seenByA[0].user_id === A && seenByB.length === 1 && seenByB[0].user_id === B)
check('RLS: an admin sees everyone\'s', seenByD.length === 2)
check('review: another student cannot read my key', /review not available/.test(await refused(B, 'SELECT get_mock_review($1)', [a1.id])))
check('review: an admin can', (await rpc(D, 'get_mock_review', [a1.id])).questions.length === V.length)
check('submit: another student cannot submit my sitting', /unknown mock attempt/.test(await refused(B, 'SELECT submit_mock_section($1, $2, $3)', [a2.id, '{}', '[]'])))
check('save: another student cannot save into my sitting', /unknown mock attempt/.test(await refused(B, 'SELECT save_mock_answers($1, $2, $3)', [a2.id, '{}', '[]'])))
check('signed out: every entry point refuses', /not signed in/.test(await refused(null, "SELECT start_mock_section(1, 'verbal')"))
  && /not signed in/.test(await refused(null, 'SELECT finish_expired_mock_sections()')))
{
  const rd = await rpc(A, 'start_mock_section', [1, 'reading'])
  const s = await rpc(A, 'get_mock_section', [1, 'reading'])
  check('reading: passage returned with its questions linked', s.passages.length === 1 && s.passages[0].body === FX.reading.passages[0].text
    && s.questions.filter(x => x.passage_id === s.passages[0].id).length === FX.reading.passages[0].question_ids.length
    && s.questions.filter(x => x.passage_id === null).length === FX.reading.questions.filter(x => x.subtype === 'vocabulary').length)
  await rpc(A, 'submit_mock_section', [rd.id, '{}', '[]'])
  check('submit with nothing answered: 0, not an error', (await q(A, 'SELECT score FROM mock_section_attempts WHERE id = $1', [rd.id]))[0].score === 0)
}

// ── 7b. Extended time (083) ──────────────────────────────────────────────────
{
  const W = FX.verbal.questions
  const allW = JSON.stringify(Object.fromEntries(W.map(x => [uuid(x.id), x.correct_index])))
  const span = a => (new Date(a.deadline_at).getTime() - new Date(a.started_at).getTime()) / 1000
  check('setting: nobody has one until they choose', (await q(A, 'SELECT * FROM mock_settings')).length === 0)
  check('setting: refused signed out, for anon, and for junk',
    /not signed in/.test(await refused(null, 'SELECT set_mock_time_factor(1.5)'))
    && /permission denied/.test(await refused(null, 'SELECT set_mock_time_factor(1.5)', [], 'anon'))
    && /must be 1, 1.5 or 2/.test(await refused(A, 'SELECT set_mock_time_factor(3)'))
    && /must be 1, 1.5 or 2/.test(await refused(A, 'SELECT set_mock_time_factor(NULL)')))
  check('setting: no writing the table directly',
    /permission denied/.test(await refused(A, `INSERT INTO mock_settings (user_id, time_factor) VALUES ('${A}', 2)`))
    && /permission denied/.test(await refused(A, 'UPDATE mock_settings SET time_factor = 2')))
  check('setting: saved through the toggle', Number(await rpc(A, 'set_mock_time_factor', [1.5])) === 1.5
    && Number((await q(A, 'SELECT time_factor FROM mock_settings'))[0].time_factor) === 1.5)
  check('setting: private (another student, an admin and anon see nothing)',
    (await q(B, 'SELECT * FROM mock_settings')).length === 0 && (await q(D, 'SELECT * FROM mock_settings')).length === 0
    && /permission denied/.test(await refused(null, 'SELECT * FROM mock_settings', [], 'anon')))

  const e = await rpc(A, 'start_mock_section', [1, 'verbal', true])
  check('1.5x: the clock is 24 min, not 16, and the sitting says 1.5',
    span(e) === lib.sectionSeconds('verbal', 1.5) && span(e) === 24 * 60 && Number(e.time_factor) === 1.5)
  await rpc(A, 'set_mock_time_factor', [2])
  const e2 = await rpc(A, 'start_mock_section', [1, 'verbal'])
  check('changing the setting never moves a sitting already running', e2.id === e.id && e2.deadline_at === e.deadline_at && Number(e2.time_factor) === 1.5)
  // 20 minutes in: past the standard 16, inside their 24.
  await db.query(`UPDATE mock_section_attempts SET started_at = now() - interval '20 minutes',
    deadline_at = now() - interval '20 minutes' + make_interval(secs => 24 * 60) WHERE id = $1`, [e.id])
  const sv = await rpc(A, 'save_mock_answers', [e.id, allW, '[]'])
  let row = await rowOf(A, e.id)
  check('1.5x: a save at 20 min is NOT extra time (nothing frozen)', sv.overtime === false && row.time_up_at === null && row.timed_answers === null)
  const s = await rpc(A, 'submit_mock_section', [e.id, allW, '[]'])
  row = await rowOf(A, e.id)
  check('1.5x: handed in at 20 min = on time, everything in the test-day score, no extra-time score',
    s.finish === 'on_time' && s.score === W.length && s.final_score === null && s.overtime_s === 0 && lib.extraTime(row) === null)
  check('1.5x: time used is the real 20 min (not capped at 16)', row.time_used_s >= 20 * 60 && row.time_used_s <= 20 * 60 + 2)

  // At 2x, past THEIR deadline: extra time counts from it.
  const f = await rpc(A, 'start_mock_section', [1, 'verbal', true])
  check('2x: the clock is 32 min', span(f) === lib.sectionSeconds('verbal', 2) && Number(f.time_factor) === 2)
  await db.query(`UPDATE mock_section_attempts SET started_at = now() - make_interval(secs => 32 * 60 + 300),
    deadline_at = now() - interval '300 seconds' WHERE id = $1`, [f.id])
  const late = await rpc(A, 'submit_mock_section', [f.id, allW, '[]'])
  row = await rowOf(A, f.id)
  check('2x: 5 min past their deadline = extra time, time used capped at their 32 min',
    late.finish === 'overtime' && late.score === 0 && late.final_score === W.length && row.overtime_s >= 300 && row.overtime_s <= 302
    && row.time_used_s === 32 * 60)

  await rpc(A, 'set_mock_time_factor', [1])
  const g = await rpc(A, 'start_mock_section', [1, 'verbal', true])
  check('back to standard: 16 min again', span(g) === 16 * 60 && Number(g.time_factor) === 1)
  await rpc(A, 'submit_mock_section', [g.id, '{}', '[]'])
  const h = await rpc(B, 'start_mock_section', [1, 'verbal'])
  check('another student without the setting: standard time', span(h) === 16 * 60 && Number(h.time_factor) === 1)
  check('an admin sees which clock a sitting was on', Number((await q(D, 'SELECT time_factor FROM mock_section_attempts WHERE id = $1', [e.id]))[0].time_factor) === 1.5)
}

// ── 8. Separate from the practice bank ───────────────────────────────────────
check('no writes to user_question_history', Number((await db.query('SELECT COUNT(*) AS n FROM user_question_history')).rows[0].n) === 1)
check('no writes to quiz_attempts', Number((await db.query('SELECT COUNT(*) AS n FROM quiz_attempts')).rows[0].n) === 1)
{
  const src = SQL076.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
  check('076 never names questions, user_question_history, quiz_attempts or leaderboards',
    !/\b(user_question_history|quiz_attempts|leaderboard_view|achievement|FROM questions|INTO questions)\b/i.test(src))
  for (const [name, sql] of [['082', SQL082], ['083', SQL083]]) {
    const src2 = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
    check(`${name} never names them either`,
      !/\b(user_question_history|quiz_attempts|leaderboard_view|achievement|FROM questions|INTO questions)\b/i.test(src2))
  }
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)
