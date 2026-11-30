import Link from 'next/link'
import Image from 'next/image'

// ── The SAT leaderboard (class or global) ────────────────────────────────────
//
// Modelled on Geography's Board. Rows come from sat_leaderboard_view (088),
// which lists everyone who has opened SAT prep, 0 points included, so a new
// student sees themself on the board straight away. Medals only go to points
// earned: three students on 0 are not first, second and third.

export interface SatBoardRow {
  user_id:      string
  display_name: string
  avatar_color: string
  avatar_url:   string | null
  class_code:   string | null
  points:       number
  rw_points:    number
  math_points:  number
  mastered:     number
}

function Row({ r, rank, me }: { r: SatBoardRow; rank: number; me: string }) {
  const isMe = r.user_id === me
  const medal = r.points > 0 ? (rank === 1 ? '👑' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : null) : null
  return (
    <div className={`flex items-center gap-3 rounded-2xl border p-3 ${
      isMe ? 'bg-violet-500/10 border-violet-500/30' : 'bg-white/3 border-white/5'
    }`}>
      <span className="w-8 shrink-0 text-center font-bold text-sm text-zinc-300">{medal ?? `#${rank}`}</span>
      {r.avatar_url ? (
        <Image src={r.avatar_url} alt={r.display_name} width={32} height={32} className="rounded-full shrink-0" />
      ) : (
        <div className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-black text-white"
             style={{ backgroundColor: r.avatar_color }}>
          {r.display_name[0]?.toUpperCase()}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <Link
          href={isMe ? '/profile?t=sat' : `/profile/${r.user_id}?t=sat`}
          className={`block font-semibold truncate transition-colors hover:text-violet-300 ${isMe ? 'text-violet-300' : 'text-white'}`}
        >
          {r.display_name}{isMe && <span className="text-xs text-violet-400/70"> (you)</span>}
        </Link>
        <p className="text-[11px] text-zinc-500">{r.mastered} {r.mastered === 1 ? 'question' : 'questions'} mastered</p>
      </div>
      <span className="text-lg font-black text-white tabular-nums">{r.points.toLocaleString()}</span>
    </div>
  )
}

/** `mine` is the student's own row and rank, shown under the list when they
 *  are not in it (the global board only lists the top few). */
export default function SatBoard({ title, rows, me, mine }: {
  title: string
  rows:  SatBoardRow[]
  me:    string
  mine?: { row: SatBoardRow; rank: number } | null
}) {
  const showMine = mine && !rows.some(r => r.user_id === me)
  return (
    <div className="space-y-2">
      <h2 className="text-lg font-bold text-white">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500 rounded-2xl border border-white/5 bg-white/2 p-5 text-center">
          No one on this board yet. Answer a question to get on it.
        </p>
      ) : rows.map((r, i) => <Row key={r.user_id} r={r} rank={i + 1} me={me} />)}
      {showMine && (
        <>
          <p className="text-center text-zinc-600 text-xs leading-none">···</p>
          <Row r={mine.row} rank={mine.rank} me={me} />
        </>
      )}
    </div>
  )
}
