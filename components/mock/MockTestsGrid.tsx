import Link from 'next/link'
import { SECTION_CONFIG } from '@/lib/constants'
import { MOCK_POINTS_PER_CORRECT, MOCK_SECTIONS, MOCK_SECTION_SPEC, MOCK_TESTS, MOCK_TEST_BADGES, cellKey, sectionsHandedIn, clock, factorLabel, minutesLabel, officialAttempts, sectionSeconds, scoreBand, TONE_TEXT } from '@/lib/mock-tests'
import type { MockAttempt, MockCatalog } from '@/lib/mock-tests'

// Test 1-5 x the five sections. Each cell: not started, in progress (time
// left on its clock), or the official score. A test whose content migration
// is not applied yet says "Coming soon", so Test 1 can go live on its own.
// Times shown are on the student's own clock (083: extended time).
export default function MockTestsGrid({ catalog, attempts, nowMs, factor, canSetFactor }: {
  catalog:  MockCatalog
  attempts: MockAttempt[]
  nowMs:    number
  /** The student's extended-time setting, 1 = standard. */
  factor:   number
  /** 083 is applied, so the profile has the setting to point at. */
  canSetFactor: boolean
}) {
  const official = officialAttempts(attempts)
  const open = new Map(attempts.filter(a => !a.submitted_at).map(a => [cellKey(a.test, a.section), a]))
  const retakes = (t: number, s: string) => attempts.filter(a => a.test === t && a.section === s && a.submitted_at && a.attempt_no > 1).length

  return (
    <div className="space-y-6">
      <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 sm:p-5">
        <h2 className="text-sm font-bold text-white mb-2">How test day works</h2>
        <ul className="text-sm text-zinc-400 space-y-1.5 list-disc pl-5">
          <li>Each section is timed on its own, at the real HSPT time. Do one today and another tomorrow.</li>
          <li><span className="text-zinc-200 font-semibold">No penalty for guessing.</span> A blank scores 0, so answer every question.</li>
          <li>Inside a section you can skip, flag 🚩 and go back to change answers.</li>
          <li>When time runs out, your answers so far are your <span className="text-zinc-200 font-semibold">test-day score</span>. You can keep going to finish, and you&rsquo;ll see a second score with the extra time.</li>
          <li>Once you start, the clock keeps running even if you leave the page.</li>
          <li>Your first try at a section is your official score. Retakes are for practice.</li>
          <li><span className="text-zinc-200 font-semibold">Score colors estimate your HSPT percentile</span> (the share of test-takers you beat). The HSPT is hard, so a percentile can be much higher than your percent correct: <span className="bg-emerald-400 text-zinc-950 rounded-md px-1.5 font-semibold">solid green</span> is Superior (about the 90th or higher), <span className="text-emerald-300 font-semibold">green</span> Above average (80th to 90th), <span className="text-amber-300 font-semibold">yellow</span> Average (70th to 80th), <span className="text-rose-300 font-semibold">red</span> Below average (under the 70th). An estimate from a published prep-company chart, not official HSPT scoring.</li>
          <li><span className="text-amber-300 font-semibold">🪙 {MOCK_POINTS_PER_CORRECT} Clutch Points for every correct answer.</span> Your best try at each section counts, so a retake can only add points. Hand in all five sections of a test to earn its badge.</li>
          {factor !== 1 ? (
            <li><span className="text-amber-300 font-semibold">⏱ Extended time is on ({factorLabel(factor)})</span>: every section you start gets {factorLabel(factor)} the time. <Link href="/profile" className="text-amber-400 hover:underline">Change it in your profile</Link>.</li>
          ) : canSetFactor && (
            <li>Approved for extended time on the real HSPT? <Link href="/profile" className="text-amber-400 hover:underline">Turn it on in your profile</Link>.</li>
          )}
        </ul>
      </div>

      {MOCK_TESTS.map(t => {
        const ready = MOCK_SECTIONS.some(s => (catalog.get(cellKey(t, s)) ?? 0) > 0)
        const done = MOCK_SECTIONS.filter(s => official.has(cellKey(t, s))).length
        const badge = MOCK_TEST_BADGES[t]
        const earned = sectionsHandedIn(attempts, t) === MOCK_SECTIONS.length
        return (
          <div key={t} className={`border rounded-2xl p-4 ${ready ? 'bg-white/[0.03] border-white/10' : 'bg-white/[0.015] border-white/5'}`}>
            <div className={`flex items-center justify-between gap-2 ${ready ? 'mb-3' : ''}`}>
              <h2 className={`text-lg font-black whitespace-nowrap ${ready ? 'text-white' : 'text-zinc-600'}`}>Practice Test {t}</h2>
              {ready && earned
                ? <span className="text-xs font-bold px-2.5 py-1 rounded-full border border-amber-400/40 bg-amber-500/10 text-amber-200 shrink-0" title="Badge earned: every section handed in">{badge.emoji} {badge.label}</span>
                : <span className="text-xs text-zinc-500 shrink-0">
                    {ready ? `${done} of 5 sections done` : 'Coming soon'}
                    {ready && <span className="ml-1.5 opacity-40 grayscale" title={`Hand in all 5 sections for the ${badge.label} badge`}>{badge.emoji}</span>}
                  </span>}
            </div>
            {/* A test with no content yet is one line, not five empty cells. */}
            {ready && <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {MOCK_SECTIONS.map(s => {
                const cfg = SECTION_CONFIG[s]
                const spec = MOCK_SECTION_SPEC[s]
                const k = cellKey(t, s)
                const count = catalog.get(k) ?? 0
                const off = official.get(k)
                const live = open.get(k)
                const base = `/hspt/tests/${t}/${s}`
                let status: React.ReactNode
                let href: string | null = base
                if (count === 0) {
                  status = <span className="text-zinc-600">Coming soon</span>
                  href = null
                } else if (live) {
                  const left = (new Date(live.deadline_at).getTime() - nowMs) / 1000
                  status = left > 0
                    ? <span className="text-amber-300 font-semibold">⏳ In progress · {clock(left)} left</span>
                    : <span className="text-rose-300 font-semibold">⏰ Extra time · tap to finish</span>
                  href = `${base}/run`
                } else if (off) {
                  const band = scoreBand(s, off.score ?? 0)
                  const r = retakes(t, s)
                  status = (
                    <span>
                      <span className={`font-black tabular-nums ${TONE_TEXT[band.tone]}`} title={`Estimated: ${band.label}, ${band.percentile} percentile`}>{off.score}/{off.total}</span>
                      {off.final_score != null && off.final_score !== off.score && (
                        <span className="text-zinc-500" title="With extra time"> · ⏰{off.final_score}</span>
                      )}
                      {factorLabel(off.time_factor) && <span className="text-zinc-500" title="Taken with extended time"> · ⏱{factorLabel(off.time_factor)}</span>}
                      {r > 0 && <span className="text-zinc-500"> · {r} retake{r === 1 ? '' : 's'}</span>}
                    </span>
                  )
                  href = `${base}/results?a=${off.id}`
                } else {
                  status = <span className="text-zinc-400">Not started</span>
                }
                const body = (
                  <>
                    <span className="text-xl shrink-0 sm:text-2xl">{cfg.emoji}</span>
                    <span className="w-0 flex-1 sm:w-auto sm:flex-none min-w-0 flex flex-col sm:items-center">
                      <span className={`text-sm font-bold truncate ${count ? cfg.color : 'text-zinc-600'}`}>{cfg.label}</span>
                      <span className="text-[11px] text-zinc-500">{spec.questions} Q · {minutesLabel(sectionSeconds(s, factor))}</span>
                    </span>
                    <span className="shrink-0 text-xs sm:mt-1 text-right sm:text-center">{status}</span>
                  </>
                )
                const cls = `flex sm:flex-col items-center gap-3 sm:gap-1 rounded-xl border px-3 py-3 sm:py-4 sm:text-center ${count ? `${cfg.bg} ${cfg.border}` : 'border-white/5'}`
                return href
                  ? <Link key={s} href={href} className={`${cls} transition-transform hover:scale-[1.02] active:scale-[0.99]`}>{body}</Link>
                  : <div key={s} className={`${cls} opacity-60`}>{body}</div>
              })}
            </div>}
          </div>
        )
      })}
    </div>
  )
}
