import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import TopBar from '@/components/ui/TopBar'
import Footer from '@/components/ui/Footer'
import MockTestsGrid from '@/components/mock/MockTestsGrid'
import { finishExpired, requestTime, loadMockAttempts, loadMockCatalog, loadTimeFactor } from '@/lib/mock-tests'
import { loginUrl } from '@/lib/tracks'

export const dynamic = 'force-dynamic'

export default async function MockTestsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(loginUrl('/hspt/tests'))
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  if (!profile) redirect('/onboarding')
  const isAdmin = (profile as Record<string, unknown>).is_admin === true

  // Fail soft: until 076 is applied there is no catalogue.
  const catalog = await loadMockCatalog(supabase)
  if (catalog) await finishExpired(supabase)
  const attempts = catalog ? (await loadMockAttempts(supabase, user.id)) ?? [] : []
  const factor = catalog ? await loadTimeFactor(supabase, user.id) : null

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      <TopBar current="hspt" profile={profile} isAdmin={isAdmin} />
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <Link href="/hspt" className="text-sm text-zinc-400 hover:text-white">← HSPT</Link>
        <div>
          <h1 className="text-3xl font-black text-white">📝 Practice Tests</h1>
          <p className="text-zinc-400 mt-1">Five full-length HSPT tests, just like test day: real number of questions, real time limits.</p>
        </div>
        {catalog ? (
          <MockTestsGrid catalog={catalog} attempts={attempts} nowMs={requestTime()} factor={factor ?? 1} canSetFactor={factor !== null} />
        ) : (
          <div className="text-center py-16 bg-white/[0.02] border border-white/5 rounded-2xl">
            <p className="text-4xl mb-3">🛠️</p>
            <p className="text-white font-bold">Practice tests are almost ready</p>
            <p className="text-zinc-500 text-sm mt-1">Check back soon. In the meantime, quizzes and training are open.</p>
          </div>
        )}
      </div>
      <Footer />
    </div>
  )
}
