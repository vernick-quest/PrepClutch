// ── One SAT Reading and Writing passage ─────────────────────────────────────
//
// Format: supabase/sat/FORMAT.md. Plain text with "\n" line breaks; a blank
// is "______" (at most one); two-text passages start "Text 1" and "Text 2"
// on lines of their own; Rhetorical Synthesis notes are lines starting "- ".
// An optional data_table renders below as a real table that scrolls sideways
// inside its own box, so a wide table never widens the page on a phone.

import { SAT_BLANK } from '@/lib/sat'
import type { SatQuestion } from '@/lib/sat-data'

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'notes'; items: string[] }

function toBlocks(passage: string): Block[] {
  const blocks: Block[] = []
  for (const raw of passage.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (/^Text [12]$/.test(line)) { blocks.push({ kind: 'heading', text: line }); continue }
    if (line.startsWith('- ')) {
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'notes') last.items.push(line.slice(2))
      else blocks.push({ kind: 'notes', items: [line.slice(2)] })
      continue
    }
    blocks.push({ kind: 'para', text: line })
  }
  return blocks
}

/** Text with the blank drawn as an underlined gap (read out as "blank"). */
function WithBlank({ text }: { text: string }) {
  const parts = text.split(SAT_BLANK)
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            <span className="inline-block w-16 sm:w-20 mx-0.5 border-b-2 border-violet-300 align-baseline translate-y-[-0.15em]">
              <span className="sr-only">blank</span>
            </span>
          )}
        </span>
      ))}
    </>
  )
}

export function SatDataTable({ table }: { table: NonNullable<SatQuestion['data_table']> }) {
  return (
    <figure className="mt-4">
      {table.title && (
        <figcaption className="text-xs font-semibold text-zinc-300 mb-2">{table.title}</figcaption>
      )}
      {/* tabIndex: a keyboard user can focus the box to scroll it. */}
      <div className="max-w-full overflow-x-auto rounded-xl border border-white/10" tabIndex={0} role="region" aria-label={table.title ?? 'Data table'}>
        <table className="min-w-full text-sm text-left border-collapse">
          <thead className="bg-white/5">
            <tr>
              {table.columns.map((c, i) => (
                <th key={i} scope="col" className="px-3 py-2 font-semibold text-zinc-200 whitespace-nowrap border-b border-white/10">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className="odd:bg-white/[0.02]">
                {row.map((cell, c) => c === 0 ? (
                  <th key={c} scope="row" className="px-3 py-2 font-medium text-zinc-200 whitespace-nowrap border-t border-white/5">{cell}</th>
                ) : (
                  <td key={c} className="px-3 py-2 text-zinc-300 whitespace-nowrap border-t border-white/5">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

export default function SatPassage({ passage, dataTable, figureSvg }: {
  passage: string
  dataTable?: SatQuestion['data_table']
  figureSvg?: string | null
}) {
  const blocks = toBlocks(passage)
  return (
    <div className="p-4 bg-violet-500/5 border border-violet-500/20 rounded-2xl text-zinc-200 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
      <div className="space-y-3">
        {blocks.map((b, i) => {
          if (b.kind === 'heading') {
            return <h3 key={i} className={`text-xs font-bold uppercase tracking-wide text-violet-300 ${i > 0 ? 'pt-2' : ''}`}>{b.text}</h3>
          }
          if (b.kind === 'notes') {
            return (
              <ul key={i} className="list-disc pl-5 space-y-1.5 marker:text-violet-400">
                {b.items.map((item, j) => <li key={j}><WithBlank text={item} /></li>)}
              </ul>
            )
          }
          return <p key={i} className="whitespace-pre-line"><WithBlank text={b.text} /></p>
        })}
      </div>
      {/* An <img> of the SVG, never inline markup: an image cannot run script. */}
      {figureSvg && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(figureSvg)}`}
          alt="Figure for this question"
          className="mt-4 max-w-full h-auto mx-auto bg-white rounded-lg"
        />
      )}
      {dataTable && dataTable.columns?.length > 0 && <SatDataTable table={dataTable} />}
    </div>
  )
}
