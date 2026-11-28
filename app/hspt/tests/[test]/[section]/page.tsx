import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import TopBar from '@/components/ui/TopBar'
import Footer from '@/components/ui/Footer'
import MockIntro from '@/components/mock/MockIntro'
import { cellKey, finishExpired, requestTime, isMockSection, isMockTest, loadMockAttempts, loadMockCatalog, loadTimeFactor } from '@/lib/mock-tests'
import { loginUrl } from '@/lib/tracks'

export const dynamic = 'force-dynamic'

export default async function MockIntroPage({ params, searchParams }: {
  params: Promise<{ test: string; section: string }>
  searchParams: Promise<{ retake?: string }>
}) {
  const { test: t, section } = await params
  const test = Number(t)
  if (!isMockTest(test) || !isMockSection(section)) notFound()
  const retake = (await searchParams).retake === '1'

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl(`/hspt/tests/${test}/${section}`))
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  if (!profile) redirect('/onboarding')
  const isAdmin = (profile as Record<string, unknown>).is_admin === true

  const catalog = await loadMockCatalog(supabase)
  const count = catalog?.get(cellKey(test, section)) ?? 0
  if (catalog) await finishExpired(supabase)
  const mine = ((catalog ? await loadMockAttempts(supabase, user.id) : null) ?? [])
    .filter(a => a.test === test && a.section === section)
  const factor = catalog ? (await loadTimeFactor(supabase, user.id)) ?? 1 : 1

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      <TopBar current="hspt" profile={profile} isAdmin={isAdmin} />
      <div className="max-w-6xl mx-auto px-4 py-6">
        {count === 0 ? (
          <div className="max-w-2xl mx-auto text-center py-16 bg-white/[0.02] border border-white/5 rounded-2xl">
            <p className="text-4xl mb-3">🛠️</p>
            <p className="text-white font-bold">{catalog ? 'Coming soon' : 'Practice tests are almost ready'}</p>
            <Link href="/hspt/tests" className="text-amber-400 text-sm hover:underline mt-3 inline-block">← All practice tests</Link>
          </div>
        ) : (
          <MockIntro
            test={test}
            section={section}
            count={count}
            open={mine.find(a => !a.submitted_at) ?? null}
            official={mine.find(a => a.attempt_no === 1 && a.submitted_at) ?? null}
            nowMs={requestTime()}
            retake={retake}
            factor={factor}
          />
        )}
      </div>
      <Footer />
    </div>
  )
}
