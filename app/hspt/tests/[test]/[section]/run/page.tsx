import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import RoundGuard from '@/components/ui/RoundGuard'
import MockRunLive from '@/components/mock/MockRunLive'
import { ATTEMPT_COLUMNS, finishExpired, requestTime, isMockSection, isMockTest } from '@/lib/mock-tests'
import type { MockAttempt, MockPassage, MockQuestion } from '@/lib/mock-tests'
import { loginUrl } from '@/lib/tracks'

export const dynamic = 'force-dynamic'

// The live section. Only an OPEN sitting renders here: a submitted one (or
// one whose clock ran out while the student was away, closed just below)
// goes to its results instead, and RoundGuard stops Back/Forward from
// replaying a cached copy of this page after it was submitted.
export default async function MockRunPage({ params }: { params: Promise<{ test: string; section: string }> }) {
  const { test: t, section } = await params
  const test = Number(t)
  if (!isMockTest(test) || !isMockSection(section)) notFound()
  const base = `/hspt/tests/${test}/${section}`

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl(base))

  await finishExpired(supabase)
  const { data: rows } = await supabase
    .from('mock_section_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('user_id', user.id).eq('test', test).eq('section', section)
    .order('attempt_no', { ascending: false })
  const attempts = (rows ?? []) as MockAttempt[]
  const open = attempts.find(a => !a.submitted_at)
  if (!open) {
    const last = attempts.find(a => a.submitted_at)
    redirect(last ? `${base}/results?a=${last.id}` : base)
  }

  const { data: content, error } = await supabase.rpc('get_mock_section', { p_test: test, p_section: section })
  if (error || !content) redirect(base)
  const { questions, passages } = content as { questions: MockQuestion[]; passages: MockPassage[] }

  return (
    <RoundGuard round={crypto.randomUUID()} home={base}>
      <MockRunLive
        attemptId={open.id}
        test={test}
        section={section}
        deadlineMs={new Date(open.deadline_at).getTime()}
        timeFactor={open.time_factor ?? 1}
        serverNowMs={requestTime()}
        initialAnswers={open.answers ?? {}}
        initialFlags={open.flags ?? []}
        serverSavedMs={open.saved_at ? new Date(open.saved_at).getTime() : 0}
        questions={questions}
        passages={passages}
        storageKey={`pc:mock:${user.id}:${test}:${section}:${open.id}`}
        exitHref={base}
        resultsHref={`${base}/results?a=${open.id}`}
      />
    </RoundGuard>
  )
}
