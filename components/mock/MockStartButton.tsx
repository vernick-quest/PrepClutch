'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

/** Starts the section's clock on the server, then opens the runner. */
export default function MockStartButton({ test, section, retake = false, label, className }: {
  test: number
  section: string
  retake?: boolean
  label: string
  className?: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    setBusy(true)
    setError(null)
    const { error } = await createClient().rpc('start_mock_section', { p_test: test, p_section: section, p_retake: retake })
    if (error) {
      setBusy(false)
      // Submitted in another tab, or the clock ran out: show the page as it is now.
      if (/already submitted/.test(error.message)) { router.refresh(); return }
      setError(/not available/.test(error.message) ? 'This section isn’t ready yet.' : 'Couldn’t start. Check your connection and try again.')
      return
    }
    router.push(`/hspt/tests/${test}/${section}/run`)
  }

  return (
    <div>
      <button onClick={start} disabled={busy} className={className}>
        {busy ? 'Starting…' : label}
      </button>
      {error && <p className="text-xs text-rose-300 mt-2">{error}</p>}
    </div>
  )
}
