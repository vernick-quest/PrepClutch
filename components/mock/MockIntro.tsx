import Link from 'next/link'
import { SECTION_CONFIG } from '@/lib/constants'
import { clock, factorLabel, mockTips, sectionSeconds } from '@/lib/mock-tests'
import type { MockAttempt } from '@/lib/mock-tests'
import MockStartButton from '@/components/mock/MockStartButton'
import type { Section } from '@/types/database'

// Before the clock starts: what this section is, how long, tips, and Start.
// A section already in progress offers Resume (the clock has been running);
// one already submitted shows the official score and offers a practice retake.
// The time is on the student's own clock (083: extended time).
export default function MockIntro({ test, section, count, open, official, nowMs, retake, factor }: {
  test:     number
  section:  Section
  count:    number
  open:     MockAttempt | null
  official: MockAttempt | null
  nowMs:    number
  /** ?retake=1: the student asked to take it again. */
  retake:   boolean
  /** The student's extended-time setting, 1 = standard. */
  factor:   number
}) {
  const cfg = SECTION_CONFIG[section]
  const secs = sectionSeconds(section, factor)
  const mins = secs / 60
  const ext = factorLabel(factor)
  const base = `/hspt/tests/${test}/${section}`
  const startCls = 'w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black text-base disabled:opacity-60'

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <Link href="/hspt/tests" className="text-sm text-zinc-400 hover:text-white">← All practice tests</Link>
      <div className={`${cfg.bg} border ${cfg.border} rounded-3xl p-6`}>
        <div className="text-4xl mb-2">{cfg.emoji}</div>
        <h1 className="text-2xl font-black text-white">{cfg.label}</h1>
        <p className="text-zinc-400 text-sm">Practice Test {test}</p>
        <div className="flex gap-3 mt-4">
          <div className="bg-black/20 rounded-xl px-4 py-2 text-center"><div className="text-2xl font-black text-white tabular-nums">{count}</div><div className="text-[11px] text-zinc-400">questions</div></div>
          <div className="bg-black/20 rounded-xl px-4 py-2 text-center"><div className="text-2xl font-black text-white tabular-nums">{Number.isInteger(mins) ? mins : `${Math.floor(mins)}½`}</div><div className="text-[11px] text-zinc-400">minutes</div></div>
          {ext && <div className="bg-amber-500/15 border border-amber-400/30 rounded-xl px-4 py-2 text-center"><div className="text-2xl font-black text-amber-300">⏱ {ext}</div><div className="text-[11px] text-amber-200/80">extended time</div></div>}
        </div>
      </div>

      <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5">
        <h2 className="text-sm font-bold text-white mb-2">Tips</h2>
        <ul className="text-sm text-zinc-300 space-y-1.5 list-disc pl-5">
          {mockTips(section, factor).map(t => <li key={t}>{t}</li>)}
          <li>No penalty for guessing: answer every question, even if you have to guess.</li>
          <li>Unsure? Pick your best answer, tap 🚩 <span className="text-zinc-400">Come back to this</span>, and move on.</li>
        </ul>
        <h2 className="text-sm font-bold text-white mt-4 mb-2">The clock</h2>
        <ul className="text-sm text-zinc-400 space-y-1.5 list-disc pl-5">
          <li>{ext
            ? <>{clock(secs)} for the whole section: your {ext} extended time. It starts when you tap Start.</>
            : <>{mins} minutes for the whole section, like the real HSPT. It starts when you tap Start.</>}</li>
          <li>It keeps running if you leave the page, and your answers are saved as you go.</li>
          <li>At 0:00 your answers so far become your test-day score. You can keep going to finish the section, and you&rsquo;ll also see your score with the extra time.</li>
        </ul>
      </div>

      {open ? (
        <div className="space-y-2">
          <Link href={`${base}/run`} className={`${startCls} inline-block text-center`}>
            {new Date(open.deadline_at).getTime() > nowMs
              ? <>Resume · {clock((new Date(open.deadline_at).getTime() - nowMs) / 1000)} left</>
              : <>Resume · in extra time</>}
          </Link>
          <p className="text-xs text-zinc-500">You started this section already. The clock has been running.</p>
        </div>
      ) : official && !retake ? (
        <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 space-y-3">
          <p className="text-sm text-zinc-300">Your official score: <span className="text-white font-black text-lg tabular-nums">{official.score}/{official.total}</span></p>
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/results?a=${official.id}`} className="px-5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-white font-bold text-sm">See results &amp; explanations</Link>
            <Link href={`${base}?retake=1`} className="px-5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-zinc-300 text-sm">Retake for practice</Link>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {official && <p className="text-xs text-zinc-400">This is a practice retake. Your official score ({official.score}/{official.total}) stays as it is.</p>}
          <MockStartButton test={test} section={section} retake={!!official} label={official ? `Start retake · ${clock(secs)}` : `Start · ${clock(secs)}`} className={startCls} />
          <p className="text-xs text-zinc-500">Find a quiet spot with scratch paper. The clock starts as soon as you tap.</p>
        </div>
      )}
    </div>
  )
}
