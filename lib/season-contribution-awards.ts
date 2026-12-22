type Contribution = { scorerPlayerId: string; assistPlayerId?: string | null; ownGoal?: boolean };

export type SeasonContributionAward = {
  kind: "goals" | "assists";
  playerId: string;
  value: number;
};

export function buildSeasonContributionAwards(
  matches: ReadonlyArray<{ status: string; contributions: readonly Contribution[] }>,
  eligiblePlayerIds: ReadonlySet<string>,
): SeasonContributionAward[] {
  const goals = new Map<string, number>();
  const assists = new Map<string, number>();
  const increment = (counts: Map<string, number>, id?: string | null) => {
    if (id && eligiblePlayerIds.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  };

  for (const match of matches) {
    if (match.status !== "CLOSED") continue;
    for (const contribution of match.contributions) {
      if (contribution.ownGoal) continue;
      increment(goals, contribution.scorerPlayerId);
      increment(assists, contribution.assistPlayerId);
    }
  }

  const leaders = (kind: SeasonContributionAward["kind"], counts: Map<string, number>) => {
    let maximum = 0;
    for (const value of counts.values()) maximum = Math.max(maximum, value);
    return [...counts].flatMap(([playerId, value]) => value === maximum ? [{ kind, playerId, value }] : []);
  };
  return [...leaders("goals", goals), ...leaders("assists", assists)];
}
