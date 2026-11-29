'use client'

import { useState } from 'react'
import { svgDataUri } from '@/lib/mock-tests'

// A question's figure. Always as an <img> from a data: URI, never as markup,
// so whatever the SVG says it cannot run script or load anything.
//
// Always on an explicit dark panel (bg-zinc-900): the content draws in
// near-white (#e4e4e7) on a transparent background, which would vanish on a
// light page or theme.
//
// Full content width (up to 560 px), never a thumbnail: the comparison
// figures are ~500 units wide with ~17 px labels, which are unreadable shrunk
// further on a phone. Tap to see it fit to the whole screen.
//
// shadedKey: for "what fraction is shaded" figures, a key that says which
// colour is shaded. On paper, shaded means dark, but here the unshaded parts
// are the dark ones, and a student counted the dark squares as shaded (9 of
// 12, so 3/4 instead of 1/4).
export default function MockFigure({ svg, shadedKey = false }: { svg: string; shadedKey?: boolean }) {
  const [big, setBig] = useState(false)
  const [zoom, setZoom] = useState(false)
  const src = svgDataUri(svg)
  // Only where blue really is the shading (two math figures say "shaded" but shade another way).
  const key = shadedKey && svg.includes('#38bdf8')
  return (
    <>
      <button
        type="button"
        onClick={() => { setZoom(false); setBig(true) }}
        className="group block w-full max-w-[560px] mx-auto mt-4 rounded-xl border border-zinc-700 bg-zinc-900 p-2"
        aria-label="Figure. Tap to enlarge."
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Figure for this question" className="block w-full h-auto" />
        {key && <ShadedKey />}
        {/* Under the figure, not over it: a badge on top hid a label. */}
        <span className="block text-right text-[11px] text-zinc-500 mt-1 group-hover:text-zinc-200">🔍 Tap to enlarge</span>
      </button>
      {big && (
        <div
          className="fixed inset-0 z-[60] bg-[#0a0a0f] flex flex-col"
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
          role="dialog"
          aria-label="Enlarged figure"
        >
          <div className="flex items-center gap-2 p-3">
            <span className="w-0 flex-1 text-xs text-zinc-500">{zoom ? 'Drag to look around. Tap the figure to fit it.' : 'Tap the figure to zoom in.'}</span>
            <button type="button" onClick={() => setBig(false)} className="shrink-0 text-sm text-zinc-200 bg-white/10 rounded-lg px-3 py-1.5">Close ✕</button>
          </div>
          <div className={`flex-1 min-h-0 mx-3 mb-3 p-3 rounded-xl border border-zinc-700 bg-zinc-900 ${zoom ? 'overflow-auto' : 'flex items-center justify-center'}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt="Figure for this question, enlarged"
              onClick={() => setZoom(z => !z)}
              className={zoom ? 'block w-[220%] max-w-none h-auto cursor-zoom-out' : 'w-full h-full object-contain cursor-zoom-in'}
            />
          </div>
          {key && <div className="mx-3 mb-3"><ShadedKey /></div>}
        </div>
      )}
    </>
  )
}

// The figures fill shaded parts with #38bdf8 and outline every part in #e4e4e7.
function ShadedKey() {
  return (
    <span className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 mt-2 text-sm font-semibold text-zinc-200">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block w-4 h-4 rounded-sm bg-[#38bdf8] border-2 border-[#e4e4e7]" />
        Blue = shaded
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block w-4 h-4 rounded-sm bg-zinc-900 border-2 border-[#e4e4e7]" />
        Dark = not shaded
      </span>
    </span>
  )
}
