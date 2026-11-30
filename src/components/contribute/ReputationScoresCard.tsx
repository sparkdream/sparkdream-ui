import type { RepMember } from "@/types/rep";

// Small accruals (Back author rep streams in per block) would read as 0.00.
function formatScore(score: string): string {
  const n = parseFloat(score);
  if (!Number.isFinite(n) || n <= 0) return "0";
  return n < 0.01 ? "<0.01" : n.toFixed(2);
}

function ScoreRows({ entries, color }: { entries: [string, string][]; color: string }) {
  return (
    <div className="mt-3 space-y-2">
      {entries.map(([tag, score]) => (
        <div key={tag} className="flex items-center justify-between rounded-lg bg-zinc-800/30 px-3 py-2">
          <span className="text-sm text-zinc-300">{tag}</span>
          <span className={`font-mono text-sm ${color}`} title={score}>
            {formatScore(score)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Per-tag reputation, plus the separate forum rep (member.forum_rep_per_tag)
 * that Back author stakes on Swarm sparks stream to the author. The chain
 * keeps forum rep apart: it counts toward the Provisional and Established
 * trust levels only, so it is listed under its own heading.
 */
export default function ReputationScoresCard({ member }: { member: RepMember }) {
  const repTags = Object.entries(member.reputation_scores || {});
  const forumTags = Object.entries(member.forum_rep_per_tag || {}).sort(
    (a, b) => parseFloat(b[1]) - parseFloat(a[1])
  );

  return (
    <div className="rounded-xl sd-hull-tile p-5">
      <h3 className="text-sm font-semibold text-zinc-200">Reputation scores</h3>
      {repTags.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">No reputation scores yet</p>
      ) : (
        <ScoreRows entries={repTags} color="text-indigo-400" />
      )}

      {forumTags.length > 0 && (
        <div className="mt-5">
          <h4 className="text-xs font-semibold text-zinc-300">Swarm rep</h4>
          <p className="mt-0.5 text-xs text-zinc-500">
            Earned while others back this member&apos;s sparks with Back author. It counts toward the Provisional and
            Established trust levels.
          </p>
          <ScoreRows entries={forumTags} color="text-emerald-400" />
        </div>
      )}
    </div>
  );
}
