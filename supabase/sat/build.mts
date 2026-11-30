// Generates the SAT Reading and Writing question-bank migration from
// supabase/sat/rw/<domain>.json (format: supabase/sat/FORMAT.md):
//
//   supabase/migrations/NNN_sat_rw_bank.sql
//
// Run from the repo root (add --no-warnings to hide Node's module-type notice):
//
//   node supabase/sat/build.mts --check                   validate only: summary table, errors, warnings
//   node supabase/sat/build.mts --migration 089           write supabase/migrations/089_sat_rw_bank.sql
//   node supabase/sat/build.mts --migration 089 --out /tmp/x.sql   the same SQL, written elsewhere (a dry run)
//   node supabase/sat/build.mts --fixture --out /tmp/x.sql         the small fixture (for the PGlite harness)
//   node supabase/sat/build.mts --self-test               the planted positive controls (below)
//   ... --dir <dir>          read <dir>/<domain>.json instead of supabase/sat/rw
//   ... --domains a,b        only these domains (file NNN_sat_rw_bank_<a>_<b>.sql), if one file gets too big
//   ... --force              overwrite an existing output file
//
// It REFUSES TO WRITE ANYTHING unless validate.mts finds no errors, the
// migration number is three digits after 088 and not already taken by another
// file, the output does not exist yet (or --force), and the generated SQL is
// pure ASCII with no semicolon, dollar sign or double dash inside a string
// literal or comment (the Supabase SQL editor misparses those). All text,
// options and tables travel as convert_from(decode('<base64>','base64'),'UTF8').
//
// The migration needs 088 applied first. It is idempotent: it upserts every
// question keyed on md5(content id)::UUID with active = TRUE, leaving rows whose
// content already matches untouched, and sets active = FALSE on every Reading
// and Writing question that is no longer in the files. It NEVER DELETES:
// sat_history and sat_answers reference questions with ON DELETE RESTRICT, and
// deleting a question would take points away. For the same reason it never
// LOWERS the difficulty of a question a student has already answered correctly
// (points are computed from the current difficulty): validate refuses that
// against earlier bank migrations, and the SQL skips such a row, which then
// shows up as a wrong text_md5 in the verification row. It ends with ONE
// verification SELECT whose expected values are in the comment above it,
// including an md5 over every active question's text computed the same way in
// TypeScript (here) and in SQL, so a garbled paste shows a different hash.
//
// --self-test runs this script on the fixture with each defect planted
// (--plant <name>) and requires every one to be refused with nothing written,
// and the clean fixture (plus a few warning-only variants) to build.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
// @ts-ignore TS5097: Node's type stripping needs the .mts extension here.
import { ROOT, DOMAINS, FIXTURE_DIR, SQL_088, NOTES_INTRO, loadBank, validate, printIssues, summary, cliDir } from './validate.mts'
// @ts-ignore TS5097: as above.
import type { Bank, DataTable, Domain, Issue, RawQuestion } from './validate.mts'
// @ts-ignore TS5097: Node's type stripping needs the .ts extension here.
import { SAT_SKILLS, SAT_DOMAINS } from '../../lib/sat.ts'

const SELF = fileURLToPath(import.meta.url)
const argv = process.argv.slice(2)
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
const has = (k: string) => argv.includes(k)
const MIGRATIONS = path.join(ROOT, 'supabase/migrations')

// -- SQL pieces ----------------------------------------------------------------

const b64 = (s: string) => `convert_from(decode('${Buffer.from(s, 'utf8').toString('base64')}', 'base64'), 'UTF8')`
const SAFE = /^[a-z0-9_-]+$/
const lit = (s: string) => {
  if (!SAFE.test(s) || s.includes('--')) throw new Error(`unsafe identifier literal ${JSON.stringify(s)}`)
  return `'${s}'`
}
/** data_table as stored: keys in a fixed order, nothing else. */
const tableJson = (t: DataTable) => JSON.stringify(t.title !== undefined
  ? { title: t.title, columns: t.columns, rows: t.rows }
  : { columns: t.columns, rows: t.rows })

const tableText = (t: DataTable | null | undefined) =>
  t ? [t.title ?? '', t.columns.join('|'), t.rows.map(r => r.join('|')).join('/')].join('|') : ''

/** The exact string the verification SELECT hashes, built the same way. */
export function textDigest(qs: RawQuestion[]): string {
  const rows = qs.map(q => ({
    id: q.id,
    s: [q.id, q.skill, q.difficulty, q.passage, q.prompt, q.options.join('|'), q.correct_index, q.explanation, tableText(q.data_table)].join('|'),
  }))
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return crypto.createHash('md5').update(rows.map(r => r.s).join('#'), 'utf8').digest('hex')
}

const DIGEST_SQL = (scope: string) => [
  `  md5(COALESCE((SELECT string_agg(q.content_id || '|' || q.skill || '|' || q.difficulty || '|' || q.passage || '|' || q.prompt`,
  `      || '|' || (SELECT string_agg(o.e, '|' ORDER BY o.k) FROM jsonb_array_elements_text(q.options) WITH ORDINALITY AS o(e, k))`,
  `      || '|' || q.correct_index || '|' || q.explanation || '|' || CASE WHEN q.data_table IS NULL THEN '' ELSE`,
  `        COALESCE(q.data_table ->> 'title', '')`,
  `        || '|' || COALESCE((SELECT string_agg(col.c, '|' ORDER BY col.k) FROM jsonb_array_elements_text(q.data_table -> 'columns') WITH ORDINALITY AS col(c, k)), '')`,
  `        || '|' || COALESCE((SELECT string_agg((SELECT string_agg(cell.c, '|' ORDER BY cell.k) FROM jsonb_array_elements_text(r.v) WITH ORDINALITY AS cell(c, k)), '/' ORDER BY r.k)`,
  `                            FROM jsonb_array_elements(q.data_table -> 'rows') WITH ORDINALITY AS r(v, k)), '') END,`,
  `      '#' ORDER BY q.content_id COLLATE "C")`,
  `    FROM sat_questions q JOIN sat_skills s ON s.skill_key = q.skill`,
  `    WHERE q.active AND s.section = 'rw' AND s.domain IN (${scope})), '')) AS text_md5,`,
]

export interface GenOpts { label: string; domains: Domain[]; fixture?: boolean; source: string; command: string }

export function generate(bank: Bank, o: GenOpts): string {
  const files = bank.files.filter(f => o.domains.includes(f.domain))
  const qs = files.flatMap(f => f.questions)
  const count = (d: Domain) => files.find(f => f.domain === d)?.questions.length ?? 0
  const scope = o.domains.map(lit).join(', ')
  const L: string[] = []
  const partial = o.domains.length !== DOMAINS.length

  L.push(o.fixture
    ? '-- FIXTURE, NOT A MIGRATION - SAT Reading and Writing question bank (supabase/sat/fixtures)'
    : `-- ${o.label} - SAT Reading and Writing question bank${partial ? ` (${o.domains.join(', ')} only)` : ''}`)
  L.push('--')
  L.push(`-- Loads ${qs.length} Reading and Writing questions into sat_questions:`)
  L.push(`--   ${o.domains.map(d => `${d} ${count(d)}`).join(', ')}`)
  L.push('-- Needs 088 applied first (088 creates sat_skills and sat_questions).')
  L.push('--')
  L.push(`-- Generated from ${o.source}/*.json by`)
  L.push(`--   ${o.command}`)
  L.push('-- Do not edit by hand. Change the JSON and generate a NEW migration.')
  L.push('--')
  L.push('-- What it does, and it is safe to re-run:')
  L.push('--   1. Upserts every question, keyed on md5(content id)::UUID, with active = TRUE.')
  L.push('--      A row whose content already matches is left alone, so a re-run changes nothing.')
  L.push('--      A row is also left alone if its difficulty would go DOWN after a student')
  L.push('--      answered it correctly, because points come from the difficulty and points')
  L.push('--      are never taken away. That shows up below as a different text_md5.')
  L.push(`--   2. Sets active = FALSE on every Reading and Writing question${partial ? ' in these domains' : ''} that is no longer`)
  L.push('--      in the files. Nothing is ever deleted. Student history references questions')
  L.push('--      (ON DELETE RESTRICT), and deleting one would take points away.')
  L.push('--   3. One verification SELECT, with the expected values in the comment above it.')
  L.push('-- All text travels as base64 inside convert_from(decode(...)), so this file is pure')
  L.push('-- ASCII and no string literal holds a semicolon, a dollar sign or a double dash.')
  L.push('-- Touches only sat_questions. No student data, no points, no HSPT table.')
  L.push('')

  L.push(`-- 1. Upsert the ${qs.length} questions`)
  L.push('INSERT INTO sat_questions (id, content_id, skill, difficulty, passage, prompt, options, correct_index, explanation, data_table, active) VALUES')
  L.push(qs.map(q =>
    `  (md5(${lit(q.id)})::UUID, ${lit(q.id)}, ${lit(q.skill)}, ${q.difficulty}, ${b64(q.passage)}, ${b64(q.prompt)}, ` +
    `${b64(JSON.stringify(q.options))}::JSONB, ${q.correct_index}, ${b64(q.explanation)}, ` +
    `${q.data_table ? `${b64(tableJson(q.data_table))}::JSONB` : 'NULL'}, TRUE)`).join(',\n'))
  L.push('ON CONFLICT (id) DO UPDATE SET')
  L.push('  content_id = EXCLUDED.content_id, skill = EXCLUDED.skill, difficulty = EXCLUDED.difficulty,')
  L.push('  passage = EXCLUDED.passage, prompt = EXCLUDED.prompt, options = EXCLUDED.options,')
  L.push('  correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation,')
  L.push('  data_table = EXCLUDED.data_table, active = TRUE, updated_at = now()')
  L.push('WHERE (sat_questions.content_id, sat_questions.skill, sat_questions.difficulty, sat_questions.passage, sat_questions.prompt,')
  L.push('       sat_questions.options, sat_questions.correct_index, sat_questions.explanation, sat_questions.data_table, sat_questions.active)')
  L.push('      IS DISTINCT FROM')
  L.push('      (EXCLUDED.content_id, EXCLUDED.skill, EXCLUDED.difficulty, EXCLUDED.passage, EXCLUDED.prompt,')
  L.push('       EXCLUDED.options, EXCLUDED.correct_index, EXCLUDED.explanation, EXCLUDED.data_table, TRUE)')
  L.push('  AND (EXCLUDED.difficulty >= sat_questions.difficulty')
  L.push('       OR NOT EXISTS (SELECT 1 FROM sat_history h WHERE h.question_id = sat_questions.id AND h.first_correct_at IS NOT NULL));')
  L.push('')

  L.push('-- 2. Deactivate (never delete) questions that are no longer in the files')
  L.push('UPDATE sat_questions SET active = FALSE, updated_at = now()')
  L.push('WHERE active')
  L.push(`  AND skill IN (SELECT skill_key FROM sat_skills WHERE section = 'rw' AND domain IN (${scope}))`)
  L.push('  AND content_id NOT IN (')
  L.push(qs.map(q => `    ${lit(q.id)}`).join(',\n'))
  L.push('  );')
  L.push('')

  const digest = textDigest(qs)
  L.push('-- 3. Verify. Expected (one row):')
  L.push(`--   ${o.domains.map(d => `${d} = ${count(d)}`).join(', ')}, total_active = ${qs.length},`)
  L.push(`--   text_md5 = ${digest}, answer_hidden_from_students = true`)
  L.push('SELECT')
  for (const d of o.domains) {
    L.push(`  (SELECT COUNT(*) FROM sat_questions q JOIN sat_skills s ON s.skill_key = q.skill WHERE q.active AND s.section = 'rw' AND s.domain = ${lit(d)}) AS ${d},`)
  }
  L.push(`  (SELECT COUNT(*) FROM sat_questions q JOIN sat_skills s ON s.skill_key = q.skill WHERE q.active AND s.section = 'rw' AND s.domain IN (${scope})) AS total_active,`)
  L.push(...DIGEST_SQL(scope))
  L.push(`  NOT has_column_privilege('authenticated', 'sat_questions', 'correct_index', 'SELECT')`)
  L.push(`    AND NOT has_column_privilege('authenticated', 'sat_questions', 'explanation', 'SELECT')`)
  L.push(`    AND has_column_privilege('authenticated', 'sat_questions', 'prompt', 'SELECT') AS answer_hidden_from_students;`)
  L.push('')
  return L.join('\n')
}

/** Every reason this file must not be pasted into the Supabase SQL editor. */
export function sqlProblems(sql: string): string[] {
  const out: string[] = []
  // eslint-disable-next-line no-control-regex
  const bad = sql.match(/[^\x09\x0a\x20-\x7e]/)
  if (bad) out.push(`non-ASCII character U+${bad[0].codePointAt(0)!.toString(16).padStart(4, '0')} at offset ${sql.indexOf(bad[0])}`)
  const lines = sql.split('\n')
  for (const l of lines) {
    if (l.trimStart().startsWith('--') && /['";$]/.test(l)) out.push(`comment ${JSON.stringify(l.slice(0, 60))} contains a quote, semicolon or dollar sign`)
  }
  const body = lines.filter(l => !l.trimStart().startsWith('--')).join('\n')
  for (const m of body.matchAll(/'((?:[^']|'')*)'/g)) {
    if (/;|\$|--/.test(m[1])) out.push(`string literal ${JSON.stringify(m[1].slice(0, 40))} contains ; $ or --`)
  }
  const outside = body.replace(/'((?:[^']|'')*)'/g, "''")
  if (/\$/.test(outside)) out.push('a dollar sign outside a literal')
  if (/--/.test(outside)) out.push('a double dash after code on a line (comments must be whole lines)')
  if (/\b(DELETE|TRUNCATE|DROP)\b/i.test(outside)) out.push('contains DELETE, TRUNCATE or DROP: the bank never deletes a question')
  const stmts = outside.split(';').map(s => s.trim()).filter(Boolean)
  const last = stmts.at(-1) ?? ''
  if (!/^SELECT\b/.test(last) || !/\btext_md5\b/.test(last)) out.push('must end with the verification SELECT')
  if (stmts.filter(s => /^SELECT\b/.test(s)).length !== 1) out.push('must have exactly one top-level SELECT (the verification)')
  return out
}

// -- Earlier bank migrations ---------------------------------------------------

/** Highest difficulty each question id has had in an earlier generated bank migration. */
export function prevDifficulties(files: string[]): Map<string, { difficulty: number; file: string }> {
  const out = new Map<string, { difficulty: number; file: string }>()
  for (const f of files) {
    const sql = fs.readFileSync(f, 'utf8')
    for (const m of sql.matchAll(/^\s*\(md5\('(rw-[a-z]+-\d{3})'\)::UUID, '\1', '[a-z_]+', ([1-3]),/gm)) {
      const d = Number(m[2])
      const cur = out.get(m[1])
      if (!cur || d > cur.difficulty) out.set(m[1], { difficulty: d, file: path.basename(f) })
    }
  }
  return out
}
const bankMigrations = (dir: string, exclude: string) => fs.existsSync(dir)
  ? fs.readdirSync(dir).filter(f => /^\d{3}_sat_rw_bank.*\.sql$/.test(f)).map(f => path.join(dir, f)).filter(f => path.resolve(f) !== path.resolve(exclude))
  : []

// -- Planted defects (positive controls) ---------------------------------------

type Plant = {
  expect?: RegExp                     // refused, with a message matching this
  builds?: true                       // a control: must still build
  files?: (dir: string) => void       // edit the copied fixture directory
  apply?: (b: Bank) => void           // edit the loaded questions
  sql088?: (s: string) => string      // edit the 088 text the skill check reads
  post?: (sql: string) => string      // edit the generated SQL
  prev?: true                         // compare against the clean fixture build (--prev)
}
const Q = (b: Bank, id: string): RawQuestion => {
  const q = b.files.flatMap(f => f.questions).find(x => x.id === id)
  if (!q) throw new Error(`fixture has no ${id}`)
  return q
}
const F = (b: Bank, d: Domain) => b.files.find(f => f.domain === d)!
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const SYL = ['ka', 'lo', 'mi', 'ne', 'ru', 'sa', 'te', 'vi', 'po', 'da', 'ge', 'fu', 'bo', 'zi', 'har', 'mel']
/** n synthetic Boundaries questions with random-word passages (no near-duplicates). */
function synthetic(n: number, key: (i: number) => number): RawQuestion[] {
  let seed = 12345
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const word = () => Array.from({ length: 2 + Math.floor(rnd() * 2) }, () => SYL[Math.floor(rnd() * SYL.length)]).join('')
  return Array.from({ length: n }, (_, i) => {
    const w = word()
    return {
      id: `rw-conv-${960 + i}`, skill: 'boundaries', difficulty: (i % 3) + 1,
      passage: `${Array.from({ length: 15 }, word).join(' ')} ${w} ______ ${Array.from({ length: 15 }, word).join(' ')}.`,
      prompt: 'Which choice completes the text so that it conforms to the conventions of Standard English?',
      options: [`${w},`, `${w};`, `${w}`, `${w}:`], correct_index: key(i),
      explanation: 'Choice A is a synthetic answer here. Choice B is a synthetic distractor here.', data_table: null,
    }
  })
}
const bigText = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')

const PLANTS: Record<string, Plant> = {
  'clean':                  { builds: true },
  'warn-only':              { builds: true, apply: b => { Q(b, 'rw-expr-902').prompt = 'Which choice completes the text with the most logical transition' } },
  'key-balance-ok':         { builds: true, apply: b => { F(b, 'conventions').questions.push(...synthetic(20, i => i % 4)) } },
  'difficulty-raised':      { builds: true, prev: true, apply: b => { Q(b, 'rw-info-901').difficulty = 2 } },

  'blank-5-underscores':    { expect: /run of 5 underscores/, apply: b => { const q = Q(b, 'rw-conv-901'); q.passage = q.passage.replace('______', '_____') } },
  'blank-7-underscores':    { expect: /run of 7 underscores/, apply: b => { const q = Q(b, 'rw-conv-901'); q.passage = q.passage.replace('______', '_______') } },
  'two-blanks':             { expect: /2 blanks/, apply: b => { Q(b, 'rw-conv-901').passage += ' Then she ______ again.' } },
  'missing-blank':          { expect: /needs a blank/, apply: b => { const q = Q(b, 'rw-craft-901'); q.passage = q.passage.replace('______', 'very careful') } },
  'forbidden-blank':        { expect: /must not have a blank/, apply: b => { Q(b, 'rw-info-901').passage += ' It was ______.' } },
  'duplicate-id':           { expect: /duplicate id/, apply: b => { Q(b, 'rw-conv-902').id = 'rw-conv-901' } },
  'duplicate-id-across':    { expect: /duplicate id/, apply: b => { F(b, 'conventions').questions.push({ ...clone(Q(b, 'rw-conv-903')), id: 'rw-conv-901', passage: Q(b, 'rw-conv-903').passage.replace('maps', 'charts') }) } },
  'bad-id':                 { expect: /id must look like/, apply: b => { Q(b, 'rw-conv-901').id = 'rw-conv-1' } },
  'id-prefix':              { expect: /does not match the file/, apply: b => { Q(b, 'rw-conv-901').id = 'rw-info-950' } },
  'wrong-domain-skill':     { expect: /belongs to expression/, apply: b => { Q(b, 'rw-conv-901').skill = 'transitions' } },
  'unknown-skill':          { expect: /not a skill in lib/, apply: b => { Q(b, 'rw-conv-901').skill = 'grammar' } },
  'difficulty-4':           { expect: /difficulty must be/, apply: b => { Q(b, 'rw-conv-901').difficulty = 4 } },
  'difficulty-string':      { expect: /difficulty must be/, apply: b => { (Q(b, 'rw-conv-901') as Record<string, unknown>).difficulty = '2' } },
  'three-options':          { expect: /3 options/, apply: b => { Q(b, 'rw-conv-901').options.pop() } },
  'five-options':           { expect: /5 options/, apply: b => { Q(b, 'rw-conv-901').options.push('afternoon:') } },
  'empty-option':           { expect: /option B is empty/, apply: b => { Q(b, 'rw-conv-901').options[1] = ' ' } },
  'same-options':           { expect: /two options are the same/, apply: b => { const q = Q(b, 'rw-conv-901'); q.options[1] = q.options[0].toUpperCase() } },
  'letter-option':          { expect: /letter label/, apply: b => { Q(b, 'rw-conv-901').options[0] = 'A) afternoon,' } },
  'letter-option-dot':      { expect: /letter label/, apply: b => { Q(b, 'rw-conv-901').options[2] = 'C. afternoon;' } },
  'key-4':                  { expect: /correct_index must be 0-3/, apply: b => { Q(b, 'rw-conv-901').correct_index = 4 } },
  'key-missing':            { expect: /correct_index must be 0-3/, apply: b => { delete (Q(b, 'rw-conv-901') as Record<string, unknown>).correct_index } },
  'short-passage':          { expect: /must be 25-150/, apply: b => { Q(b, 'rw-info-901').passage = 'A short passage with too few words in it to count as a real SAT passage.' } },
  'long-passage':           { expect: /must be 25-150/, apply: b => { Q(b, 'rw-info-901').passage = bigText(151) } },
  'cross-text-no-label':    { expect: /a line "Text 2"/, apply: b => { const q = Q(b, 'rw-craft-903'); q.passage = q.passage.replace('\nText 2\n', '\n') } },
  'cross-text-long':        { expect: /needs 25-250/, apply: b => { Q(b, 'rw-craft-903').passage += ' ' + bigText(180) } },
  'synthesis-intro':        { expect: /must start with the line/, apply: b => { const q = Q(b, 'rw-expr-901'); q.passage = q.passage.replace(NOTES_INTRO, 'A student took these notes while researching a topic:') } },
  'synthesis-two-notes':    { expect: /at least 3 notes/, apply: b => { const q = Q(b, 'rw-expr-901'); q.passage = q.passage.split('\n').slice(0, 3).join('\n') + '\nIt is still in use today and has never closed because of flooding, even in the worst spring floods on record.' } },
  'synthesis-stray-line':   { expect: /must be a note starting/, apply: b => { Q(b, 'rw-expr-901').passage += '\nThis line is not a note.' } },
  'explanation-one-sentence': { expect: /at least 2 sentences/, apply: b => { Q(b, 'rw-conv-901').explanation = 'The semicolon (C) correctly joins two complete sentences.' } },
  'explanation-no-letter':  { expect: /names no choice letter/, apply: b => { Q(b, 'rw-conv-901').explanation = 'The semicolon joins two complete sentences. The comma alone would create a comma splice.' } },
  'table-wrong-skill':      { expect: /only for evidence_quant/, apply: b => { Q(b, 'rw-info-904').data_table = clone(Q(b, 'rw-info-903').data_table) } },
  'table-ragged-row':       { expect: /has 3 cells, columns has 4/, apply: b => { Q(b, 'rw-info-903').data_table!.rows[1].pop() } },
  'table-7-columns':        { expect: /7 columns/, apply: b => { const t = Q(b, 'rw-info-903').data_table!; t.columns.push('a', 'b', 'c'); t.rows.forEach(r => r.push('1', '2', '3')) } },
  'table-9-rows':           { expect: /9 rows/, apply: b => { const t = Q(b, 'rw-info-903').data_table!; while (t.rows.length < 9) t.rows.push(['July', '1', '2', '$3']) } },
  'table-number-cell':      { expect: /every cell is a string/, apply: b => { (Q(b, 'rw-info-903').data_table!.rows[0] as unknown[])[1] = 310 } },
  'table-unknown-key':      { expect: /unknown key "note"/, apply: b => { (Q(b, 'rw-info-903').data_table as unknown as Record<string, unknown>).note = 'x' } },
  'html-tag':               { expect: /HTML/, apply: b => { const q = Q(b, 'rw-info-901'); q.passage = q.passage.replace('librarian', '<i>librarian</i>') } },
  'html-entity':            { expect: /HTML/, apply: b => { Q(b, 'rw-info-901').options[0] += ' &amp; more' } },
  'markdown-bold':          { expect: /Markdown bold/, apply: b => { Q(b, 'rw-conv-901').explanation = '**C** is right. The comma (A) is a splice.' } },
  'markdown-heading':       { expect: /Markdown # heading/, apply: b => { const q = Q(b, 'rw-info-901'); q.passage = '# Seeds\n' + q.passage } },
  'backtick':               { expect: /backtick/, apply: b => { Q(b, 'rw-conv-901').options[3] = '`afternoon`' } },
  'duplicate-passage':      { expect: /duplicate passage/, apply: b => { Q(b, 'rw-conv-902').passage = Q(b, 'rw-conv-901').passage.toUpperCase() } },
  'near-duplicate-passage': { expect: /near-duplicate passage/, apply: b => { Q(b, 'rw-info-902').passage = Q(b, 'rw-info-901').passage.replace('three years', 'four years').replace('tomato', 'pepper') } },
  'key-balance':            { expect: /answer A is .* \(must be 15-35%/, apply: b => { F(b, 'conventions').questions.push(...synthetic(20, () => 0)) } },
  'skill-label-drift':      { expect: /label "Boundaries" in lib\/sat.ts/, sql088: s => s.replace("'Boundaries',", "'Sentence Boundaries',") },
  'skill-missing-in-088':   { expect: /form_structure_sense is in lib\/sat.ts but not in 088/, sql088: s => s.replace(/^.*'form_structure_sense'.*$/m, '') },
  'missing-file':           { expect: /expression.json: missing/, files: d => fs.rmSync(path.join(d, 'expression.json')) },
  'invalid-json':           { expect: /not valid JSON/, files: d => fs.writeFileSync(path.join(d, 'conventions.json'), '{"domain": "conventions", "questions": [') },
  'domain-field':           { expect: /"domain" is "expression"/, files: d => { const p = path.join(d, 'conventions.json'); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('"domain": "conventions"', '"domain": "expression"')) } },
  'unexpected-file':        { expect: /unexpected file/, files: d => fs.writeFileSync(path.join(d, 'conventions-2.json'), '{}') },
  'difficulty-lowered':     { expect: /difficulty lowered from 3/, prev: true, apply: b => { Q(b, 'rw-info-904').difficulty = 1 } },
  'unsafe-literal':         { expect: /contains ; \$ or --/, post: s => s.replace("'|'", "'|;'") },
  'non-ascii':              { expect: /non-ASCII/, post: s => s.replace('-- Do not edit', '-- Caf' + String.fromCharCode(0xe9) + ' do not edit') },
  'delete':                 { expect: /DELETE/, post: s => s.replace('UPDATE sat_questions SET active = FALSE, updated_at = now()\nWHERE active', 'DELETE FROM sat_questions\nWHERE active') },
  'dollar-quote':           { expect: /dollar sign/, post: s => s.replace('-- 2. Deactivate', 'SELECT $x$ hi $x$ AS y;\n-- 2. Deactivate') },
  'comment-quote':          { expect: /comment .* contains a quote/, post: s => s.replace('-- Do not edit by hand.', "-- Do not edit by hand. It's generated.") },
  'not-last-select':        { expect: /must end with the verification SELECT/, post: s => s + 'UPDATE sat_questions SET active = TRUE WHERE FALSE;\n' },
}

function selfTest(): never {
  let fails = 0
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-build-'))
  const run = (extra: string[]) => spawnSync(process.execPath, ['--no-warnings', SELF, ...extra], { encoding: 'utf8' })
  const report = (ok: boolean, name: string, r?: { stdout: string; stderr: string }) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
    if (!ok) { fails++; if (r) console.log(r.stdout.slice(-1500), r.stderr.slice(-1500)) }
  }
  const clean = path.join(tmp, 'clean.sql')
  const c = run(['--fixture', '--out', clean])
  report(c.status === 0 && fs.existsSync(clean), 'clean fixture builds', c)
  for (const [name, p] of Object.entries(PLANTS)) {
    if (name === 'clean') continue
    const out = path.join(tmp, `${name}.sql`)
    const r = run(['--fixture', '--out', out, '--plant', name, ...(p.prev ? ['--prev', clean] : [])])
    if (p.builds) report(r.status === 0 && fs.existsSync(out), `control ${name}: builds`, r)
    else report(r.status === 1 && !fs.existsSync(out) && p.expect!.test(r.stdout + r.stderr), `planted ${name}: refused, nothing written`, r)
  }

  // The --migration path, in a scratch migrations directory.
  const mig = path.join(tmp, 'migrations')
  fs.mkdirSync(mig)
  fs.writeFileSync(path.join(mig, '090_other.sql'), 'SELECT 1;\n')
  const fx = ['--dir', FIXTURE_DIR, '--migrations-dir', mig]
  let r = run(['--migration', '89', ...fx])
  report(r.status === 2 && /three digits/.test(r.stdout), '--migration 89 refused (three digits)', r)
  r = run(['--migration', '088', ...fx])
  report(r.status === 2 && /after 088/.test(r.stdout), '--migration 088 refused (must come after 088)', r)
  r = run(['--migration', '090', ...fx])
  report(r.status === 1 && /already used by 090_other.sql/.test(r.stdout) && fs.readdirSync(mig).length === 1, '--migration 090 refused (number taken by another file)', r)
  r = run(['--migration', '091', ...fx])
  const f91 = path.join(mig, '091_sat_rw_bank.sql')
  const ok91 = r.status === 0 && fs.existsSync(f91) && fs.readFileSync(f91, 'utf8').startsWith('-- 091 - SAT Reading and Writing question bank\n')
  report(ok91, '--migration 091 writes 091_sat_rw_bank.sql with the header', r)
  fs.appendFileSync(f91, '-- marker\n')
  r = run(['--migration', '091', ...fx])
  report(r.status === 1 && /exists/.test(r.stdout) && fs.readFileSync(f91, 'utf8').endsWith('-- marker\n'), 're-run without --force refused, file untouched', r)
  r = run(['--migration', '091', '--force', ...fx])
  report(r.status === 0 && !fs.readFileSync(f91, 'utf8').endsWith('-- marker\n'), 're-run with --force overwrites', r)
  r = run(['--migration', '092', '--plant', 'difficulty-lowered', ...fx])
  report(r.status === 1 && /difficulty lowered from 3 \(in 091_sat_rw_bank.sql\)/.test(r.stdout) && !fs.existsSync(path.join(mig, '092_sat_rw_bank.sql')),
    'a later migration that lowers a difficulty from 091 is refused', r)
  r = run(['--migration', '092', '--domains', 'conventions,expression', ...fx])
  const f92 = path.join(mig, '092_sat_rw_bank_expression_conventions.sql')
  report(r.status === 0 && fs.existsSync(f92) && !/'info_ideas'/.test(fs.readFileSync(f92, 'utf8')), '--domains writes a per-domain file that never touches other domains', r)
  r = run(['--plant', 'clean', '--migration', '093', '--dir', FIXTURE_DIR])
  report(r.status === 2 && /never into supabase\/migrations/.test(r.stdout), 'a planted run can never write into supabase/migrations', r)

  fs.rmSync(tmp, { recursive: true, force: true })
  const total = Object.keys(PLANTS).length + 9
  console.log(fails ? `${fails} FAILED` : `all ${total} controls passed`)
  process.exit(fails ? 1 : 0)
}

// -- Main ----------------------------------------------------------------------

function main(): void {
  if (has('--self-test')) selfTest()
  const fixture = has('--fixture')
  const check = has('--check')
  const migration = arg('--migration')
  const plantName = arg('--plant')
  const migDir = path.resolve(arg('--migrations-dir') ?? MIGRATIONS)
  if (!check && !fixture && migration === undefined) {
    console.log('usage: node supabase/sat/build.mts --check | --migration NNN [--out f] [--force] | --fixture --out f | --self-test')
    process.exit(2)
  }
  if (!fixture && !check) {
    if (!/^\d{3}$/.test(migration ?? '')) { console.log(`REFUSED: --migration must be three digits, like 089 (got ${JSON.stringify(migration)})`); process.exit(2) }
    if (Number(migration) <= 88) { console.log('REFUSED: the bank migration must come after 088 (it needs sat_questions)'); process.exit(2) }
  }
  const plant = plantName ? PLANTS[plantName] : undefined
  if (plantName && !plant) { console.log(`unknown plant ${plantName}`); process.exit(2) }

  let domains: Domain[] = DOMAINS
  if (arg('--domains')) {
    const want = arg('--domains')!.split(',')
    const badD = want.filter(d => !DOMAINS.includes(d as Domain))
    if (badD.length) { console.log(`REFUSED: unknown domain(s) ${badD.join(', ')}`); process.exit(2) }
    domains = DOMAINS.filter(d => want.includes(d))
  }

  // Where it would write (worked out first, so a refusal can say so).
  const suffix = domains.length === DOMAINS.length ? '' : '_' + domains.join('_')
  const target = path.resolve(arg('--out') ?? (fixture
    ? path.join(os.tmpdir(), 'sat_rw_bank_fixture.sql')
    : path.join(migDir, `${migration}_sat_rw_bank${suffix}.sql`)))
  if (plant && path.dirname(target) === path.resolve(MIGRATIONS)) {
    console.log('REFUSED: a planted (test) run writes to --out or --migrations-dir, never into supabase/migrations')
    process.exit(2)
  }

  // Load (a planted run works on a scratch copy of the directory).
  let dir = cliDir(argv, fixture)
  if (plant?.files) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-plant-'))
    fs.cpSync(dir, copy, { recursive: true })
    plant.files(copy)
    dir = copy
  }
  const issues: Issue[] = []
  const bank = loadBank(dir, issues, domains)
  try { plant?.apply?.(bank) } catch (e) { console.log(`plant ${plantName} could not be applied: ${(e as Error).message}`); process.exit(3) }
  let sql088: string | null = fs.existsSync(SQL_088) ? fs.readFileSync(SQL_088, 'utf8') : null
  if (plant?.sql088 && sql088 !== null) sql088 = plant.sql088(sql088)
  const prevFiles = [...(fixture ? [] : bankMigrations(migDir, target)), ...(arg('--prev') ? [path.resolve(arg('--prev')!)] : [])]
  issues.push(...validate(bank, { fixture, sql088, prevDifficulty: prevDifficulties(prevFiles) }))

  if (check) {
    console.log(summary(bank, { fixture }))
    console.log('')
    printIssues(issues)
    process.exit(issues.some(i => i.level === 'error') ? 1 : 0)
  }
  printIssues(issues)
  if (issues.some(i => i.level === 'error')) { console.log('REFUSED: validation failed, nothing written'); process.exit(1) }

  const rel = (p: string) => { const r = path.relative(ROOT, p); return r.startsWith('..') ? p : r }
  const command = fixture ? 'node supabase/sat/build.mts --fixture'
    : `node supabase/sat/build.mts --migration ${migration}${suffix ? ` --domains ${domains.join(',')}` : ''}`
  let sql = generate(bank, { label: migration ?? 'FIXTURE', domains, fixture, source: rel(dir), command })
  if (plant?.post) sql = plant.post(sql)
  const problems = sqlProblems(sql)
  if (problems.length) {
    for (const p of problems) console.log(`ERROR  SQL: ${p}`)
    console.log('REFUSED: generated SQL is not safe to paste, nothing written')
    process.exit(1)
  }

  if (!fixture && !arg('--out')) {
    const taken = fs.existsSync(migDir) ? fs.readdirSync(migDir).filter(f => f.startsWith(`${migration}_`) && path.join(migDir, f) !== target) : []
    if (taken.length) { console.log(`REFUSED: migration number ${migration} is already used by ${taken.join(', ')}, nothing written`); process.exit(1) }
  }
  if (fs.existsSync(target) && !has('--force')) {
    console.log(`REFUSED: ${rel(target)} exists (pass --force to overwrite), nothing written`)
    process.exit(1)
  }
  fs.writeFileSync(target, sql)
  const n = bank.files.filter(f => domains.includes(f.domain)).reduce((a, f) => a + f.questions.length, 0)
  console.log(`wrote ${rel(target)}  (${n} questions, ${Math.round(sql.length / 1024)} KB)`)
  if (sql.length > 900 * 1024) console.log('note: over 900 KB. If the Supabase SQL editor struggles, build per domain with --domains.')
  void SAT_SKILLS; void SAT_DOMAINS
}

main()
