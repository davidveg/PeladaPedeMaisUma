import { collectMonthlyMvpTotals, placeMvpPodium, type MonthlyCareerAward, type StatisticsPlayer } from "./public-statistics.ts";

export const seasonMvpRules = {
  version: 2,
  weights: { selections: 25, playerOfMonthAwards: 10, momentum: 30, ipi: 20, participation: 15 },
};

export type SeasonMvpPoints = typeof seasonMvpRules.weights;
type SeasonMvpCandidate = {
  selections: number;
  playerOfMonthAwards: number;
  momentum: number;
  ipi: number | null;
  games: number;
};

export function calculateSeasonMvpPoints(entry: SeasonMvpCandidate, references: SeasonMvpPoints, weights: SeasonMvpPoints): SeasonMvpPoints {
  const points = (metric: keyof SeasonMvpPoints, value: number) =>
    references[metric] > 0 ? weights[metric] * Math.max(0, value) / references[metric] : 0;
  return {
    selections: points("selections", entry.selections),
    playerOfMonthAwards: points("playerOfMonthAwards", entry.playerOfMonthAwards),
    momentum: points("momentum", entry.momentum),
    ipi: points("ipi", entry.ipi ?? 0),
    participation: points("participation", entry.games),
  };
}

export function roundSeasonMvpPoints(points: SeasonMvpPoints, score: number) {
  const criteria = (Object.keys(seasonMvpRules.weights) as (keyof SeasonMvpPoints)[]).map(key => {
    const exact = points[key] * 100;
    const cents = Math.floor(exact);
    return { key, cents, remainder: exact - cents };
  });
  const remaining = Math.round(score * 100) - criteria.reduce((sum, { cents }) => sum + cents, 0);
  if (!Number.isInteger(remaining) || remaining < 0 || remaining > criteria.length) return null;
  // Allocate the hundredths left by rounding the total to the largest fractional remainders.
  criteria.sort((a, b) => b.remainder - a.remainder).slice(0, remaining).forEach(criterion => { criterion.cents += 1; });
  return Object.fromEntries(criteria.map(({ key, cents }) => [key, cents / 100])) as SeasonMvpPoints;
}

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
  const ranked = candidates.map(entry => {
    const criterionPoints = calculateSeasonMvpPoints(entry, references, seasonMvpRules.weights);
    const score = Object.values(criterionPoints).reduce((sum, points) => sum + points, 0);
    return { ...entry, score: Math.round((score + Number.EPSILON) * 100) / 100, criterionPoints };
  }).sort((a, b) => b.score - a.score || b.games - a.games
    || b.selections - a.selections || b.playerOfMonthAwards - a.playerOfMonthAwards
    || a.player.displayName.localeCompare(b.player.displayName, "pt-BR") || a.player.id.localeCompare(b.player.id));
  return { rules: seasonMvpRules, references, podium: placeMvpPodium(ranked) };
}
