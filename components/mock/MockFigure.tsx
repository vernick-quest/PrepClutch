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
export default function MockFigure({ svg }: { svg: string }) {
  const [big, setBig] = useState(false)
  const [zoom, setZoom] = useState(false)
  const src = svgDataUri(svg)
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
        </div>
      )}
    </>
  )
}
