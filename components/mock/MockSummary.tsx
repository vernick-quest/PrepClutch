'use client'

import { useState } from 'react'
import Link from 'next/link'
import { SECTION_CONFIG } from '@/lib/constants'
import { MOCK_SECTIONS, MOCK_TESTS, cellKey, officialAttempts, scoreTone, TONE_TEXT, TONE_BORDER, TONE_LABEL } from '@/lib/mock-tests'
import type { MockAttempt } from '@/lib/mock-tests'

// A compact "Practice tests" card for a profile: the OFFICIAL (first) score of
// every test section taken. Retakes are practice and do not show here. Each
// score opens that section's results (the owner, or an admin, can read them).
//
// The ⏰ toggle swaps every cell to the score WITH EXTRA TIME (082's
// final_score), colored the same way. A section handed in before 0:00 has no
// final_score and shows its test-day score either way. Cells whose score
// changed get a dashed border so it's clear which ones went over.
export default function MockSummary({ attempts, own }: { attempts: MockAttempt[]; own: boolean }) {
  const [extra, setExtra] = useState(false)
  const official = officialAttempts(attempts)
  const tests = MOCK_TESTS.filter(t => MOCK_SECTIONS.some(s => official.has(cellKey(t, s))))
  const retakes = attempts.filter(a => a.submitted_at && a.attempt_no > 1).length
  const wentOver = [...official.values()].filter(a => a.final_score != null).length

  return (
    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-lg font-bold text-white">📝 Practice tests</h3>
        <div className="flex items-center gap-3 shrink-0">
          {wentOver > 0 && (
            <button type="button" onClick={() => setExtra(x => !x)} aria-pressed={extra}
              title={extra ? 'Showing scores with extra time. Tap for test-day scores.' : 'Show scores with extra time'}
              className={`text-xs font-bold px-2.5 py-1 rounded-full border transition-colors ${extra ? 'border-rose-400/60 bg-rose-500/15 text-rose-200' : 'border-white/15 text-zinc-400 hover:text-zinc-200'}`}>
              ⏰ {extra ? 'Extra time' : 'Test day'}
            </button>
          )}
          {own && <Link href="/hspt/tests" className="text-xs text-amber-400 hover:underline">All tests →</Link>}
        </div>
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
              <Row key={t} t={t} official={official} extra={extra} />
            ))}
          </div>
          <p className="text-[11px] text-zinc-600 mt-3">
            {extra
              ? <>Scores with extra time · dashed = finished after the clock ran out ({wentOver} section{wentOver === 1 ? '' : 's'})</>
              : <>Test-day scores, first attempt of each section{retakes > 0 ? ` · ${retakes} practice retake${retakes === 1 ? '' : 's'} not shown` : ''}</>}
          </p>
        </>
      )}
    </div>
  )
}

function Row({ t, official, extra }: { t: number; official: Map<string, MockAttempt>; extra: boolean }) {
  return (
    <>
      <span className="text-xs font-bold text-zinc-400 self-center text-left">Test {t}</span>
      {MOCK_SECTIONS.map(s => {
        const a = official.get(cellKey(t, s))
        if (!a) return <span key={s} className="text-xs text-zinc-700 self-center">—</span>
        const over = extra && a.final_score != null
        const shown = over ? a.final_score! : (a.score ?? 0)
        const tone = scoreTone(shown, a.total ?? 0)
        return (
          <Link key={s} href={`/hspt/tests/${t}/${s}/results?a=${a.id}`}
            title={over ? `${TONE_LABEL[tone]} · with extra time (test day: ${a.score}/${a.total})` : TONE_LABEL[tone]}
            className={`rounded-lg py-1.5 text-[11px] font-bold tabular-nums border ${over ? 'border-dashed' : ''} ${TONE_BORDER[tone]} ${TONE_TEXT[tone]} hover:bg-white/5`}>
            {shown}/{a.total}
          </Link>
        )
      })}
    </>
  )
}
