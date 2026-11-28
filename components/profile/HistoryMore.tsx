import Link from 'next/link'

/** How many quizzes a profile lists at first, and how many more each tap adds. */
export const HISTORY_STEP = 25
/** One Supabase request returns at most 1,000 rows. */
export const HISTORY_MAX = 1000

/** The number of quizzes to list, from the page's ?h= (shown so far). */
export function historyShown(h: string | undefined): number {
  const n = Number(h)
  return Number.isInteger(n) && n > HISTORY_STEP ? Math.min(n, HISTORY_MAX) : HISTORY_STEP
}

// Under a profile's quiz history: how many are listed out of how many, and
// links to list older ones. `href(n)` is this page listing n quizzes.
export default function HistoryMore({ shown, total, href }: { shown: number; total: number; href: (n: number) => string }) {
  if (total <= HISTORY_STEP) return null
  const listed = Math.min(shown, total)
  const more = Math.min(HISTORY_STEP, total - listed)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 text-sm">
      <span className="text-zinc-500">Showing {listed} of {total}</span>
      {listed < total && listed < HISTORY_MAX && (
        <>
          <Link href={href(listed + more)} scroll={false} className="text-amber-400 hover:underline">Show {more} older →</Link>
          {total - listed > more && (
            <Link href={href(Math.min(total, HISTORY_MAX))} scroll={false} className="text-zinc-400 hover:text-white hover:underline">
              Show all{total > HISTORY_MAX ? ` (latest ${HISTORY_MAX})` : ''}
            </Link>
          )}
        </>
      )}
    </div>
  )
}
