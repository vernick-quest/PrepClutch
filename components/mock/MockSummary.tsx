import Link from 'next/link'
import { SECTION_CONFIG } from '@/lib/constants'
import { MOCK_SECTIONS, MOCK_TESTS, cellKey, officialAttempts, scoreBand, TONE_TEXT, TONE_BORDER } from '@/lib/mock-tests'
import type { MockAttempt } from '@/lib/mock-tests'

// A compact "Practice tests" card for a profile: the OFFICIAL (first) score of
// every test section taken. Retakes are practice and do not show here. Each
// score opens that section's results (the owner, or an admin, can read them).
export default function MockSummary({ attempts, own }: { attempts: MockAttempt[]; own: boolean }) {
  const official = officialAttempts(attempts)
  const tests = MOCK_TESTS.filter(t => MOCK_SECTIONS.some(s => official.has(cellKey(t, s))))
  const retakes = attempts.filter(a => a.submitted_at && a.attempt_no > 1).length

  return (
    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-lg font-bold text-white">📝 Practice tests</h3>
        {own && <Link href="/hspt/tests" className="text-xs text-amber-400 hover:underline shrink-0">All tests →</Link>}
      </div>
      {tests.length === 0 ? (
        <p className="text-sm text-zinc-500">
          No practice test sections yet.{own && <> <Link href="/hspt/tests" className="text-amber-400 hover:underline">Take one, just like test day →</Link></>}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-[3.25rem_repeat(5,minmax(0,1fr))] gap-1.5 text-center">
            <span />
            {MOCK_SECTIONS.map(s => (
              <span key={s} className="text-base" title={SECTION_CONFIG[s].label}>{SECTION_CONFIG[s].emoji}</span>
            ))}
            {tests.map(t => (
              <Row key={t} t={t} official={official} />
            ))}
          </div>
          <p className="text-[11px] text-zinc-600 mt-3">
            First attempt of each section{retakes > 0 ? ` · ${retakes} practice retake${retakes === 1 ? '' : 's'} not shown` : ''}
          </p>
        </>
      )}
    </div>
  )
}

function Row({ t, official }: { t: number; official: Map<string, MockAttempt> }) {
  return (
    <>
      <span className="text-xs font-bold text-zinc-400 self-center text-left">Test {t}</span>
      {MOCK_SECTIONS.map(s => {
        const a = official.get(cellKey(t, s))
        if (!a) return <span key={s} className="text-xs text-zinc-700 self-center">—</span>
        const band = scoreBand(s, a.score ?? 0)
        return (
          <Link key={s} href={`/hspt/tests/${t}/${s}/results?a=${a.id}`}
            title={`Estimated: ${band.label}, ${band.percentile} percentile`}
            className={`rounded-lg py-1.5 text-[11px] font-bold tabular-nums border ${TONE_BORDER[band.tone]} ${TONE_TEXT[band.tone]} hover:bg-white/5`}>
            {a.score}/{a.total}
          </Link>
        )
      })}
    </>
  )
}
