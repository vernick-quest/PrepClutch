'use client'

// ── One SAT training session (plan 3.2a, 3.2b) ──────────────────────────────
//
// One question at a time, like the HSPT quiz (components/quiz/QuizClient.tsx):
// passage, prompt, four choices; pick one, then Check.
//
// Check calls record_sat_answer (migration 088), which grades on the server,
// logs the answer and moves the review queue. The result is shown ONLY after
// that call succeeds: the client never has the answer key, and a failed save
// must never look like a graded answer. On failure the student gets Retry,
// with the same choice and the same time, and cannot move on until it saves.
//
// Double-record guard: `inFlight` stops a second tap (or Enter) starting a
// second call while one is out, and `saved` stops a question that already
// saved being sent again. Both are refs, so they hold between renders.
// record_sat_session is sent once per session, by the "See results" handler.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { SAT_SKILLS, SAT_RW_PACE_S } from '@/lib/sat'
import type { SatDomain, SatSessionKind } from '@/lib/sat'
import type { SatQuestion } from '@/lib/sat-data'
import SatPassage from '@/components/sat/SatPassage'
import SatSessionEnd from '@/components/sat/SatSessionEnd'
import type { SatSessionResult } from '@/components/sat/SatSessionEnd'

const LETTERS = ['A', 'B', 'C', 'D']
const DIFF_NAME: Record<number, string> = { 1: 'Easy', 2: 'Medium', 3: 'Hard' }

interface Feedback {
  correct:      boolean
  correctIndex: number
  explanation:  string
  points:       number
  stage:        number
  ms:           number
  overTime:     boolean
}

type Phase = 'choosing' | 'saving' | 'error' | 'result'

export const fmtClock = (s: number) => {
  const t = Math.max(0, Math.floor(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

export default function SatSessionClient({ kind, domain, title, emoji, questions, dueIds, initialPace, againHref }: {
  kind:        SatSessionKind
  /** Sent with record_sat_session: the domain of a domain or skill session. */
  domain:      SatDomain | null
  title:       string
  emoji:       string
  questions:   SatQuestion[]
  /** Questions that were due for review when the session was built. */
  dueIds:      string[]
  initialPace: boolean
  againHref:   string
}) {
  const total    = questions.length
  const budgetS  = SAT_RW_PACE_S * total

  const [idx, setIdx]             = useState(0)
  const [selected, setSelected]   = useState<number | null>(null)
  const [phase, setPhase]         = useState<Phase>('choosing')
  const [feedback, setFeedback]   = useState<Feedback | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [results, setResults]     = useState<SatSessionResult[]>([])
  const [paceOn, setPaceOn]       = useState(initialPace)
  const [elapsedS, setElapsedS]   = useState(0)
  const [sessionS, setSessionS]   = useState(0)
  const [finished, setFinished]   = useState<null | { seconds: number; testPace: boolean }>(null)

  const sessionStart = useRef(0)
  const shownAt      = useRef(0)
  const lastCheckAt  = useRef(0)
  /** Fixed at the first Check of a question, so Retry sends the same time. */
  const pending      = useRef<{ ms: number; overTime: boolean; choice: number; attempt: string } | null>(null)
  const inFlight     = useRef(false)
  const saved        = useRef(new Set<string>())
  const finishedRef  = useRef(false)
  /** Test pace counts for the badge only if it was on for every answer. */
  const paceBroken   = useRef(!initialPace)
  const paceRef      = useRef(initialPace)

  const q     = questions[idx]
  const isDue = q ? dueIds.includes(q.id) : false
  const last  = idx === total - 1

  // Clocks: the session clock starts when the first question is on screen.
  useEffect(() => {
    const t = performance.now()
    sessionStart.current = t
    shownAt.current = t
    const id = setInterval(() => {
      const now = performance.now()
      setElapsedS(Math.floor((now - shownAt.current) / 1000))
      setSessionS(Math.floor((now - sessionStart.current) / 1000))
    }, 1000)
    return () => clearInterval(id)
  }, [])

  const togglePace = useCallback(() => {
    setPaceOn(on => {
      const next = !on
      paceRef.current = next
      if (!next) paceBroken.current = true
      return next
    })
  }, [])

  const check = useCallback(async () => {
    if (!q || inFlight.current || saved.current.has(q.id)) return
    if (pending.current === null) {
      if (selected === null) return
      const now = performance.now()
      lastCheckAt.current = now
      if (!paceRef.current) paceBroken.current = true
      pending.current = {
        ms:       Math.min(3_600_000, Math.max(0, Math.round(now - shownAt.current))),
        overTime: paceRef.current && (now - sessionStart.current) / 1000 > budgetS,
        choice:   selected,
        // One id per answer: a Retry after a lost reply resends it, and the
        // server returns the first result instead of logging it twice.
        attempt:  crypto.randomUUID(),
      }
    }
    const { ms, overTime, choice, attempt } = pending.current
    inFlight.current = true
    setPhase('saving')
    setSaveError(null)
    try {
      const { data, error } = await createClient().rpc('record_sat_answer', {
        p_question: q.id, p_choice: choice, p_ms: ms, p_source: kind, p_attempt: attempt,
      })
      if (error) throw new Error(error.message)
      const row = (Array.isArray(data) ? data[0] : data) as
        { correct?: unknown; correct_index?: unknown; explanation?: unknown; points_earned?: unknown; review_stage?: unknown } | undefined
      if (!row || typeof row.correct !== 'boolean' || typeof row.correct_index !== 'number') {
        throw new Error('The server did not confirm the answer.')
      }
      saved.current.add(q.id)
      const fb: Feedback = {
        correct:      row.correct,
        correctIndex: row.correct_index,
        explanation:  typeof row.explanation === 'string' ? row.explanation : '',
        points:       typeof row.points_earned === 'number' ? row.points_earned : 0,
        stage:        typeof row.review_stage === 'number' ? row.review_stage : 0,
        ms,
        overTime,
      }
      setFeedback(fb)
      setResults(r => [...r, {
        id: q.id, skill: q.skill, correct: fb.correct, points: fb.points, ms, overTime,
        wasDue: isDue, stage: fb.stage,
      }])
      setPhase('result')
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Unknown error')
      setPhase('error')
    } finally {
      inFlight.current = false
    }
  }, [q, selected, kind, budgetS, isDue])

  const next = useCallback(() => {
    if (phase !== 'result') return
    if (last) {
      if (finishedRef.current) return
      finishedRef.current = true
      const seconds = Math.round((lastCheckAt.current - sessionStart.current) / 1000)
      setFinished({ seconds, testPace: !paceBroken.current && paceRef.current && seconds <= budgetS })
      return
    }
    pending.current = null
    shownAt.current = performance.now()
    setElapsedS(0)
    setSelected(null)
    setFeedback(null)
    setPhase('choosing')
    setIdx(i => i + 1)
    window.scrollTo({ top: 0 })
  }, [phase, last, budgetS])

  // Keys: 1-4 or A-D choose, Enter checks or moves on.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (finished || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if (phase === 'choosing') {
        const k = e.key.toLowerCase()
        const n = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k)
        if (n >= 0 && n < (q?.options.length ?? 0)) { e.preventDefault(); setSelected(n); return }
        if (e.key === 'Enter' && selected !== null && !(t && t.tagName === 'BUTTON')) { e.preventDefault(); void check() }
      } else if (phase === 'result' && e.key === 'Enter' && !(t && t.tagName === 'BUTTON')) {
        e.preventDefault(); next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, selected, q, check, next, finished])

  if (finished) {
    return (
      <SatSessionEnd
        kind={kind} domain={domain} title={title} results={results}
        seconds={finished.seconds} testPace={finished.testPace} paceOn={paceOn}
        againHref={againHref}
      />
    )
  }
  if (!q) return null

  const remainingS = budgetS - sessionS
  const progress   = ((idx + (phase === 'result' ? 1 : 0)) / total) * 100
  const locked     = phase !== 'choosing'
  const skillLabel = SAT_SKILLS[q.skill]?.label ?? q.skill

  return (
    <div className="max-w-3xl mx-auto w-full px-4 pt-4 pb-10">
      {/* Progress */}
      <div className="flex items-center gap-3">
        <Link href="/sat" className="text-zinc-500 hover:text-white transition-colors text-sm shrink-0">← Exit</Link>
        <div className="flex-1 h-2 bg-white/10 rounded-full overflow-hidden" role="progressbar"
          aria-valuemin={0} aria-valuemax={total} aria-valuenow={idx + (phase === 'result' ? 1 : 0)} aria-label="Session progress">
          <div className="h-full rounded-full bg-violet-400 transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
        <span className="text-sm text-zinc-400 shrink-0">{idx + 1} / {total}</span>
      </div>

      {/* Session label, clocks, pace switch */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/10 border border-violet-500/30 text-violet-300 text-xs font-medium max-w-full min-w-0">
          <span aria-hidden>{emoji}</span><span className="truncate">{title}</span>
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span className="text-xs text-zinc-500 tabular-nums" aria-label="Time on this question">
            ⏱ {fmtClock(feedback ? feedback.ms / 1000 : elapsedS)}
          </span>
          <button
            type="button"
            onClick={togglePace}
            aria-pressed={paceOn}
            className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${paceOn
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'}`}
          >
            Test pace {paceOn ? 'on' : 'off'}
          </button>
        </span>
      </div>
      {paceOn && (
        <p className={`mt-2 text-right text-xs tabular-nums ${remainingS > 60 ? 'text-zinc-400' : remainingS > 0 ? 'text-amber-300' : 'text-rose-300'}`} aria-live="off">
          {remainingS > 0
            ? <>{fmtClock(remainingS)} left at test pace ({SAT_RW_PACE_S} s a question)</>
            : <>Time is up at test pace: {fmtClock(-remainingS)} over. Keep going, answers now count as over time.</>}
        </p>
      )}

      {/* Passage */}
      <div className="mt-4">
        <SatPassage key={q.id} passage={q.passage} dataTable={q.data_table} figureSvg={q.figure_svg} />
      </div>

      {/* Prompt */}
      <div className="mt-5">
        <p className="text-base sm:text-lg font-semibold text-white leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{q.prompt}</p>
        <div className="flex items-center gap-1 mt-2">
          {[1, 2, 3].map(d => (
            <span key={d} className={`w-2 h-2 rounded-full ${d <= q.difficulty ? 'bg-amber-400' : 'bg-white/20'}`} />
          ))}
          <span className="text-xs text-zinc-500 ml-1 truncate">{DIFF_NAME[q.difficulty] ?? 'Medium'} · {skillLabel}</span>
        </div>
      </div>

      {/* Choices */}
      <div className="mt-5 space-y-3" role="group" aria-label="Answer choices">
        {q.options.map((opt, i) => {
          const isSel = selected === i  // choices lock at Check, so this is the choice being saved
          let tone = 'bg-white/5 border-white/10 text-white hover:bg-white/[0.08] hover:border-white/20'
          let badge = 'bg-white/10 text-zinc-400'
          if (phase === 'result' && feedback) {
            if (i === feedback.correctIndex) { tone = 'bg-emerald-500/15 border-emerald-500/50 text-white'; badge = 'bg-emerald-500 text-white' }
            else if (isSel) { tone = 'bg-rose-500/15 border-rose-500/50 text-white'; badge = 'bg-rose-500 text-white' }
            else { tone = 'bg-white/[0.03] border-white/5 text-zinc-500'; badge = 'bg-white/5 text-zinc-600' }
          } else if (isSel) {
            tone = 'bg-violet-500/15 border-violet-400/60 text-white'; badge = 'bg-violet-500 text-white'
          }
          return (
            <button
              key={i}
              type="button"
              onClick={() => { if (!locked) setSelected(i) }}
              disabled={locked}
              aria-pressed={isSel}
              className={`w-full flex items-start gap-3 p-3.5 rounded-2xl border text-left transition-all disabled:cursor-default ${tone} ${locked ? '' : 'active:scale-[0.99]'}`}
            >
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 ${badge}`}>{LETTERS[i]}</span>
              <span className="text-[15px] leading-snug pt-1.5 min-w-0 [overflow-wrap:anywhere]">{opt}</span>
              {phase === 'result' && feedback && i === feedback.correctIndex && <span className="sr-only">(correct answer)</span>}
              {phase === 'result' && feedback && isSel && i !== feedback.correctIndex && <span className="sr-only">(your answer)</span>}
            </button>
          )
        })}
      </div>

      {/* Check / saving / error */}
      {(phase === 'choosing' || phase === 'saving') && (
        <button
          type="button"
          onClick={() => void check()}
          disabled={selected === null || phase === 'saving'}
          className="mt-6 w-full py-3.5 rounded-2xl font-bold text-white bg-violet-600 hover:bg-violet-500 disabled:bg-white/10 disabled:text-zinc-500 transition-colors"
        >
          {phase === 'saving' ? 'Checking…' : 'Check'}
        </button>
      )}

      {phase === 'error' && (
        <div role="alert" className="mt-6 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4">
          <p className="text-rose-200 font-semibold">Your answer didn&apos;t save, so it hasn&apos;t been checked yet.</p>
          <p className="text-rose-200/70 text-sm mt-1">Check your connection and try again. Your choice and your time are kept.</p>
          {saveError && <p className="text-rose-200/50 text-xs mt-2 [overflow-wrap:anywhere]">{saveError}</p>}
          <button
            type="button"
            onClick={() => void check()}
            className="mt-3 w-full py-3 rounded-xl font-bold text-white bg-rose-600 hover:bg-rose-500 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Result */}
      {phase === 'result' && feedback && (
        <div className="mt-6 space-y-4" aria-live="polite">
          <div className={`rounded-2xl border p-4 ${feedback.correct ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/40 bg-rose-500/10'}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className={`text-lg font-black ${feedback.correct ? 'text-emerald-300' : 'text-rose-300'}`}>
                {feedback.correct ? '✓ Correct' : `✗ Not quite. The answer is ${LETTERS[feedback.correctIndex]}.`}
              </p>
              {feedback.points > 0 && (
                <span className="text-sm font-bold text-amber-300">+{feedback.points} SAT Points</span>
              )}
              {feedback.overTime && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Over time</span>
              )}
            </div>
            <ReviewNote fb={feedback} wasDue={isDue} />
          </div>

          {feedback.explanation && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-zinc-400 mb-1.5">Why</p>
              <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{feedback.explanation}</p>
            </div>
          )}

          <button
            type="button"
            onClick={next}
            className="w-full py-3.5 rounded-2xl font-bold text-white bg-violet-600 hover:bg-violet-500 transition-colors"
          >
            {last ? 'See results' : 'Next question →'}
          </button>
        </div>
      )}
    </div>
  )
}

function ReviewNote({ fb, wasDue }: { fb: Feedback; wasDue: boolean }) {
  let text: string | null = null
  if (!fb.correct) text = 'Added to your review queue: it comes back tomorrow.'
  else if (wasDue && fb.stage === 2) text = 'Nice recall. It comes back once more in 3 days.'
  else if (wasDue && fb.stage === 3) text = 'Nice recall. One last check in 7 days.'
  else if (wasDue && fb.stage === 0) text = 'Cleared from your review queue.'
  else if (fb.points === 0) text = 'You already had the points for this one.'
  return text ? <p className="text-sm text-zinc-300 mt-1.5">{text}</p> : null
}
