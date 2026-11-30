// ── SAT session selection (plan 3.2a and 3.2b) ──────────────────────────────
//
// PURE functions, no I/O: given the candidate questions (active ones only,
// with id, skill and difficulty) and the student's sat_history rows, pick the
// questions for one session. The session page (app/sat/play/page.tsx) loads
// the data and calls these; the self-check runs them on synthetic data.
//
// Freshness tiers, the HSPT rule (app/quiz/[section]/page.tsx):
//   0 unseen      no history row
//   1 unmastered  seen, never once correct      <- still worth points
//   2 shaky       mastered, but missed at least once
//   3 solid       mastered with no miss
// Only tiers 0 and 1 can earn points, so a session never takes a mastered
// question while a fresh one of ANY difficulty is left.
//
// Domain and single-skill sessions: 3 easy / 4 medium / 3 hard. Within a
// difficulty, unseen first, then unmastered (longest-untouched first, so the
// last few are not starved), then padding from the other difficulties, and
// mastered questions only once nothing fresh is left.
//
// Skill spread: within a tier the next pick goes to the skill with the fewest
// picks so far in this session, then the skill the student has seen least.
// A skill may take at most ceil(size / skills) while fresh questions from
// other skills remain, and never the whole session while any other skill has
// a question.

import { SAT_SKILLS, SAT_DOMAINS, SAT_DOMAIN_ORDER, SAT_SESSION_SIZE, SAT_DIFFICULTY_TARGETS } from './sat'
import type { SatDomain } from './sat'
import { skillReport, weakestSkills } from './sat-report'
import type { SatAnswerRow } from './sat-report'

export interface SatCandidate {
  id:         string
  skill:      string
  difficulty: number
}

/** The sat_history columns selection needs. */
export interface SatHistoryRow {
  question_id:      string
  times_correct:    number
  times_wrong:      number
  last_answered_at: string | null
  review_stage:     number
  review_due_at:    string | null
}

/** Random number in [0, 1). Injected so the self-check is repeatable. */
export type Rng = () => number

export type Tier = 0 | 1 | 2 | 3

export function tierOf(h: SatHistoryRow | undefined): Tier {
  if (!h) return 0
  if (h.times_correct === 0) return 1
  return h.times_wrong > 0 ? 2 : 3
}

/** In the review queue and due now (088: stage > 0 and due_at <= now). */
export function isDue(h: SatHistoryRow | undefined, now: Date): boolean {
  return !!h && h.review_stage > 0 && !!h.review_due_at && Date.parse(h.review_due_at) <= now.getTime()
}

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// ── Picking machinery ───────────────────────────────────────────────────────

interface Ctx<Q extends SatCandidate> {
  hist:   Map<string, SatHistoryRow>
  /** Questions of each skill the student has ever seen. */
  seen:   Map<string, number>
  /** Picks per skill in this session so far. */
  picked: Map<string, number>
  chosen: Set<string>
  out:    Q[]
  rng:    Rng
}

function makeCtx<Q extends SatCandidate>(candidates: Q[], history: SatHistoryRow[], rng: Rng): Ctx<Q> {
  const hist = new Map(history.map(h => [h.question_id, h]))
  const seen = new Map<string, number>()
  for (const q of candidates) {
    if (hist.has(q.id)) seen.set(q.skill, (seen.get(q.skill) ?? 0) + 1)
  }
  return { hist, seen, picked: new Map(), chosen: new Set(), out: [], rng }
}

/** One tier's questions in the order they should be taken before the skill
 *  spread is applied: unseen and mastered at random; unmastered oldest-answered
 *  first (random among equals). */
function tierOrder<Q extends SatCandidate>(pool: Q[], tier: Tier, ctx: Ctx<Q>): Q[] {
  const list = shuffle(pool.filter(q => !ctx.chosen.has(q.id) && tierOf(ctx.hist.get(q.id)) === tier), ctx.rng)
  if (tier !== 1) return list
  const at = (q: Q) => ctx.hist.get(q.id)?.last_answered_at ?? ''
  return list.sort((a, b) => at(a).localeCompare(at(b)))  // stable: ties stay shuffled
}

/** Take up to `need` from `ordered`, at most `cap` per skill (counting picks
 *  already made), always giving the next pick to the least-loaded skill.
 *  Returns how many were taken. */
function take<Q extends SatCandidate>(ordered: Q[], need: number, cap: number, ctx: Ctx<Q>): number {
  let taken = 0
  const left = ordered.filter(q => !ctx.chosen.has(q.id))
  while (taken < need) {
    let best = -1
    let bestKey: [number, number] = [Infinity, Infinity]
    for (let i = 0; i < left.length; i++) {
      const q = left[i]
      const p = ctx.picked.get(q.skill) ?? 0
      if (p >= cap) continue
      const s = ctx.seen.get(q.skill) ?? 0
      if (p < bestKey[0] || (p === bestKey[0] && s < bestKey[1])) { best = i; bestKey = [p, s] }
    }
    if (best < 0) break
    const [q] = left.splice(best, 1)
    ctx.chosen.add(q.id)
    ctx.picked.set(q.skill, (ctx.picked.get(q.skill) ?? 0) + 1)
    ctx.out.push(q)
    taken++
  }
  return taken
}

/** Fill `need` from `pool` trying tiers in `tiers` order, first under the
 *  soft per-skill cap, then the hard one, then without a cap. */
function fillTiers<Q extends SatCandidate>(pool: Q[], need: number, tiers: Tier[], caps: number[], ctx: Ctx<Q>): number {
  let got = 0
  for (const cap of caps) {
    for (const t of tiers) {
      if (got >= need) return got
      got += take(tierOrder(pool, t, ctx), need - got, cap, ctx)
    }
  }
  return got
}

function capsFor(pool: SatCandidate[], size: number): number[] {
  const skills = new Set(pool.map(q => q.skill)).size
  const soft = Math.ceil(size / Math.max(1, skills))
  const hard = skills > 1 ? size - 1 : size
  return [soft, hard, Infinity]
}

/** The difficulty-split selection used by domain and skill sessions, and by
 *  each domain inside a mixed session. Adds up to `size` to ctx.out.
 *  `mastered: false` stops before tiers 2 and 3 (the mixed session tops up
 *  with fresh questions from other domains first). */
function fillSplit<Q extends SatCandidate>(
  pool: Q[], targets: Record<number, number>, size: number, ctx: Ctx<Q>,
  { mastered = true, capSize = size }: { mastered?: boolean; capSize?: number } = {},
) {
  // The uncapped pass comes last of all: one skill gets the whole session
  // only when no other skill has a question left, mastered ones included.
  const caps = capsFor(pool, capSize).filter(c => c !== Infinity)
  const start = ctx.out.length
  // Fresh questions at the target difficulty.
  const short = () => size - (ctx.out.length - start)
  for (const [d, n] of Object.entries(targets)) {
    const want = Math.min(n, short())
    if (want > 0) fillTiers(pool.filter(q => q.difficulty === Number(d)), want, [0, 1], caps, ctx)
  }
  // Short: fresh from any difficulty, then mastered (shaky before solid).
  if (short() > 0) fillTiers(pool, short(), [0, 1], caps, ctx)
  if (mastered && short() > 0) fillTiers(pool, short(), [2, 3], caps, ctx)
  if (short() > 0) fillTiers(pool, short(), mastered ? [0, 1, 2, 3] : [0, 1], [Infinity], ctx)
}

/** SAT_DIFFICULTY_TARGETS (3/4/3 for 10) scaled to another session size,
 *  largest remainder, ties to the easier difficulty. */
export function difficultyTargets(size: number): Record<number, number> {
  const base = Object.entries(SAT_DIFFICULTY_TARGETS).map(([d, n]) => ({ d: Number(d), x: (n * size) / SAT_SESSION_SIZE }))
  const out: Record<number, number> = Object.fromEntries(base.map(b => [b.d, Math.floor(b.x)]))
  let left = size - Object.values(out).reduce((a, b) => a + b, 0)
  const order = base.slice().sort((a, b) => (b.x - Math.floor(b.x)) - (a.x - Math.floor(a.x)) || a.d - b.d)
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) out[order[i].d]++
  return out
}

/** Easy to hard, shuffled within each difficulty, as HSPT quizzes run. */
function easyToHard<Q extends SatCandidate>(qs: Q[], rng: Rng): Q[] {
  return shuffle(qs, rng).sort((a, b) => a.difficulty - b.difficulty)
}

const inDomain = (domain: SatDomain) => (q: SatCandidate) => SAT_SKILLS[q.skill]?.domain === domain

// ── Session kinds ───────────────────────────────────────────────────────────

export interface SelectOpts {
  size?: number
  rng?:  Rng
}

/** 10 questions from one domain: 3/4/3, fresh first, spread across skills. */
export function selectDomainSession<Q extends SatCandidate>(
  domain: SatDomain, candidates: Q[], history: SatHistoryRow[], opts: SelectOpts = {},
): Q[] {
  const size = opts.size ?? SAT_SESSION_SIZE
  const rng = opts.rng ?? Math.random
  const pool = candidates.filter(inDomain(domain))
  const ctx = makeCtx(pool, history, rng)
  fillSplit(pool, difficultyTargets(size), size, ctx)
  return easyToHard(ctx.out, rng)
}

/** A single-skill drill: the domain rules on one skill. */
export function selectSkillSession<Q extends SatCandidate>(
  skill: string, candidates: Q[], history: SatHistoryRow[], opts: SelectOpts = {},
): Q[] {
  const size = opts.size ?? SAT_SESSION_SIZE
  const rng = opts.rng ?? Math.random
  const pool = candidates.filter(q => q.skill === skill)
  const ctx = makeCtx(pool, history, rng)
  fillSplit(pool, difficultyTargets(size), size, ctx)
  return easyToHard(ctx.out, rng)
}

/** How many questions each domain gets in a mixed session, by
 *  SAT_DOMAINS.share (largest remainder; ties go to the earlier domain).
 *  Domains with no questions get none and their share is spread over the
 *  rest. For 10 over all four: info 3, craft 3, expression 2, conventions 2. */
export function mixedQuotas(size: number, available: SatDomain[] = SAT_DOMAIN_ORDER): Record<SatDomain, number> {
  const out = Object.fromEntries(SAT_DOMAIN_ORDER.map(d => [d, 0])) as Record<SatDomain, number>
  const doms = SAT_DOMAIN_ORDER.filter(d => available.includes(d))
  if (!doms.length || size <= 0) return out
  const total = doms.reduce((s, d) => s + SAT_DOMAINS[d].share, 0)
  const exact = doms.map(d => ({ d, x: (size * SAT_DOMAINS[d].share) / total }))
  for (const e of exact) out[e.d] = Math.floor(e.x)
  let left = size - doms.reduce((s, d) => s + out[d], 0)
  const byRemainder = exact
    .map((e, i) => ({ ...e, r: e.x - Math.floor(e.x), i }))
    .sort((a, b) => b.r - a.r || a.i - b.i)
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left--) out[byRemainder[i].d]++
  return out
}

/** 10 questions across the four domains, weighted like the real test, with
 *  the 3/4/3 difficulty split over the whole session. */
export function selectMixedSession<Q extends SatCandidate>(
  candidates: Q[], history: SatHistoryRow[], opts: SelectOpts = {},
): Q[] {
  const size = opts.size ?? SAT_SESSION_SIZE
  const rng = opts.rng ?? Math.random
  const pools = new Map(SAT_DOMAIN_ORDER.map(d => [d, candidates.filter(inDomain(d))]))
  const available = SAT_DOMAIN_ORDER.filter(d => (pools.get(d) ?? []).length > 0)
  const quotas = mixedQuotas(size, available)
  const all = candidates.filter(q => SAT_SKILLS[q.skill])
  const ctx = makeCtx(all, history, rng)

  // Deal the session's difficulty slots (3 easy, 4 medium, 3 hard, scaled to
  // size) out to the domains at random, so the whole session keeps the split.
  const slots: number[] = []
  for (const [d, n] of Object.entries(difficultyTargets(size))) for (let i = 0; i < n; i++) slots.push(Number(d))
  const dealt = shuffle(slots, rng)

  let k = 0
  for (const d of SAT_DOMAIN_ORDER) {
    const q = quotas[d]
    if (!q) continue
    const targets: Record<number, number> = { 1: 0, 2: 0, 3: 0 }
    for (const diff of dealt.slice(k, k + q)) targets[diff]++
    k += q
    fillSplit(pools.get(d) ?? [], targets, q, ctx, { mastered: false })
  }
  // A domain ran out of fresh questions: top up from every domain, fresh
  // first, and only then with mastered ones. Caps count the whole session.
  const short = size - ctx.out.length
  if (short > 0) fillSplit(all, {}, short, ctx, { capSize: size })
  return easyToHard(ctx.out, rng)
}

/** Due review items (oldest due first), up to size. */
export function selectReviewSession<Q extends SatCandidate>(
  candidates: Q[], history: SatHistoryRow[], now: Date, opts: SelectOpts = {},
): Q[] {
  const size = opts.size ?? SAT_SESSION_SIZE
  const hist = new Map(history.map(h => [h.question_id, h]))
  const dueAt = (q: Q) => Date.parse(hist.get(q.id)!.review_due_at!)
  return candidates
    .filter(q => isDue(hist.get(q.id), now))
    .sort((a, b) => dueAt(a) - dueAt(b) || a.id.localeCompare(b.id))
    .slice(0, size)
}

/** How many review items are due now (among the candidates). */
export function countDue(candidates: SatCandidate[], history: SatHistoryRow[], now: Date): number {
  const hist = new Map(history.map(h => [h.question_id, h]))
  return candidates.filter(q => isDue(hist.get(q.id), now)).length
}

/** When the next review item comes due, or null if the queue is empty. Only
 *  counts items that are not due yet. */
export function nextReviewDue(candidates: SatCandidate[], history: SatHistoryRow[], now: Date): Date | null {
  const active = new Set(candidates.map(q => q.id))
  let next: number | null = null
  for (const h of history) {
    if (!active.has(h.question_id) || h.review_stage <= 0 || !h.review_due_at) continue
    const t = Date.parse(h.review_due_at)
    if (t > now.getTime() && (next === null || t < next)) next = t
  }
  return next === null ? null : new Date(next)
}

/** Ids of the given questions that are due for review now. */
export function dueIds(questions: SatCandidate[], history: SatHistoryRow[], now: Date): string[] {
  const hist = new Map(history.map(h => [h.question_id, h]))
  return questions.filter(q => isDue(hist.get(q.id), now)).map(q => q.id)
}

export interface WeakSession<Q> {
  /** The weak skills the session is built from, worst first. Empty when the
   *  student has no weak skill yet. */
  skills:    string[]
  questions: Q[]
}

/** "Work on my weak spots": the 2-3 weakest skills from the skill report.
 *  Their due review items first (oldest due), then ones answered wrong
 *  before (never-correct first), then unseen, then mastered as a last resort,
 *  spread across the weak skills. */
export function selectWeakSession<Q extends SatCandidate>(
  candidates: Q[], history: SatHistoryRow[], answers: SatAnswerRow[], now: Date,
  opts: SelectOpts & { maxSkills?: number; paceSec?: number } = {},
): WeakSession<Q> {
  const size = opts.size ?? SAT_SESSION_SIZE
  const rng = opts.rng ?? Math.random
  const skills = weakestSkills(skillReport(answers, opts.paceSec), opts.maxSkills ?? 3).map(s => s.skill)
  if (!skills.length) return { skills, questions: [] }
  const pool = candidates.filter(q => skills.includes(q.skill))
  const ctx = makeCtx(pool, history, rng)

  for (const q of selectReviewSession(pool, history, now, { size })) {
    if (ctx.out.length >= size) break
    ctx.chosen.add(q.id)
    ctx.picked.set(q.skill, (ctx.picked.get(q.skill) ?? 0) + 1)
    ctx.out.push(q)
  }
  const caps = capsFor(pool, size)
  for (const tiers of [[1, 2], [0], [3]] as Tier[][]) {
    const short = size - ctx.out.length
    if (short > 0) fillTiers(pool, short, tiers, caps, ctx)
  }
  return { skills, questions: ctx.out }
}
