import { SAT_DOMAINS, SAT_DOMAIN_ORDER, SAT_RW_PACE_S, SAT_WEAK } from '@/lib/sat'
import type { SkillStat } from '@/lib/sat-report'
import { SatHomeLink } from '@/components/sat/SatHomePace'

// ── The skill report on the SAT home page (plan 3.2b) ────────────────────────
//
// Every skill, grouped by domain: how often the student is right and how fast,
// over their last answers in that skill (lib/sat-report.ts), with a chip.
// Tap a skill to drill just that skill. Fewer than SAT_WEAK.minAnswers
// answers reads as "not enough practice yet", never as weak or strong.

const CHIP: Record<SkillStat['status'], { label: string; cls: string }> = {
  new:  { label: 'New',  cls: 'bg-white/5 border-white/10 text-zinc-400' },
  weak: { label: 'Weak', cls: 'bg-rose-500/15 border-rose-500/30 text-rose-300' },
  ok:   { label: 'OK',   cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
}

const slowAfter = SAT_RW_PACE_S * SAT_WEAK.slowFactor

function Detail({ s }: { s: SkillStat }) {
  if (s.status === 'new') {
    return (
      <>
        {s.answers === 0
          ? 'Not practised yet'
          : `Not enough practice yet: ${s.answers} of ${SAT_WEAK.minAnswers} answers`}
      </>
    )
  }
  const pct = Math.round(s.accuracy * 100)
  const sec = Math.round(s.avgSec)
  return (
    <>
      <span className={s.accuracy < SAT_WEAK.accuracy ? 'text-rose-300' : 'text-zinc-300'}>{pct}% right</span>
      {' · '}
      <span className={s.avgSec > slowAfter ? 'text-amber-300' : 'text-zinc-300'}>{sec} s</span>
      <span className="text-zinc-500"> avg vs {SAT_RW_PACE_S} s</span>
    </>
  )
}

export default function SatSkillReport({ report, questionsPerSkill }: {
  report: SkillStat[]
  /** Active questions per skill: a skill with none has nothing to drill yet. */
  questionsPerSkill: Record<string, number>
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-white">📊 Your skills</h2>
        <p className="text-sm text-zinc-400 mt-0.5">
          From your last {SAT_WEAK.window} answers in each skill. Weak means under {Math.round(SAT_WEAK.accuracy * 100)}% right,
          or right but slower than {Math.round(slowAfter)} s. Tap a skill to practise just that one.
        </p>
      </div>
      {SAT_DOMAIN_ORDER.map(domain => {
        const info = SAT_DOMAINS[domain]
        const skills = report.filter(s => s.domain === domain)
        if (skills.length === 0) return null
        return (
          <div key={domain} className="rounded-2xl border border-white/10 bg-white/3 overflow-hidden">
            <p className="px-4 pt-3 pb-2 text-xs font-bold uppercase tracking-wide text-zinc-400">
              {info.emoji} {info.label}
            </p>
            <ul className="divide-y divide-white/5">
              {skills.map(s => {
                const chip = CHIP[s.status]
                const body = (
                  <>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-white text-sm leading-snug">{s.label}</p>
                      <p className="text-xs text-zinc-500 mt-0.5"><Detail s={s} /></p>
                    </div>
                    <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border ${chip.cls}`}>
                      {chip.label}
                    </span>
                  </>
                )
                return (
                  <li key={s.skill}>
                    {(questionsPerSkill[s.skill] ?? 0) > 0 ? (
                      <SatHomeLink
                        href={`/sat/play?kind=skill&skill=${s.skill}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-white/5 active:bg-white/10 transition-colors"
                      >
                        {body}
                        <span className="shrink-0 text-zinc-500" aria-hidden>›</span>
                      </SatHomeLink>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-3 opacity-60" title="Questions for this skill are coming soon">
                        {body}
                        <span className="shrink-0 w-2" aria-hidden />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
