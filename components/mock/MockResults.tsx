import Link from 'next/link'
import { SECTION_CONFIG, formatAttemptTime } from '@/lib/constants'
import {
  MOCK_SECTION_SPEC, SUBTYPE_LABEL, attemptLabel, clock, subtypeBreakdown, weakestSubtype,
} from '@/lib/mock-tests'
import type { MockAttempt, MockKeyedQuestion, MockPassage } from '@/lib/mock-tests'
import type { Section } from '@/types/database'
import MockFigure from '@/components/mock/MockFigure'

export type ReviewFilter = 'all' | 'wrong' | 'unanswered' | 'flagged'
const LETTERS = ['A', 'B', 'C', 'D']

// The results of one submitted section: score, time, how each question type
// went (the weakest picked out), then every question with the student's
// answer, the right one and why. Rendered on the server from get_mock_review,
// the only way to read the key, and only once the section is submitted.
export default function MockResults({ test, section, attempt, attempts, questions, passages, filter, baseHref, introHref, owner }: {
  test:      number
  section:   Section
  attempt:   MockAttempt
  /** Every sitting of this test section by the same student, oldest first. */
  attempts:  MockAttempt[]
  questions: MockKeyedQuestion[]
  passages:  MockPassage[]
  filter:    ReviewFilter
  /** This page without a query string. */
  baseHref:  string
  introHref: string
  /** The viewer is the student (not an admin looking on): offer a retake. */
  owner:     boolean
}) {
  const cfg = SECTION_CONFIG[section]
  const answers = attempt.answers ?? {}
  const flags = new Set(attempt.flags ?? [])
  const score = attempt.score ?? 0
  const total = attempt.total ?? questions.length
  const pct = total > 0 ? Math.round((score / total) * 100) : 0
  const rows = subtypeBreakdown(section, questions, answers)
  const weakest = weakestSubtype(rows)

  const isWrong = (q: MockKeyedQuestion) => answers[q.id] !== undefined && answers[q.id] !== q.correct_index
  const isBlank = (q: MockKeyedQuestion) => answers[q.id] === undefined
  const counts = {
    all: questions.length,
    wrong: questions.filter(isWrong).length,
    unanswered: questions.filter(isBlank).length,
    flagged: questions.filter(q => flags.has(q.id)).length,
  }
  const shown = questions.map((q, i) => ({ q, i })).filter(({ q }) =>
    filter === 'wrong' ? isWrong(q) : filter === 'unanswered' ? isBlank(q) : filter === 'flagged' ? flags.has(q.id) : true)
  const passageById = new Map(passages.map(p => [p.id, p]))
  const href = (a: string, f: ReviewFilter) => `${baseHref}?a=${a}${f === 'all' ? '' : `&f=${f}`}`

  return (
    <div className="space-y-6">
      {/* Score */}
      <div className={`${cfg.bg} border ${cfg.border} rounded-3xl p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <span className="text-3xl shrink-0">{cfg.emoji}</span>
          <div className="w-0 flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-white">{cfg.label} <span className="text-zinc-400 font-bold">· Practice Test {test}</span></h1>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${attempt.attempt_no === 1 ? 'border-amber-400/50 text-amber-300 bg-amber-500/10' : 'border-white/15 text-zinc-300 bg-white/5'}`}>
                {attemptLabel(attempt)}
              </span>
              {attempt.submitted_at && <span className="text-xs text-zinc-500">{formatAttemptTime(attempt.submitted_at)}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mt-5">
          <div>
            <div className="text-5xl font-black text-white tabular-nums leading-none">{score}<span className="text-2xl text-zinc-500">/{total}</span></div>
            <div className={`text-sm font-bold mt-1 ${pct >= 80 ? 'text-emerald-300' : pct >= 60 ? 'text-amber-300' : 'text-rose-300'}`}>{pct}% correct</div>
          </div>
          <div className="text-sm text-zinc-400">
            <div>⏱ {clock(attempt.time_used_s ?? 0)} <span className="text-zinc-600">of {MOCK_SECTION_SPEC[section].minutes}:00</span></div>
            <div>{counts.unanswered === 0 ? 'Every question answered' : `${counts.unanswered} left blank`}</div>
          </div>
        </div>
        {attempt.finish === 'late' && (attempt.late_count ?? 0) > 0 && (
          <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 mt-4">
            ⏰ {attempt.late_count} answer{attempt.late_count === 1 ? '' : 's'} arrived after time was up, so {attempt.late_count === 1 ? 'it was' : 'they were'} not counted, just like on test day.
          </p>
        )}
        {attempt.finish === 'expired' && (
          <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 mt-4">
            ⏰ The clock ran out while you were away, so this was scored from the answers saved before time was up.
          </p>
        )}
      </div>

      {/* Sittings */}
      {attempts.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {attempts.filter(a => a.submitted_at).map(a => (
            <Link key={a.id} href={href(a.id, 'all')}
              className={`text-xs px-3 py-1.5 rounded-full border ${a.id === attempt.id ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 text-zinc-400 hover:text-white'}`}>
              {a.attempt_no === 1 ? '⭐ Official' : `Retake ${a.attempt_no - 1}`} · {a.score}/{a.total}
            </Link>
          ))}
        </div>
      )}

      {/* By question type */}
      <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5">
        <h2 className="text-base font-bold text-white mb-3">By question type</h2>
        <div className="space-y-2.5">
          {rows.map(r => {
            const w = r.subtype === weakest
            const p = r.total ? r.correct / r.total : 0
            return (
              <div key={r.subtype} className={`rounded-xl px-3 py-2 ${w ? 'bg-rose-500/10 border border-rose-500/30' : ''}`}>
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-0 flex-1 truncate text-zinc-200">{SUBTYPE_LABEL[r.subtype] ?? r.subtype}</span>
                  {w && <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-rose-300">Work on this</span>}
                  <span className="shrink-0 tabular-nums font-bold text-white">{r.correct}/{r.total}</span>
                </div>
                <div className="h-1.5 bg-white/10 rounded-full overflow-hidden mt-1.5">
                  <div className={`h-full rounded-full ${p >= 0.8 ? 'bg-emerald-500' : p >= 0.6 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${p * 100}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/hspt/tests" className="text-sm px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10">← All practice tests</Link>
        {owner && (
          <Link href={introHref} className="text-sm px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10">
            Retake this section (practice)
          </Link>
        )}
      </div>

      {/* Every question */}
      <div>
        <h2 className="text-lg font-bold text-white mb-3">Review every question</h2>
        <div className="flex flex-wrap gap-2 mb-4">
          {(['all', 'wrong', 'unanswered', 'flagged'] as ReviewFilter[]).map(f => (
            <Link key={f} href={href(attempt.id, f)}
              className={`text-xs px-3 py-1.5 rounded-full border ${filter === f ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 text-zinc-400 hover:text-white'}`}>
              {f === 'all' ? 'All' : f === 'wrong' ? 'Wrong' : f === 'unanswered' ? 'Blank' : '🚩 Flagged'} ({counts[f]})
            </Link>
          ))}
        </div>
        {shown.length === 0 && <p className="text-sm text-zinc-500">Nothing here.</p>}
        <div className="space-y-3">
          {shown.map(({ q, i }, k) => {
            const passage = q.passage_id ? passageById.get(q.passage_id) : undefined
            const newPassage = passage && (k === 0 || shown[k - 1].q.passage_id !== q.passage_id)
            const mine = answers[q.id]
            const right = mine === q.correct_index
            return (
              <div key={q.id}>
                {newPassage && (
                  <details className="mb-3 bg-emerald-500/5 border border-emerald-500/20 rounded-2xl">
                    <summary className="cursor-pointer px-4 py-3 text-sm font-bold text-emerald-200">📖 {passage!.title} <span className="font-normal text-zinc-500">· tap to read the passage</span></summary>
                    <div className="px-4 pb-4">
                      {passage!.body.split(/\n\s*\n/).map((para, j) => <p key={j} className={`text-sm text-zinc-300 leading-relaxed ${j ? 'mt-3' : ''}`}>{para}</p>)}
                    </div>
                  </details>
                )}
                <div className={`bg-white/[0.03] border rounded-2xl p-4 ${right ? 'border-emerald-500/20' : mine === undefined ? 'border-white/10' : 'border-rose-500/25'}`}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs mb-2">
                    <span className="font-bold text-zinc-300">#{i + 1}</span>
                    <span className="text-zinc-500">{SUBTYPE_LABEL[q.subtype] ?? q.subtype}</span>
                    {flags.has(q.id) && <span className="text-amber-300">🚩 flagged</span>}
                    <span className={`ml-auto font-bold ${right ? 'text-emerald-300' : mine === undefined ? 'text-zinc-400' : 'text-rose-300'}`}>
                      {right ? '✓ Correct' : mine === undefined ? '— No answer' : '✗ Wrong'}
                    </span>
                  </div>
                  <p className="text-[15px] font-semibold text-white leading-relaxed whitespace-pre-line break-words">{q.prompt}</p>
                  {q.figure_svg && <MockFigure svg={q.figure_svg} />}
                  <div className="space-y-1.5 mt-3">
                    {q.options.map((o, j) => {
                      const isKey = j === q.correct_index, isMine = j === mine
                      return (
                        <div key={j} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${isKey
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                          : isMine ? 'border-rose-500/40 bg-rose-500/10 text-rose-100' : 'border-white/5 text-zinc-400'}`}>
                          <span className="font-black shrink-0 w-4">{LETTERS[j]}</span>
                          <span className="w-0 flex-1 break-words">{o}</span>
                          {(isKey || isMine) && (
                            <span className="shrink-0 text-[11px] font-bold">
                              {isKey && isMine ? '✓ your answer' : isKey ? '✓ correct' : 'your answer'}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <p className="text-sm text-zinc-300 leading-relaxed mt-3 bg-white/[0.03] rounded-xl px-3 py-2">💡 {q.explanation}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
