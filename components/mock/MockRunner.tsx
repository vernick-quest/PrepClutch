'use client'

// ── One timed section of an HSPT mock test ───────────────────────────────────
//
// Like the paper test: one clock for the whole section, and inside it the
// student can go back and forth, skip, change answers and flag questions to
// come back to. Nothing is revealed until the section is submitted.
//
// The clock is ABSOLUTE: the server set the deadline when the section started
// (start_mock_section), so leaving the page never pauses it. The device clock
// is corrected by the server's time at page load.
//
// At 0:00 nothing is taken away. The page saves at once, and the server
// freezes those answers as the TEST-DAY score (082). The student is told time
// is up and can keep going: the clock counts up in red ("+2:15 extra time")
// and whatever they finish with becomes the score WITH EXTRA TIME. Both
// scores show on the results.
//
// Progress (answers, flags, where you were) is written to localStorage on
// every change, keyed by student + test + section + sitting, and autosaved to
// the server a moment later. Whichever copy is newer wins on reload, so a
// student can close the tab, or switch devices, and pick up where they were.
//
// Server calls come in through `api`, so the same component runs against
// Supabase (MockRunLive) or anything else.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { SECTION_CONFIG } from '@/lib/constants'
import { clock, factorLabel, minutesLabel, sectionSeconds } from '@/lib/mock-tests'
import MockFigure from '@/components/mock/MockFigure'
import type { MockPassage, MockQuestion } from '@/lib/mock-tests'
import type { Section } from '@/types/database'

export interface MockRunnerApi {
  /** submitted = the sitting was already closed (another tab, or it sat
   *  untouched too long), so the page should go to the results. */
  save(answers: Record<string, number>, flags: string[]): Promise<{ saved: boolean; submitted?: boolean }>
  /** Throws if the server did not take it. */
  submit(answers: Record<string, number>, flags: string[]): Promise<void>
}

export interface MockRunnerProps {
  test:           number
  section:        Section
  deadlineMs:     number
  /** The sitting's extended time (083), 1 = standard. Display only: the
   *  deadline already includes it. */
  timeFactor?:    number
  /** Server time when the page was rendered, to correct a wrong device clock. */
  serverNowMs:    number
  initialAnswers: Record<string, number>
  initialFlags:   string[]
  /** When the server last accepted an autosave (ms), to pick the newer copy. */
  serverSavedMs:  number
  questions:      MockQuestion[]
  passages:       MockPassage[]
  storageKey:     string
  exitHref:       string
  api:            MockRunnerApi
  onSubmitted:    () => void
}

interface Local { answers: Record<string, number>; flags: string[]; idx: number; at: number }

const LETTERS = ['A', 'B', 'C', 'D']
const SAVE_DELAY_MS = 1500

function readLocal(key: string): Local | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const v = JSON.parse(raw)
    return v && typeof v === 'object' && v.answers && Array.isArray(v.flags) ? v as Local : null
  } catch { return null }
}

type Status = 'unanswered' | 'answered' | 'answered-flagged' | 'unanswered-flagged'

function cellClass(s: Status): string {
  switch (s) {
    case 'answered':           return 'bg-emerald-500/25 border-emerald-400/60 text-white'
    case 'answered-flagged':   return 'bg-emerald-500/25 border-amber-400 text-white'
    case 'unanswered-flagged': return 'bg-transparent border-amber-400 border-dashed text-amber-200'
    default:                   return 'bg-white/[0.03] border-white/15 text-zinc-400'
  }
}

// Client-only. The saved progress lives in this device's localStorage and the
// clock in its Date.now(), neither of which the server can render, so nothing
// renders until the browser has mounted (no hydration mismatch, whether or not
// a RoundGuard is wrapped around it).
const noop = () => () => {}
export default function MockRunner(props: MockRunnerProps) {
  const mounted = useSyncExternalStore(noop, () => true, () => false)
  return mounted ? <Runner {...props} /> : null
}

function Runner(props: MockRunnerProps) {
  const { test, section, deadlineMs, questions, passages, storageKey, exitHref, api, onSubmitted } = props
  const cfg = SECTION_CONFIG[section]
  const n = questions.length

  // ── Restore: the newer of this device's copy and the server's ──────────────
  const [boot] = useState(() => {
    const local = typeof window === 'undefined' ? null : readLocal(storageKey)
    const useLocal = !!local && local.at >= props.serverSavedMs
    return {
      answers: useLocal ? local!.answers : props.initialAnswers,
      flags:   useLocal ? local!.flags : props.initialFlags,
      idx:     local ? Math.min(Math.max(0, local.idx), n - 1) : 0,
      skew:    props.serverNowMs - Date.now(),
    }
  })
  const [answers, setAnswers] = useState<Record<string, number>>(boot.answers)
  const [flags, setFlags]     = useState<string[]>(boot.flags)
  const [idx, setIdx]         = useState(boot.idx)
  const [view, setView]       = useState<'question' | 'review'>('question')
  const [fromReview, setFromReview] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [passageOpen, setPassageOpen] = useState(true)
  const [now, setNow]         = useState(() => Date.now())
  const [phase, setPhase]     = useState<'live' | 'submitting' | 'failed' | 'done'>('live')
  const [timeUpOpen, setTimeUpOpen] = useState(false)
  // Opened the page after the clock had already run out (came back later).
  const [cameBackLate] = useState(() => deadlineMs - (Date.now() + boot.skew) <= 0)

  const remainingS = (deadlineMs - (now + boot.skew)) / 1000
  const overtime = remainingS <= 0
  const q = questions[idx]
  const flagSet = useMemo(() => new Set(flags), [flags])
  const status = useCallback((qq: MockQuestion): Status => {
    const a = answers[qq.id] !== undefined, f = flagSet.has(qq.id)
    return a ? (f ? 'answered-flagged' : 'answered') : (f ? 'unanswered-flagged' : 'unanswered')
  }, [answers, flagSet])
  const unanswered = questions.map((qq, i) => ({ qq, i })).filter(x => answers[x.qq.id] === undefined)
  const flagged    = questions.map((qq, i) => ({ qq, i })).filter(x => flagSet.has(x.qq.id))
  const answeredN  = n - unanswered.length

  // ── Persist locally on every change; autosave to the server shortly after ──
  const latest = useRef({ answers, flags })
  const dirty = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const phaseRef = useRef(phase)
  useEffect(() => { phaseRef.current = phase }, [phase])

  const submit = useCallback(async () => {
    if (phaseRef.current === 'submitting' || phaseRef.current === 'done') return
    phaseRef.current = 'submitting'
    setPhase('submitting')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    try {
      await api.submit(latest.current.answers, latest.current.flags)
      try { localStorage.removeItem(storageKey) } catch { /* nothing to clear */ }
      phaseRef.current = 'done'
      setPhase('done')
      onSubmitted()
    } catch {
      phaseRef.current = 'failed'
      setPhase('failed')
    }
  }, [api, storageKey, onSubmitted])

  const flush = useCallback(async () => {
    if (!dirty.current || phaseRef.current !== 'live') return
    dirty.current = false
    try {
      const r = await api.save(latest.current.answers, latest.current.flags)
      if (r.submitted) submit()   // already closed: submit returns its result
    } catch {
      dirty.current = true   // offline: the local copy has it; try again on the next change
    }
  }, [api, submit])

  // At 0:00: save NOW, whether or not anything changed. The first save the
  // server gets after the deadline is what it freezes as the test-day answers.
  const checkpointed = useRef(false)
  const checkpoint = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    dirty.current = false
    try {
      const r = await api.save(latest.current.answers, latest.current.flags)
      if (r.submitted) submit()
    } catch {
      dirty.current = true   // offline: the next change (or leaving) tries again
    }
  }, [api, submit])
  const timeUpSeenKey = `${storageKey}:timeup`

  useEffect(() => {
    latest.current = { answers, flags }
    try { localStorage.setItem(storageKey, JSON.stringify({ answers, flags, idx, at: Date.now() })) } catch { /* storage full or blocked */ }
  }, [answers, flags, idx, storageKey])

  const markDirty = useCallback(() => {
    dirty.current = true
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flush, SAVE_DELAY_MS)
  }, [flush])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
    }
  }, [flush])

  // ── The clock ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const tick = () => {
      const t = Date.now()
      setNow(t)
      if (deadlineMs - (t + boot.skew) <= 0 && phaseRef.current === 'live' && !checkpointed.current) {
        checkpointed.current = true
        checkpoint()
        let seen = false
        try { seen = localStorage.getItem(timeUpSeenKey) === '1' } catch { /* show it */ }
        if (!seen) setTimeUpOpen(true)
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [deadlineMs, boot.skew, checkpoint, timeUpSeenKey])

  const closeTimeUp = () => {
    setTimeUpOpen(false)
    try { localStorage.setItem(timeUpSeenKey, '1') } catch { /* fine */ }
  }

  // ── Actions ────────────────────────────────────────────────────────────────
  const choose = (i: number) => {
    if (phase !== 'live') return
    setAnswers(a => ({ ...a, [q.id]: i }))
    markDirty()
  }
  const clearAnswer = () => {
    setAnswers(a => { const b = { ...a }; delete b[q.id]; return b })
    markDirty()
  }
  const toggleFlag = (id: string) => {
    setFlags(f => (f.includes(id) ? f.filter(x => x !== id) : [...f, id]))
    markDirty()
  }
  const go = (i: number, opts: { fromReview?: boolean } = {}) => {
    setIdx(Math.min(Math.max(0, i), n - 1))
    setView('question')
    setMapOpen(false)
    setFromReview(!!opts.fromReview)
  }
  const openReview = () => { setView('review'); setMapOpen(false); setFromReview(false) }

  // Desktop keys: arrows move, A-D or 1-4 answer, F flags.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'question' || mapOpen || confirmOpen || timeUpOpen || phase !== 'live' || e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'arrowright') setIdx(i => Math.min(i + 1, n - 1))
      else if (k === 'arrowleft') setIdx(i => Math.max(i - 1, 0))
      else if (k === 'f') { setFlags(f => (f.includes(q.id) ? f.filter(x => x !== q.id) : [...f, q.id])); markDirty() }
      else {
        const i = 'abcd'.indexOf(k) >= 0 ? 'abcd'.indexOf(k) : '1234'.indexOf(k)
        if (i >= 0 && i < q.options.length) { setAnswers(a => ({ ...a, [q.id]: i })); markDirty() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, mapOpen, confirmOpen, timeUpOpen, phase, n, q, markDirty])

  // ── Layout bits ────────────────────────────────────────────────────────────
  const passage = q?.passage_id ? passages.find(p => p.id === q.passage_id) ?? null : null
  const passageQs = passage ? questions.map((qq, i) => ({ qq, i })).filter(x => x.qq.passage_id === passage.id) : []
  const prevPassageId = idx > 0 ? questions[idx - 1].passage_id : null
  const lastPassage = useRef<string | null>(passage?.id ?? null)
  useEffect(() => {
    // A new passage opens itself; within a passage the student's choice sticks.
    if (passage && passage.id !== lastPassage.current) setPassageOpen(true)
    lastPassage.current = passage?.id ?? null
  }, [passage])

  const timerTone = remainingS <= 60 ? 'text-rose-400' : remainingS <= 300 ? 'text-amber-300' : 'text-white'
  const timerBox  = remainingS <= 60 ? 'border-rose-500/50 bg-rose-500/10' : remainingS <= 300 ? 'border-amber-400/40 bg-amber-500/10' : 'border-white/10 bg-white/5'
  const timerText = overtime ? `+${clock(-remainingS)}` : clock(remainingS)
  const nudge = phase === 'live' && remainingS <= 120 && remainingS > 0 && unanswered.length > 0

  const renderMap = (compact = false) => (
    <div>
      <div className={`grid ${compact ? 'grid-cols-8 min-[400px]:grid-cols-10' : 'grid-cols-8 min-[400px]:grid-cols-10 sm:grid-cols-12'} gap-1.5`}>
        {questions.map((qq, i) => {
          const s = status(qq)
          return (
            <button
              key={qq.id}
              onClick={() => go(i, { fromReview: view === 'review' })}
              aria-label={`Question ${i + 1}: ${s.replace('-', ', ')}${i === idx ? ', current' : ''}`}
              className={`relative h-9 rounded-lg border text-xs font-bold tabular-nums transition-colors ${cellClass(s)} ${i === idx ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0a0a0f]' : ''}`}
            >
              {i + 1}
              {s.endsWith('flagged') && <span className="absolute -top-1.5 -right-1 text-[10px] leading-none">🚩</span>}
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-[11px] text-zinc-400">
        <Legend s="unanswered" label="Not answered" />
        <Legend s="answered" label="Answered" />
        <Legend s="answered-flagged" label="Answered + 🚩" />
        <Legend s="unanswered-flagged" label="Not answered + 🚩" />
        <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded border border-white/15 ring-2 ring-white" />Current</span>
      </div>
    </div>
  )

  if (!q) return null

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0a0a0f] flex flex-col" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="shrink-0 border-b border-white/5 bg-[#0a0a0f]">
        <div className="max-w-6xl mx-auto px-4 pt-2.5 pb-2 flex items-center gap-3">
          <a href={exitHref} onClick={() => { flush() }} className="text-zinc-500 hover:text-zinc-200 text-sm shrink-0" title="Leave. The clock keeps running.">← Leave</a>
          <div className="w-0 flex-1 min-w-0">
            <div className={`text-sm font-bold truncate ${cfg.color}`}>{cfg.emoji} {cfg.label}</div>
            <div className="text-[11px] text-zinc-500 truncate">{factorLabel(props.timeFactor)
              ? <>Test {test} · <span className="text-amber-300/90">⏱ {minutesLabel(sectionSeconds(section, Number(props.timeFactor)))} ({factorLabel(props.timeFactor)})</span></>
              : <>Practice Test {test} · {minutesLabel(sectionSeconds(section))}</>}</div>
          </div>
          <div className={`shrink-0 rounded-xl border px-3 py-1 text-right ${timerBox}`} role="timer" aria-live="off">
            <div className={`text-2xl font-black tabular-nums leading-none ${timerTone} ${remainingS <= 60 && remainingS > 0 ? 'animate-pulse' : ''}`}>{timerText}</div>
            <div className={`text-[10px] mt-0.5 ${overtime ? 'text-rose-300 font-semibold' : 'text-zinc-500'}`}>{overtime ? 'extra time' : 'time left'}</div>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 pb-2 flex items-center gap-2">
          <div className="w-0 flex-1 min-w-0">
            <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(answeredN / n) * 100}%` }} />
            </div>
            <div className="text-[11px] text-zinc-500 mt-1 truncate">
              {answeredN}/{n} answered{flags.length > 0 && <> · 🚩 {flags.length}</>}
            </div>
          </div>
          <button onClick={() => setMapOpen(true)} className="shrink-0 text-xs font-semibold px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10">
            Questions
          </button>
          <button onClick={openReview} className="shrink-0 text-xs font-bold px-3 py-2 rounded-lg bg-amber-500 text-black hover:bg-amber-400">
            Review &amp; submit
          </button>
        </div>
        {nudge && (
          <button onClick={() => go(unanswered[0].i)} className="w-full bg-amber-500/15 border-t border-amber-500/30 text-amber-200 text-xs font-semibold py-2 px-4">
            ⏰ {unanswered.length} unanswered: pick your best guess. There&rsquo;s no penalty for guessing. <span className="underline">Go to #{unanswered[0].i + 1}</span>
          </button>
        )}
        {overtime && phase === 'live' && (
          <button onClick={() => setTimeUpOpen(true)} className="w-full bg-rose-500/10 border-t border-rose-500/30 text-rose-200 text-xs font-semibold py-2 px-4">
            ⏰ Time&rsquo;s up. Your test-day score is locked in. Keep going to finish, then submit. <span className="underline">What counts?</span>
          </button>
        )}
      </div>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      {view === 'question' ? (
        <div className={`flex-1 min-h-0 overflow-y-auto ${passage ? 'lg:overflow-hidden' : ''}`}>
          <div className={`max-w-6xl mx-auto w-full px-4 py-4 ${passage ? 'lg:h-full lg:grid lg:grid-cols-2 lg:gap-6' : ''}`}>
            {passage && (
              <section className="mb-4 lg:mb-0 lg:h-full lg:min-h-0 flex flex-col bg-white/[0.03] border border-white/10 rounded-2xl">
                <button
                  onClick={() => setPassageOpen(o => !o)}
                  className="lg:pointer-events-none flex items-center gap-2 px-4 py-3 border-b border-white/10 text-left"
                  aria-expanded={passageOpen}
                >
                  <span className="w-0 flex-1 min-w-0">
                    <span className="block text-sm font-bold text-white truncate">📖 {passage.title}</span>
                    <span className="block text-[11px] text-zinc-500">
                      Questions {passageQs[0].i + 1}–{passageQs[passageQs.length - 1].i + 1}
                      {prevPassageId !== passage.id && idx === passageQs[0].i ? ' · read it first' : ''}
                    </span>
                  </span>
                  <span className="lg:hidden shrink-0 text-xs text-emerald-300">{passageOpen ? 'Hide' : 'Show'}</span>
                </button>
                <div className={`${passageOpen ? 'block' : 'hidden'} lg:block px-4 py-3 max-h-[38vh] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto`}>
                  {passage.body.split(/\n\s*\n/).map((para, i) => (
                    <p key={i} className={`text-[15px] text-zinc-200 leading-relaxed ${i > 0 ? 'mt-3' : ''}`}>{para}</p>
                  ))}
                </div>
              </section>
            )}

            <section className={`${passage ? 'lg:h-full lg:overflow-y-auto lg:pr-1' : 'max-w-2xl mx-auto'}`}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-sm font-bold text-zinc-300">Question {idx + 1} <span className="text-zinc-600 font-normal">of {n}</span></span>
                {fromReview && (
                  <button onClick={openReview} className="text-xs font-semibold text-amber-300 hover:text-amber-200">↩ Back to review</button>
                )}
              </div>

              <p className="text-lg sm:text-xl font-semibold text-white leading-relaxed whitespace-pre-line break-words">{q.prompt}</p>
              {q.figure_svg && <MockFigure key={q.id} svg={q.figure_svg} shadedKey={/shaded/i.test(q.prompt)} />}

              <div className="space-y-2.5 mt-5">
                {q.options.map((opt, i) => {
                  const on = answers[q.id] === i
                  return (
                    <button
                      key={i}
                      onClick={() => choose(i)}
                      disabled={phase !== 'live'}
                      aria-pressed={on}
                      className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-colors active:scale-[0.99] ${on
                        ? 'bg-amber-500/20 border-amber-400/70 text-white'
                        : 'bg-white/5 border-white/10 text-zinc-100 hover:bg-white/[0.08] hover:border-white/20'}`}
                    >
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-black shrink-0 ${on ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-400'}`}>{LETTERS[i]}</span>
                      <span className="w-0 flex-1 text-base break-words">{opt}</span>
                    </button>
                  )
                })}
              </div>

              <div className="flex items-center justify-between gap-3 mt-4">
                <button
                  onClick={() => toggleFlag(q.id)}
                  aria-pressed={flagSet.has(q.id)}
                  className={`text-sm font-semibold px-3.5 py-2.5 rounded-xl border transition-colors ${flagSet.has(q.id)
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'}`}
                >
                  🚩 {flagSet.has(q.id) ? 'Flagged to come back' : 'Come back to this'}
                </button>
                {answers[q.id] !== undefined && (
                  <button onClick={clearAnswer} className="text-xs text-zinc-500 hover:text-zinc-300 underline">Clear answer</button>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="max-w-2xl mx-auto w-full px-4 py-5 space-y-5">
            <h2 className="text-xl font-black text-white">Review &amp; submit</h2>
            <div className="grid grid-cols-3 gap-2">
              <Count n={answeredN} label="Answered" tone="text-emerald-300" />
              <Count n={unanswered.length} label="Unanswered" tone={unanswered.length ? 'text-rose-300' : 'text-zinc-400'} />
              <Count n={flags.length} label="Flagged" tone={flags.length ? 'text-amber-300' : 'text-zinc-400'} />
            </div>

            <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4">
              <h3 className="text-sm font-bold text-white">Unanswered ({unanswered.length})</h3>
              {unanswered.length ? (
                <>
                  <p className="text-xs text-zinc-400 mt-1">These score 0. There&rsquo;s no penalty for guessing on the HSPT, so pick your best answer for every one.</p>
                  <Jumps items={unanswered} onJump={i => go(i, { fromReview: true })} tone="border-white/15 text-zinc-200" />
                </>
              ) : <p className="text-xs text-emerald-300 mt-1">Every question has an answer.</p>}
            </div>

            <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4">
              <h3 className="text-sm font-bold text-white">🚩 Flagged to revisit ({flags.length})</h3>
              {flagged.length ? (
                <Jumps items={flagged} onJump={i => go(i, { fromReview: true })} tone="border-amber-400/60 text-amber-100"
                  note={x => (answers[x.qq.id] === undefined ? 'no answer' : `answer ${LETTERS[answers[x.qq.id]]}`)} />
              ) : <p className="text-xs text-zinc-500 mt-1">Nothing flagged. Tap 🚩 on a question to mark it for a second look.</p>}
            </div>

            <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4">
              <h3 className="text-sm font-bold text-white mb-3">All questions</h3>
              {renderMap(true)}
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2 pb-4">
              <button onClick={() => go(idx)} className="sm:w-0 sm:flex-1 py-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 font-semibold">Keep working</button>
              <button onClick={() => setConfirmOpen(true)} className="sm:w-0 sm:flex-1 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black">Submit section</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Footer ─────────────────────────────────────────────────────────── */}
      {view === 'question' && (
        <div className="shrink-0 border-t border-white/5 bg-[#0a0a0f]">
          <div className="max-w-6xl mx-auto px-4 py-2.5 flex items-center gap-2">
            <button onClick={() => go(idx - 1, { fromReview })} disabled={idx === 0}
              className="w-0 flex-1 py-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 font-semibold disabled:opacity-30">‹ Prev</button>
            {idx < n - 1 ? (
              <button onClick={() => go(idx + 1, { fromReview })} className="w-0 flex-1 py-3 rounded-xl bg-white/10 border border-white/15 text-white font-bold">Next ›</button>
            ) : (
              <button onClick={openReview} className="w-0 flex-1 py-3 rounded-xl bg-amber-500 text-black font-black">Review &amp; submit</button>
            )}
          </div>
        </div>
      )}

      {/* ── Question map ───────────────────────────────────────────────────── */}
      {mapOpen && (
        <div className="absolute inset-0 z-40 bg-black/70 flex items-end sm:items-center justify-center" onClick={() => setMapOpen(false)}>
          <div className="w-full sm:max-w-xl max-h-[85%] overflow-y-auto bg-[#12121a] border border-white/10 rounded-t-3xl sm:rounded-3xl p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-white">Questions <span className="text-zinc-500 font-normal">· {answeredN}/{n} answered</span></h2>
              <button onClick={() => setMapOpen(false)} className="text-zinc-400 hover:text-white text-sm px-2 py-1">Close</button>
            </div>
            {renderMap()}
            <button onClick={openReview} className="w-full mt-5 py-3 rounded-xl bg-amber-500 text-black font-bold">Review &amp; submit</button>
          </div>
        </div>
      )}

      {/* ── Confirm ────────────────────────────────────────────────────────── */}
      {confirmOpen && phase === 'live' && (
        <div className="absolute inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#12121a] border border-white/10 rounded-3xl p-6 text-center">
            <p className="text-3xl mb-2">{cfg.emoji}</p>
            <h2 className="text-lg font-black text-white">Submit {cfg.label}?</h2>
            <p className="text-sm text-zinc-400 mt-2">
              {unanswered.length > 0
                ? <>You still have <span className="text-rose-300 font-bold">{unanswered.length} unanswered</span>. A guess can&rsquo;t cost you anything. </>
                : 'Every question is answered. '}
              You can&rsquo;t change answers after this.
              {overtime && <> Your test-day score was locked in at 0:00. This hands in your extra-time answers too.</>}
            </p>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setConfirmOpen(false)} className="w-0 flex-1 py-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 font-semibold">Not yet</button>
              <button onClick={() => { setConfirmOpen(false); submit() }} className="w-0 flex-1 py-3 rounded-xl bg-amber-500 text-black font-black">Submit</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Time's up: keep going or hand in ───────────────────────────────── */}
      {timeUpOpen && phase === 'live' && (
        <div className="absolute inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#12121a] border border-rose-500/30 rounded-3xl p-6 text-center">
            <p className="text-4xl mb-2">⏰</p>
            <h2 className="text-xl font-black text-white">Time&rsquo;s up!</h2>
            <p className="text-sm text-zinc-300 mt-3">
              {cameBackLate ? 'The clock ran out while you were away. ' : ''}
              On the real HSPT this is pencils down. The answers you had at 0:00 are locked in as your <span className="text-white font-bold">test-day score</span>.
            </p>
            <p className="text-sm text-zinc-400 mt-2">
              You can keep going and finish the section. Whatever you answer or change now counts toward a second score, <span className="text-white font-semibold">with extra time</span>.
              {unanswered.length > 0 && <> You have {unanswered.length} unanswered.</>}
            </p>
            <div className="flex gap-2 mt-5">
              <button onClick={() => { closeTimeUp(); setConfirmOpen(true) }} className="w-0 flex-1 py-3 rounded-xl bg-white/5 border border-white/10 text-zinc-200 font-semibold">Hand it in</button>
              <button onClick={closeTimeUp} className="w-0 flex-1 py-3 rounded-xl bg-amber-500 text-black font-black">Keep going</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Submitting / failed ────────────────────────────────────────────── */}
      {phase !== 'live' && (
        <div className="absolute inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#12121a] border border-white/10 rounded-3xl p-6 text-center">
            {phase === 'failed' ? (
              <>
                <p className="text-3xl mb-2">📡</p>
                <h2 className="text-lg font-black text-white">Couldn&rsquo;t reach the server</h2>
                <p className="text-sm text-zinc-400 mt-2">Your answers are saved on this device. Check your connection and try again.</p>
                <button onClick={() => { phaseRef.current = 'live'; submit() }} className="w-full mt-5 py-3 rounded-xl bg-amber-500 text-black font-black">Try again</button>
              </>
            ) : (
              <>
                <p className="text-3xl mb-2">📨</p>
                <h2 className="text-lg font-black text-white">Submitting…</h2>
                <p className="text-sm text-zinc-400 mt-2">Scoring your section…</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Legend({ s, label }: { s: Status; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`relative w-4 h-4 rounded border ${cellClass(s)}`}>
        {s.endsWith('flagged') && <span className="absolute -top-1.5 -right-1.5 text-[8px] leading-none">🚩</span>}
      </span>
      {label}
    </span>
  )
}

function Count({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div className="bg-white/[0.03] border border-white/10 rounded-xl py-3 text-center">
      <div className={`text-2xl font-black tabular-nums ${tone}`}>{n}</div>
      <div className="text-[11px] text-zinc-500">{label}</div>
    </div>
  )
}

function Jumps({ items, onJump, tone, note }: {
  items: { qq: MockQuestion; i: number }[]
  onJump: (i: number) => void
  tone: string
  note?: (x: { qq: MockQuestion; i: number }) => string
}) {
  return (
    <div className="flex flex-wrap gap-1.5 mt-3">
      {items.map(x => (
        <button key={x.qq.id} onClick={() => onJump(x.i)} className={`px-2.5 py-1.5 rounded-lg border bg-white/[0.03] hover:bg-white/10 text-xs font-bold tabular-nums ${tone}`}>
          #{x.i + 1}{note && <span className="font-normal text-zinc-400"> · {note(x)}</span>}
        </button>
      ))}
    </div>
  )
}
