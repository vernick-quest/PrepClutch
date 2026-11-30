// Validates the SAT Reading and Writing question files in supabase/sat/rw/<domain>.json
// against supabase/sat/FORMAT.md. build.mts refuses to write a migration unless
// this passes with no errors. Run on its own, from the repo root:
//
//   node supabase/sat/validate.mts                  errors and warnings
//   node supabase/sat/validate.mts --check          the same, plus the summary table
//   node supabase/sat/validate.mts --only conventions   print only one file's issues
//   node supabase/sat/validate.mts --fixture        the small fixture (bank-size targets off)
//   node supabase/sat/validate.mts --dir <dir>      read <dir>/<domain>.json instead
//
// ERRORS block the build: anything that would put a broken, unfair or unsafe
// question in front of a student, or make the migration wrong. WARNINGS are
// printed for a human to judge (difficulty mix, answer-length tells, bank size,
// prompt punctuation, curly quotes, shared sentences).
//
// Files may be missing, half-written or not JSON while the content lanes work:
// every such case is reported as an error, never a crash. A missing domain
// file is an error because the bank migration deactivates every question that
// is not in the files, so building without it would switch a whole domain off.
//
// It also refuses to build unless SAT_SKILLS in lib/sat.ts equals the Reading
// and Writing rows that migration 088 inserts into sat_skills, and (build.mts
// only) unless no question has a LOWER difficulty than in an earlier bank
// migration: points are computed from the current difficulty, so lowering it
// would take points away from every student who already answered it.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-ignore TS5097: Node's type stripping needs the .ts extension here.
import { SAT_DOMAINS, SAT_DOMAIN_ORDER, SAT_SKILLS, SAT_BLANK } from '../../lib/sat.ts'

export type Domain = 'info_ideas' | 'craft_structure' | 'expression' | 'conventions'

export interface DataTable { title?: string; columns: string[]; rows: string[][] }
export interface RawQuestion {
  id: string
  skill: string
  difficulty: number
  passage: string
  prompt: string
  options: string[]
  correct_index: number
  explanation: string
  data_table?: DataTable | null
  [k: string]: unknown
}
export interface BankFile { domain: Domain; file: string; questions: RawQuestion[] }
export interface Bank { dir: string; files: BankFile[] }
export interface Issue { level: 'error' | 'warn'; where: string; msg: string }
export interface SqlSkill { key: string; section: string; domain: string; label: string; sort: number }

const here = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(here, '../..')
export const RW_DIR = path.join(here, 'rw')
export const FIXTURE_DIR = path.join(here, 'fixtures', 'rw')
export const SQL_088 = path.join(ROOT, 'supabase/migrations/088_sat_foundation.sql')

export const DOMAINS: Domain[] = SAT_DOMAIN_ORDER as Domain[]
export const PREFIX: Record<Domain, string> = { info_ideas: 'info', craft_structure: 'craft', expression: 'expr', conventions: 'conv' }

/** Launch bank size per domain, docs/plans/sat-track.md section 3.2a. */
export const DOMAIN_TARGET: Record<Domain, number> = { info_ideas: 75, craft_structure: 75, expression: 50, conventions: 75 }
const skillsOf = (d: Domain) => Object.keys(SAT_SKILLS).filter(k => SAT_SKILLS[k].domain === d)
/** Launch count per skill, set by the conductor (the content lanes were briefed with these).
 *  They add up to DOMAIN_TARGET. A skill missing here falls back to an even split. */
export const SKILL_TARGET: Record<string, number> = {
  central_ideas: 20, evidence_textual: 20, evidence_quant: 15, inferences: 20,
  words_in_context: 35, text_structure: 25, cross_text: 15,
  rhetorical_synthesis: 25, transitions: 25,
  boundaries: 40, form_structure_sense: 35,
}
export const skillTarget = (skill: string) => {
  if (SKILL_TARGET[skill] !== undefined) return SKILL_TARGET[skill]
  const d = SAT_SKILLS[skill].domain as Domain
  return Math.ceil(DOMAIN_TARGET[d] / skillsOf(d).length)
}

/** FORMAT.md "blanks": required, allowed (ending the passage) or forbidden. */
export const BLANK_RULE: Record<string, 'required' | 'allowed' | 'forbidden'> = {
  words_in_context: 'required', transitions: 'required', boundaries: 'required', form_structure_sense: 'required',
  inferences: 'allowed', evidence_quant: 'allowed', evidence_textual: 'allowed',
  central_ideas: 'forbidden', text_structure: 'forbidden', cross_text: 'forbidden', rhetorical_synthesis: 'forbidden',
}
export const NOTES_INTRO = 'While researching a topic, a student has taken the following notes:'
const CONVENTIONS_PROMPT = 'Which choice completes the text so that it conforms to the conventions of Standard English?'
const KNOWN_KEYS = new Set(['id', 'skill', 'difficulty', 'passage', 'prompt', 'options', 'correct_index', 'explanation', 'data_table'])
const LETTER = ['A', 'B', 'C', 'D']
const DIFF_TARGET: Record<number, number> = { 1: 0.3, 2: 0.4, 3: 0.3 }

// -- Text helpers -------------------------------------------------------------

/** Words are whitespace tokens with a letter or digit. The blank counts as one word (the
 *  answer goes there); a lone dash or a "-" note bullet does not. */
export const wordCount = (s: string) => s.split(/\s+/).filter(w => /[\p{L}\p{N}]|_{6}/u.test(w)).length

/** Comparison form of a passage: case, spacing, punctuation, blanks and fixed labels ignored. */
export function normPassage(s: string): string {
  return s.normalize('NFKC').toLowerCase()
    .replace(NOTES_INTRO.toLowerCase(), ' ')
    .replace(/^text [12]$/gm, ' ')
    .replace(/_+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
/** Comparison form of an option: case and spacing ignored, punctuation KEPT ("times," is not "times;"). */
const normOption = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

const HTML_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(\s[^<>]*)?\/?>|&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/
const INVISIBLE = new RegExp('[' + String.fromCharCode(0xa0, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2028, 0x2029, 0x2060, 0xfeff) + ']')
const CURLY = new RegExp('[' + String.fromCharCode(0x2018, 0x2019, 0x201c, 0x201d) + ']')

/** Problems with any piece of student-facing text: HTML, Markdown, control characters. */
function textIssues(s: string, field: string, err: (m: string) => void, warn: (m: string) => void, opts: { newlines?: boolean } = {}) {
  if (HTML_TAG.test(s)) err(`${field} contains an HTML tag or entity (plain text only): ${JSON.stringify(s.match(HTML_TAG)![0])}`)
  if (/\*\*/.test(s)) err(`${field} contains Markdown bold (**)`)
  if (/^\s{0,3}#{1,6}(\s|$)/m.test(s)) err(`${field} contains a Markdown # heading`)
  if (/`/.test(s)) err(`${field} contains a backtick (Markdown code)`)
  if (CONTROL.test(s)) err(`${field} contains a control character (tab or similar)`)
  if (!opts.newlines && s.includes('\n')) err(`${field} contains a line break (only passages may)`)
  if (LONE_SURROGATE.test(s)) err(`${field} contains a broken Unicode character (lone surrogate)`)
  if (INVISIBLE.test(s)) warn(`${field} contains an invisible character (non-breaking or zero-width space)`)
  if (CURLY.test(s)) warn(`${field} has curly quotes (FORMAT.md: straight quotes)`)
  if (s !== s.trim()) warn(`${field} has leading or trailing spaces`)
}

/** Sentences with at least two words. */
const sentences = (s: string) => s.split(/(?<=[.!?])["')\]]*\s+/).filter(x => (x.match(/\p{L}+/gu) ?? []).length >= 2)

/** Choice letters an explanation names: "(A)", "choice B", "Choices A and C", "D)", a bare B/C/D, "A is". */
export function lettersNamed(s: string): Set<string> {
  const out = new Set<string>()
  for (const m of s.matchAll(/\(([A-D])\)/g)) out.add(m[1])
  for (const m of s.matchAll(/\b(?:[Cc]hoices?|[Oo]ptions?|[Aa]nswers?)\s+\(?([A-D](?:\)?(?:\s*,\s*|\s*,?\s*(?:and|or)\s+)\(?[A-D])*)\b/g)) {
    for (const l of m[1].match(/[A-D]/g) ?? []) out.add(l)
  }
  for (const m of s.matchAll(/(?:^|\s)([A-D])\)/g)) out.add(m[1])
  for (const m of s.matchAll(/\b([B-D])\b/g)) out.add(m[1])
  for (const m of s.matchAll(/(?:^|[^\w])A(?=[,.;:]|\s+(?:and|or|is|was|would|does|says|suggests|claims|uses|fits|states|describes|misreads|confuses|reverses|overstates|ignores|adds|creates|offers)\b)/g)) out.add('A')
  return out
}

// -- 088 skills ---------------------------------------------------------------

/** The sat_skills rows inserted by migration 088 (parsed from its INSERT). */
export function sqlSkills(sql: string): SqlSkill[] {
  const start = sql.indexOf('INSERT INTO sat_skills')
  if (start < 0) return []
  const end = sql.indexOf('ON CONFLICT', start)
  const body = sql.slice(start, end < 0 ? undefined : end)
  const out: SqlSkill[] = []
  for (const m of body.matchAll(/\(\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'((?:[^']|'')*)',\s*(\d+)\s*\)/g)) {
    out.push({ key: m[1], section: m[2], domain: m[3], label: m[4].replace(/''/g, "'"), sort: Number(m[5]) })
  }
  return out
}

/** SAT_SKILLS (lib/sat.ts) must equal 088's Reading and Writing sat_skills rows exactly. */
export function skillSetIssues(sql: string | null): Issue[] {
  const where = 'lib/sat.ts vs 088'
  if (sql === null) return [{ level: 'error', where, msg: `cannot read ${path.relative(ROOT, SQL_088)}` }]
  const rows = sqlSkills(sql).filter(r => r.section === 'rw')
  if (rows.length === 0) return [{ level: 'error', where, msg: 'found no rw rows in the INSERT INTO sat_skills of 088' }]
  const out: Issue[] = []
  const lib = Object.entries(SAT_SKILLS).filter(([, v]) => SAT_DOMAINS[v.domain]?.section === 'rw')
  const sqlByKey = new Map(rows.map(r => [r.key, r]))
  for (const [k, v] of lib) {
    const r = sqlByKey.get(k)
    if (!r) { out.push({ level: 'error', where, msg: `skill ${k} is in lib/sat.ts but not in 088 sat_skills` }); continue }
    if (r.domain !== v.domain) out.push({ level: 'error', where, msg: `skill ${k}: domain ${v.domain} in lib/sat.ts, ${r.domain} in 088` })
    if (r.label !== v.label) out.push({ level: 'error', where, msg: `skill ${k}: label ${JSON.stringify(v.label)} in lib/sat.ts, ${JSON.stringify(r.label)} in 088` })
    if (r.sort !== v.sort) out.push({ level: 'error', where, msg: `skill ${k}: sort ${v.sort} in lib/sat.ts, ${r.sort} in 088` })
  }
  for (const r of rows) if (!SAT_SKILLS[r.key]) out.push({ level: 'error', where, msg: `skill ${r.key} is in 088 sat_skills but not in lib/sat.ts` })
  for (const k of Object.keys(SAT_SKILLS)) if (!BLANK_RULE[k]) out.push({ level: 'error', where, msg: `skill ${k} has no blank rule in supabase/sat/validate.mts` })
  return out
}

// -- Loading ------------------------------------------------------------------

/** Reads <dir>/<domain>.json for every domain. Never throws: problems become issues. */
export function loadBank(dir: string, issues: Issue[], domains: Domain[] = DOMAINS): Bank {
  const bank: Bank = { dir, files: [] }
  if (!fs.existsSync(dir)) { issues.push({ level: 'error', where: path.relative(ROOT, dir) || dir, msg: 'directory does not exist' }); return bank }
  const expected = new Set(DOMAINS.map(d => `${d}.json`))
  for (const f of fs.readdirSync(dir).sort()) {
    if (f.endsWith('.json') && !expected.has(f)) issues.push({ level: 'error', where: f, msg: `unexpected file: questions must be in one of ${[...expected].join(', ')}` })
  }
  for (const d of domains) {
    const file = `${d}.json`
    const p = path.join(dir, file)
    if (!fs.existsSync(p)) {
      issues.push({ level: 'error', where: file, msg: `missing: no ${SAT_DOMAINS[d].label} questions yet (the build would deactivate the whole domain)` })
      continue
    }
    let raw: string
    try { raw = fs.readFileSync(p, 'utf8') } catch (e) { issues.push({ level: 'error', where: file, msg: `cannot read: ${(e as Error).message}` }); continue }
    if (raw.trim() === '') { issues.push({ level: 'error', where: file, msg: 'file is empty' }); continue }
    let json: unknown
    try { json = JSON.parse(raw) } catch (e) {
      const msg = (e as Error).message
      const pos = Number(msg.match(/position (\d+)/)?.[1])
      const line = Number.isFinite(pos) ? ` (line ${raw.slice(0, pos).split('\n').length})` : ''
      issues.push({ level: 'error', where: file, msg: `not valid JSON${line}: ${msg}` })
      continue
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) { issues.push({ level: 'error', where: file, msg: 'must be a JSON object {"domain": ..., "questions": [...]}' }); continue }
    const o = json as Record<string, unknown>
    if (o.domain !== d) issues.push({ level: 'error', where: file, msg: `"domain" is ${JSON.stringify(o.domain)}, expected "${d}"` })
    for (const k of Object.keys(o)) if (k !== 'domain' && k !== 'questions') issues.push({ level: 'warn', where: file, msg: `unknown top-level key "${k}" (ignored)` })
    if (!Array.isArray(o.questions)) { issues.push({ level: 'error', where: file, msg: '"questions" must be an array' }); continue }
    if (o.questions.length === 0) issues.push({ level: 'error', where: file, msg: 'has no questions' })
    bank.files.push({ domain: d, file, questions: o.questions as RawQuestion[] })
  }
  return bank
}

// -- Rules --------------------------------------------------------------------

export interface ValidateOpts {
  /** Fixture mode: no bank-size or difficulty-mix warnings. */
  fixture?: boolean
  /** The text of 088 (for the skill-set check). Default: read the real file. */
  sql088?: string | null
  /** Highest difficulty each id has had in an earlier bank migration (build.mts fills this). */
  prevDifficulty?: Map<string, { difficulty: number; file: string }>
}

export function validate(bank: Bank, opts: ValidateOpts = {}): Issue[] {
  const issues: Issue[] = []
  const sql088 = opts.sql088 !== undefined ? opts.sql088 : (fs.existsSync(SQL_088) ? fs.readFileSync(SQL_088, 'utf8') : null)
  issues.push(...skillSetIssues(sql088))

  const ids = new Map<string, string>()
  const passages: { where: string; norm: string; raw: string }[] = []

  for (const f of bank.files) {
    const W = f.file
    const idRe = new RegExp(`^rw-${PREFIX[f.domain]}-\\d{3}$`)
    f.questions.forEach((q, i) => {
      const Q = `${W} #${i + 1} ${q && typeof q === 'object' && typeof q.id === 'string' ? q.id : '(no id)'}`
      const err = (msg: string) => issues.push({ level: 'error', where: Q, msg })
      const warn = (msg: string) => issues.push({ level: 'warn', where: Q, msg })
      try {
        checkQuestion(q, f.domain, idRe, err, warn)
      } catch (e) {
        err(`could not be checked: ${(e as Error).message}`)
      }
      if (!q || typeof q !== 'object') return
      if (typeof q.id === 'string') {
        if (ids.has(q.id)) err(`duplicate id (also ${ids.get(q.id)})`)
        else ids.set(q.id, Q)
        const prev = opts.prevDifficulty?.get(q.id)
        if (prev && Number.isInteger(q.difficulty) && q.difficulty < prev.difficulty) {
          err(`difficulty lowered from ${prev.difficulty} (in ${prev.file}) to ${q.difficulty}: that takes points away from students who answered it. Keep the difficulty, or retire this id and add the question under a new id`)
        }
      }
      if (typeof q.passage === 'string') passages.push({ where: Q, norm: normPassage(q.passage), raw: q.passage })
    })
    fileChecks(f, opts, issues)
  }

  passageDuplicates(passages, issues)
  if (!opts.fixture) bankSizeWarnings(bank, issues)
  return issues
}

function checkQuestion(q: RawQuestion, domain: Domain, idRe: RegExp, err: (m: string) => void, warn: (m: string) => void): void {
  if (!q || typeof q !== 'object' || Array.isArray(q)) { err('not an object'); return }
  for (const k of Object.keys(q)) {
    if (k === 'figure_svg') err('figure_svg is not used for Reading and Writing (use data_table)')
    else if (!KNOWN_KEYS.has(k)) warn(`unknown key "${k}" (ignored, not loaded)`)
  }

  // id
  if (typeof q.id !== 'string') err('id is missing')
  else if (!idRe.test(q.id)) {
    const other = /^rw-([a-z]+)-\d{3}$/.exec(q.id)
    err(other ? `id prefix "${other[1]}" does not match the file (ids here look like ${idRe.source.slice(1, -7)}001)`
      : `id must look like rw-${PREFIX[domain]}-001`)
  }

  // skill
  const skill = typeof q.skill === 'string' ? q.skill : ''
  const info = SAT_SKILLS[skill]
  if (!info) err(`skill ${JSON.stringify(q.skill)} is not a skill in lib/sat.ts`)
  else if (info.domain !== domain) err(`skill ${skill} belongs to ${info.domain}, not ${domain}`)

  // difficulty
  if (!Number.isInteger(q.difficulty) || q.difficulty < 1 || q.difficulty > 3) err(`difficulty must be 1, 2 or 3 (got ${JSON.stringify(q.difficulty)})`)

  // passage
  if (typeof q.passage !== 'string' || !q.passage.trim()) err('passage is missing or empty')
  else checkPassage(q.passage, skill, err, warn)

  // prompt
  if (typeof q.prompt !== 'string' || !q.prompt.trim()) err('prompt is missing or empty')
  else {
    textIssues(q.prompt, 'prompt', err, warn)
    if (/_{2,}/.test(q.prompt)) err('prompt contains underscores (the blank goes in the passage)')
    if (!/[?:]$/.test(q.prompt.trim())) warn(`prompt does not end with "?" or ":"`)
    if (info?.domain === 'conventions' && q.prompt.trim() !== CONVENTIONS_PROMPT) warn(`conventions prompt is usually exactly "${CONVENTIONS_PROMPT}"`)
  }

  // options
  let opts: string[] | null = null
  if (!Array.isArray(q.options)) err('options must be an array of 4 strings')
  else {
    if (q.options.length !== 4) err(`${q.options.length} options, must be exactly 4`)
    const bad = q.options.findIndex(o => typeof o !== 'string' || !o.trim())
    if (bad >= 0) err(`option ${LETTER[bad] ?? bad + 1} is empty or not a string`)
    else {
      opts = q.options as string[]
      if (new Set(opts.map(normOption)).size !== opts.length) err('two options are the same')
      opts.forEach((o, k) => {
        const L = LETTER[k] ?? String(k + 1)
        if (/^\s*\(?[A-Da-d][).:]\s/.test(o) || /^\s*\([A-Da-d]\)/.test(o)) err(`option ${L} starts with a letter label (${JSON.stringify(o.slice(0, 4))}): the app adds the letters`)
        if (/_{2,}/.test(o)) err(`option ${L} contains underscores`)
        textIssues(o, `option ${L}`, err, warn)
      })
    }
  }

  // correct_index
  if (!Number.isInteger(q.correct_index) || q.correct_index < 0 || q.correct_index > 3) err(`correct_index must be 0-3 (got ${JSON.stringify(q.correct_index)})`)

  // explanation
  if (typeof q.explanation !== 'string' || !q.explanation.trim()) err('explanation is missing or empty')
  else {
    textIssues(q.explanation, 'explanation', err, warn)
    if (sentences(q.explanation).length < 2) err('explanation must be at least 2 sentences (why the answer is right, why the most tempting wrong choice is wrong)')
    const named = lettersNamed(q.explanation)
    if (named.size === 0) err('explanation names no choice letter (FORMAT.md: name the most tempting wrong choice by letter, e.g. "(B)" or "Choice B")')
    else if (Number.isInteger(q.correct_index) && [...named].every(l => l === LETTER[q.correct_index])) {
      warn(`explanation names only the correct letter ${LETTER[q.correct_index]}: also name the most tempting wrong choice`)
    }
  }

  // data_table
  const dt = q.data_table
  if (dt !== undefined && dt !== null) {
    if (skill !== 'evidence_quant') err(`data_table is only for evidence_quant, not ${skill || 'this skill'}`)
    checkTable(dt, err, warn)
  }
}

function checkPassage(p: string, skill: string, err: (m: string) => void, warn: (m: string) => void): void {
  textIssues(p, 'passage', err, warn, { newlines: true })
  const lines = p.split('\n')
  let words = wordCount(p)

  if (skill === 'cross_text') {
    const t1 = lines.findIndex(l => l.trim() === 'Text 1')
    const t2 = lines.findIndex(l => l.trim() === 'Text 2')
    if (t1 < 0 || t2 < 0) err('cross_text passage needs a line "Text 1" and a line "Text 2"')
    else {
      if (lines[0] !== 'Text 1') err('cross_text passage must start with the line "Text 1"')
      if (t2 < t1) err('"Text 2" comes before "Text 1"')
      if (lines.filter(l => /^text [12]$/i.test(l.trim())).length !== 2) err('"Text 1" and "Text 2" must each appear exactly once')
      const one = lines.slice(t1 + 1, t2).join(' ')
      const two = lines.slice(t2 + 1).join(' ')
      if (wordCount(one) < 10 || wordCount(two) < 10) err('each text needs at least 10 words')
      words = wordCount(one) + wordCount(two)
    }
    if (words < 25 || words > 250) err(`passage is ${words} words: cross_text needs 25-250 in total`)
  } else {
    if (lines.some(l => /^text [12]$/i.test(l.trim()))) err('"Text 1"/"Text 2" labels are only for cross_text')
    if (words < 25 || words > 150) err(`passage is ${words} words: must be 25-150`)
  }

  if (skill === 'rhetorical_synthesis') {
    if (lines[0] !== NOTES_INTRO) err(`rhetorical_synthesis passage must start with the line "${NOTES_INTRO}"`)
    const notes = lines.slice(1).filter(l => l.trim())
    if (notes.filter(l => l.startsWith('- ')).length < 3) err('rhetorical_synthesis needs at least 3 notes, one per line, each starting "- "')
    const stray = notes.find(l => !l.startsWith('- '))
    if (stray !== undefined) err(`every line after the notes sentence must be a note starting "- " (found ${JSON.stringify(stray.slice(0, 30))})`)
  } else if (p.startsWith(NOTES_INTRO)) {
    err('only rhetorical_synthesis passages start with the notes sentence')
  }

  // Blanks: exactly six underscores, at most one, per the skill's rule.
  const runs = [...p.matchAll(/_+/g)].map(m => m[0].length)
  for (const n of runs) if (n !== SAT_BLANK.length) err(`a run of ${n} underscore${n === 1 ? '' : 's'}: a blank is exactly ${SAT_BLANK.length} (${SAT_BLANK})`)
  const blanks = runs.filter(n => n === SAT_BLANK.length).length
  if (blanks > 1) err(`${blanks} blanks: a passage has at most one`)
  const rule = BLANK_RULE[skill]
  if (rule === 'required' && blanks === 0) err(`${skill} needs a blank (${SAT_BLANK}) in the passage`)
  if (rule === 'forbidden' && blanks > 0) err(`${skill} passages must not have a blank`)
  if (rule === 'allowed' && blanks === 1 && !new RegExp(`${SAT_BLANK}[.!?"')\\]]*$`).test(p.trim())) {
    warn(`${skill}: a blank should end the passage ("...completes the text?")`)
  }
}

function checkTable(dt: unknown, err: (m: string) => void, warn: (m: string) => void): void {
  if (typeof dt !== 'object' || dt === null || Array.isArray(dt)) { err('data_table must be an object {title?, columns, rows} or null'); return }
  const t = dt as Record<string, unknown>
  for (const k of Object.keys(t)) if (!['title', 'columns', 'rows'].includes(k)) err(`data_table has unknown key "${k}"`)
  if (t.title !== undefined) {
    if (typeof t.title !== 'string' || !t.title.trim()) err('data_table.title must be a non-empty string when present')
    else textIssues(t.title, 'data_table.title', err, warn)
  }
  const cols = t.columns
  if (!Array.isArray(cols) || cols.length === 0) { err('data_table.columns must be a non-empty array of strings'); return }
  if (cols.length > 6) err(`data_table has ${cols.length} columns (max 6)`)
  cols.forEach((c, k) => {
    if (typeof c !== 'string') err(`data_table column ${k + 1} is ${JSON.stringify(c)}: every cell is a string`)
    else { if (!c.trim()) err(`data_table column ${k + 1} is empty`); textIssues(c, `data_table column ${k + 1}`, err, warn) }
  })
  const rows = t.rows
  if (!Array.isArray(rows) || rows.length === 0) { err('data_table.rows must be a non-empty array of rows'); return }
  if (rows.length > 8) err(`data_table has ${rows.length} rows (max 8)`)
  rows.forEach((r, k) => {
    if (!Array.isArray(r)) { err(`data_table row ${k + 1} must be an array of strings`); return }
    if (r.length !== cols.length) err(`data_table row ${k + 1} has ${r.length} cells, columns has ${cols.length}`)
    r.forEach((c, j) => {
      if (typeof c !== 'string') err(`data_table row ${k + 1} cell ${j + 1} is ${JSON.stringify(c)}: every cell is a string (write "1,200", not 1200)`)
      else { if (!c.trim()) warn(`data_table row ${k + 1} cell ${j + 1} is empty`); textIssues(c, `data_table row ${k + 1} cell ${j + 1}`, err, warn) }
    })
  })
}

/** Per-file checks: answer-key balance, the longest-answer tell, difficulty mix. */
function fileChecks(f: BankFile, opts: ValidateOpts, issues: Issue[]): void {
  const W = f.file
  const qs = f.questions.filter(q => q && typeof q === 'object')
  const keys = qs.map(q => q.correct_index).filter(k => Number.isInteger(k) && k >= 0 && k <= 3)
  if (keys.length >= 20) {
    for (let L = 0; L < 4; L++) {
      const share = keys.filter(k => k === L).length / keys.length
      const pct = `${(share * 100).toFixed(1)}%`
      if (share < 0.15 - 1e-9 || share > 0.35 + 1e-9) issues.push({ level: 'error', where: W, msg: `answer ${LETTER[L]} is ${pct} of the key (must be 15-35%, aim 20-30%)` })
      else if (share < 0.2 - 1e-9 || share > 0.3 + 1e-9) issues.push({ level: 'warn', where: W, msg: `answer ${LETTER[L]} is ${pct} of the key (aim 20-30%)` })
    }
    let run = 1
    for (let i = 1; i < keys.length; i++) {
      run = keys[i] === keys[i - 1] ? run + 1 : 1
      if (run === 4) issues.push({ level: 'warn', where: W, msg: `answer ${LETTER[keys[i]]} 4 times in a row ending at #${i + 1}` })
    }
  }
  const longest = longestShare(qs)
  if (longest.n >= 5 && longest.share > 0.4) {
    issues.push({ level: 'warn', where: W, msg: `the correct option is the strictly longest in ${longest.count} of ${longest.n} questions (${Math.round(longest.share * 100)}%, keep it under 40%)` })
  }
  if (!opts.fixture) {
    for (const skill of skillsOf(f.domain)) {
      const s = qs.filter(q => q.skill === skill)
      if (s.length < 10) continue
      const shares = [1, 2, 3].map(d => s.filter(q => q.difficulty === d).length / s.length)
      if (shares.some((x, k) => Math.abs(x - DIFF_TARGET[k + 1]) > 0.15)) {
        issues.push({ level: 'warn', where: `${W} ${skill}`, msg: `difficulty mix ${shares.map(x => Math.round(x * 100)).join('/')}% easy/medium/hard (aim about 30/40/30)` })
      }
    }
  }
}

export function longestShare(qs: RawQuestion[]): { count: number; n: number; share: number } {
  let count = 0, n = 0
  for (const q of qs) {
    if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every(o => typeof o === 'string')) continue
    if (!Number.isInteger(q.correct_index) || q.correct_index < 0 || q.correct_index > 3) continue
    n++
    const lens = q.options.map(o => o.trim().length)
    if (lens.every((l, k) => k === q.correct_index || l < lens[q.correct_index])) count++
  }
  return { count, n, share: n ? count / n : 0 }
}

/** Identical (after normalising) and near-identical passages, across all files. */
function passageDuplicates(ps: { where: string; norm: string; raw: string }[], issues: Issue[]): void {
  const exact = new Map<string, string>()
  for (const p of ps) {
    if (!p.norm) continue
    const o = exact.get(p.norm)
    if (o) issues.push({ level: 'error', where: p.where, msg: `duplicate passage (same text as ${o}, ignoring case, spacing and punctuation)` })
    else exact.set(p.norm, p.where)
  }
  // Near duplicates: Jaccard similarity of word trigrams, via an inverted index.
  const grams = ps.map(p => {
    const w = p.norm.split(' ').filter(Boolean)
    const s = new Set<string>()
    for (let i = 0; i + 2 < w.length; i++) s.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`)
    return s
  })
  const index = new Map<string, number[]>()
  grams.forEach((s, i) => { for (const g of s) { const l = index.get(g); if (l) l.push(i); else index.set(g, [i]) } })
  const shared = new Map<string, number>()
  for (const l of index.values()) {
    if (l.length > 50) continue   // boilerplate shared by many passages is not a duplicate signal
    for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
      const k = `${l[a]},${l[b]}`
      shared.set(k, (shared.get(k) ?? 0) + 1)
    }
  }
  for (const [k, inter] of shared) {
    const [a, b] = k.split(',').map(Number)
    if (ps[a].norm === ps[b].norm) continue
    const j = inter / (grams[a].size + grams[b].size - inter)
    if (j >= 0.5) issues.push({ level: 'error', where: ps[b].where, msg: `near-duplicate passage (${Math.round(j * 100)}% the same as ${ps[a].where})` })
    else if (j >= 0.25) issues.push({ level: 'warn', where: ps[b].where, msg: `passage overlaps ${Math.round(j * 100)}% with ${ps[a].where}` })
  }
  // The same sentence (8+ words) in two passages.
  const seen = new Map<string, string>()
  for (const p of ps) {
    const mine = new Set<string>()
    for (const s of sentences(p.raw)) {
      const n = normPassage(s)
      if (n.split(' ').length < 8 || mine.has(n)) continue
      mine.add(n)
      const o = seen.get(n)
      if (o && o !== p.where) issues.push({ level: 'warn', where: p.where, msg: `shares a sentence with ${o}: "${s.slice(0, 60)}"` })
      else seen.set(n, p.where)
    }
  }
}

function bankSizeWarnings(bank: Bank, issues: Issue[]): void {
  for (const f of bank.files) {
    const qs = f.questions.filter(q => q && typeof q === 'object')
    if (qs.length < DOMAIN_TARGET[f.domain]) issues.push({ level: 'warn', where: f.file, msg: `${qs.length} questions, launch target ${DOMAIN_TARGET[f.domain]} (plan 3.2a)` })
    for (const skill of skillsOf(f.domain)) {
      const c = qs.filter(q => q.skill === skill).length
      if (c < skillTarget(skill)) issues.push({ level: 'warn', where: `${f.file} ${skill}`, msg: `${c} questions, launch target ${skillTarget(skill)}` })
    }
  }
}

// -- Output -------------------------------------------------------------------

export function printIssues(issues: Issue[], only?: string): void {
  const shown = only ? issues.filter(i => i.where.startsWith(`${only}.json`) || i.where.startsWith(only)) : issues
  for (const i of [...shown.filter(i => i.level === 'error'), ...shown.filter(i => i.level === 'warn')]) {
    console.log(`${i.level === 'error' ? 'ERROR' : 'warn '}  ${i.where}: ${i.msg}`)
  }
  const e = issues.filter(i => i.level === 'error').length
  const se = shown.filter(i => i.level === 'error').length
  console.log(only
    ? `${se} error(s), ${shown.length - se} warning(s) in ${only} (${e} error(s) in all)`
    : `${e} error(s), ${issues.length - e} warning(s)`)
}

const pad = (s: string | number, n: number) => String(s).padStart(n)
const padR = (s: string, n: number) => s.padEnd(n)

/** The --check table: count by difficulty per domain and skill, then key balance per file. */
export function summary(bank: Bank, opts: { fixture?: boolean } = {}): string {
  const L: string[] = []
  const all = bank.files.flatMap(f => f.questions.filter(q => q && typeof q === 'object'))
  L.push(`SAT Reading and Writing bank: ${path.relative(ROOT, bank.dir) || bank.dir}`)
  L.push(`${padR('domain / skill', 34)}${pad('easy', 6)}${pad('med', 6)}${pad('hard', 6)}${pad('total', 7)}${pad('target', 8)}`)
  const row = (label: string, qs: RawQuestion[], target: number | string) =>
    `${padR(label, 34)}${[1, 2, 3].map(d => pad(qs.filter(q => q.difficulty === d).length, 6)).join('')}${pad(qs.length, 7)}${pad(target, 8)}`
  for (const d of DOMAINS) {
    const f = bank.files.find(x => x.domain === d)
    const qs = f ? f.questions.filter(q => q && typeof q === 'object') : []
    L.push(row(`${SAT_DOMAINS[d].label}${f ? '' : ' (no file)'}`, qs, opts.fixture ? '-' : DOMAIN_TARGET[d]))
    for (const s of skillsOf(d)) L.push(row(`  ${s}`, qs.filter(q => q.skill === s), opts.fixture ? '-' : skillTarget(s)))
    const stray = qs.filter(q => !skillsOf(d).includes(q.skill))
    if (stray.length) L.push(row('  (unknown or wrong-domain skill)', stray, '-'))
  }
  L.push(row('TOTAL', all, opts.fixture ? '-' : Object.values(DOMAIN_TARGET).reduce((a, b) => a + b, 0)))
  L.push('')
  L.push(`${padR('answer key per file', 22)}${pad('n', 5)}${LETTER.map(l => pad(l, 7)).join('')}${pad('longest=right', 15)}`)
  for (const f of bank.files) {
    const qs = f.questions.filter(q => q && typeof q === 'object')
    const keys = qs.map(q => q.correct_index).filter(k => Number.isInteger(k) && k >= 0 && k <= 3)
    const pc = (L: number) => keys.length ? `${Math.round(100 * keys.filter(k => k === L).length / keys.length)}%` : '-'
    const lg = longestShare(qs)
    L.push(`${padR(f.file, 22)}${pad(qs.length, 5)}${[0, 1, 2, 3].map(k => pad(pc(k), 7)).join('')}${pad(lg.n ? `${Math.round(lg.share * 100)}%` : '-', 15)}`)
  }
  L.push(`(key balance is enforced at 20+ questions per file: 15-35% is required, 20-30% is the aim. longest=right should stay under 40%.)`)
  return L.join('\n')
}

// -- CLI ----------------------------------------------------------------------

export function cliDir(argv: string[], fixture: boolean): string {
  const i = argv.indexOf('--dir')
  return i >= 0 ? path.resolve(argv[i + 1]) : fixture ? FIXTURE_DIR : RW_DIR
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2)
  const fixture = argv.includes('--fixture')
  const oi = argv.indexOf('--only')
  const only = oi >= 0 ? argv[oi + 1] : undefined
  if (only && !DOMAINS.includes(only as Domain)) { console.log(`--only must be one of ${DOMAINS.join(', ')}`); process.exit(2) }
  const issues: Issue[] = []
  const bank = loadBank(cliDir(argv, fixture), issues)
  issues.push(...validate(bank, { fixture }))
  if (argv.includes('--check')) { console.log(summary(bank, { fixture })); console.log('') }
  printIssues(issues, only)
  process.exit(issues.some(i => i.level === 'error') ? 1 : 0)
}
