import type { ReactNode } from 'react'
import { SAT_DOMAINS, SAT_RW_PACE_S, type SatDomain } from '@/lib/sat'
import type { SkillStat } from '@/lib/sat-report'
import { SatHomeLink } from '@/components/sat/SatHomePace'

// ── The cards on the SAT home page: Review, weak spots, the four domains ────
//
// Every button opens a session on /sat/play (built separately). The
// links carry Test pace (&pace=1) through SatHomeLink.

const BUTTON = 'inline-flex items-center justify-center gap-1 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors'
const GO = `${BUTTON} bg-violet-500 hover:bg-violet-400 active:bg-violet-600 text-white`
const OFF = `${BUTTON} bg-white/5 text-zinc-500 cursor-not-allowed`

function Card({ children, tone = 'border-white/10 bg-white/3' }: { children: ReactNode; tone?: string }) {
  return <div className={`rounded-2xl border p-4 sm:p-5 ${tone}`}>{children}</div>
}

/** The review queue: questions missed earlier that are due again. */
export function SatHomeReviewCard({ due, nextDue }: {
  due: number
  /** When the next one comes due ("tomorrow"), when nothing is due now. */
  nextDue: string | null
}) {
  return (
    <Card tone={due > 0 ? 'border-violet-500/30 bg-violet-500/10' : undefined}>
      <div className="flex items-start gap-3">
        <span className="text-3xl leading-none" aria-hidden>🔁</span>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-white">Review</h2>
          <p className="text-sm text-zinc-300 mt-0.5">
            {due > 0
              ? <><span className="font-bold text-white">{due}</span> {due === 1 ? 'question' : 'questions'} due</>
              : nextDue ? `Nothing due right now. Next one due ${nextDue}.`
              : 'Nothing to review yet. Questions you miss show up here.'}
          </p>
          <p className="text-xs text-zinc-500 mt-1.5">
            A question you miss comes back after 1 day, then 3 days, then 7. Get it right each time and it leaves the queue.
          </p>
        </div>
      </div>
      <div className="mt-4">
        {due > 0
          ? <SatHomeLink href="/sat/play?kind=review" className={GO}>Start review →</SatHomeLink>
          : <button type="button" disabled className={OFF}>{nextDue ? `Next one due ${nextDue}` : 'Nothing due'}</button>}
      </div>
    </Card>
  )
}

function why(s: SkillStat): string {
  return s.reason === 'slow'
    ? `slow: ${Math.round(s.avgSec)} s vs ${SAT_RW_PACE_S} s`
    : `${Math.round(s.accuracy * 100)}% right`
}

/** "Work on my weak spots": the 2 or 3 weakest skills, and why. */
export function SatHomeWeakCard({ weakest, enoughData }: {
  weakest: SkillStat[]
  /** At least one skill has enough answers to judge. */
  enoughData: boolean
}) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="text-3xl leading-none" aria-hidden>🎯</span>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-white">Work on my weak spots</h2>
          {weakest.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {weakest.map(s => (
                <li key={s.skill} className="text-sm">
                  <span className="font-semibold text-white">{s.label}</span>
                  <span className="text-zinc-400"> · {why(s)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-400 mt-0.5">
              {enoughData
                ? 'No weak spots right now: every skill you have practised is on target. Keep it up.'
                : 'Answer a few more questions to find your weak spots.'}
            </p>
          )}
        </div>
      </div>
      {weakest.length > 0 && (
        <div className="mt-4">
          <SatHomeLink href="/sat/play?kind=weak" className={GO}>Practise these →</SatHomeLink>
        </div>
      )}
    </Card>
  )
}

/** One Reading and Writing domain: progress and a 10-question session. */
export function SatHomeDomainCard({ domain, mastered, total }: { domain: SatDomain; mastered: number; total: number }) {
  const info = SAT_DOMAINS[domain]
  const pct = total > 0 ? Math.min(100, Math.round((mastered / total) * 100)) : 0
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="text-3xl leading-none" aria-hidden>{info.emoji}</span>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-white leading-snug">{info.label}</h3>
          <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{info.blurb}</p>
        </div>
      </div>
      <div className="mt-3">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="text-zinc-400">
            {total > 0 ? <><span className="font-bold text-white">{mastered}</span> of {total} mastered</> : 'Questions coming soon'}
          </span>
          {total > 0 && <span className="text-zinc-500 tabular-nums">{pct}%</span>}
        </div>
        <div className="h-2 bg-white/10 rounded-full overflow-hidden">
          <div className="h-full rounded-full bg-violet-400 transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="mt-4">
        {total > 0
          ? <SatHomeLink href={`/sat/play?kind=domain&domain=${domain}`} className={GO}>Practise 10 →</SatHomeLink>
          : <button type="button" disabled className={OFF}>Coming soon</button>}
      </div>
    </Card>
  )
}

/** Mixed: 10 questions across all four domains, weighted like the test. */
export function SatHomeMixedCard({ available }: { available: boolean }) {
  return (
    <Card tone="border-violet-500/20 bg-gradient-to-br from-violet-500/10 to-transparent">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-3xl leading-none" aria-hidden>🔀</span>
        <div className="flex-1 min-w-[12rem]">
          <h3 className="font-bold text-white">Mixed session</h3>
          <p className="text-xs text-zinc-400 mt-0.5">10 questions from all four domains, weighted like the real test. A small taste of a module.</p>
        </div>
        {available
          ? <SatHomeLink href="/sat/play?kind=mixed" className={GO}>Start mixed →</SatHomeLink>
          : <button type="button" disabled className={OFF}>Coming soon</button>}
      </div>
    </Card>
  )
}
