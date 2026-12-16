import { collectMonthlyMvpTotals, placeMvpPodium, type MonthlyCareerAward, type StatisticsPlayer } from "./public-statistics.ts";

export const seasonMvpRules = {
  version: 2,
  weights: { selections: 25, playerOfMonthAwards: 10, momentum: 30, ipi: 20, participation: 15 },
};

export function buildSeasonMvp(
  awards: MonthlyCareerAward[],
  seasonPerformance: { player: StatisticsPlayer; games: number; ipi: { value: number } | null }[],
  totalMatches: number,
) {
  const monthlyTotals = new Map(collectMonthlyMvpTotals(awards).map(entry => [entry.player.id, entry]));
  const candidates = seasonPerformance.flatMap(({ player, games, ipi }) => {
    const monthly = monthlyTotals.get(player.id);
    const eligible = monthly || player.type === "monthly" || player.type === "goalkeeper" || player.type === "casual" || player.primaryPosition === "Goleiro";
    if (!eligible || games < 1) return [];
    return [{
      player, games, ipi: ipi?.value ?? null,
      selections: monthly?.selections ?? 0,
      playerOfMonthAwards: monthly?.playerOfMonthAwards ?? 0,
      momentum: monthly?.momentum ?? 0,
    }];
  });
  const references = {
    selections: Math.max(0, ...candidates.map(entry => entry.selections)),
    playerOfMonthAwards: Math.max(0, ...candidates.map(entry => entry.playerOfMonthAwards)),
    momentum: Math.max(0, ...candidates.map(entry => entry.momentum)),
    ipi: 100,
    participation: totalMatches,
  };
  const points = (metric: keyof typeof references, value: number) =>
    references[metric] > 0 ? seasonMvpRules.weights[metric] * Math.max(0, value) / references[metric] : 0;
  const ranked = candidates.map(entry => {
    const score = points("selections", entry.selections) + points("playerOfMonthAwards", entry.playerOfMonthAwards)
      + points("momentum", entry.momentum) + points("ipi", entry.ipi ?? 0) + points("participation", entry.games);
    return { ...entry, score: Math.round((score + Number.EPSILON) * 100) / 100 };
  }).sort((a, b) => b.score - a.score || b.games - a.games
    || b.selections - a.selections || b.playerOfMonthAwards - a.playerOfMonthAwards
    || a.player.displayName.localeCompare(b.player.displayName, "pt-BR") || a.player.id.localeCompare(b.player.id));
  return { rules: seasonMvpRules, references, podium: placeMvpPodium(ranked) };
}
