'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { MOCK_TIME_FACTORS, minutesLabel, sectionSeconds } from '@/lib/mock-tests'
import type { MockTimeFactor } from '@/lib/mock-tests'

// The extended-time setting on a student's own profile (083), for students
// approved for extended time on the real HSPT. Saved first, shown second: the
// choice only changes on screen once the server has taken it. Private: only
// the student can read it (it can hint at an accommodation).
export default function MockTimeSetting({ initial }: { initial: MockTimeFactor }) {
  const router = useRouter()
  const [factor, setFactor] = useState<MockTimeFactor>(initial)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function choose(f: MockTimeFactor) {
    if (f === factor || busy) return
    setBusy(true)
    setErr('')
    const { error } = await createClient().rpc('set_mock_time_factor', { p_factor: f })
    if (error) setErr('That did not save. Please try again.')
    else { setFactor(f); router.refresh() }
    setBusy(false)
  }

  return (
    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5">
      <h3 className="text-lg font-bold text-white">⏱ Extended time</h3>
      <p className="text-sm text-zinc-400 mt-1">
        Approved for extended time on the real HSPT? Practice test sections you start will give you the same extra time.
      </p>
      <div className="inline-flex mt-3 rounded-xl border border-white/10 bg-black/20 p-1 gap-1" role="group" aria-label="Extended time">
        {MOCK_TIME_FACTORS.map(f => (
          <button key={f} onClick={() => choose(f)} disabled={busy} aria-pressed={factor === f}
            className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors disabled:opacity-60 ${factor === f ? 'bg-amber-500 text-black' : 'text-zinc-300 hover:bg-white/10'}`}>
            {f === 1 ? 'Standard' : `${f}× time`}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-400 mt-3">
        {factor === 1 ? 'Standard time' : `${factor}× time`}: Verbal {minutesLabel(sectionSeconds('verbal', factor))} · Math {minutesLabel(sectionSeconds('math', factor))}
      </p>
      {err && <p className="text-xs text-rose-300 mt-2">{err}</p>}
      <p className="text-[11px] text-zinc-500 mt-2">
        Only use this if your school approved extended time. A section you already started keeps its clock. Only you can see this setting.
      </p>
    </div>
  )
}
