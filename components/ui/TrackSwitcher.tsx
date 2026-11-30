import Link from 'next/link'
import type { Track } from '@/lib/tracks'

// The site-wide top-bar choice. Each track's page shows only that track; this
// is how you move between them (and the logo goes back to the hub). On the
// hub itself nothing is selected. On the profile it switches which track's
// badges and history the profile shows instead (`hrefFor`).
//
// Four tracks have to fit next to the logo and avatar on a 360px phone, so
// the label shrinks with the screen (measured in headless Chrome, 360 to
// 1280px, admin badge and name included):
//   under 480px   HSPT · Math · Geo · SAT            (no emoji)
//   480 to 1023   🎓 HSPT · 🧮 Math · 🌍 Geo · 📝 SAT
//   1024 and up   🎓 HSPT · 🧮 Math Facts · 🌍 Geography · 📝 SAT
//
// While SAT is admins-only (lib/sat.ts SAT_OPEN_TO_ALL) students see three
// items with the original labels: 🎓 HSPT · 🧮 Math · 🌍 Geo under 640px,
// full labels above.
export default function TrackSwitcher({ current, hrefFor, showSat = false }: { current?: Track; hrefFor?: (t: Track) => string; showSat?: boolean }) {
  const item = (track: Track, href: string, label: string, short: string, emoji: string) => (
    <Link
      href={hrefFor ? hrefFor(track) : href}
      aria-current={current === track ? 'page' : undefined}
      className={`px-1.5 min-[380px]:px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
        current === track ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-200'
      }`}
    >
      {showSat ? (
        <>
          <span className="min-[480px]:hidden">{short}</span>
          <span className="hidden min-[480px]:inline lg:hidden">{emoji} {short}</span>
          <span className="hidden lg:inline">{emoji} {label}</span>
        </>
      ) : (
        <>
          <span className="sm:hidden">{emoji} {short}</span>
          <span className="hidden sm:inline">{emoji} {label}</span>
        </>
      )}
    </Link>
  )
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-xl border border-white/10 bg-white/3">
      {item('hspt', '/hspt', 'HSPT', 'HSPT', '🎓')}
      {item('math', '/math', 'Math Facts', 'Math', '🧮')}
      {item('geo', '/geo', 'Geography', 'Geo', '🌍')}
      {showSat && item('sat', '/sat', 'SAT', 'SAT', '📝')}
    </div>
  )
}
