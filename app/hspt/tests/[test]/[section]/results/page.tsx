import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import TopBar from '@/components/ui/TopBar'
import Footer from '@/components/ui/Footer'
import MockResults from '@/components/mock/MockResults'
import type { ReviewFilter } from '@/components/mock/MockResults'
import { isMockSection, isMockTest, loadMockAttempts, sectionsHandedIn } from '@/lib/mock-tests'
import type { MockAttempt, MockKeyedQuestion, MockPassage } from '@/lib/mock-tests'
import { loginUrl } from '@/lib/tracks'

export const dynamic = 'force-dynamic'

const FILTERS: ReviewFilter[] = ['all', 'wrong', 'unanswered', 'flagged']

// Results of one submitted sitting (?a=<attempt id>), for its student or an
// admin. The key comes only from get_mock_review, which refuses an open one.
export default async function MockResultsPage({ params, searchParams }: {
  params: Promise<{ test: string; section: string }>
  searchParams: Promise<{ a?: string; f?: string }>
}) {
  const { test: t, section } = await params
  const test = Number(t)
  if (!isMockTest(test) || !isMockSection(section)) notFound()
  const { a, f } = await searchParams
  const filter: ReviewFilter = FILTERS.includes(f as ReviewFilter) ? f as ReviewFilter : 'all'
  const base = `/hspt/tests/${test}/${section}`

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl(`${base}/results${a ? `?a=${a}` : ''}`))
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  if (!profile) redirect('/onboarding')
  const isAdmin = (profile as Record<string, unknown>).is_admin === true

  if (!a || !/^[0-9a-f-]{36}$/.test(a)) {
    // No sitting named: the student's latest submitted one.
    const mine = ((await loadMockAttempts(supabase, user.id)) ?? []).filter(x => x.test === test && x.section === section && x.submitted_at)
    redirect(mine.length ? `${base}/results?a=${mine[mine.length - 1].id}` : base)
  }

  const { data: review, error } = await supabase.rpc('get_mock_review', { p_attempt: a })
  if (error || !review) redirect(base)
  const { attempt, questions, passages } = review as { attempt: MockAttempt; questions: MockKeyedQuestion[]; passages: MockPassage[] }
  if (attempt.test !== test || attempt.section !== section) redirect(`/hspt/tests/${attempt.test}/${attempt.section}/results?a=${attempt.id}`)

  const owner = attempt.user_id === user.id
  const everySitting = (await loadMockAttempts(supabase, attempt.user_id)) ?? []
  const sittings = everySitting.filter(x => x.test === test && x.section === section)
  const { data: student } = owner ? { data: null } : await supabase.from('profiles').select('display_name').eq('id', attempt.user_id).maybeSingle()

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      <TopBar current="hspt" profile={profile} isAdmin={isAdmin} />
      <div className="max-w-3xl mx-auto px-4 py-6">
        {!owner && (
          <p className="text-xs text-violet-300 bg-violet-500/10 border border-violet-500/20 rounded-xl px-3 py-2 mb-4">
            Admin view: {(student as { display_name?: string } | null)?.display_name ?? 'a student'}&rsquo;s results
          </p>
        )}
        <MockResults
          test={test}
          section={section}
          attempt={attempt}
          attempts={sittings}
          testSectionsDone={sectionsHandedIn(everySitting, test)}
          questions={questions}
          passages={passages}
          filter={filter}
          baseHref={`${base}/results`}
          introHref={`${base}?retake=1`}
          owner={owner}
        />
      </div>
      <Footer />
    </div>
  )
}
