import assert from "node:assert/strict";
import test from "node:test";
import { achievementRarityKey, buildAchievementRarityIndex, buildPlayerEngagement, buildRoundRecaps, classifyAchievementRarity } from "../lib/player-engagement.ts";
import { buildSeasonPassport, seasonPassportPreview } from "../lib/season-passport.ts";

const players = {
  ana: { id: "ana", displayName: "Ana" },
  bia: { id: "bia", displayName: "Bia" },
  caio: { id: "caio", displayName: "Caio" },
  dani: { id: "dani", displayName: "Dani" },
};

function match(id, date, winnerTeam, contributions = [], results = null) {
  return {
    id: `career-${id}`, separationId: `separation-${id}`, title: `Rodada ${id}`, date,
    seasonNumber: 2, status: results ? "CLOSED" : "OPEN", blueScore: winnerTeam === "BLUE" ? 3 : 1,
    yellowScore: winnerTeam === "YELLOW" ? 3 : 1, winnerTeam,
    blue: [players.ana, players.bia], yellow: [players.caio, players.dani], contributions, results,
  };
}

const history = [
  match("one", "2026-01-10", "BLUE", [
    { scorerPlayerId: "ana", assistPlayerId: "bia" },
    { scorerPlayerId: "ana", assistPlayerId: "bia" },
    { scorerPlayerId: "ana", assistPlayerId: "bia" },
  ], { motm: [{ playerId: "ana", place: 1 }], partner: [{ playerId: "bia" }], fairPlay: [{ playerId: "caio" }], defense: [{ playerId: "dani" }] }),
  match("two", "2026-01-17", "BLUE", [{ scorerPlayerId: "ana", assistPlayerId: "bia" }]),
  match("three", "2026-01-24", "BLUE", [{ scorerPlayerId: "ana" }]),
];

test("classifica a raridade pela prevalência entre jogadores que já participaram", () => {
  assert.equal(classifyAchievementRarity(1, 20), "legendary");
  assert.equal(classifyAchievementRarity(2, 20), "epic");
  assert.equal(classifyAchievementRarity(4, 20), "rare");
  assert.equal(classifyAchievementRarity(9, 20), "common");
});

test("calcula donos distintos e normaliza conquistas equivalentes entre temporadas", () => {
  const rarities = buildAchievementRarityIndex({ matches: history });
  assert.deepEqual(rarities.games_1, { tier: "common", holders: 4, eligiblePlayers: 4, percentage: 100 });
  assert.deepEqual(rarities.hat_trick, { tier: "legendary", holders: 1, eligiblePlayers: 4, percentage: 25 });
  assert.equal(achievementRarityKey("perfect_season_8"), "perfect_season");
  assert.equal(achievementRarityKey("undefeated_season_8"), "undefeated_season");
  const ana = buildPlayerEngagement({ player: players.ana, matches: history, currentSeasonNumber: 2, achievementRarities: rarities });
  assert.deepEqual(ana.achievements.unlocked.find(item => item.id === "hat_trick")?.rarity, rarities.hat_trick);
});

test("gera conquistas permanentes e progresso a partir do histórico oficial", () => {
  const result = buildPlayerEngagement({
    player: players.ana,
    matches: history,
    currentSeasonNumber: 2,
    seasonStartedAt: "2026-01-01",
    nextSeasonResetAt: "2027-01-01",
    monthlyAwards: [{ month: "2026-01", playerOfMonth: { player: players.ana }, selection: [{ player: players.ana }] }],
  });

  const ids = result.achievements.unlocked.map(item => item.id);
  assert.ok(ids.includes("games_1"));
  assert.ok(ids.includes("goals_1"));
  assert.ok(ids.includes("hat_trick"));
  assert.ok(ids.includes("winning_streak_3"));
  assert.ok(ids.includes("player_of_month_first"));
  assert.equal(result.achievements.unlocked.find(item => item.id === "hat_trick")?.matchTitle, "Rodada one");
  assert.equal(result.achievements.next.find(item => item.id === "games")?.target, 10);
  assert.deepEqual(result.achievements.next.find(item => item.id === "goal_contributions"), { id: "goal_contributions", label: "Participações em gols", current: 5, target: 10, percent: 50 });
  assert.equal(result.collective.summary.officialMatches, 3);
  assert.equal(result.collective.progress.length, 3);
});

test("resume a temporada pessoal com parceria, votação e números esportivos", () => {
  const result = buildPlayerEngagement({ player: players.ana, matches: history, currentSeasonNumber: 2 });
  const season = result.retrospective;
  assert.equal(season.games, 3);
  assert.equal(season.wins, 3);
  assert.equal(season.goals, 5);
  assert.equal(season.bestGoalsInMatch, 3);
  assert.equal(season.bestWinningStreak, 3);
  assert.equal(season.motmAwards, 1);
  assert.equal(season.partnerAwards, 0);
  assert.equal(season.fairPlayAwards, 0);
  assert.equal(season.defenseAwards, 0);
  assert.deepEqual(season.topPartner, { id: "bia", displayName: "Bia", games: 3 });
  assert.match(season.shareText, /Retrospectiva de Ana/);
});

test("monta a resenha automática com placar, destaques e marcos da rodada", () => {
  const recaps = buildRoundRecaps({ matches: history, siteName: "Pelada Teste", teamBlueName: "Verde", teamYellowName: "Branco" });
  const recap = recaps["career-one"];
  assert.equal(recaps["separation-one"], recap);
  assert.equal(recap.headline, "Verde venceu por 3 × 1");
  assert.equal(recap.result.totalGoals, 4);
  assert.equal(recap.date, "2026-01-10");
  assert.ok(recap.stories.some(item => item.kind === "goals"));
  assert.ok(recap.highlights.some(item => item.includes("Ana liderou com 3 gols")));
  assert.ok(recap.highlights.some(item => item.includes("Man of the Match")));
  assert.ok(recap.highlights.some(item => item.includes("Parceiro da rodada")));
  assert.ok(recap.stories.some(item => item.kind === "recognition" && item.label === "Defesa da rodada"));
  assert.ok(recap.milestones.some(item => item.title === "Hat-trick"));
  assert.equal(recap.milestones.find(item => item.title === "Hat-trick")?.playerName, "Ana");
  assert.equal(recap.milestones.find(item => item.title === "Hat-trick")?.playerId, "ana");
  assert.match(recap.shareText, /Resenha da rodada/);
});

test("destaca recordes de gols e de diferença no placar no jornal da partida", () => {
  const recordMatch = { ...match("record", "2026-01-31", "BLUE"), blueScore: 8, yellowScore: 1 };
  const recaps = buildRoundRecaps({ matches: [...history, recordMatch], teamBlueName: "Verde", teamYellowName: "Branco" });
  assert.ok(recaps[recordMatch.id].records.some(item => item.includes("recorde de gols")));
  assert.ok(recaps[recordMatch.id].records.some(item => item.includes("Maior diferença")));
  assert.ok(recaps[recordMatch.id].stories.some(item => item.kind === "record"));
});

test("libera feitos especiais de atuação, placar e votação", () => {
  const complete = {
    ...match("complete", "2026-02-01", "BLUE", [
      { scorerPlayerId: "ana" }, { scorerPlayerId: "ana" },
      { scorerPlayerId: "bia", assistPlayerId: "ana" }, { scorerPlayerId: "bia", assistPlayerId: "ana" },
    ], { partner: [{ playerId: "ana" }] }),
    blueScore: 4, yellowScore: 3,
  };
  const defeat = {
    ...match("defeat", "2026-02-08", "YELLOW", [{ scorerPlayerId: "ana" }, { scorerPlayerId: "ana" }], { motm: [{ playerId: "ana", place: 1 }] }),
    blueScore: 2, yellowScore: 3,
  };
  const draw = { ...match("draw", "2026-02-15", "DRAW", [], { motm: [{ playerId: "ana", place: 1 }] }), blueScore: 2, yellowScore: 2 };
  const fiveGoals = { ...match("five", "2026-02-22", "BLUE", Array.from({ length: 5 }, () => ({ scorerPlayerId: "ana" }))), blueScore: 5, yellowScore: 1 };
  const sweep = match("sweep", "2026-03-01", "BLUE", [], {
    motm: [{ playerId: "ana", place: 1 }], partner: [{ playerId: "ana" }], fairPlay: [{ playerId: "ana" }], defense: [{ playerId: "ana" }],
  });
  const result = buildPlayerEngagement({ player: players.ana, matches: [complete, defeat, draw, fiveGoals, sweep], currentSeasonNumber: 2 });
  const ids = new Set(result.achievements.unlocked.map(item => item.id));
  for (const id of ["complete_match", "complete_show", "decisive_and_liked", "owned_attack", "fine_margin", "perfect_connection", "fought_to_end", "motm_in_defeat", "motm_in_draw", "poker", "manita", "complete_highlight", "partner_first", "fair_play_first", "defense_first", "round_favorite", "social_sweep"]) assert.ok(ids.has(id), id);
});

test("libera sequências e coleções cumulativas", () => {
  const losses = [1, 2, 3].map(index => match(`loss-${index}`, `2026-04-0${index}`, "YELLOW"));
  const run = Array.from({ length: 10 }, (_, index) => match(`run-${index}`, `2026-04-${String(index + 4).padStart(2, "0")}`, index ? "DRAW" : "BLUE", [], {
    motm: [{ playerId: "ana", place: 1 }], partner: [{ playerId: "ana" }], fairPlay: [{ playerId: "ana" }], defense: [{ playerId: "ana" }],
  }));
  const result = buildPlayerEngagement({ player: players.ana, matches: [...losses, ...run], currentSeasonNumber: 2 });
  const ids = new Set(result.achievements.unlocked.map(item => item.id));
  for (const id of ["turned_the_tide", "attendance_10", "unbeaten_5", "unbeaten_10", "motm_3", "motm_5", "motm_10", "social_5", "social_10"]) assert.ok(ids.has(id), id);
});

test("libera marcos de participações em gols e presença prolongada", () => {
  const matches = Array.from({ length: 100 }, (_, index) => match(`contribution-${index}`, new Date(Date.UTC(2025, 0, 1 + index * 3)).toISOString().slice(0, 10), "BLUE", [{ scorerPlayerId: "ana", assistPlayerId: "bia" }]));
  const ids = new Set(buildPlayerEngagement({ player: players.ana, matches, currentSeasonNumber: 2 }).achievements.unlocked.map(item => item.id));
  for (const id of ["goal_contributions_10", "goal_contributions_50", "goal_contributions_100", "attendance_25"]) assert.ok(ids.has(id), id);
});

test("libera coleções de premiações mensais na data correta", () => {
  const monthlyAwards = Array.from({ length: 5 }, (_, index) => ({
    month: `2026-0${index + 1}`,
    playerOfMonth: index < 3 ? { player: players.ana } : null,
    selection: [{ player: players.ana }],
  }));
  const result = buildPlayerEngagement({ player: players.ana, matches: history, currentSeasonNumber: 2, monthlyAwards });
  assert.equal(result.achievements.unlocked.find(item => item.id === "player_of_month_3")?.achievedAt, "2026-03-28");
  assert.equal(result.achievements.unlocked.find(item => item.id === "monthly_selection_5")?.achievedAt, "2026-05-28");
});

test("libera as novas conquistas de atuação e sequência com dados oficiais", () => {
  const gala = {
    ...match("gala", "2026-07-01", "BLUE", [
      { scorerPlayerId: "ana", assistPlayerId: "bia" },
      { scorerPlayerId: "ana" }, { scorerPlayerId: "ana" },
      { scorerPlayerId: "bia", assistPlayerId: "ana" },
    ], { motm: [{ playerId: "ana", place: 1 }] }),
    blueScore: 4, yellowScore: 0,
  };
  const sequence = [2, 3, 4, 5].map(index => match(`sequence-${index}`, `2026-07-0${index}`, "BLUE", [{ scorerPlayerId: "ana", assistPlayerId: "bia" }]));
  const extraPlayers = [{ id: "eva", displayName: "Eva" }, { id: "fabi", displayName: "Fabi" }];
  const trident = {
    ...match("trident", "2026-07-10", "BLUE", [
      { scorerPlayerId: "bia", assistPlayerId: "ana" },
      { scorerPlayerId: "eva", assistPlayerId: "ana" },
      { scorerPlayerId: "fabi", assistPlayerId: "ana" },
    ]),
    blue: [players.ana, players.bia, ...extraPlayers], blueScore: 3,
  };
  const ana = new Set(buildPlayerEngagement({ player: players.ana, matches: [gala, ...sequence, trident], currentSeasonNumber: 2 }).achievements.unlocked.map(item => item.id));
  const bia = new Set(buildPlayerEngagement({ player: players.bia, matches: [gala, ...sequence, trident], currentSeasonNumber: 2 }).achievements.unlocked.map(item => item.id));
  for (const id of ["clean_sheet_win", "scoring_streak_3", "contribution_streak_5", "trident", "perfect_table", "gala_night"]) assert.ok(ana.has(id), id);
  for (const id of ["assist_streak_3", "perfect_table"]) assert.ok(bia.has(id), id);
});

test("libera coleções sociais e dez vitórias com o mesmo parceiro", () => {
  const matches = Array.from({ length: 10 }, (_, index) => match(`duo-${index}`, `2026-08-${String(index + 1).padStart(2, "0")}`, "BLUE", [], index < 5 ? {
    partner: [{ playerId: "ana" }], fairPlay: [{ playerId: "ana" }], defense: [{ playerId: "ana" }],
  } : null));
  const ana = new Set(buildPlayerEngagement({ player: players.ana, matches, currentSeasonNumber: 2 }).achievements.unlocked.map(item => item.id));
  const bia = new Set(buildPlayerEngagement({ player: players.bia, matches, currentSeasonNumber: 2 }).achievements.unlocked.map(item => item.id));
  for (const id of ["partner_5", "fair_play_5", "defense_5", "dynamic_duo"]) assert.ok(ana.has(id), id);
  assert.ok(bia.has("dynamic_duo"));
});

test("temporada perfeita exige pelo menos 90% de assiduidade e temporada encerrada", () => {
  const season = Array.from({ length: 20 }, (_, index) => ({ ...match(`season-${index}`, `2026-05-${String(index + 1).padStart(2, "0")}`, "BLUE"), seasonNumber: 4 }));
  season[19] = { ...season[19], blue: season[19].blue.filter(player => player.id !== "ana") };
  season[18] = { ...season[18], blue: season[18].blue.filter(player => player.id !== "ana") };
  const closed = [{ seasonNumber: 4, endedAt: "2026-06-01", annualMvp: [] }];
  const qualified = buildPlayerEngagement({ player: players.ana, matches: season, currentSeasonNumber: 5, seasonAwards: closed });
  assert.match(qualified.achievements.unlocked.find(item => item.id === "perfect_season_4")?.description || "", /18 das 20.*90%/);
  const passport = buildSeasonPassport({ player: players.ana, matches: season, seasonNumber: 4 });
  assert.equal(passport.summary.perfectSeasonTarget, 90);
  assert.equal(passport.summary.perfectSeasonProgress, 100);
  assert.ok(qualified.achievements.unlocked.some(item => item.id === "undefeated_season_4"));

  season[17] = { ...season[17], blue: season[17].blue.filter(player => player.id !== "ana") };
  const below = buildPlayerEngagement({ player: players.ana, matches: season, currentSeasonNumber: 5, seasonAwards: closed });
  assert.equal(below.achievements.unlocked.some(item => item.id === "perfect_season_4"), false);
  const open = buildPlayerEngagement({ player: players.ana, matches: season.slice(0, 18), currentSeasonNumber: 4, seasonAwards: [] });
  assert.equal(open.achievements.unlocked.some(item => item.id === "perfect_season_4"), false);
});

test("passaporte mantém temporadas longas agrupadas por mês e limita a prévia", () => {
  const start = Date.UTC(2026, 0, 3);
  const season = Array.from({ length: 40 }, (_, index) => {
    const date = new Date(start + index * 7 * 86_400_000).toISOString().slice(0, 10);
    const item = { ...match(`passport-${index + 1}`, date, index % 3 === 0 ? "YELLOW" : "BLUE", index === 39 ? [{ scorerPlayerId: "ana", assistPlayerId: "bia" }] : []), seasonNumber: 8 };
    if (index === 5 || index === 27) item.blue = item.blue.filter(player => player.id !== "ana");
    return item;
  });
  const full = buildSeasonPassport({ player: players.ana, matches: season, seasonNumber: 8, achievements: [{ id: "last", title: "Marca final", description: "", icon: "🏁", achievedAt: season[39].date, matchId: season[39].separationId }] });
  const preview = seasonPassportPreview(full);
  assert.equal(full.summary.totalMatches, 40);
  assert.equal(full.summary.appearances, 38);
  assert.equal(full.summary.attendanceRate, 95);
  assert.equal(full.summary.perfectSeasonProgress, 100);
  assert.ok(full.months.length >= 9);
  assert.equal(full.stamps[5].result, "ABSENT");
  assert.equal(full.stamps[39].round, 40);
  assert.equal(full.stamps[39].goals, 1);
  assert.equal(full.stamps[39].achievements[0].title, "Marca final");
  assert.equal(preview.recentStamps.length, 8);
  assert.equal(preview.recentStamps[0].round, 40);
});
