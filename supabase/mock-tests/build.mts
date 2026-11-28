// Generates one content migration per HSPT mock test from
// supabase/mock-tests/test<N>/<section>.json:
//
//   supabase/migrations/077_mock_test_1.sql ... 081_mock_test_5.sql
//
// Run from the repo root:
//
//   node supabase/mock-tests/build.mts              every test directory present
//   node supabase/mock-tests/build.mts --only 1     just test 1 (still validated against all present)
//   node supabase/mock-tests/build.mts --check      write nothing; fail if a migration is stale
//   node supabase/mock-tests/build.mts --fixture --out /tmp/x.sql   the small fixture (for the PGlite test)
//   node supabase/mock-tests/build.mts --self-test  the planted positive controls (below)
//   ... --dir <base> --out-dir <dir>                read test<N>/ from elsewhere, write there (a dry run)
//
// It REFUSES TO WRITE ANYTHING unless validate.mts passes for every test
// present (cross-test duplicates need them all), and unless every generated
// file is pure ASCII with no semicolon, dollar sign or double dash inside a
// string literal (the Supabase SQL editor misparses those). All text, from
// prompts to SVG, travels as convert_from(decode('<base64>','base64'),'UTF8').
//
// Each migration needs 076 applied first, is idempotent (upserts keyed on
// md5('<content id>')::UUID, plus removal of rows this test no longer has)
// and ends with ONE verification SELECT whose expected output is in the
// comment above it, including an md5 over all the text so a garbled paste
// shows up as a different hash, not as the right counts.
//
// --self-test runs this script on the fixture with each defect planted
// (--plant <name>) and requires every one to be refused, with nothing
// written, and the unplanted fixture to build.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { MOCK_SECTIONS, MOCK_SECTION_SPEC } from '../../lib/mock-tests.ts'
import { ROOT, loadTest, testDir, validate, printIssues } from './validate.mts'
import type { Issue, LoadedTest, RawQuestion } from './validate.mts'

type Section = 'verbal' | 'quantitative' | 'reading' | 'math' | 'language'

const SELF = fileURLToPath(import.meta.url)
const argv = process.argv.slice(2)
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
const has = (k: string) => argv.includes(k)

const migrationNo = (n: number) => String(76 + n).padStart(3, '0')
const migrationFile = (n: number) => path.join(ROOT, 'supabase/migrations', `${migrationNo(n)}_mock_test_${n}.sql`)

// ── SQL ──────────────────────────────────────────────────────────────────────

const b64 = (s: string) => `convert_from(decode('${Buffer.from(s, 'utf8').toString('base64')}', 'base64'), 'UTF8')`
const SAFE_ID = /^[a-z0-9_-]+$/
const lit = (s: string) => {
  if (!SAFE_ID.test(s) || s.includes('--')) throw new Error(`unsafe identifier literal ${JSON.stringify(s)}`)
  return `'${s}'`
}

/** The exact string 0NN's verification SELECT hashes, built the same way. */
function textDigest(t: LoadedTest): string {
  const qRows: { cid: string; s: string }[] = []
  const pRows: { cid: string; s: string }[] = []
  for (const s of MOCK_SECTIONS as Section[]) {
    const f = t.files[s]!
    const passageOf = new Map<string, string>()
    for (const p of f.passages ?? []) for (const id of p.question_ids) passageOf.set(id, p.id)
    f.questions.forEach((q, i) => {
      qRows.push({ cid: q.id, s: [q.id, s, i + 1, q.subtype, q.difficulty, q.prompt, q.options.join('|'), q.correct_index,
        q.explanation, q.figure_svg ?? '', passageOf.get(q.id) ?? ''].join('|') })
    })
    for (const p of f.passages ?? []) pRows.push({ cid: p.id, s: [p.id, p.title, p.text].join('|') })
  }
  const byC = (a: { cid: string }, b: { cid: string }) => (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0)
  const joined = qRows.sort(byC).map(r => r.s).join('#') + '#' + pRows.sort(byC).map(r => r.s).join('#')
  return crypto.createHash('md5').update(joined, 'utf8').digest('hex')
}

export function generate(t: LoadedTest, opts: { fixture?: boolean } = {}): string {
  const n = t.test
  const L: string[] = []
  const counts = Object.fromEntries((MOCK_SECTIONS as Section[]).map(s => [s, t.files[s]!.questions.length]))
  const passages = t.files.reading!.passages ?? []
  const allQ = (MOCK_SECTIONS as Section[]).flatMap(s => t.files[s]!.questions.map(q => q.id))

  L.push(opts.fixture
    ? `-- FIXTURE, NOT A MIGRATION - HSPT mock test ${n}: questions (supabase/mock-tests/fixtures)`
    : `-- ${migrationNo(n)} - HSPT mock test ${n}: questions`)
  L.push('--')
  L.push(`-- Mock test ${n}: ${(MOCK_SECTIONS as Section[]).map(s => `${s} ${counts[s]}`).join(', ')} questions, ${passages.length} reading passages.`)
  L.push('-- Needs 076 (the mock-test schema) applied first.')
  L.push('--')
  L.push(`-- Generated: do not edit by hand. Change ${path.relative(ROOT, t.dir)}/*.json, then run`)
  L.push('--   node supabase/mock-tests/build.mts')
  L.push('-- All text is base64 (pure ASCII file, nothing the SQL editor can misparse).')
  L.push('-- Idempotent: rows upsert on md5(content id), and rows this test no longer')
  L.push('-- has are removed. Touches only mock_questions and mock_passages: no student')
  L.push('-- data, no Clutch Points, no other question bank.')
  L.push('')

  L.push('-- 1. Questions this test no longer has')
  L.push(`DELETE FROM mock_questions WHERE test = ${n} AND content_id NOT IN (`)
  L.push(allQ.map(id => `  ${lit(id)}`).join(',\n') + '\n);')
  L.push('')

  L.push('-- 2. Reading passages')
  if (passages.length) {
    L.push('INSERT INTO mock_passages (id, content_id, test, title, body) VALUES')
    L.push(passages.map(p => `  (md5(${lit(p.id)})::UUID, ${lit(p.id)}, ${n}, ${b64(p.title)}, ${b64(p.text)})`).join(',\n'))
    L.push('ON CONFLICT (id) DO UPDATE SET content_id = EXCLUDED.content_id, test = EXCLUDED.test,')
    L.push('  title = EXCLUDED.title, body = EXCLUDED.body;')
  }
  L.push('')

  for (const s of MOCK_SECTIONS as Section[]) {
    const f = t.files[s]!
    const passageOf = new Map<string, string>()
    for (const p of f.passages ?? []) for (const id of p.question_ids) passageOf.set(id, p.id)
    L.push(`-- 3. ${s} (${f.questions.length})`)
    L.push('INSERT INTO mock_questions (id, content_id, test, section, seq, subtype, difficulty, prompt, options, correct_index, explanation, figure_svg, passage_id) VALUES')
    L.push(f.questions.map((q: RawQuestion, i: number) => {
      const pid = passageOf.get(q.id)
      return `  (md5(${lit(q.id)})::UUID, ${lit(q.id)}, ${n}, ${lit(s)}, ${i + 1}, ${lit(q.subtype)}, ${q.difficulty}, ` +
        `${b64(q.prompt)}, ${b64(JSON.stringify(q.options))}::JSONB, ${q.correct_index}, ${b64(q.explanation)}, ` +
        `${q.figure_svg ? b64(q.figure_svg) : 'NULL'}, ${pid ? `md5(${lit(pid)})::UUID` : 'NULL'})`
    }).join(',\n'))
    L.push('ON CONFLICT (id) DO UPDATE SET content_id = EXCLUDED.content_id, test = EXCLUDED.test, section = EXCLUDED.section,')
    L.push('  seq = EXCLUDED.seq, subtype = EXCLUDED.subtype, difficulty = EXCLUDED.difficulty, prompt = EXCLUDED.prompt,')
    L.push('  options = EXCLUDED.options, correct_index = EXCLUDED.correct_index, explanation = EXCLUDED.explanation,')
    L.push('  figure_svg = EXCLUDED.figure_svg, passage_id = EXCLUDED.passage_id;')
    L.push('')
  }

  L.push('-- 4. Passages this test no longer has')
  L.push(`DELETE FROM mock_passages WHERE test = ${n}` + (passages.length
    ? ` AND content_id NOT IN (${passages.map(p => lit(p.id)).join(', ')});`
    : ';'))
  L.push('')

  const digest = textDigest(t)
  L.push('-- Expected (one row):')
  L.push('--   ' + (MOCK_SECTIONS as Section[]).map(s => `${s} ${counts[s]}`).join(' | ') + ` | passages ${passages.length}`)
  L.push(`--   text_md5 ${digest}`)
  L.push('SELECT')
  for (const s of MOCK_SECTIONS as Section[]) {
    L.push(`  (SELECT COUNT(*) FROM mock_questions WHERE test = ${n} AND section = ${lit(s)}) AS ${s},`)
  }
  L.push(`  (SELECT COUNT(*) FROM mock_passages WHERE test = ${n}) AS passages,`)
  L.push('  md5(')
  L.push(`    COALESCE((SELECT string_agg(q.content_id || '|' || q.section || '|' || q.seq || '|' || q.subtype || '|' || q.difficulty`)
  L.push(`        || '|' || q.prompt || '|' || (SELECT string_agg(e, '|' ORDER BY k) FROM jsonb_array_elements_text(q.options) WITH ORDINALITY AS o(e, k))`)
  L.push(`        || '|' || q.correct_index || '|' || q.explanation || '|' || COALESCE(q.figure_svg, '') || '|' || COALESCE(p.content_id, ''),`)
  L.push(`        '#' ORDER BY q.content_id COLLATE "C")`)
  L.push(`      FROM mock_questions q LEFT JOIN mock_passages p ON p.id = q.passage_id WHERE q.test = ${n}), '')`)
  L.push(`    || '#' || COALESCE((SELECT string_agg(p.content_id || '|' || p.title || '|' || p.body, '#' ORDER BY p.content_id COLLATE "C")`)
  L.push(`      FROM mock_passages p WHERE p.test = ${n}), '')`)
  L.push('  ) AS text_md5;')
  L.push('')
  return L.join('\n')
}

/** Every reason this file must not be pasted into the Supabase editor. */
export function sqlProblems(sql: string): string[] {
  const out: string[] = []
  // eslint-disable-next-line no-control-regex
  const bad = sql.match(/[^\x09\x0a\x20-\x7e]/)
  if (bad) out.push(`non-ASCII character U+${bad[0].codePointAt(0)!.toString(16).padStart(4, '0')} at offset ${sql.indexOf(bad[0])}`)
  const body = sql.split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n')
  for (const m of body.matchAll(/'((?:[^']|'')*)'/g)) {
    if (/;|\$|--/.test(m[1])) out.push(`string literal ${JSON.stringify(m[1].slice(0, 40))} contains ; $ or --`)
  }
  if (/\$/.test(body)) out.push('a dollar sign outside a literal')
  return out
}

// ── Planted defects (positive controls) ──────────────────────────────────────

const BANK_PROMPT = 'TIDY most nearly means:'   // supabase/migrations/035_add_verbal_questions.sql

const PLANTS: Record<string, { expect: RegExp; apply: (t: LoadedTest) => void; post?: (sql: string) => string }> = {
  'five-options':      { expect: /must be exactly 4/, apply: t => { t.files.math!.questions[0].options.push('Extra') } },
  'three-options':     { expect: /must be exactly 4/, apply: t => { t.files.language!.questions[0].options.pop() } },
  'logic-wording':     { expect: /logic options must be exactly/, apply: t => { logic(t).options = ['Yes', 'No', 'Maybe'] } },
  'key-out-of-range':  { expect: /out of range/, apply: t => { t.files.quantitative!.questions[1].correct_index = 4 } },
  'letter-spread':     { expect: /20-30%/, apply: t => { t.files.math!.questions[0].correct_index = t.files.math!.questions[1].correct_index } },
  'letter-run':        { expect: /times in a row/, apply: t => { for (const i of [0, 1, 2, 3]) t.files.verbal!.questions[i].correct_index = 0 } },
  'duplicate-id':      { expect: /duplicate id/, apply: t => { t.files.verbal!.questions[1].id = t.files.verbal!.questions[0].id } },
  'bad-id':            { expect: /id must look like/, apply: t => { t.files.verbal!.questions[0].id = 'verbal-1' } },
  'duplicate-prompt':  { expect: /duplicate prompt/, apply: t => { t.files.verbal!.questions[1].prompt = t.files.verbal!.questions[0].prompt } },
  'duplicate-generic': { expect: /same prompt and options/, apply: t => { const q = t.files.language!.questions; q[3] = { ...q[0], id: q[3].id } } },
  'bank-duplicate':    { expect: /duplicates the existing bank/, apply: t => { t.files.verbal!.questions[0].prompt = BANK_PROMPT } },
  'svg-script':        { expect: /<script>/, apply: t => { figure(t).figure_svg = figure(t).figure_svg!.replace('</svg>', '<script>alert(1)</script></svg>') } },
  'svg-onload':        { expect: /on\* event/, apply: t => { figure(t).figure_svg = figure(t).figure_svg!.replace('<svg ', '<svg onload="x()" ') } },
  'svg-no-viewbox':    { expect: /needs a viewBox/, apply: t => { figure(t).figure_svg = figure(t).figure_svg!.replace(/\sviewBox="[^"]*"/, '') } },
  'svg-external-href': { expect: /only #local refs/, apply: t => { figure(t).figure_svg = figure(t).figure_svg!.replace('</svg>', '<use href="https://example.com/a.svg#x"/></svg>') } },
  'passage-missing-q': { expect: /not in reading.json/, apply: t => { t.files.reading!.passages![0].question_ids.push('t1-reading-099') } },
  'passage-orphan':    { expect: /in no passage/, apply: t => { t.files.reading!.passages![0].question_ids.pop() } },
  'bad-subtype':       { expect: /is not one of/, apply: t => { t.files.math!.questions[0].subtype = 'geometry' } },
  'markdown':          { expect: /markdown/, apply: t => { t.files.language!.questions[0].prompt = '**Which** sentence is correct?' } },
  'raw-literal':       { expect: /contains ; \$ or --/, apply: () => {}, post: sql => sql + "\nSELECT 'a; b';\n" },
  'non-ascii':         { expect: /non-ASCII/, apply: () => {}, post: sql => sql + '\n-- café\n' },
}
function logic(t: LoadedTest): RawQuestion { return t.files.verbal!.questions.find(q => q.subtype === 'logic')! }
function figure(t: LoadedTest): RawQuestion {
  return [...t.files.quantitative!.questions, ...t.files.math!.questions].find(q => q.figure_svg)!
}

function selfTest(): never {
  let fails = 0
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-build-'))
  const run = (extra: string[]) => spawnSync(process.execPath, [SELF, '--fixture', ...extra], { encoding: 'utf8' })
  const okOut = path.join(tmp, 'ok.sql')
  const ok = run(['--out', okOut])
  const good = ok.status === 0 && fs.existsSync(okOut)
  console.log(`${good ? 'PASS' : 'FAIL'}  unplanted fixture builds`)
  if (!good) { fails++; console.log(ok.stdout, ok.stderr) }
  for (const [name, p] of Object.entries(PLANTS)) {
    const out = path.join(tmp, `${name}.sql`)
    const r = run(['--out', out, '--plant', name])
    const refused = r.status === 1 && !fs.existsSync(out) && p.expect.test(r.stdout + r.stderr)
    console.log(`${refused ? 'PASS' : 'FAIL'}  planted ${name}: refused, nothing written`)
    if (!refused) { fails++; console.log(r.stdout.slice(-800), r.stderr.slice(-800)) }
  }
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(fails ? `${fails} FAILED` : `all ${Object.keys(PLANTS).length + 1} controls passed`)
  process.exit(fails ? 1 : 0)
}

// ── Main ─────────────────────────────────────────────────────────────────────

function main(): void {
  if (has('--self-test')) selfTest()
  const fixture = has('--fixture')
  const only = arg('--only') ? Number(arg('--only')) : null
  const plant = arg('--plant')
  if (plant && !PLANTS[plant]) { console.log(`unknown plant ${plant}`); process.exit(2) }
  if (plant && !fixture) { console.log('--plant only works with --fixture'); process.exit(2) }

  const issues: Issue[] = []
  const tests: LoadedTest[] = []
  for (const n of fixture ? [1] : [1, 2, 3, 4, 5]) {
    const dir = testDir(n, fixture)
    if (fs.existsSync(dir)) tests.push(loadTest(n, dir, issues))
  }
  if (tests.length === 0) { console.log('no test directories yet (supabase/mock-tests/test<N>/)'); process.exit(1) }
  if (plant) PLANTS[plant].apply(tests[0])
  issues.push(...validate(tests, { fixture }))
  printIssues(issues)
  if (issues.some(i => i.level === 'error')) {
    console.log('REFUSED: validation failed, nothing written')
    process.exit(1)
  }

  const targets = tests.filter(t => only === null || t.test === only)
  if (targets.length === 0) { console.log(`test${only} not found`); process.exit(1) }
  const outputs: { file: string; sql: string; t: LoadedTest }[] = []
  for (const t of targets) {
    let sql = generate(t, { fixture })
    if (plant && PLANTS[plant].post) sql = PLANTS[plant].post!(sql)
    const problems = sqlProblems(sql)
    if (problems.length) {
      for (const p of problems) console.log(`ERROR  test${t.test} SQL: ${p}`)
      console.log('REFUSED: generated SQL is not safe to paste, nothing written')
      process.exit(1)
    }
    const file = fixture
      ? (arg('--out') ?? path.join(os.tmpdir(), 'mock_fixture_test1.sql'))
      : arg('--out-dir') ? path.join(path.resolve(arg('--out-dir')!), path.basename(migrationFile(t.test))) : migrationFile(t.test)
    outputs.push({ file, sql, t })
  }

  if (has('--check')) {
    let stale = 0
    for (const o of outputs) {
      const cur = fs.existsSync(o.file) ? fs.readFileSync(o.file, 'utf8') : null
      const same = cur === o.sql
      if (!same) stale++
      console.log(`${same ? 'up to date' : 'STALE     '}  ${path.relative(ROOT, o.file)}`)
    }
    process.exit(stale ? 1 : 0)
  }
  // Only after every target generated cleanly: all or nothing.
  for (const o of outputs) {
    fs.writeFileSync(o.file, o.sql)
    const c = (MOCK_SECTIONS as Section[]).map(s => {
      const got = o.t.files[s]!.questions.length
      return `${s} ${got}${!fixture && got !== MOCK_SECTION_SPEC[s].questions ? '!' : ''}`
    }).join(', ')
    console.log(`wrote ${path.relative(ROOT, o.file) || o.file}  (${c})`)
  }
}

main()
