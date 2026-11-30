// ── SAT skill report: which skills are weak (plan 3.2b) ─────────────────────
//
// Pure functions over a student's sat_answers, joined to the question's
// skill. Used by the SAT home page (the report) and by the session page
// (the "Work on my weak spots" session). No I/O here.

import { SAT_SKILLS, SAT_WEAK, SAT_RW_PACE_S } from './sat'

export interface SatAnswerRow {
  skill:       string
  correct:     boolean
  ms:          number
  answered_at: string
}

export type SkillStatus = 'new' | 'weak' | 'ok'

export interface SkillStat {
  skill:    string
  label:    string
  domain:   string
  /** Answers counted: the most recent SAT_WEAK.window. */
  answers:  number
  /** Share right, 0-1 (0 when there are no answers). */
  accuracy: number
  /** Average seconds per answer over the same answers. */
  avgSec:   number
  status:   SkillStatus
  /** Why it is weak, for the screen: 'accuracy', 'slow', or null. */
  reason:   'accuracy' | 'slow' | null
}

/** One row per skill in SAT_SKILLS, in display order. */
export function skillReport(rows: SatAnswerRow[], paceSec = SAT_RW_PACE_S): SkillStat[] {
  const bySkill = new Map<string, SatAnswerRow[]>()
  for (const r of rows) {
    if (!SAT_SKILLS[r.skill]) continue
    const list = bySkill.get(r.skill) ?? []
    list.push(r)
    bySkill.set(r.skill, list)
  }
  return Object.entries(SAT_SKILLS)
    .sort((a, b) => a[1].sort - b[1].sort)
    .map(([skill, info]) => {
      const recent = (bySkill.get(skill) ?? [])
        .slice()
        .sort((a, b) => (a.answered_at < b.answered_at ? 1 : a.answered_at > b.answered_at ? -1 : 0))
        .slice(0, SAT_WEAK.window)
      const n = recent.length
      const right = recent.filter(r => r.correct).length
      const accuracy = n ? right / n : 0
      const avgSec = n ? recent.reduce((s, r) => s + r.ms, 0) / n / 1000 : 0
      let status: SkillStatus = 'ok'
      let reason: SkillStat['reason'] = null
      if (n < SAT_WEAK.minAnswers) status = 'new'
      else if (accuracy < SAT_WEAK.accuracy) { status = 'weak'; reason = 'accuracy' }
      else if (avgSec > paceSec * SAT_WEAK.slowFactor) { status = 'weak'; reason = 'slow' }
      return { skill, label: info.label, domain: info.domain, answers: n, accuracy, avgSec, status, reason }
    })
}

/** The weakest skills, worst first: low accuracy before slow, then by
 *  accuracy, then slowest. Only skills with status 'weak'. */
export function weakestSkills(report: SkillStat[], n = 3): SkillStat[] {
  return report
    .filter(s => s.status === 'weak')
    .sort((a, b) =>
      (a.reason === b.reason ? 0 : a.reason === 'accuracy' ? -1 : 1)
      || a.accuracy - b.accuracy
      || b.avgSec - a.avgSec)
    .slice(0, n)
}
