import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { satVisible } from '@/lib/sat'
import Link from 'next/link'
import TopBar from '@/components/ui/TopBar'
import RoundGuard from '@/components/ui/RoundGuard'
import SatSessionClient from '@/components/sat/SatSessionClient'
import { loginUrl } from '@/lib/tracks'
import { SAT_DOMAINS, SAT_SKILLS, SAT_SOURCES, SAT_SESSION_SIZE } from '@/lib/sat'
import type { SatDomain, SatSessionKind } from '@/lib/sat'
import { SAT_QUESTION_COLUMNS, satReady, loadSatAnswerRows } from '@/lib/sat-data'
import type { SatQuestion } from '@/lib/sat-data'
import {
  selectDomainSession, selectSkillSession, selectMixedSession, selectReviewSession,
  selectWeakSession, nextReviewDue, dueIds,
} from '@/lib/sat-select'
import type { SatCandidate, SatHistoryRow } from '@/lib/sat-select'

// ── One SAT training session ─────────────────────────────────────────────────
//
// /sat/play?kind=domain&domain=<domain> | kind=mixed | kind=review |
// kind=weak | kind=skill&skill=<skill>, optional &pace=1 (test pace on).
// Selection rules: lib/sat-select.ts. Anything unknown goes back to /sat.
//
// sat_questions has column grants (088): correct_index and explanation are
// not readable, so every select here lists its columns. A load error is
// thrown, never read as "no history": an empty history would serve a student
// questions they have already mastered (the HSPT lesson in
// app/quiz/[section]/page.tsx).

export const dynamic = 'force-dynamic'

type Params = Record<string, string | string[] | undefined>

const PAGE = 1000  // PostgREST's default row cap
const HISTORY_COLUMNS = 'question_id, times_correct, times_wrong, last_answered_at, review_stage, review_due_at'

interface Parsed {
  kind:   SatSessionKind
  domain: SatDomain | null
  skill:  string | null
  pace:   boolean
  href:   string
}

function parse(sp: Params): Parsed | null {
  const one = (k: string) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v }
  const kind = one('kind') as SatSessionKind | undefined
  if (!kind || !SAT_SOURCES.includes(kind)) return null
  const pace = one('pace') === '1'
  let domain: SatDomain | null = null
  let skill: string | null = null
  if (kind === 'domain') {
    const d = one('domain')
    if (!d || !Object.prototype.hasOwnProperty.call(SAT_DOMAINS, d)) return null
    domain = d as SatDomain
  }
  if (kind === 'skill') {
    const s = one('skill')
    if (!s || !Object.prototype.hasOwnProperty.call(SAT_SKILLS, s)) return null
    skill = s
    domain = SAT_SKILLS[s].domain
  }
  const q = new URLSearchParams({ kind })
  if (kind === 'domain' && domain) q.set('domain', domain)
  if (skill) q.set('skill', skill)
  if (pace) q.set('pace', '1')
  return { kind, domain, skill, pace, href: `/sat/play?${q.toString()}` }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadCandidates(supabase: any, skills: string[] | null): Promise<SatCandidate[]> {
  const out: SatCandidate[] = []
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from('sat_questions').select('id, skill, difficulty').eq('active', true)
    if (skills) query = query.in('skill', skills)
    const { data, error } = await query.order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(`loading SAT questions failed: ${error.message}`)
    out.push(...((data ?? []) as SatCandidate[]))
    if (!data || data.length < PAGE) return out
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadHistory(supabase: any, userId: string): Promise<SatHistoryRow[]> {
  const out: SatHistoryRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('sat_history').select(HISTORY_COLUMNS)
      .eq('user_id', userId).order('question_id').range(from, from + PAGE - 1)
    if (error) throw new Error(`loading SAT history failed: ${error.message}`)
    out.push(...((data ?? []) as SatHistoryRow[]))
    if (!data || data.length < PAGE) return out
  }
}

/** The chosen questions in full (student-readable columns only), in order. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadQuestions(supabase: any, ids: string[]): Promise<SatQuestion[]> {
  if (!ids.length) return []
  const { data, error } = await supabase.from('sat_questions').select(SAT_QUESTION_COLUMNS).in('id', ids)
  if (error) throw new Error(`loading SAT questions failed: ${error.message}`)
  const byId = new Map(((data ?? []) as SatQuestion[]).map(q => [q.id, q]))
  return ids.map(id => byId.get(id)).filter((q): q is SatQuestion =>
    !!q && Array.isArray(q.options) && q.options.length === 4)
}

/** "in about 5 hours", "tomorrow", "in 3 days". */
function whenFrom(now: Date, at: Date): string {
  const h = (at.getTime() - now.getTime()) / 3600e3
  if (h < 1) return 'within the hour'
  if (h < 20) return `in about ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`
  const d = Math.round(h / 24)
  return d <= 1 ? 'tomorrow' : `in ${d} days`
}

function titleFor(p: Parsed): { title: string; emoji: string } {
  switch (p.kind) {
    case 'domain': return { title: SAT_DOMAINS[p.domain!].label, emoji: SAT_DOMAINS[p.domain!].emoji }
    case 'skill':  return { title: SAT_SKILLS[p.skill!].label, emoji: '\u{1F3AF}' }
    case 'mixed':  return { title: 'Mixed Reading and Writing', emoji: '\u{1F500}' }
    case 'review': return { title: 'Review', emoji: '\u{1F501}' }
    case 'weak':   return { title: 'Weak spots', emoji: '\u{1F4AA}' }
  }
}

function Panel({ emoji, title, children }: { emoji: string; title: string; children: React.ReactNode }) {
  return (
    <div className="max-w-md mx-auto px-4 py-16 text-center">
      <p className="text-5xl" aria-hidden>{emoji}</p>
      <h1 className="text-xl font-black text-white mt-4">{title}</h1>
      <div className="text-zinc-400 text-sm mt-2 space-y-2">{children}</div>
      <Link href="/sat" className="inline-block mt-6 px-5 py-3 rounded-2xl font-bold text-white bg-violet-600 hover:bg-violet-500 transition-colors">
        SAT home
      </Link>
    </div>
  )
}

export default async function SatPlayPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams
  const parsed = parse(sp)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl(parsed?.href ?? '/sat'))
  if (!parsed) redirect('/sat')

  const { data: profile } = await supabase.from('profiles')
    .select('display_name, avatar_color, avatar_url, is_admin').eq('id', user.id).single()
  if (!profile) redirect('/onboarding')
  if (!satVisible(profile.is_admin)) redirect('/')

  const shell = (body: React.ReactNode) => (
    <div className="min-h-screen bg-[#0a0a0f] overflow-x-hidden">
      <TopBar current="sat" profile={profile} isAdmin={profile.is_admin === true} />
      {body}
    </div>
  )

  if (!(await satReady(supabase))) {
    return shell(
      <Panel emoji={'\u{1F6A7}'} title="SAT is almost ready">
        <p>The SAT questions are still being set up. Check back soon.</p>
      </Panel>,
    )
  }

  const now = new Date()
  const skills = parsed.kind === 'skill' ? [parsed.skill!]
    : parsed.kind === 'domain' ? Object.keys(SAT_SKILLS).filter(s => SAT_SKILLS[s].domain === parsed.domain)
    : Object.keys(SAT_SKILLS)
  const [candidates, history] = await Promise.all([loadCandidates(supabase, skills), loadHistory(supabase, user.id)])

  let picked: SatCandidate[] = []
  let weakSkills: string[] = []
  switch (parsed.kind) {
    case 'domain': picked = selectDomainSession(parsed.domain!, candidates, history); break
    case 'skill':  picked = selectSkillSession(parsed.skill!, candidates, history); break
    case 'mixed':  picked = selectMixedSession(candidates, history); break
    case 'review': picked = selectReviewSession(candidates, history, now); break
    case 'weak': {
      const w = selectWeakSession(candidates, history, await loadSatAnswerRows(supabase, user.id), now)
      picked = w.questions
      weakSkills = w.skills
      break
    }
  }

  const questions = await loadQuestions(supabase, picked.slice(0, SAT_SESSION_SIZE).map(q => q.id))

  if (questions.length === 0) {
    if (parsed.kind === 'review') {
      const next = nextReviewDue(candidates, history, now)
      return shell(
        <Panel emoji={'\u{2705}'} title="Nothing to review right now">
          {next
            ? <p>Your next review question is due {whenFrom(now, next)}. Questions you miss come back here after a day, then 3 days, then 7.</p>
            : <p>Your review queue is empty. Any question you miss lands here and comes back the next day.</p>}
        </Panel>,
      )
    }
    if (parsed.kind === 'weak') {
      return shell(
        <Panel emoji={'\u{1F4AA}'} title={weakSkills.length ? 'No questions for your weak spots yet' : 'No weak spots yet'}>
          {weakSkills.length
            ? <p>There are no questions for those skills in the bank yet. Try a domain session instead.</p>
            : <p>A skill shows up here once you have answered at least 5 of its questions and are getting under 70% right, or are much slower than test pace. Keep practising and check back.</p>}
        </Panel>,
      )
    }
    return shell(
      <Panel emoji={'\u{1F4ED}'} title="No questions here yet">
        <p>This part of the SAT bank is still being written. Try another session.</p>
      </Panel>,
    )
  }

  const { title, emoji } = titleFor(parsed)
  const shownTitle = parsed.kind === 'weak' && weakSkills.length
    ? `Weak spots: ${weakSkills.map(s => SAT_SKILLS[s]?.label ?? s).join(', ')}`
    : title

  return shell(
    <RoundGuard round={crypto.randomUUID()} home="/sat">
      <SatSessionClient
        kind={parsed.kind}
        domain={parsed.kind === 'domain' || parsed.kind === 'skill' ? parsed.domain : null}
        title={shownTitle}
        emoji={emoji}
        questions={questions}
        dueIds={dueIds(questions, history, now)}
        initialPace={parsed.pace}
        againHref={parsed.href}
      />
    </RoundGuard>,
  )
}
