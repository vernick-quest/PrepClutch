import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { SECTION_CONFIG, SECTIONS } from '@/lib/constants'
import Link from 'next/link'
import Image from 'next/image'
import Footer from '@/components/ui/Footer'
import { isSectionComplete } from '@/lib/badges'
import TopBar from '@/components/ui/TopBar'
import { loginUrl } from '@/lib/tracks'
import type { Section } from '@/types/database'
import { MOCK_PRACTICE_MAX } from '@/lib/mock-tests'

export const dynamic = 'force-dynamic'

function getAccentHex(accent: string): string {
  const map: Record<string, string> = {
    amber: '#f59e0b',
    cyan: '#06b6d4',
    emerald: '#10b981',
    rose: '#f43f5e',
    violet: '#8b5cf6',
  }
  return map[accent] ?? '#ffffff'
}

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect(loginUrl('/hspt'))

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/onboarding')

  // No class (class_code '') is a real state — students removed from a class
  // land there. Everyone classless shares that '' code, so a "class"
  // leaderboard for them would rank strangers together. Show global only.
  const hasClass = (profile.class_code ?? '').trim() !== ''

  // Everyone who has taken an HSPT quiz or practice test, even at 0 points
  // and with no class (084: hspt_leaderboard_view). Math Facts and Geography
  // players who never did HSPT stay off. Before 084 is applied the view is
  // missing, so fall back to students with Clutch Points, as before.
  const board = async (classCode: string | null, limit: number | null) => {
    const run = (view: string) => {
      let q = supabase.from(view).select('*')
      if (classCode !== null) q = q.eq('class_code', classCode)
      if (view === 'leaderboard_view') q = q.gt('aggregate_score', 0)
      q = q.order('aggregate_score', { ascending: false }).order('display_name')
      return limit ? q.limit(limit) : q
    }
    const res = await run('hspt_leaderboard_view')
    return res.error ? (await run('leaderboard_view')).data : res.data
  }

  const leaderboard = hasClass ? await board(profile.class_code, null) : null
  const globalLeaderboard = await board(null, 50)

  const { data: classRow } = await supabase
    .from('classes')
    .select('name')
    .eq('code', profile.class_code)
    .single()

  const className = classRow?.name || profile.class_code

  const { data: masteryRaw } = await supabase
    .rpc('get_section_mastery', { p_user_id: user.id })

  // Sections with training content. The row below renders only for these, so
  // training can ship before all its questions are written — and a missing
  // table (migration 059 unapplied) simply yields none.
  const { data: trainingRows } = await supabase
    .from('training_questions')
    .select('section')
  const trainingCounts = new Map<string, number>()
  for (const r of (trainingRows ?? []) as { section: string }[]) {
    trainingCounts.set(r.section, (trainingCounts.get(r.section) ?? 0) + 1)
  }


  type MasteryRow = { section: string; score: number; max_score: number; correct: number; seen: number; total: number }
  const mastery = new Map<string, MasteryRow>(
    (masteryRaw ?? []).map((r: MasteryRow) => [r.section, r])
  )

  // Total possible Clutch Points across all sections (from question bank)
  const totalMaxScore = Array.from(mastery.values()).reduce((s, r) => s + (r.max_score ?? 0), 0)

  // Your own row, read directly rather than picked out of the class list, so
  // the progress panel still renders for a student with no class.
  const { data: ownRow } = await supabase
    .from('leaderboard_view')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle()
  const myEntry = leaderboard?.find(e => e.user_id === user.id) ?? ownRow ?? undefined
  const myRank = leaderboard?.findIndex(e => e.user_id === user.id) ?? -1
  const myGlobalRank = globalLeaderboard?.findIndex(e => e.user_id === user.id) ?? -1
  // Every HSPT student is on the board now, 0 points included (migration 086).
  // A rank means something only once there are points behind it, so a
  // 0-point student alone in a class is not told they are #1.
  const hasPoints = Number(myEntry?.aggregate_score ?? 0) > 0
  const myPractice = myEntry ? practicePoints(myEntry) : 0
  const myPracticeParts = Number((myEntry as Record<string, unknown> | undefined)?.practice_parts ?? 0)
  const isAdmin = (profile as Record<string, unknown>).is_admin === true

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      <TopBar current="hspt" profile={profile} isAdmin={isAdmin} />

      <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-black text-white">
            Hey, {profile.display_name.split(' ')[0]}! 👋
          </h1>
          <p className="text-zinc-400 mt-1">
            {!hasClass
              ? hasPoints && myGlobalRank === 0
                ? '👑 You\'re #1 globally!'
                : hasPoints && myGlobalRank > 0
                ? `Ranked #${myGlobalRank + 1} globally`
                : 'Not in a class · join one from your profile'
              : hasPoints && myRank === 0
              ? '👑 You\'re #1 in your class!'
              : hasPoints && myRank > 0
              ? `Ranked #${myRank + 1} in ${className}`
              : `Class: ${className}`}
          </p>
        </div>

        {/* Practice tests: full-length, timed like the real HSPT, one section at
            a time. Up top because the real test is close. */}
        <Link
          href="/hspt/tests"
          className="group flex items-center gap-4 rounded-3xl border border-amber-400/40 bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent p-5 transition-transform hover:scale-[1.01] active:scale-[0.99]"
        >
          <span className="text-4xl shrink-0">📝</span>
          <span className="w-0 flex-1 min-w-0">
            <span className="block text-lg sm:text-xl font-black text-white">Practice Tests — just like test day</span>
            <span className="block text-sm text-zinc-300 mt-0.5">5 full-length HSPT tests. Real question counts and time limits, one section at a time.</span>
          </span>
          <span className="shrink-0 text-amber-300 font-bold text-sm group-hover:translate-x-0.5 transition-transform">Open →</span>
        </Link>

        {/* Training — above the quizzes on purpose. A student who does not yet
            know the question types should meet them here first, one at a time
            and explained, rather than be timed on them. */}
        {trainingCounts.size > 0 && (
          <div>
            <h2 className="text-xl font-bold text-white mb-1">🧠 Training</h2>
            <p className="text-zinc-500 text-sm mb-3">
              Work through questions one at a time, easiest first, with the reasoning
              explained after each. Not timed, and it doesn&rsquo;t affect your score.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {/* Same colors as the quiz boxes below, so a section reads as one
                  thing across both rows. */}
              {SECTIONS.filter(s => trainingCounts.has(s)).map(section => {
                const cfg = SECTION_CONFIG[section]
                return (
                  <Link
                    key={section}
                    href={`/training/${section}`}
                    className={`flex flex-col items-center gap-1 ${cfg.bg} border ${cfg.border} text-white font-bold py-3 px-2 rounded-xl transition-all hover:scale-[1.02] active:scale-[0.99]`}
                  >
                    <span className="text-xl">{cfg.emoji}</span>
                    <span className="text-[12px] text-center leading-tight">{cfg.label}</span>
                    <span className={`text-[10px] font-normal ${cfg.color} opacity-80`}>
                      {trainingCounts.get(section)} to learn
                    </span>
                  </Link>
                )
              })}
            </div>

            {/* Review — quiz questions the student already got right. Quizzes
                stop serving those, so without this row they are gone for good.
                `correct` is the same mastered count Clutch Points are built on. */}
            {SECTIONS.some(s => (mastery.get(s)?.correct ?? 0) > 0) && (
              <div className="mt-4">
                <h3 className="text-sm font-bold text-amber-300">⭐ Review what you&rsquo;ve mastered</h3>
                <p className="text-zinc-500 text-xs mb-2">
                  Quiz questions you got right, by Easy, Medium or Hard. Still not scored.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {SECTIONS.filter(s => (mastery.get(s)?.correct ?? 0) > 0).map(section => {
                    const cfg = SECTION_CONFIG[section]
                    return (
                      <Link
                        key={section}
                        href={`/training/${section}/review`}
                        className={`flex items-center justify-center gap-2 ${cfg.bg} border ${cfg.border} rounded-xl py-2.5 px-2 transition-all hover:scale-[1.02] active:scale-[0.99]`}
                      >
                        <span>{cfg.emoji}</span>
                        <span className="flex flex-col leading-tight">
                          <span className="text-[12px] font-bold text-white">{cfg.label}</span>
                          <span className={`text-[10px] ${cfg.color} opacity-80`}>
                            ⭐ {mastery.get(section)!.correct} mastered
                          </span>
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Start Practice */}
        <div>
          <h2 className="text-xl font-bold text-white mb-1">⚡ Start Practice</h2>
          <p className="text-zinc-500 text-sm mb-3">Choose a full practice run, or select an individual test section.</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Link
              href="/quiz/full"
              className="flex items-center gap-3 sm:w-56 bg-amber-500 hover:bg-amber-400 text-black font-bold py-3.5 px-4 rounded-2xl transition-colors group shrink-0"
            >
              <span className="text-xl">🎯</span>
              <span>All Sections</span>
              <span className="ml-auto text-xs opacity-70 group-hover:opacity-100">50 Q</span>
            </Link>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 flex-1">
              {SECTIONS.map(section => {
                const cfg = SECTION_CONFIG[section]
                // Every question mastered. Practice still works, but it is all
                // review now, so say so rather than let the student wonder why
                // a good round scores +0.
                const done = isSectionComplete(mastery.get(section))
                return (
                  <Link
                    key={section}
                    href={`/quiz/${section}`}
                    className={`relative flex flex-col items-center gap-1 ${cfg.bg} border ${done ? 'border-cyan-400/50' : cfg.border} text-white font-bold py-3 px-2 rounded-xl transition-all hover:scale-[1.02] active:scale-[0.99]`}
                  >
                    {done && (
                      <span
                        className="absolute -top-1.5 -right-1.5 text-[13px] leading-none"
                        title={`${cfg.label} complete — every question mastered`}
                      >💪</span>
                    )}
                    <span className="text-xl">{cfg.emoji}</span>
                    <span className="text-[12px] text-center leading-tight">{cfg.label}</span>
                    <span className={`text-[10px] font-normal ${done ? 'text-cyan-300' : 'text-zinc-400'}`}>
                      {done ? 'Complete' : '10 Q'}
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-8">
          {/* Leaderboards */}
          <div className="lg:col-span-2 space-y-8">

            {/* Class leaderboard — only for students in a class. */}
            {hasClass && (
            <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">🏆 Class — {className}</h2>
            </div>

            <div className="space-y-2">
              {leaderboard && leaderboard.length > 0 ? leaderboard.map((entry, idx) => {
                const isMe = entry.user_id === user.id
                const rankLabel = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`

                return (
                  <div
                    key={entry.user_id}
                    className={`rounded-2xl p-4 border transition-all ${
                      isMe
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-white/3 border-white/5 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl w-8 text-center font-bold shrink-0">{rankLabel}</span>
                      {entry.avatar_url ? (
                        <Image
                          src={entry.avatar_url}
                          alt={entry.display_name}
                          width={40}
                          height={40}
                          className="rounded-full shrink-0"
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-base font-black text-white shrink-0"
                          style={{ backgroundColor: entry.avatar_color }}
                        >
                          {entry.display_name[0].toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          {isMe ? (
                            <Link href="/profile?t=hspt" className="font-semibold text-amber-400 hover:text-amber-300 transition-colors">
                              {entry.display_name}
                            </Link>
                          ) : (
                            <Link href={`/profile/${entry.user_id}?t=hspt`} className="font-semibold text-white hover:text-amber-400 transition-colors">
                              {entry.display_name}
                            </Link>
                          )}
                          {isMe && <span className="text-xs text-amber-500/70">(you)</span>}
                        </div>
                        {/* Section mini-bars — normalized to each section's max possible */}
                        <div className="flex gap-1 mt-2">
                          {SECTIONS.map(section => {
                            const score    = entry[`${section}_score` as keyof typeof entry] as number
                            const maxScore = mastery.get(section)?.max_score ?? 1
                            const cfg      = SECTION_CONFIG[section]
                            return (
                              <div
                                key={section}
                                className="flex-1"
                                title={`${cfg.label}: ${score} / ${maxScore} pts`}
                              >
                                <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.min(score / maxScore * 100, 100)}%`,
                                      backgroundColor: score > 0 ? getAccentHex(cfg.accent) : 'transparent',
                                    }}
                                  />
                                </div>
                              </div>
                            )
                          })}
                          <PracticeBar points={practicePoints(entry)} />
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xl font-black text-white">{Number(entry.aggregate_score).toLocaleString()} <span className="text-sm font-normal text-zinc-500">pts</span></div>
                      </div>
                    </div>
                  </div>
                )
              }) : (
                <div className="text-center py-16 text-zinc-500 bg-white/2 border border-white/5 rounded-2xl">
                  <p className="text-4xl mb-2">🏫</p>
                  <p>No one in your class has Clutch Points yet.</p>
                  <p className="text-sm mt-1">Share code <strong className="text-zinc-300">{profile.class_code}</strong> with your class!</p>
                </div>
              )}
            </div>
            </div>
            )}

            {/* Global leaderboard */}
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white">🌍 Global Leaderboard</h2>
              <div className="space-y-2">
                {globalLeaderboard && globalLeaderboard.length > 0 ? globalLeaderboard.map((entry, idx) => {
                  const isMe = entry.user_id === user.id
                  const rankLabel = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`
                  return (
                    <div
                      key={entry.user_id}
                      className={`rounded-2xl p-4 border transition-all ${
                        isMe
                          ? 'bg-amber-500/10 border-amber-500/30'
                          : 'bg-white/3 border-white/5 hover:border-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-xl w-8 text-center font-bold shrink-0">{rankLabel}</span>
                        {entry.avatar_url ? (
                          <Image
                            src={entry.avatar_url}
                            alt={entry.display_name}
                            width={40}
                            height={40}
                            className="rounded-full shrink-0"
                          />
                        ) : (
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center text-base font-black text-white shrink-0"
                            style={{ backgroundColor: entry.avatar_color }}
                          >
                            {entry.display_name[0].toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1 flex-wrap">
                            {isMe ? (
                              <Link href="/profile?t=hspt" className="font-semibold text-amber-400 hover:text-amber-300 transition-colors">
                                {entry.display_name}
                              </Link>
                            ) : (
                              <Link href={`/profile/${entry.user_id}?t=hspt`} className="font-semibold text-white hover:text-amber-400 transition-colors">
                                {entry.display_name}
                              </Link>
                            )}
                            {isMe && <span className="text-xs text-amber-500/70">(you)</span>}
                            <span className="text-xs text-zinc-600 ml-1">{entry.class_code}</span>
                          </div>
                          <div className="flex gap-1 mt-2">
                            {SECTIONS.map(section => {
                              const score    = entry[`${section}_score` as keyof typeof entry] as number
                              const maxScore = mastery.get(section)?.max_score ?? 1
                              const cfg      = SECTION_CONFIG[section]
                              return (
                                <div key={section} className="flex-1" title={`${cfg.label}: ${score} / ${maxScore} pts`}>
                                  <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${Math.min(score / maxScore * 100, 100)}%`,
                                        backgroundColor: score > 0 ? getAccentHex(cfg.accent) : 'transparent',
                                      }}
                                    />
                                  </div>
                                </div>
                              )
                            })}
                            <PracticeBar points={practicePoints(entry)} />
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xl font-black text-white">{Number(entry.aggregate_score).toLocaleString()} <span className="text-sm font-normal text-zinc-500">pts</span></div>
                        </div>
                      </div>
                    </div>
                  )
                }) : (
                  <div className="text-center py-8 text-zinc-500 bg-white/2 border border-white/5 rounded-2xl">
                    <p>No global entries yet.</p>
                  </div>
                )}
              </div>
            </div>

          </div>

          {/* Right panel — Progress */}
          <div className="space-y-4">
            <h2 className="text-xl font-bold text-white">📊 Your Progress</h2>
            {myEntry ? (
              <>
                {/* Overall Clutch Points card */}
                <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-zinc-400">Overall Clutch Points</span>
                    <span className="text-2xl font-black text-amber-400 tabular-nums">
                      {Number(myEntry.aggregate_score).toLocaleString()}
                      <span className="text-sm font-normal text-zinc-500 ml-1">/ {(totalMaxScore + MOCK_PRACTICE_MAX).toLocaleString()} pts</span>
                    </span>
                  </div>
                  <div className="h-2.5 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${Math.min(Number(myEntry.aggregate_score) / (totalMaxScore + MOCK_PRACTICE_MAX) * 100, 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-zinc-500 mt-2 tabular-nums">
                    <span>Quizzes {(Number(myEntry.aggregate_score) - myPractice).toLocaleString()}</span>
                    <span>📝 Practice tests {myPractice.toLocaleString()}</span>
                  </div>
                </div>

                {/* Per-section cards */}
                {SECTIONS.map(section => {
                  const score    = myEntry[`${section}_score` as keyof typeof myEntry] as number
                  const m        = mastery.get(section)
                  const cfg      = SECTION_CONFIG[section]
                  const maxScore = m?.max_score ?? 0
                  const cpPct    = maxScore > 0 ? Math.min(score / maxScore * 100, 100) : 0

                  return (
                    <div key={section} className={`${cfg.bg} border ${cfg.border} rounded-2xl p-4`}>
                      {/* Header row */}
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xl">{cfg.emoji}</span>
                          <span className={`text-xs font-semibold ${cfg.color}`}>{cfg.label}</span>
                        </div>
                        <span className="text-sm font-black text-white tabular-nums">
                          {score}
                          <span className="text-xs font-normal text-zinc-500"> / {maxScore} pts</span>
                        </span>
                      </div>

                      {/* Clutch Points bar — fills to section max from question bank */}
                      <div className="h-3 bg-white/10 rounded-full overflow-hidden mb-3">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${cpPct}%`, backgroundColor: getAccentHex(cfg.accent) }}
                        />
                      </div>

                      {/* Questions mastered count — subtle secondary */}
                      <div className="flex justify-between items-center">
                        <span className={`text-[10px] ${isSectionComplete(m) ? 'text-cyan-300 font-semibold' : 'text-zinc-600'}`}>
                          {isSectionComplete(m) ? '💪 Section complete' : 'Questions mastered'}
                        </span>
                        <span className={`text-[10px] tabular-nums ${isSectionComplete(m) ? 'text-cyan-300' : 'text-zinc-600'}`}>
                          {m ? `${m.correct} / ${m.total}` : '— / —'}
                        </span>
                      </div>
                    </div>
                  )
                })}

                {/* Practice tests (087): 25 per correct answer, best sitting of each section */}
                <div className="bg-lime-500/10 border border-lime-500/20 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">📝</span>
                      <span className="text-xs font-semibold text-lime-300">Practice tests</span>
                    </div>
                    <span className="text-sm font-black text-white tabular-nums">
                      {myPractice.toLocaleString()}
                      <span className="text-xs font-normal text-zinc-500"> / {MOCK_PRACTICE_MAX.toLocaleString()} pts</span>
                    </span>
                  </div>
                  <div className="h-3 bg-white/10 rounded-full overflow-hidden mb-3">
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(myPractice / MOCK_PRACTICE_MAX * 100, 100)}%`, backgroundColor: PRACTICE_HEX }} />
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-zinc-500 tabular-nums">{myPracticeParts} of 25 sections handed in</span>
                    <Link href="/hspt/tests" className="text-[10px] text-lime-300 hover:underline">Take a practice test →</Link>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-12 bg-white/2 border border-white/5 rounded-2xl">
                <p className="text-4xl mb-2">🎯</p>
                <p className="text-zinc-500 text-sm">Complete a quiz to see your progress!</p>
              </div>
            )}
          </div>
        </div>
      </div>
      <Footer />
    </div>
  )
}

// Practice test Clutch Points (migration 087). Before 087 the column is not
// there, so it reads as 0 and the page looks as it did.
// Lime: the one hue far from all five section colors (amber, cyan, emerald,
// rose, violet), so the practice-test bar never reads as a section.
const PRACTICE_HEX = '#a3e635'

function practicePoints(entry: object): number {
  return Number((entry as Record<string, unknown>).practice_score ?? 0)
}

function PracticeBar({ points }: { points: number }) {
  return (
    <div className="flex-1" title={`Practice tests: ${points.toLocaleString()} / ${MOCK_PRACTICE_MAX.toLocaleString()} pts`}>
      <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.min(points / MOCK_PRACTICE_MAX * 100, 100)}%`,
            backgroundColor: points > 0 ? PRACTICE_HEX : 'transparent',
          }}
        />
      </div>
    </div>
  )
}
