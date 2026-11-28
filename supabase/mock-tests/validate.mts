// Validates the HSPT mock-test content in supabase/mock-tests/test<N>/<section>.json
// against the contract in the lanes' brief. build.mts refuses to write a
// migration unless this passes. Run on its own:
//
//   node supabase/mock-tests/validate.mts            every test directory present
//   node supabase/mock-tests/validate.mts --fixture  the small fixture (counts relaxed)
//
// Errors block the build. Warnings (difficulty mix, subtype mix, short
// passages, unknown keys) are printed for a human to judge.
//
// Duplicate prompts. A prompt is compared as text (lowercased, punctuation
// and spacing ignored). A stem used for many questions ("Which word does not
// belong with the others?", "Which sentence is written correctly?") is
// GENERIC: every word in it is question-stem vocabulary (STEM_WORDS), so the
// question lives in its options, and the prompt AND the set of options must
// match to count as a duplicate. Any other prompt ("TIDY most nearly means:",
// "Glove is to hand as sock is to:", a number series) is SPECIFIC and a
// duplicate on the prompt alone. Comprehension questions are compared
// together with their passage. A specific-looking stem repeated in a file is
// reported as a duplicate: add its words to STEM_WORDS if it really is a
// stem (false alarms are safer than a missed duplicate). The existing bank is every
// string literal in supabase/seed_questions.sql, supabase/reading_passages.sql
// and the question-adding migrations (020-024, 034-038).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOCK_SECTIONS, MOCK_SECTION_SPEC, MOCK_SUBTYPES } from '../../lib/mock-tests.ts'

type Section = 'verbal' | 'quantitative' | 'reading' | 'math' | 'language'

export interface RawQuestion {
  id: string
  subtype: string
  difficulty: number
  prompt: string
  options: string[]
  correct_index: number
  explanation: string
  figure_svg?: string
  [k: string]: unknown
}
export interface RawPassage { id: string; title: string; text: string; question_ids: string[]; [k: string]: unknown }
export interface SectionFile { test: number; section: string; questions: RawQuestion[]; passages?: RawPassage[]; [k: string]: unknown }
export interface LoadedTest { test: number; dir: string; files: Partial<Record<Section, SectionFile>> }
export interface Issue { level: 'error' | 'warn'; where: string; msg: string }
export interface Bank { strings: Map<string, number>; optionSets: Set<string> }

const here = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(here, '../..')

// Target mix per test section (the brief's table). Reading is exact.
const MIX: Record<Section, Record<string, number>> = {
  verbal:       { synonym: 15, antonym: 10, analogy: 10, logic: 10, classification: 15 },
  quantitative: { series: 18, geometric_comparison: 9, nongeometric_comparison: 9, manipulation: 16 },
  reading:      { comprehension: 40, vocabulary: 22 },
  math:         { concepts: 24, problem_solving: 40 },
  language:     { usage: 40, spelling: 10, composition: 10 },
}
const LOGIC_OPTIONS = ['True', 'False', 'Uncertain']
const KNOWN_Q_KEYS = new Set(['id', 'subtype', 'difficulty', 'prompt', 'options', 'correct_index', 'explanation', 'figure_svg'])
const KNOWN_P_KEYS = new Set(['id', 'title', 'text', 'question_ids'])
const LETTER = ['A', 'B', 'C', 'D']
const STEM_WORDS = new Set((
  'a an the of to in on at for and or as is are was be by it its this that these those which what who ' +
  'whom whose where when why how does do did not no word words belong belongs with others other rest group ' +
  'sentence sentences written correctly correct incorrectly error errors mistake mistakes has have contains ' +
  'contain punctuation punctuated capitalization capitalized spelling spelled misspelled usage grammar ' +
  'choose select find pick best answer underlined phrase same opposite meaning means mean most nearly ' +
  'following statement statements one part shown below above complete completes combine combines combined ' +
  'joins join two ideas into topic supporting transition would fit fits paragraph passage main idea mainly ' +
  'mostly about title primary purpose author tone story selection writer can you infer suggests according ' +
  'verb verbs noun nouns pronoun pronouns adjective adverb uses used use way if there any none'
).split(' '))
// **bold**, __bold__, `code`, # heading. A ___ blank (HSPT fill-in) is fine.
const MARKDOWN = /\*\*|__[^_\s][^_]*__|`|^\s*#/m

/** Comparison form of a prompt, option or passage: case, curly quotes and
 *  spacing ignored. Punctuation and signs are KEPT, because they are the
 *  question: "−1" is not "1", and a comma splice is not its fix. */
export function norm(s: string): string {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}
/** Just the words, for deciding whether a prompt is a generic stem. */
const words = (s: string) => norm(s).replace(/[^\p{L}\p{N}']+/gu, ' ').trim().split(' ')
const optKey = (opts: string[]) => opts.map(norm).sort().join('|')

// ── Loading ──────────────────────────────────────────────────────────────────

/** --dir <base> (or MOCK_TESTS_DIR) reads test<N>/ from elsewhere, e.g. a
 *  scratch copy that merges every lane's files before they are merged. */
export function testDir(n: number, fixture = false): string {
  const i = process.argv.indexOf('--dir')
  const base = i >= 0 ? path.resolve(process.argv[i + 1]) : process.env.MOCK_TESTS_DIR ?? here
  return fixture ? path.join(here, 'fixtures', `test${n}`) : path.join(base, `test${n}`)
}

export function loadTest(n: number, dir: string, issues: Issue[]): LoadedTest {
  const t: LoadedTest = { test: n, dir, files: {} }
  for (const s of MOCK_SECTIONS as Section[]) {
    const f = path.join(dir, `${s}.json`)
    if (!fs.existsSync(f)) { issues.push({ level: 'error', where: `test${n}`, msg: `missing ${s}.json` }); continue }
    try {
      t.files[s] = JSON.parse(fs.readFileSync(f, 'utf8'))
    } catch (e) {
      issues.push({ level: 'error', where: `test${n}/${s}.json`, msg: `not valid JSON: ${(e as Error).message}` })
    }
  }
  return t
}

let bankCache: Bank | null = null
export function loadBank(): Bank {
  if (bankCache) return bankCache
  const files = [
    'supabase/seed_questions.sql', 'supabase/reading_passages.sql',
    ...fs.readdirSync(path.join(ROOT, 'supabase/migrations'))
      .filter(f => /^0(2[0-4]|3[4-8])_add_.*\.sql$/.test(f)).map(f => `supabase/migrations/${f}`),
  ]
  const strings = new Map<string, number>()
  const optionSets = new Set<string>()
  for (const rel of files) {
    const p = path.join(ROOT, rel)
    if (!fs.existsSync(p)) continue
    const sql = fs.readFileSync(p, 'utf8').split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
    for (const m of sql.matchAll(/'((?:[^']|'')*)'/g)) {
      const v = m[1].replace(/''/g, "'")
      if (v.startsWith('[')) {
        try {
          const arr = JSON.parse(v)
          if (Array.isArray(arr) && arr.every(x => typeof x === 'string')) { optionSets.add(optKey(arr)); continue }
        } catch { /* not options */ }
      }
      const k = norm(v)
      if (k.length >= 8) strings.set(k, (strings.get(k) ?? 0) + 1)
    }
  }
  bankCache = { strings, optionSets }
  return bankCache
}

// ── SVG safety ───────────────────────────────────────────────────────────────

export function svgProblems(svg: unknown): string[] {
  if (typeof svg !== 'string') return ['figure_svg must be a string']
  const out: string[] = []
  const s = svg.trim()
  if (!/^<svg[\s>]/i.test(s)) out.push('must start with <svg')
  if (!/<\/svg>$/i.test(s)) out.push('must end with </svg>')
  if (!/\sviewBox\s*=\s*["'][^"']+["']/.test(s)) out.push('needs a viewBox')
  if (/<script/i.test(s)) out.push('contains <script>')
  if (/\son[a-z]+\s*=/i.test(s)) out.push('contains an on* event attribute')
  if (/<foreignObject/i.test(s)) out.push('contains <foreignObject>')
  if (/<image[\s>]/i.test(s)) out.push('contains <image>')
  if (/javascript:/i.test(s)) out.push('contains javascript:')
  if (/@import/i.test(s)) out.push('contains @import')
  for (const m of s.matchAll(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) {
    if (!m[1].startsWith('#')) out.push(`href to "${m[1]}" (only #local refs allowed)`)
  }
  for (const m of s.matchAll(/url\(\s*['"]?([^)'"]*)/gi)) {
    if (!m[1].startsWith('#')) out.push(`url(${m[1]}) (only #local refs allowed)`)
  }
  if (s.length > 20_000) out.push(`too large (${s.length} chars, max 20000)`)
  return out
}

// ── Rules ────────────────────────────────────────────────────────────────────

export function validate(tests: LoadedTest[], opts: { fixture?: boolean; bank?: Bank } = {}): Issue[] {
  const issues: Issue[] = []
  const err = (where: string, msg: string) => issues.push({ level: 'error', where, msg })
  const warn = (where: string, msg: string) => issues.push({ level: 'warn', where, msg })
  const bank = opts.bank ?? loadBank()

  const allIds = new Map<string, string>()
  const passageIds = new Map<string, string>()
  // Duplicate detection across every test given.
  const byPrompt = new Map<string, string[]>()       // specific prompt -> ids
  const byPromptOpts = new Map<string, string[]>()   // generic prompt + options -> ids
  const byPassage = new Map<string, string[]>()      // passage text -> passage ids
  const vocabPlacement = new Map<number, 'first' | 'last' | 'none'>()

  for (const t of tests) {
    for (const s of MOCK_SECTIONS as Section[]) {
      const file = t.files[s]
      const W = `test${t.test}/${s}`
      if (!file) continue
      if (file.test !== t.test) err(W, `"test" is ${JSON.stringify(file.test)}, expected ${t.test}`)
      if (file.section !== s) err(W, `"section" is ${JSON.stringify(file.section)}, expected "${s}"`)
      for (const k of Object.keys(file)) if (!['test', 'section', 'questions', 'passages'].includes(k)) warn(W, `unknown top-level key "${k}"`)
      if (!Array.isArray(file.questions)) { err(W, '"questions" must be an array'); continue }
      const qs = file.questions

      const want = MOCK_SECTION_SPEC[s].questions
      if (!opts.fixture && qs.length !== want) err(W, `${qs.length} questions, the HSPT has exactly ${want}`)
      if (opts.fixture && qs.length === 0) err(W, 'no questions')

      // Per-question schema.
      const idRe = new RegExp(`^t${t.test}-${s}-\\d{3}$`)
      for (const [i, q] of qs.entries()) {
        const Q = `${W} #${i + 1} ${typeof q?.id === 'string' ? q.id : '(no id)'}`
        if (!q || typeof q !== 'object') { err(Q, 'not an object'); continue }
        for (const k of Object.keys(q)) if (!KNOWN_Q_KEYS.has(k)) warn(Q, `unknown key "${k}"`)
        if (typeof q.id !== 'string' || !idRe.test(q.id)) err(Q, `id must look like t${t.test}-${s}-001`)
        else if (allIds.has(q.id)) err(Q, `duplicate id (also ${allIds.get(q.id)})`)
        else allIds.set(q.id, Q)
        if (!MOCK_SUBTYPES[s].includes(q.subtype)) err(Q, `subtype "${q.subtype}" is not one of ${MOCK_SUBTYPES[s].join(', ')}`)
        if (![1, 2, 3].includes(q.difficulty)) err(Q, `difficulty must be 1, 2 or 3`)
        if (typeof q.prompt !== 'string' || !q.prompt.trim()) err(Q, 'prompt is empty')
        else if (MARKDOWN.test(q.prompt)) err(Q, 'prompt has markdown (plain text only)')
        if (typeof q.explanation !== 'string' || q.explanation.trim().length < 20) err(Q, 'explanation missing or too short')

        const isLogic = s === 'verbal' && q.subtype === 'logic'
        if (!Array.isArray(q.options) || !q.options.every(o => typeof o === 'string' && o.trim() !== '')) {
          err(Q, 'options must be non-empty strings')
        } else {
          if (isLogic) {
            if (JSON.stringify(q.options) !== JSON.stringify(LOGIC_OPTIONS)) err(Q, `logic options must be exactly ${JSON.stringify(LOGIC_OPTIONS)}`)
          } else if (q.options.length !== 4) {
            err(Q, `${q.options.length} options, must be exactly 4`)
          }
          if (new Set(q.options.map(norm)).size !== q.options.length) err(Q, 'two options are the same')
          if (q.options.some(o => MARKDOWN.test(o))) err(Q, 'option has markdown (plain text only)')
        }
        if (!Number.isInteger(q.correct_index) || q.correct_index < 0 || q.correct_index >= (Array.isArray(q.options) ? q.options.length : 4)) {
          err(Q, `correct_index ${JSON.stringify(q.correct_index)} is out of range`)
        }
        if (q.figure_svg !== undefined && q.figure_svg !== null) {
          for (const p of svgProblems(q.figure_svg)) err(Q, `figure_svg ${p}`)
        }
      }

      // Answer-letter spread and runs, per test section.
      const keys = qs.map(q => q?.correct_index).filter(Number.isInteger) as number[]
      if (keys.length === qs.length && qs.length > 0) {
        for (let L = 0; L < 4; L++) {
          const share = keys.filter(k => k === L).length / keys.length
          if (share < 0.2 - 1e-9 || share > 0.3 + 1e-9) {
            err(W, `answer ${LETTER[L]} is ${(share * 100).toFixed(1)}% of the key (must be 20-30%)`)
          }
        }
        let run = 1
        for (let i = 1; i < keys.length; i++) {
          run = keys[i] === keys[i - 1] ? run + 1 : 1
          if (run > 3) { err(W, `answer ${LETTER[keys[i]]} ${run} times in a row ending at #${i + 1} (max 3)`); break }
        }
      }

      // Mixes (warnings, except reading's fixed split).
      if (!opts.fixture) {
        const n = qs.length || 1
        const d = [1, 2, 3].map(x => qs.filter(q => q?.difficulty === x).length / n)
        if (d.some(x => x < 0.2 || x > 0.5)) warn(W, `difficulty mix ${d.map(x => Math.round(x * 100)).join('/')}% (aim ~30/40/30)`)
        for (const [sub, target] of Object.entries(MIX[s])) {
          const c = qs.filter(q => q?.subtype === sub).length
          if (s === 'reading') { if (c !== target) err(W, `${c} ${sub} questions, must be ${target}`) }
          else if (Math.abs(c - target) > 3) warn(W, `${c} ${sub} questions (target ~${target})`)
        }
      }

      // Passages.
      const passageOf = new Map<string, RawPassage>()
      if (s !== 'reading') {
        if (file.passages !== undefined) err(W, 'only reading has passages')
      } else {
        const ps = file.passages
        if (!Array.isArray(ps) || ps.length === 0) err(W, 'reading needs a "passages" array')
        else {
          if (!opts.fixture && ps.length !== 6) err(W, `${ps.length} passages, must be 6`)
          const pidRe = new RegExp(`^t${t.test}-p\\d+$`)
          const index = new Map(qs.map((q, i) => [q?.id, i]))
          let lastEnd = -1
          for (const p of ps) {
            const P = `${W} passage ${p?.id ?? '(no id)'}`
            for (const k of Object.keys(p ?? {})) if (!KNOWN_P_KEYS.has(k)) warn(P, `unknown key "${k}"`)
            if (typeof p?.id !== 'string' || !pidRe.test(p.id)) err(P, `id must look like t${t.test}-p1`)
            else if (passageIds.has(p.id)) err(P, 'duplicate passage id')
            else passageIds.set(p.id, P)
            if (typeof p?.title !== 'string' || !p.title.trim()) err(P, 'title is empty')
            if (typeof p?.text !== 'string' || !p.text.trim()) { err(P, 'text is empty'); continue }
            const words = p.text.trim().split(/\s+/).length
            if (!opts.fixture && words < 150) warn(P, `only ${words} words`)
            if (!Array.isArray(p.question_ids) || p.question_ids.length === 0) { err(P, 'question_ids is empty'); continue }
            if (!opts.fixture && (p.question_ids.length < 6 || p.question_ids.length > 7)) err(P, `${p.question_ids.length} questions, must be 6-7`)
            const pos: number[] = []
            for (const id of p.question_ids) {
              const i = index.get(id)
              if (i === undefined) { err(P, `question_ids lists ${id}, which is not in reading.json`); continue }
              if (passageOf.has(id)) err(P, `${id} is also in passage ${passageOf.get(id)!.id}`)
              passageOf.set(id, p)
              if (qs[i].subtype !== 'comprehension') err(P, `${id} is ${qs[i].subtype}, passage questions must be comprehension`)
              pos.push(i)
            }
            if (pos.some((x, k) => k > 0 && x !== pos[k - 1] + 1)) err(P, 'its questions must follow each other in the file, in question_ids order')
            if (pos.length && pos[0] <= lastEnd) err(P, 'passages must be in file order')
            if (pos.length) lastEnd = pos[pos.length - 1]
            const tk = norm(p.text)
            byPassage.set(tk, [...(byPassage.get(tk) ?? []), `test${t.test} ${p.id}`])
            if (bank.strings.has(tk)) err(P, 'passage text duplicates a passage in the existing bank')
          }
        }
        for (const q of qs) {
          if (q?.subtype === 'comprehension' && !passageOf.has(q.id)) err(`${W} ${q.id}`, 'comprehension question is in no passage')
          if (q?.subtype === 'vocabulary' && passageOf.has(q.id)) err(`${W} ${q.id}`, 'vocabulary question is inside a passage')
        }
        // The vocabulary block: all together, first or last.
        const v = qs.map((q, i) => (q?.subtype === 'vocabulary' ? i : -1)).filter(i => i >= 0)
        if (v.length === 0) vocabPlacement.set(t.test, 'none')
        else if (v.some((x, k) => k > 0 && x !== v[k - 1] + 1)) err(W, 'vocabulary questions must be one block')
        else if (v[0] === 0) vocabPlacement.set(t.test, 'first')
        else if (v[v.length - 1] === qs.length - 1) vocabPlacement.set(t.test, 'last')
        else err(W, 'the vocabulary block must come first or last')
      }

      // Duplicates.
      for (const q of qs) {
        if (typeof q?.prompt !== 'string' || !Array.isArray(q.options)) continue
        const pk = norm(q.prompt)
        const passage = passageOf.get(q.id)
        const generic = !!passage || words(q.prompt).every(w => STEM_WORDS.has(w))
        const where = `test${t.test} ${q.id}`
        if (generic) {
          const k = (passage ? norm(passage.text) + '§' : '') + pk + '§' + optKey(q.options)
          byPromptOpts.set(k, [...(byPromptOpts.get(k) ?? []), where])
          if (bank.optionSets.has(optKey(q.options)) && (bank.strings.get(pk) ?? 0) >= 1) {
            err(`${W} ${q.id}`, 'same prompt and options as a question in the existing bank')
          }
        } else {
          byPrompt.set(pk, [...(byPrompt.get(pk) ?? []), where])
          if ((bank.strings.get(pk) ?? 0) >= 1) err(`${W} ${q.id}`, `prompt duplicates the existing bank: "${q.prompt.slice(0, 60)}"`)
        }
      }
    }
  }

  for (const [, ids] of byPrompt) if (ids.length > 1) err(ids[0], `duplicate prompt: ${ids.join(', ')}`)
  for (const [, ids] of byPromptOpts) if (ids.length > 1) err(ids[0], `duplicate question (same prompt and options): ${ids.join(', ')}`)
  for (const [, ids] of byPassage) if (ids.length > 1) err(ids[0], `duplicate passage text: ${ids.join(', ')}`)
  const placements = new Set([...vocabPlacement.values()].filter(p => p !== 'none'))
  if (placements.size > 1) {
    err('reading', `vocabulary block is first in some tests and last in others: ${[...vocabPlacement].map(([n, p]) => `test${n} ${p}`).join(', ')}`)
  }
  return issues
}

export function printIssues(issues: Issue[]): void {
  for (const i of issues) console.log(`${i.level === 'error' ? 'ERROR' : 'warn '}  ${i.where}: ${i.msg}`)
  const e = issues.filter(i => i.level === 'error').length
  console.log(`${e} error(s), ${issues.length - e} warning(s)`)
}

/** Loads every test directory present (or the fixture), validated together. */
export function loadAndValidate(opts: { fixture?: boolean } = {}): { tests: LoadedTest[]; issues: Issue[] } {
  const issues: Issue[] = []
  const tests: LoadedTest[] = []
  for (const n of opts.fixture ? [1] : [1, 2, 3, 4, 5]) {
    const dir = testDir(n, opts.fixture)
    if (!fs.existsSync(dir)) continue
    tests.push(loadTest(n, dir, issues))
  }
  return { tests, issues: [...issues, ...validate(tests, opts)] }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fixture = process.argv.includes('--fixture')
  const { tests, issues } = loadAndValidate({ fixture })
  console.log(`validated ${tests.map(t => `test${t.test}`).join(', ') || 'nothing (no test directories yet)'}${fixture ? ' (fixture)' : ''}`)
  printIssues(issues)
  process.exit(issues.some(i => i.level === 'error') ? 1 : 0)
}
