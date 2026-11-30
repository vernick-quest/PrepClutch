'use client'

// ── End of an SAT session ───────────────────────────────────────────────────
//
// Every answer was already saved one at a time by record_sat_answer, so the
// score, points and review count here are final. This screen sends
// record_sat_session ONCE (the `sent` ref survives Strict Mode's second
// effect run) for the session log and badges, then looks up any newly earned
// badge's label and emoji. If that call fails the score still stands; only
// the badge check is offered again.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { SAT_SKILLS, SAT_RW_PACE_S } from '@/lib/sat'
import type { SatDomain, SatSessionKind } from '@/lib/sat'

export interface SatSessionResult {
  id:       string
  skill:    string
  correct:  boolean
  points:   number
  ms:       number
  overTime: boolean
  /** It was due for review when the session started. */
  wasDue:   boolean
  /** review_stage after this answer. */
  stage:    number
}

interface Badge { key: string; label: string; icon_emoji: string }

type BadgeState =
  | { status: 'saving' }
  | { status: 'done'; badges: Badge[] }
  | { status: 'error' }

export default function SatSessionEnd({ kind, domain, title, results, seconds, testPace, paceOn, againHref }: {
  kind:      SatSessionKind
  domain:    SatDomain | null
  title:     string
  results:   SatSessionResult[]
  seconds:   number
  testPace:  boolean
  paceOn:    boolean
  againHref: string
}) {
  const total   = results.length
  const correct = results.filter(r => r.correct).length
  const points  = results.reduce((s, r) => s + r.points, 0)
  const queued  = results.filter(r => !r.correct).length
  const cleared = results.filter(r => r.correct && r.wasDue && r.stage === 0).length
  const over    = results.filter(r => r.overTime).length
  const avgS    = total ? results.reduce((s, r) => s + r.ms, 0) / total / 1000 : 0
  const diffS   = Math.round(avgS - SAT_RW_PACE_S)

  const [badgeState, setBadgeState] = useState<BadgeState>({ status: 'saving' })
  const sent = useRef(false)
  // One id per session: a Try again after a lost reply is not logged twice.
  const sessionId = useRef<string>(crypto.randomUUID())

  const record = useCallback(async () => {
    setBadgeState({ status: 'saving' })
    try {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('record_sat_session', {
        p_kind: kind, p_domain: domain, p_total: total, p_correct: correct,
        p_seconds: seconds, p_test_pace: testPace, p_session: sessionId.current,
      })
      if (error) throw error
      const keys = Array.isArray(data) ? (data as string[]) : []
      if (keys.length === 0) { setBadgeState({ status: 'done', badges: [] }); return }
      const { data: defs, error: defErr } = await supabase
        .from('achievement_definitions')
        .select('key, label, icon_emoji')
        .in('key', keys)
      // The badges are already awarded; if the names will not load, show the keys.
      const byKey = new Map(((defErr ? [] : defs) ?? []).map((d: Badge) => [d.key, d]))
      setBadgeState({ status: 'done', badges: keys.map(k => byKey.get(k) ?? { key: k, label: k, icon_emoji: '\u{1F3C5}' }) })
    } catch {
      setBadgeState({ status: 'error' })
    }
  }, [kind, domain, total, correct, seconds, testPace])

  useEffect(() => {
    if (sent.current || total === 0) return
    sent.current = true
    void record()
  }, [record, total])

  const retry = () => { if (badgeState.status === 'error') void record() }

  const perfect = total > 0 && correct === total
  const pctRight = total ? Math.round((correct / total) * 100) : 0

  return (
    <div className="max-w-md mx-auto w-full px-4 py-8 space-y-5">
      <div className="text-center">
        <p className="text-5xl" aria-hidden>{perfect ? '\u{1F3C6}' : pctRight >= 70 ? '\u{1F31F}' : '\u{1F4DA}'}</p>
        <p className="text-xs text-violet-300 font-semibold mt-3 uppercase tracking-wide">{title}</p>
        <h1 className="text-2xl font-black text-white mt-1">{correct} / {total} correct</h1>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-center">
          <p className="text-3xl font-black text-amber-300">+{points}</p>
          <p className="text-xs text-amber-200/70 mt-1">SAT Points this session</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center">
          <p className="text-3xl font-black text-white tabular-nums">{Math.round(avgS)}s</p>
          <p className="text-xs text-zinc-400 mt-1">average per question</p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2 text-sm">
        <p className="text-zinc-200">
          {diffS === 0
            ? <>Right on test pace ({SAT_RW_PACE_S} s a question).</>
            : diffS < 0
              ? <><span className="text-emerald-300 font-semibold">{-diffS} s faster</span> than test pace ({SAT_RW_PACE_S} s a question).</>
              : <><span className="text-amber-300 font-semibold">{diffS} s slower</span> than test pace ({SAT_RW_PACE_S} s a question).</>}
        </p>
        {paceOn && over > 0 && (
          <p className="text-zinc-400">{over} answer{over === 1 ? '' : 's'} came after the test-pace clock ran out.</p>
        )}
        {queued > 0
          ? <p className="text-zinc-400">{queued} question{queued === 1 ? '' : 's'} went into your review queue. They come back tomorrow.</p>
          : <p className="text-zinc-400">Nothing new for your review queue.</p>}
        {cleared > 0 && (
          <p className="text-zinc-400">{cleared} cleared from your review queue for good.</p>
        )}
      </div>

      {/* Per-question recap */}
      <ol className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/5 text-sm">
        {results.map((r, i) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
            <span className={`w-6 text-center font-bold ${r.correct ? 'text-emerald-400' : 'text-rose-400'}`}>
              {r.correct ? '✓' : '✗'}<span className="sr-only">{r.correct ? ' correct' : ' wrong'}</span>
            </span>
            <span className="flex-1 min-w-0 truncate text-zinc-300">{i + 1}. {SAT_SKILLS[r.skill]?.label ?? r.skill}</span>
            <span className="text-xs text-zinc-500 tabular-nums shrink-0">{Math.round(r.ms / 1000)}s{r.overTime ? ' · over' : ''}</span>
            {r.points > 0 && <span className="text-xs text-amber-300 shrink-0">+{r.points}</span>}
          </li>
        ))}
      </ol>

      {badgeState.status === 'saving' && (
        <p className="text-center text-xs text-zinc-500">Checking for new badges…</p>
      )}
      {badgeState.status === 'error' && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-center">
          <p className="text-zinc-300">Your answers are saved, but we couldn&apos;t check for new badges.</p>
          <button type="button" onClick={retry} className="mt-2 text-violet-300 hover:text-violet-200 font-semibold">Try again</button>
        </div>
      )}
      {badgeState.status === 'done' && badgeState.badges.length > 0 && (
        <div className="rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-violet-300 mb-3">
            New badge{badgeState.badges.length === 1 ? '' : 's'}
          </p>
          <ul className="space-y-2.5">
            {badgeState.badges.map(b => (
              <li key={b.key} className="flex items-center gap-3">
                <span className="text-3xl" aria-hidden>{b.icon_emoji}</span>
                <span className="font-bold text-white">{b.label}</span>
              </li>
            ))}
          </ul>
          <Link href="/profile?t=sat" className="block mt-3 text-xs text-violet-300 hover:text-violet-200">See all your badges →</Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 pt-1">
        {/* A full load, replacing this page: a fresh session from the server,
            and the finished one does not stay in Back history. */}
        <button
          type="button"
          onClick={() => window.location.replace(againHref)}
          className="py-3.5 rounded-2xl font-bold text-white bg-violet-600 hover:bg-violet-500 transition-colors"
        >
          Another session
        </button>
        <Link
          href="/sat"
          replace
          className="py-3.5 rounded-2xl font-bold text-center text-zinc-200 bg-white/5 border border-white/10 hover:bg-white/10 transition-colors"
        >
          SAT home
        </Link>
      </div>
    </div>
  )
}
