import { redirect } from 'next/navigation'
import { satVisible } from '@/lib/sat'
import { createClient } from '@/lib/supabase/server'
import TopBar from '@/components/ui/TopBar'
import { loginUrl } from '@/lib/tracks'
import { SAT_CATEGORY } from '@/lib/badges'
import { satDomainOf, type SatDomain } from '@/lib/sat'
import { satReady, loadSatAnswerRows } from '@/lib/sat-data'
import { skillReport, weakestSkills } from '@/lib/sat-report'
import type { SatBoardRow } from '@/components/sat/SatBoard'
import SatHomeView, { type SatHomeData } from '@/components/sat/SatHomeView'

export const dynamic = 'force-dynamic'

// ── prepclutch.com/sat: the SAT section's home ───────────────────────────────
//
// Its own section with its own SAT Points and its own board (migration 088,
// plan docs/plans/sat-track.md 3.6). Nothing here reads or writes HSPT data.
// The sessions themselves live on /sat/play.

const BOARD_COLUMNS = 'user_id, display_name, avatar_color, avatar_url, class_code, points, rw_points, math_points, mastered'
const PAGE = 1000

// Every row of a query, a page at a time: PostgREST returns at most 1,000
// rows per request, and the bank is meant to grow past that.
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  what: string,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(`loading ${what} failed: ${error.message}`)
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

const TZ = 'America/Los_Angeles'
const dayKey = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

/** "later today", "tomorrow", "on Thursday", "on Dec 12" (San Francisco days). */
function dueLabel(iso: string, now: Date): string {
  const due = new Date(iso)
  const days = Math.round((Date.parse(dayKey(due)) - Date.parse(dayKey(now))) / 86_400_000)
  if (days <= 0) return 'later today'
  if (days === 1) return 'tomorrow'
  if (days < 7) return `on ${new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long' }).format(due)}`
  return `on ${new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(due)}`
}

// Everything the page shows, in one place (and outside the component, so the
// clock is read once per request rather than during render).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadSatHome(supabase: any, userId: string, classCode: string): Promise<SatHomeData> {
  const now = new Date()
  const nowIso = now.toISOString()
  const hasClass = classCode.trim() !== ''

  // Opening the page starts SAT prep: it puts the student on the board at 0.
  // A failure here only means they are not on the board yet.
  await supabase.rpc('start_sat').then(() => null, () => null)

  const [
    { data: mine },
    { count: dueCount, error: dueErr },
    { data: nextRow },
    answerRows,
    questions,
    masteredRows,
    { data: global },
    { data: klass },
    { data: badgeDefs },
    { data: myBadges },
  ] = await Promise.all([
    supabase.from('sat_leaderboard_view').select(BOARD_COLUMNS).eq('user_id', userId).maybeSingle(),
    supabase.from('sat_history').select('question_id', { count: 'exact', head: true })
      .eq('user_id', userId).gt('review_stage', 0).lte('review_due_at', nowIso),
    supabase.from('sat_history').select('review_due_at')
      .eq('user_id', userId).gt('review_stage', 0).gt('review_due_at', nowIso)
      .order('review_due_at', { ascending: true }).limit(1).maybeSingle(),
    loadSatAnswerRows(supabase, userId),
    fetchAll<{ id: string; skill: string }>(
      (from, to) => supabase.from('sat_questions').select('id, skill').eq('active', true).order('id').range(from, to),
      'SAT questions'),
    fetchAll<{ question_id: string }>(
      (from, to) => supabase.from('sat_history').select('question_id')
        .eq('user_id', userId).not('first_correct_at', 'is', null).order('question_id').range(from, to),
      'SAT progress'),
    supabase.from('sat_leaderboard_view').select(BOARD_COLUMNS)
      .order('points', { ascending: false }).order('display_name', { ascending: true }).limit(25),
    hasClass
      ? supabase.from('sat_leaderboard_view').select(BOARD_COLUMNS).eq('class_code', classCode)
          .order('points', { ascending: false }).order('display_name', { ascending: true }).limit(100)
      : Promise.resolve({ data: null }),
    supabase.from('achievement_definitions').select('key').eq('category', SAT_CATEGORY),
    supabase.from('user_achievements').select('achievement_key').eq('user_id', userId).like('achievement_key', 'sat_%'),
  ])
  if (dueErr) throw new Error(`loading SAT review queue failed: ${dueErr.message}`)

  // Where the student stands on the global board when they are not in its
  // top 25: one more than everyone with more points.
  const me = (mine ?? null) as SatBoardRow | null
  const globalRows = (global ?? []) as SatBoardRow[]
  let myRank: number | null = null
  if (me && !globalRows.some(r => r.user_id === userId)) {
    const { count } = await supabase.from('sat_leaderboard_view')
      .select('user_id', { count: 'exact', head: true }).gt('points', me.points)
    myRank = count === null || count === undefined ? null : count + 1
  }

  // Per domain and per skill: active questions, and the ones mastered (right
  // at least once). Mastered counts only active questions, so a retired
  // question never makes "X of Y" read more than Y.
  const total: Record<string, number> = {}
  const perSkill: Record<string, number> = {}
  const domainOfQuestion = new Map<string, SatDomain>()
  for (const q of questions) {
    perSkill[q.skill] = (perSkill[q.skill] ?? 0) + 1
    const d = satDomainOf(q.skill)
    if (!d) continue
    total[d] = (total[d] ?? 0) + 1
    domainOfQuestion.set(q.id, d)
  }
  const mastered: Record<string, number> = {}
  for (const h of masteredRows) {
    const d = domainOfQuestion.get(h.question_id)
    if (d) mastered[d] = (mastered[d] ?? 0) + 1
  }

  const report = skillReport(answerRows)
  const held = new Set(((myBadges ?? []) as { achievement_key: string }[]).map(b => b.achievement_key))
  const defs = ((badgeDefs ?? []) as { key: string }[])

  return {
    me,
    myRank,
    due: dueCount ?? 0,
    nextDue: nextRow?.review_due_at ? dueLabel(nextRow.review_due_at as string, now) : null,
    report,
    weakest: weakestSkills(report, 3),
    total,
    mastered,
    perSkill,
    globalRows,
    classRows: hasClass ? ((klass ?? []) as SatBoardRow[]) : null,
    badges: { held: defs.filter(d => held.has(d.key)).length, all: defs.length },
  }
}

export default async function SatHomePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl('/sat'))

  const { data: profile } = await supabase.from('profiles')
    .select('class_code, display_name, avatar_color, avatar_url, is_admin').eq('id', user.id).single()
  if (!profile) redirect('/onboarding')
  if (!satVisible(profile.is_admin)) redirect('/')

  const header = <TopBar current="sat" profile={profile} isAdmin={profile.is_admin === true} />

  // Migration 088 is applied by hand, maybe after this deploy. Until then:
  // a friendly panel, not an error.
  if (!(await satReady(supabase))) {
    return (
      <div className="min-h-screen bg-[#0a0a0f]">
        {header}
        <div className="max-w-md mx-auto space-y-6 text-center px-4 py-10">
          <p className="text-5xl">📝</p>
          <h1 className="text-2xl font-black text-white">SAT prep is almost ready</h1>
          <p className="text-zinc-400 text-sm">It&rsquo;s waiting on one last setup step. Check back soon.</p>
        </div>
      </div>
    )
  }

  const d = await loadSatHome(supabase, user.id, profile.class_code ?? '')
  return <SatHomeView header={header} me={user.id} d={d} />
}
