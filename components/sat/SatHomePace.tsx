'use client'

import Link from 'next/link'
import { useSyncExternalStore, type ReactNode } from 'react'
import { SAT_RW_PACE_S, SAT_SESSION_SIZE } from '@/lib/sat'

// ── "Test pace" on the SAT home page ─────────────────────────────────────────
//
// One switch, remembered on this device, that adds &pace=1 to every session
// link on the page (the session screens read it; app/sat/play). Off by
// default. Storage can be missing or blocked (private mode), so every read
// and write is guarded and the switch still works for this visit without it.

const KEY = 'prepclutch:sat-pace'
const CHANGED = 'prepclutch:sat-pace-changed'

// What the switch says now. Read from storage once, then kept here, so a
// browser that refuses to store it still flips for this visit.
let current: boolean | null = null

function read(): boolean {
  if (current === null) {
    try { current = window.localStorage.getItem(KEY) === '1' } catch { current = false }
  }
  return current
}

function subscribe(onChange: () => void) {
  // Another tab flipped it.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return
    current = e.newValue === '1'
    onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(CHANGED, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(CHANGED, onChange)
  }
}

function write(on: boolean) {
  current = on
  try {
    if (on) window.localStorage.setItem(KEY, '1')
    else window.localStorage.removeItem(KEY)
  } catch { /* not remembered next time, still on for this visit */ }
  window.dispatchEvent(new Event(CHANGED))
}

/** True when the student has turned on Test pace. Off on the server render. */
export function useSatPace(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}

/** A link to an SAT session that carries Test pace along. */
export function SatHomeLink({ href, className, children, ariaLabel }: {
  href: string
  className?: string
  children: ReactNode
  ariaLabel?: string
}) {
  const pace = useSatPace()
  const to = pace ? `${href}${href.includes('?') ? '&' : '?'}pace=1` : href
  return <Link href={to} className={className} aria-label={ariaLabel}>{children}</Link>
}

const sessionMinutes = Math.round((SAT_SESSION_SIZE * SAT_RW_PACE_S) / 60)

export function SatPaceToggle() {
  const on = useSatPace()
  return (
    <div className="rounded-2xl border border-white/10 bg-white/3 p-4 flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <p className="font-bold text-white">⏱️ Test pace</p>
        <p className="text-sm text-zinc-400 mt-0.5">
          {SAT_RW_PACE_S} seconds per question, like the real test.
          {on
            ? ` Sessions are timed: about ${sessionMinutes} minutes for ${SAT_SESSION_SIZE} questions.`
            : ' Turn it on when you want to practise against the clock.'}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Test pace"
        onClick={() => write(!on)}
        className={`relative shrink-0 w-12 h-7 rounded-full border transition-colors ${
          on ? 'bg-violet-500 border-violet-400' : 'bg-white/10 border-white/15'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5.5 h-5.5 rounded-full bg-white shadow transition-transform ${
            on ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}
