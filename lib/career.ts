import type { CareerVotingMode, MatchSelectionFormation } from "./match-selection";

export type CareerConfig = {
  enabled: boolean;
  trackContributions: boolean;
  cardTiersEnabled: boolean;
  cardBronzeMax: number;
  cardSilverMax: number;
  cardGoldMax: number;
  seasonDurationMonths: number;
  seasonStartedAt: string;
  nextSeasonResetAt: string;
  seasonNumber: number;
  monthlyTeamGoalkeepers: number;
  monthlyTeamDefenders: number;
  monthlyTeamMidfielders: number;
  monthlyTeamAttackers: number;
  monthlySelectionMinimumMatches: number;
  resultMomentumMultiplier: number;
  momentumMultiplier: number;
  attendanceBonusEnabled: boolean;
  attendanceBonusDefaultValue: number;
  winnerBonus: number;
  loserPenalty: number;
  motmThird: number;
  motmSecond: number;
  motmFirst: number;
  dotmThird: number;
  dotmSecond: number;
  dotmFirst: number;
  partnerAward: number;
  fairPlayAward: number;
  defenseAward: number;
  votingDays: number;
  votingMode: CareerVotingMode;
  matchSelectionBonus: number;
  matchSelectionFormation?: MatchSelectionFormation;
};

export type PublicCareerSeason = {
  enabled: boolean;
  seasonNumber: number;
  durationMonths: number;
  startedAt: string;
  nextResetAt: string;
};

export type MonthlyTeamFormation = { goalkeepers: number; defenders: number; midfielders: number; attackers: number };
export const defaultMonthlyTeamFormation: MonthlyTeamFormation = { goalkeepers: 1, defenders: 2, midfielders: 2, attackers: 2 };

export const defaultCareerConfig: CareerConfig = { enabled: true, trackContributions: true, cardTiersEnabled: false, cardBronzeMax: 2.4, cardSilverMax: 3.9, cardGoldMax: 4.5, seasonDurationMonths: 12, seasonStartedAt: "", nextSeasonResetAt: "", seasonNumber: 1, monthlyTeamGoalkeepers: 1, monthlyTeamDefenders: 2, monthlyTeamMidfielders: 2, monthlyTeamAttackers: 2, monthlySelectionMinimumMatches: 2, resultMomentumMultiplier: 1, momentumMultiplier: 1, attendanceBonusEnabled: false, attendanceBonusDefaultValue: .1, winnerBonus: .1, loserPenalty: -.1, motmThird: .1, motmSecond: .2, motmFirst: .3, dotmThird: -.1, dotmSecond: -.2, dotmFirst: -.3, partnerAward: .1, fairPlayAward: .1, defenseAward: .1, votingDays: 5, votingMode: "CLASSIC", matchSelectionBonus: .1 };

export function careerConfigFromRow(row: any): CareerConfig {
  if (!row) return { ...defaultCareerConfig };
  return { enabled: Boolean(row.enabled), trackContributions: Boolean(row.track_contributions ?? 1), cardTiersEnabled: Boolean(row.card_tiers_enabled ?? 0), cardBronzeMax: Number(row.card_bronze_max ?? 2.4), cardSilverMax: Number(row.card_silver_max ?? 3.9), cardGoldMax: Number(row.card_gold_max ?? 4.5), seasonDurationMonths: Number(row.season_duration_months ?? 12), seasonStartedAt: String(row.season_started_at ?? ""), nextSeasonResetAt: String(row.next_season_reset_at ?? ""), seasonNumber: Number(row.season_number ?? 1), monthlyTeamGoalkeepers: Number(row.monthly_team_goalkeepers ?? 1), monthlyTeamDefenders: Number(row.monthly_team_defenders ?? 2), monthlyTeamMidfielders: Number(row.monthly_team_midfielders ?? 2), monthlyTeamAttackers: Number(row.monthly_team_attackers ?? 2), monthlySelectionMinimumMatches: Number(row.monthly_selection_minimum_matches ?? 2), resultMomentumMultiplier: Number(row.result_momentum_multiplier ?? 1), momentumMultiplier: Number(row.momentum_multiplier ?? 1), attendanceBonusEnabled: Boolean(row.attendance_bonus_enabled ?? 0), attendanceBonusDefaultValue: Number(row.attendance_bonus_default_value ?? .1), winnerBonus: Number(row.winner_bonus), loserPenalty: Number(row.loser_penalty), motmThird: Number(row.motm_third), motmSecond: Number(row.motm_second), motmFirst: Number(row.motm_first), dotmThird: Number(row.dotm_third), dotmSecond: Number(row.dotm_second), dotmFirst: Number(row.dotm_first), partnerAward: Number(row.partner_award ?? .1), fairPlayAward: Number(row.fair_play_award ?? .1), defenseAward: Number(row.defense_award ?? .1), votingDays: Number(row.voting_days), votingMode: row.voting_mode === "MATCH_SELECTION" ? "MATCH_SELECTION" : "CLASSIC", matchSelectionBonus: Number(row.match_selection_bonus ?? .1) };
}

export function monthlyTeamFormation(config: Pick<CareerConfig, "monthlyTeamGoalkeepers" | "monthlyTeamDefenders" | "monthlyTeamMidfielders" | "monthlyTeamAttackers">): MonthlyTeamFormation {
  return { goalkeepers: config.monthlyTeamGoalkeepers, defenders: config.monthlyTeamDefenders, midfielders: config.monthlyTeamMidfielders, attackers: config.monthlyTeamAttackers };
}

export function validateCareerConfig(config: CareerConfig) {
  const positive = [config.winnerBonus, config.attendanceBonusDefaultValue, config.motmThird, config.motmSecond, config.motmFirst, config.partnerAward, config.fairPlayAward, config.defenseAward, config.matchSelectionBonus];
  const negative = [config.loserPenalty, config.dotmThird, config.dotmSecond, config.dotmFirst];
  const tiers = [config.cardBronzeMax, config.cardSilverMax, config.cardGoldMax];
  const validTiers = tiers.every(value => Number.isFinite(value) && value >= 1 && value < 5 && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9) && config.cardBronzeMax < config.cardSilverMax && config.cardSilverMax < config.cardGoldMax;
  const validMultipliers = [config.resultMomentumMultiplier, config.momentumMultiplier].every(value => Number.isFinite(value) && value >= 0 && value <= 5);
  const validSeason = Number.isInteger(config.seasonDurationMonths) && config.seasonDurationMonths >= 1 && config.seasonDurationMonths <= 120;
  const formation = [config.monthlyTeamGoalkeepers, config.monthlyTeamDefenders, config.monthlyTeamMidfielders, config.monthlyTeamAttackers];
  const validFormation = formation.every(value => Number.isInteger(value) && value >= 0 && value <= 11) && formation.reduce((sum, value) => sum + value, 0) >= 1 && formation.reduce((sum, value) => sum + value, 0) <= 30;
  const validMonthlyMinimum = Number.isInteger(config.monthlySelectionMinimumMatches) && config.monthlySelectionMinimumMatches >= 1 && config.monthlySelectionMinimumMatches <= 100;
  return (config.votingMode === "CLASSIC" || config.votingMode === "MATCH_SELECTION") && validTiers && validMultipliers && validSeason && validFormation && validMonthlyMinimum && positive.every(value => Number.isFinite(value) && value >= 0 && value <= 1) && negative.every(value => Number.isFinite(value) && value <= 0 && value >= -1) && Number.isInteger(config.votingDays) && config.votingDays >= 1 && config.votingDays <= 30;
}

export function defaultSeasonResetAt(now = new Date(), timeZone = "America/Sao_Paulo") {
  const year = Number(new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(now));
  return localDateTimeToUtc(year + 1, 1, 1, timeZone);
}

export function addSeasonMonths(value: Date | string, months: number) {
  const date = new Date(value), day = date.getUTCDate();
  if (!Number.isFinite(date.getTime())) throw new Error("Data de temporada inválida.");
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date;
}

export function careerSeasonProgress(
  season: Pick<PublicCareerSeason, "durationMonths" | "startedAt" | "nextResetAt">,
  now = new Date(),
  timeZone = "America/Sao_Paulo",
) {
  const totalMonths = Math.min(120, Math.max(1, Math.trunc(Number(season.durationMonths) || 12)));
  const startedAt = new Date(season.startedAt);
  const nextResetAt = new Date(season.nextResetAt);
  let currentMonth = 1;
  let seasonYear: number | null = null;

  if (Number.isFinite(startedAt.getTime())) {
    const formatter = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone });
    const calendarDate = (date: Date) => {
      const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, Number(part.value)]));
      return { monthIndex: parts.year * 12 + parts.month - 1, day: parts.day };
    };
    const start = calendarDate(startedAt);
    // A temporada inicial pode ser cadastrada no meio do ano e encerrar na virada.
    const calendarYearSeason = totalMonths === 12 && nextResetAt.getTime() === defaultSeasonResetAt(startedAt, timeZone).getTime();
    const firstMonth = calendarYearSeason
      ? start.monthIndex - start.monthIndex % 12
      : start.monthIndex + (start.day === 1 ? 0 : 1);
    seasonYear = Math.floor(firstMonth / 12);
    currentMonth = Math.min(totalMonths, Math.max(1, calendarDate(now).monthIndex - firstMonth + 1));
  }
  if (Number.isFinite(nextResetAt.getTime()) && now.getTime() >= nextResetAt.getTime()) currentMonth = totalMonths;

  return { seasonYear, currentMonth, totalMonths, percentage: currentMonth * 100 / totalMonths };
}

export function nextSeasonResetAt(previousReset: Date | string, durationMonths: number, now = new Date()) {
  let next = addSeasonMonths(previousReset, durationMonths);
  while (next.getTime() <= now.getTime()) next = addSeasonMonths(next, durationMonths);
  return next;
}

function localDateTimeToUtc(year: number, month: number, day: number, timeZone: string) {
  const localTimestamp = Date.UTC(year, month - 1, day);
  let result = new Date(localTimestamp);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23", timeZone,
    }).formatToParts(result).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
    const displayedAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    result = new Date(result.getTime() + localTimestamp - displayedAsUtc);
  }
  return result;
}

export function matchWinner(blueScore: number, yellowScore: number) { return blueScore === yellowScore ? "DRAW" : blueScore > yellowScore ? "BLUE" : "YELLOW"; }
export function teamMomentumForResult(winner: "BLUE" | "YELLOW" | "DRAW", team: "BLUE" | "YELLOW", winnerBonus: number, loserPenalty: number) { return winner === "DRAW" ? 0 : winner === team ? winnerBonus : loserPenalty; }

export type CareerVoteInput = { voterPlayerId: string; motmThirdId: string; motmSecondId: string; motmFirstId: string; dotmThirdId: string; dotmSecondId: string; dotmFirstId: string; partnerId?: string; fairPlayId?: string; defenseId?: string };

export function careerVoteForAuthenticatedPlayer(payload: Record<string, unknown>, voterPlayerId: string): CareerVoteInput {
  return {
    voterPlayerId,
    motmThirdId: String(payload.motmThirdId || ""),
    motmSecondId: String(payload.motmSecondId || ""),
    motmFirstId: String(payload.motmFirstId || ""),
    dotmThirdId: String(payload.dotmThirdId || ""),
    dotmSecondId: String(payload.dotmSecondId || ""),
    dotmFirstId: String(payload.dotmFirstId || ""),
    partnerId: String(payload.partnerId || ""),
    fairPlayId: String(payload.fairPlayId || ""),
    defenseId: String(payload.defenseId || ""),
  };
}

export function validateCareerVote(input: CareerVoteInput, participantIds: string[]) {
  const podium = [input.motmThirdId, input.motmSecondId, input.motmFirstId, input.dotmThirdId, input.dotmSecondId, input.dotmFirstId];
  const recognitions = [input.partnerId, input.fairPlayId, input.defenseId].filter(Boolean) as string[];
  const participants = new Set(participantIds);
  if (!participants.has(input.voterPlayerId)) return "O jogador identificado não participou desta partida.";
  if (recognitions.length > 0 && recognitions.length < 3) return "Preencha os três reconhecimentos da rodada.";
  if ([...podium, ...recognitions].some(id => !participants.has(id))) return "Todos os votos devem ser destinados a jogadores desta partida.";
  if ([...podium, ...recognitions].includes(input.voterPlayerId)) return "O jogador não pode votar em si mesmo.";
  if (new Set(podium).size !== podium.length) return "Cada jogador pode aparecer somente uma vez entre os destaques.";
  return null;
}

export function rankCareerVotes(votes: any[], prefix: "motm" | "dotm") {
  const totals = new Map<string, { playerId: string; points: number; firstVotes: number; secondVotes: number; thirdVotes: number }>();
  const add = (playerId: string, points: number, place: "firstVotes" | "secondVotes" | "thirdVotes") => {
    const current = totals.get(playerId) || { playerId, points: 0, firstVotes: 0, secondVotes: 0, thirdVotes: 0 };
    current.points += points; current[place] += 1; totals.set(playerId, current);
  };
  for (const vote of votes) {
    add(vote[`${prefix}_third_id`], 1, "thirdVotes");
    add(vote[`${prefix}_second_id`], 2, "secondVotes");
    add(vote[`${prefix}_first_id`], 3, "firstVotes");
  }
  return [...totals.values()].sort((a,b)=>b.points-a.points||b.firstVotes-a.firstVotes||b.secondVotes-a.secondVotes||b.thirdVotes-a.thirdVotes||a.playerId.localeCompare(b.playerId)).slice(0,3).map((entry,index)=>({ ...entry, place: index+1 }));
}

export function rankCareerRecognition(votes: any[], field: "partner_id" | "fair_play_id" | "defense_id") {
  const totals = new Map<string, number>();
  for (const vote of votes) {
    const playerId = String(vote[field] || "");
    if (playerId) totals.set(playerId, (totals.get(playerId) || 0) + 1);
  }
  const winner = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return winner ? [{ playerId: winner[0], votes: winner[1], place: 1 }] : [];
}
