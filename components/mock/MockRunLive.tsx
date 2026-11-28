'use client'

// MockRunner wired to Supabase (save_mock_answers / submit_mock_section, 076 + 082).
// Functions cannot cross from a server page to a client component, so the
// server page renders this instead of MockRunner directly.

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import MockRunner from '@/components/mock/MockRunner'
import type { MockRunnerApi, MockRunnerProps } from '@/components/mock/MockRunner'

export default function MockRunLive({ attemptId, resultsHref, ...props }: Omit<MockRunnerProps, 'api' | 'onSubmitted'> & {
  attemptId: string
  resultsHref: string
}) {
  const router = useRouter()
  const api = useMemo<MockRunnerApi>(() => {
    const sb = createClient()
    return {
      async save(answers, flags) {
        const { data, error } = await sb.rpc('save_mock_answers', { p_attempt: attemptId, p_answers: answers, p_flags: flags })
        if (error) throw error
        return { saved: !!data?.saved, submitted: !!data?.submitted }
      },
      async submit(answers, flags) {
        const { error } = await sb.rpc('submit_mock_section', { p_attempt: attemptId, p_answers: answers, p_flags: flags })
        if (error) throw error
      },
    }
  }, [attemptId])
  // replace, not push: the finished section must not stay in history.
  return <MockRunner {...props} api={api} onSubmitted={() => router.replace(resultsHref)} />
}
