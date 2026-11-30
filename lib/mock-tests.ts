import type { Section } from '@/types/database'

// ── HSPT mock tests ──────────────────────────────────────────────────────────
//
// Five full-length practice tests (migration 076 + one content migration per
// test, 077-081). Each SECTION is its own timed sitting at the real size and
// time, so a student can do Verbal today and Math tomorrow. Inside a section
// they can move back and forth, skip, flag and change answers. When the clock
// runs out they can keep going and finish (082): the answers they had at 0:00
// are the TEST-DAY score (`score`), everything they finish with is the score
// WITH EXTRA TIME (`final_score`). A student approved for extended time on
// the real HSPT sets it on their profile (083): every section they start runs
// on their clock (1.5x or 2x), and time-up counts from THEIR deadline.
//
// Kept apart from everything else on purpose: no Clutch Points, no
// user_question_history, not in any practice pool or leaderboard. The answer
// key is unreadable until the student submits the section (see 076).
//
// This file is also imported by the Node scripts in supabase/mock-tests/, so it
// must stay free of runtime imports (types only).

export const MOCK_TESTS = [1, 2, 3, 4, 5] as const

export const MOCK_SECTIONS: Section[] = ['verbal', 'quantitative', 'reading', 'math', 'language']

/** The real HSPT: questions and minutes per section. 076's
 *  mock_section_seconds() must agree (the PGlite test checks it). */
export const MOCK_SECTION_SPEC: Record<Section, { questions: number; minutes: number }> = {
  verbal:       { questions: 60, minutes: 16 },
  quantitative: { questions: 52, minutes: 30 },
  reading:      { questions: 62, minutes: 25 },
  math:         { questions: 64, minutes: 45 },
  language:     { questions: 60, minutes: 25 },
}

// Estimated HSPT percentile for a raw section score. NOT official: the real
// HSPT converts raw scores with Scholastic Testing Service's private tables.
// These cut-offs come from SASO High School Prep's published "HSPT Diagnostic
// Assessment Score Sheet", which uses the same section lengths as our tests
// (60 / 52 / 62 / 64 / 60). Each entry is the lowest raw score for roughly
// the 50th, 70th, 80th and 90th percentile.
export const HSPT_PERCENTILE_CUTS: Record<Section, [number, number, number, number]> = {
  verbal:       [26, 39, 47, 53],
  quantitative: [18, 31, 39, 45],
  reading:      [24, 37, 46, 54],
  math:         [28, 41, 50, 56],
  language:     [21, 32, 43, 50],
}

export type ScoreTone = 'superior' | 'green' | 'yellow' | 'red'
export interface ScoreBand { tone: ScoreTone; label: string; percentile: string }

/** The chart's own bands and words. Superior (90th+) = a solid green pill
 *  with dark text (dark green text did not read on the dark page), green =
 *  80th-90th, yellow = 70th-80th, red = below the 70th. */
export function scoreBand(section: Section, score: number): ScoreBand {
  const [p50, p70, p80, p90] = HSPT_PERCENTILE_CUTS[section]
  if (score >= p90) return { tone: 'superior', label: 'Superior',      percentile: '90th–99th' }
  if (score >= p80) return { tone: 'green',    label: 'Above average', percentile: '80th–90th' }
  if (score >= p70) return { tone: 'yellow',   label: 'Average',       percentile: '70th–80th' }
  if (score >= p50) return { tone: 'red',      label: 'Below average', percentile: '50th–70th' }
  return { tone: 'red', label: 'Below average', percentile: 'under the 50th' }
}

export const TONE_TEXT:   Record<ScoreTone, string> = { superior: 'bg-emerald-400 text-zinc-950 rounded-md px-1.5', green: 'text-emerald-300', yellow: 'text-amber-300', red: 'text-rose-300' }
export const TONE_BORDER: Record<ScoreTone, string> = { superior: 'border-green-600/40', green: 'border-emerald-500/30', yellow: 'border-amber-500/30', red: 'border-rose-500/30' }

/** Clutch Points for each correct answer on a practice test (migration 087).
 *  Each section of each test counts its BEST on-the-clock score, so a retake
 *  can add points but never take any away. 087's leaderboard_view must agree. */
export const MOCK_POINTS_PER_CORRECT = 25

/** Every section of every test answered perfectly: 298 x 5 x 25 = 37,250. */
export const MOCK_PRACTICE_MAX = MOCK_TESTS.length * MOCK_POINTS_PER_CORRECT *
  Object.values(MOCK_SECTION_SPEC).reduce((s, x) => s + x.questions, 0)

/** The badge for handing in all five sections of a test (087). Keys and
 *  emoji match achievement_definitions. */
export const MOCK_TEST_BADGES: Record<number, { key: string; emoji: string; label: string }> = {
  1: { key: 'mock_test_1', emoji: '\u{1F4DD}', label: 'Test 1 Conquered' },
  2: { key: 'mock_test_2', emoji: '\u{1F525}', label: 'Test 2 Conquered' },
  3: { key: 'mock_test_3', emoji: '\u{26A1}',  label: 'Test 3 Conquered' },
  4: { key: 'mock_test_4', emoji: '\u{1F3C3}', label: 'Test 4 Conquered' },
  5: { key: 'mock_test_5', emoji: '\u{1F3AF}', label: 'Test 5 Conquered' },
}

/** Sections of one test the student has handed in (any sitting). Five = the badge. */
export function sectionsHandedIn(attempts: MockAttempt[], test: number): number {
  return new Set(attempts.filter(a => a.test === test && a.submitted_at).map(a => a.section)).size
}

/** Answers that reach the server up to this long after the clock hits 0
 *  still count toward the TEST-DAY score: it covers the page's own save at
 *  0:00 and a slow network. 076's mock_grace() must agree. */
export const MOCK_GRACE_S = 60

/** An open sitting past its deadline that nobody has touched for this long is
 *  closed for the student (they walked away). 082's mock_idle() must agree. */
export const MOCK_IDLE_CLOSE_MIN = 30

/** Extended time a student can set on their profile (083), a testing
 *  accommodation. 1 = standard. 083's set_mock_time_factor() must agree. */
export const MOCK_TIME_FACTORS = [1, 1.5, 2] as const
export type MockTimeFactor = typeof MOCK_TIME_FACTORS[number]

export const MOCK_SUBTYPES: Record<Section, string[]> = {
  verbal:       ['synonym', 'antonym', 'analogy', 'logic', 'classification'],
  quantitative: ['series', 'geometric_comparison', 'nongeometric_comparison', 'manipulation'],
  reading:      ['comprehension', 'vocabulary'],
  math:         ['concepts', 'problem_solving'],
  language:     ['usage', 'spelling', 'composition'],
}

export const SUBTYPE_LABEL: Record<string, string> = {
  synonym: 'Synonyms',
  antonym: 'Antonyms',
  analogy: 'Analogies',
  logic: 'Logic',
  classification: 'Which word doesn’t belong',
  series: 'Number series',
  geometric_comparison: 'Geometric comparison',
  nongeometric_comparison: 'Non-geometric comparison',
  manipulation: 'Number manipulation',
  comprehension: 'Comprehension',
  vocabulary: 'Vocabulary',
  concepts: 'Math concepts',
  problem_solving: 'Problem solving',
  usage: 'Usage & punctuation',
  spelling: 'Spelling',
  composition: 'Composition',
}

/** Section tips shown on the intro screen. */
export const MOCK_TIPS: Record<Section, string[]> = {
  verbal: [
    'Verbal is the fastest section: {questions} questions in {minutes} is about {pace} seconds each.',
    'Don’t get stuck. Answer your best guess, flag it, and come back if there is time.',
    'Logic questions: use only what the statements say, not what you know about the world.',
  ],
  quantitative: [
    'About {pace} seconds per question. Number series: find the rule, then check it on every step.',
    'Comparisons: work out each of (a), (b) and (c) before you read the choices.',
  ],
  reading: [
    'About {pace} seconds per question including the reading, so read each passage once, carefully.',
    'The passage stays on screen while you answer its questions. Answers come from the passage, not outside knowledge.',
  ],
  math: [
    'About {pace} seconds per question. Estimate first, so you can spot a choice that cannot be right.',
    'No calculator on the HSPT. Keep scratch paper next to you, just like test day.',
  ],
  language: [
    'About {pace} seconds per question. “No mistakes” is sometimes the right answer.',
    'Read each choice in your head. Errors often sound wrong before you can say why.',
  ],
}

/** A section's tips, with the pace worked out on the student's own clock
 *  (083: extended time), so a student on 1.5x is not told to rush. */
export function mockTips(section: Section, factor: number = 1): string[] {
  const secs = sectionSeconds(section, factor)
  const qs = MOCK_SECTION_SPEC[section].questions
  return MOCK_TIPS[section].map(t => t
    .replace('{questions}', String(qs))
    .replace('{minutes}', minutesLabel(secs).replace(' min', ' minutes'))
    .replace('{pace}', String(Math.round(secs / qs))))
}

// ── Shapes returned by 076's RPCs ────────────────────────────────────────────

export interface MockQuestion {
  id:          string
  seq:         number
  subtype:     string
  difficulty:  number
  prompt:      string
  options:     string[]
  figure_svg:  string | null
  passage_id:  string | null
}

export interface MockKeyedQuestion extends MockQuestion {
  correct_index: number
  explanation:   string
}

export interface MockPassage {
  id:    string
  title: string
  body:  string
}

export interface MockAttempt {
  id:           string
  user_id:      string
  test:         number
  section:      Section
  attempt_no:   number
  started_at:   string
  deadline_at:  string
  saved_at:     string | null
  submitted_at: string | null
  answers:      Record<string, number>
  flags:        string[]
  late_answers: Record<string, number> | null
  late_count:   number | null
  /** on_time = handed in by 0:00 (+ grace). overtime = finished in extra
   *  time. expired = walked away, closed for them. late = scored before 082. */
  finish:       'on_time' | 'late' | 'expired' | 'overtime' | null
  /** The TEST-DAY score: the answers held when the clock hit 0:00. */
  score:        number | null
  total:        number | null
  time_used_s:  number | null
  // From 082 (absent before it is applied):
  /** The answers held at 0:00, frozen. `answers` is what they finished with. */
  timed_answers?: Record<string, number> | null
  time_up_at?:    string | null
  /** The score WITH EXTRA TIME. null = handed in before time was up. */
  final_score?:   number | null
  /** Seconds past 0:00 at hand-in (or at the last save, if they walked away). */
  overtime_s?:    number | null
  // From 083:
  /** The student's extended time when the sitting started (1 = standard). */
  time_factor?:   number | null
}

/** Columns read from mock_section_attempts by the pages (RLS: own rows, or
 *  every row for an admin). Every column, so the same build works before and
 *  after 082 adds the extra-time ones (naming a missing column is an error). */
export const ATTEMPT_COLUMNS = '*'

/** A section's time on a student's clock (083 multiplies the same way). */
export function sectionSeconds(section: Section, factor: number = 1): number {
  return MOCK_SECTION_SPEC[section].minutes * 60 * factor
}

/** The time a sitting was given: its own clock, standard before 083. */
export function attemptSeconds(a: Pick<MockAttempt, 'section' | 'time_factor'>): number {
  return sectionSeconds(a.section, Number(a.time_factor ?? 1) || 1)
}

/** A setting read back from the database, or standard. */
export function toTimeFactor(v: unknown): MockTimeFactor {
  const n = Number(v)
  return (MOCK_TIME_FACTORS as readonly number[]).includes(n) ? n as MockTimeFactor : 1
}

/** "1.5×", or null for standard time. (A NUMERIC can arrive as a string.) */
export function factorLabel(factor: number | string | null | undefined): string | null {
  const n = Number(factor)
  return n && n !== 1 ? `${n}×` : null
}

/** "24 min", "37½ min". */
export function minutesLabel(seconds: number): string {
  const m = seconds / 60
  return Number.isInteger(m) ? `${m} min` : m * 2 === Math.round(m * 2) ? `${Math.floor(m)}½ min` : `${clock(seconds)} min`
}

/** The student's extended-time setting (083). Private: RLS lets only them
 *  read it. Standard when they never set one. null before 083 is applied
 *  (the profile hides the toggle, everything else treats it as standard). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadTimeFactor(supabase: any, userId: string): Promise<MockTimeFactor | null> {
  const { data, error } = await supabase.from('mock_settings').select('time_factor').eq('user_id', userId).maybeSingle()
  if (error) return null
  return toTimeFactor(data?.time_factor)
}

export function isMockSection(s: string): s is Section {
  return (MOCK_SECTIONS as string[]).includes(s)
}

export function isMockTest(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= MOCK_TESTS.length
}

export function cellKey(test: number, section: string): string {
  return `${test}:${section}`
}

/** The server's time for this request. Pages are rendered once per request
 *  (force-dynamic), so reading the clock here is what we want: it is the
 *  "now" a page's countdowns start from and what MockRunner uses to correct
 *  a device whose clock is wrong. */
export function requestTime(): number {
  return Date.now()
}

/** "12:05" from seconds. */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A figure as an <img> source. Never rendered as markup: an <img> cannot run
 *  script or load anything, whatever the SVG says. Works in Node and browsers. */
export function svgDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/svg+xml;base64,${btoa(bin)}`
}

/** The OFFICIAL attempt of each test section: the first one, once submitted.
 *  Retakes are practice and never replace it. */
export function officialAttempts(attempts: MockAttempt[]): Map<string, MockAttempt> {
  const out = new Map<string, MockAttempt>()
  for (const a of attempts) {
    if (!a.submitted_at || a.attempt_no !== 1) continue
    out.set(cellKey(a.test, a.section), a)
  }
  return out
}

export function attemptLabel(a: Pick<MockAttempt, 'attempt_no'>): string {
  return a.attempt_no === 1 ? 'Official attempt' : `Retake ${a.attempt_no - 1} (practice)`
}

// ── Readiness (migrations are applied by hand, often after the deploy) ───────

export type MockCatalog = Map<string, number>   // cellKey -> question count

/** null = 076 is not applied yet (the RPC is missing: PostgREST answers
 *  PGRST202, never Postgres's 42883) or could not be read. A test whose
 *  content migration is not applied simply has no rows in the catalogue. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadMockCatalog(supabase: any): Promise<MockCatalog | null> {
  const { data, error } = await supabase.rpc('mock_catalog')
  if (error) return null
  const out: MockCatalog = new Map()
  for (const r of (data ?? []) as { test: number; section: string; questions: number }[]) {
    out.set(cellKey(r.test, r.section), Number(r.questions))
  }
  return out
}

/** A student's attempts, every test and section, oldest first. null before
 *  076 is applied (or on any read error); empty when the viewer may not read
 *  them (RLS: own rows, admins all). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadMockAttempts(supabase: any, userId: string): Promise<MockAttempt[] | null> {
  const { data, error } = await supabase
    .from('mock_section_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('user_id', userId)
    .order('started_at', { ascending: true })
  return error ? null : (data as MockAttempt[])
}

/** Closes every one of the caller's sittings that is past its clock and
 *  untouched for MOCK_IDLE_CLOSE_MIN (they walked away). A sitting still being
 *  finished in extra time stays open. Called before a page shows a student
 *  their tests, so an abandoned section shows its score instead of "in
 *  progress" forever. Harmless before 076. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function finishExpired(supabase: any): Promise<void> {
  await supabase.rpc('finish_expired_mock_sections')
}

/** The extra-time result worth showing, or null: handed in on time, scored
 *  before 082, or only a few seconds over with nothing changed. */
export function extraTime(a: Pick<MockAttempt, 'score' | 'final_score' | 'overtime_s'>): { final: number; gain: number; overtimeS: number } | null {
  if (a.final_score === null || a.final_score === undefined) return null
  const overtimeS = a.overtime_s ?? 0
  const gain = a.final_score - (a.score ?? 0)
  if (gain === 0 && overtimeS <= MOCK_GRACE_S) return null
  return { final: a.final_score, gain, overtimeS }
}

/** Score per subtype, in the order the section lists its subtypes. */
export function subtypeBreakdown(
  section: Section,
  questions: MockKeyedQuestion[],
  answers: Record<string, number>,
): { subtype: string; correct: number; total: number }[] {
  const order = MOCK_SUBTYPES[section]
  const rows = new Map<string, { subtype: string; correct: number; total: number }>()
  for (const q of questions) {
    const r = rows.get(q.subtype) ?? { subtype: q.subtype, correct: 0, total: 0 }
    r.total++
    if (answers[q.id] === q.correct_index) r.correct++
    rows.set(q.subtype, r)
  }
  return [...rows.values()].sort((a, b) => {
    const ia = order.indexOf(a.subtype), ib = order.indexOf(b.subtype)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
}

/** The subtype to work on: the lowest share right, among subtypes with at
 *  least 2 questions (one question is too few to call a weakness). */
export function weakestSubtype(rows: { subtype: string; correct: number; total: number }[]): string | null {
  const eligible = rows.filter(r => r.total >= 2 && r.correct < r.total)
  if (eligible.length === 0) return null
  return eligible.reduce((w, r) => (r.correct / r.total < w.correct / w.total ? r : w)).subtype
}
