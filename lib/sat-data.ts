// ── SAT data loading shared by the SAT pages (server side) ──────────────────
//
// sat_questions has column-level grants: correct_index and explanation are
// not readable by students, so every select must LIST its columns. A
// select('*') is refused by the database.

import type { SatAnswerRow } from './sat-report'

/** Columns a student may read from sat_questions. */
export const SAT_QUESTION_COLUMNS = 'id, content_id, skill, difficulty, passage, prompt, options, figure_svg, data_table, active'

export interface SatQuestion {
  id:         string
  content_id: string
  skill:      string
  difficulty: number
  passage:    string
  prompt:     string
  options:    string[]
  figure_svg: string | null
  data_table: { title?: string; columns: string[]; rows: string[][] } | null
  active:     boolean
}

/** False until migration 088 is applied: a missing table or view answers
 *  PostgREST's PGRST205 (not Postgres 42P01). Any other error is real. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function satReady(supabase: any): Promise<boolean> {
  const { error } = await supabase.from('sat_skills').select('skill_key').limit(1)
  if (!error) return true
  if (error.code === 'PGRST205' || error.code === '42P01') return false
  throw new Error(`SAT tables check failed: ${error.message}`)
}

/** A student's most recent answers with each question's skill, newest first,
 *  for lib/sat-report.ts. Capped: the report only looks at the last 20 per
 *  skill, and 2,000 answers covers that for every skill many times over. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadSatAnswerRows(supabase: any, userId: string, limit = 2000): Promise<SatAnswerRow[]> {
  const { data: answers, error } = await supabase
    .from('sat_answers')
    .select('question_id, correct, ms, answered_at')
    .eq('user_id', userId)
    .order('answered_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`loading SAT answers failed: ${error.message}`)
  if (!answers?.length) return []
  const ids = [...new Set((answers as { question_id: string }[]).map(a => a.question_id))]
  const skillOf = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 100) {  // 100 ids keeps the GET URL well under server limits
    const { data: qs, error: qe } = await supabase.from('sat_questions').select('id, skill').in('id', ids.slice(i, i + 100))
    if (qe) throw new Error(`loading SAT question skills failed: ${qe.message}`)
    for (const q of qs ?? []) skillOf.set(q.id, q.skill)
  }
  return (answers as { question_id: string; correct: boolean; ms: number; answered_at: string }[])
    .filter(a => skillOf.has(a.question_id))
    .map(a => ({ skill: skillOf.get(a.question_id)!, correct: a.correct, ms: a.ms, answered_at: a.answered_at }))
}
