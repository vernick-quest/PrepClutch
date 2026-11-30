import type { ReactNode } from 'react'
import Link from 'next/link'
import { SAT_DOMAIN_ORDER } from '@/lib/sat'
import type { SkillStat } from '@/lib/sat-report'
import SatBoard, { type SatBoardRow } from '@/components/sat/SatBoard'
import SatSkillReport from '@/components/sat/SatSkillReport'
import { SatPaceToggle } from '@/components/sat/SatHomePace'
import { SatHomeReviewCard, SatHomeWeakCard, SatHomeDomainCard, SatHomeMixedCard } from '@/components/sat/SatHomeCards'

// ── The SAT home page body (app/sat/page.tsx loads the data) ─────────────────
//
// Kept apart from the page so it can be rendered with made-up data to check
// the layout at phone width without a database.

export interface SatHomeData {
  me:         SatBoardRow | null
  myRank:     number | null
  due:        number
  nextDue:    string | null
  report:     SkillStat[]
  weakest:    SkillStat[]
  /** Active questions per domain, and mastered ones among them. */
  total:      Record<string, number>
  mastered:   Record<string, number>
  perSkill:   Record<string, number>
  globalRows: SatBoardRow[]
  /** null when the student has no class. */
  classRows:  SatBoardRow[] | null
  badges:     { held: number; all: number }
}

export default function SatHomeView({ header, me, d }: { header: ReactNode; me: string; d: SatHomeData }) {
  const points = d.me?.points ?? 0
  const masteredAll = d.me?.mastered ?? 0
  const anyQuestions = SAT_DOMAIN_ORDER.some(k => (d.total[k] ?? 0) > 0)

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      {header}
      <div className="max-w-5xl mx-auto space-y-8 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-black text-white">📝 SAT Prep</h1>
            <p className="text-zinc-400 text-sm mt-1">
              Reading and Writing practice for the digital SAT, 10 questions at a time.
              Missed questions come back until they stick.
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-3xl font-black text-violet-300 tabular-nums">{points.toLocaleString()}</p>
            <p className="text-xs text-zinc-500">SAT Points · {masteredAll} {masteredAll === 1 ? 'question' : 'questions'} mastered</p>
            {d.badges.all > 0 && (
              <Link href="/profile?t=sat" className="inline-block mt-1 text-xs text-violet-300 hover:text-violet-200">
                🏅 {d.badges.held} / {d.badges.all} badges →
              </Link>
            )}
          </div>
        </div>
        <p className="-mt-5 text-xs text-zinc-500">SAT Points are separate from your HSPT Clutch Points.</p>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-8">
          <div className="space-y-6 min-w-0">
            <div className="grid sm:grid-cols-2 gap-4">
              <SatHomeReviewCard due={d.due} nextDue={d.nextDue} />
              <SatHomeWeakCard weakest={d.weakest} enoughData={d.report.some(s => s.status !== 'new')} />
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-bold text-white">📖 Reading and Writing</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {SAT_DOMAIN_ORDER.map(k => (
                  <SatHomeDomainCard key={k} domain={k} mastered={d.mastered[k] ?? 0} total={d.total[k] ?? 0} />
                ))}
              </div>
              <SatHomeMixedCard available={anyQuestions} />
              <p className="text-xs text-zinc-500 text-center">🧮 SAT Math is coming later. For now, every session is Reading and Writing.</p>
            </div>

            <SatPaceToggle />

            <SatSkillReport report={d.report} questionsPerSkill={d.perSkill} />
          </div>

          <div className="space-y-8 min-w-0">
            {d.classRows && <SatBoard title="🏆 Class" rows={d.classRows} me={me} />}
            <SatBoard title="🌍 Global" rows={d.globalRows} me={me}
              mine={d.me && d.myRank ? { row: d.me, rank: d.myRank } : null} />
          </div>
        </div>
      </div>
    </div>
  )
}
