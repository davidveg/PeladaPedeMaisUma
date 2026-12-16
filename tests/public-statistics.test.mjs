import assert from "node:assert/strict";
import test from "node:test";
import { buildMonthAward, buildMonthlyCareerHighlights, buildPublicStatistics, hydrateMonthlyAwardDetails } from "../lib/public-statistics.ts";
import { buildSeasonMvp } from "../lib/season-mvp.ts";

test("pódio da temporada pondera os cinco critérios com as referências da temporada", () => {
  const lourenco = { id: "g", displayName: "Lourenço", type: "goalkeeper" };
  const cussa = { id: "c", displayName: "Cussa", type: "monthly" };
  const david = { id: "d", displayName: "David", type: "monthly" };
  const aranha = { id: "a", displayName: "Aranha", type: "goalkeeper" };
  const standing = (player, totalMomentum) => ({ player, totalMomentum });
  const awards = [
    { playerOfMonth: standing(cussa, 1), selection: [standing(cussa, 1), standing(david, .1), standing(lourenco, .9)] },
    { playerOfMonth: standing(aranha, .7), selection: [standing(aranha, .7), standing(david, .2)] },
    { playerOfMonth: null, selection: [standing(cussa, .3), standing(aranha, .4), standing(david, .2)] },
    { playerOfMonth: null, selection: [standing(lourenco, .6)] },
    { playerOfMonth: standing(lourenco, .6), selection: [standing(lourenco, .6), standing(david, .2)] },
  ];
  const performance = [
    { player: lourenco, games: 12, ipi: { value: 57 } },
    { player: cussa, games: 11, ipi: { value: 62.6 } },
    { player: david, games: 16, ipi: { value: 48.5 } },
    { player: aranha, games: 9, ipi: { value: 47.8 } },
  ];
  const { podium, references } = buildSeasonMvp(awards, performance, 17);
  assert.deepEqual(references, { selections: 4, playerOfMonthAwards: 1, momentum: 2.1, ipi: 100, participation: 17 });
  assert.deepEqual(podium.map(entry => [entry.player.id, entry.place, entry.score]), [
    ["g", 1, 80.74], ["c", 2, 63.30], ["d", 3, 58.82],
  ]);
});

test("mais jogos prevalecem quando a nota final do MVP empata", () => {
  const result = buildSeasonMvp([], [
    { player: { id: "a", displayName: "Ana", type: "monthly" }, games: 4, ipi: { value: 65 } },
    { player: { id: "b", displayName: "Bia", type: "monthly" }, games: 6, ipi: { value: 50 } },
  ], 10);
  assert.deepEqual(result.podium.map(entry => [entry.player.id, entry.score]), [["b", 19], ["a", 19]]);
});

const players = [
  { id: "a", displayName: "Ana", type: "monthly" },
  { id: "b", displayName: "Bia", type: "monthly" },
  { id: "c", displayName: "Caio", type: "guest" },
];
const matches = [
  { id: "m1", separationId: "s1", title: "Rodada 1", date: "2026-07-05", blueScore: 2, yellowScore: 1, winnerTeam: "BLUE", blueIds: ["a"], yellowIds: ["b", "c"] },
  { id: "m2", separationId: "s2", title: "Rodada 2", date: "2026-07-12", blueScore: 0, yellowScore: 0, winnerTeam: "DRAW", blueIds: ["b"], yellowIds: ["a", "c"] },
  { id: "m3", separationId: "s3", title: "Rodada 3", date: "2026-07-19", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: ["a", "b"], yellowIds: ["c"] },
];

test("calcula artilharia, assistências e ignora gol contra", () => {
  const result = buildPublicStatistics(players, matches, [
    { matchId: "m1", scorerPlayerId: "a", assistPlayerId: "c" },
    { matchId: "m1", scorerPlayerId: "b", ownGoal: true },
    { matchId: "m3", scorerPlayerId: "a", assistPlayerId: "b" },
  ]);
  assert.deepEqual(result.leaderboard.map(entry => [entry.player.id, entry.goals, entry.assists]), [["a", 2, 0], ["b", 0, 1], ["c", 0, 1]]);
  assert.equal(result.leaderboard.find(entry => entry.player.id === "c")?.player.type, "guest");
  assert.deepEqual(result.coverage, { matches: 3, matchesWithContributions: 2 });
});

test("versus considera somente equipes opostas e mostra vitórias e empates", () => {
  const result = buildPublicStatistics(players, matches, [], "a", "b");
  assert.equal(result.versus.winsA, 1);
  assert.equal(result.versus.winsB, 0);
  assert.equal(result.versus.draws, 1);
  assert.deepEqual(result.versus.matches.map(match => match.id), ["m1", "m2"]);
});

test("ranking de assiduidade conta uma presença por seleção com resultado", () => {
  const duplicated = [{ ...matches[0], blueIds: ["a", "a"] }, ...matches.slice(1)];
  const result = buildPublicStatistics(players, duplicated, []);
  assert.deepEqual(result.attendance.map(entry => [entry.player.id, entry.presences, entry.rate]), [
    ["a", 3, 100],
    ["b", 3, 100],
    ["c", 3, 100],
  ]);
});

test("calcula as maiores sequências de vitórias e de invencibilidade no período", () => {
  const result = buildPublicStatistics(players, matches, []);
  assert.equal(result.streaks.winning.length, 1);
  assert.deepEqual(result.streaks.winning.players.map(player => player.id), ["a", "b"]);
  assert.equal(result.streaks.unbeaten.length, 3);
  assert.deepEqual(result.streaks.unbeaten.players.map(player => player.id), ["a"]);
});

test("monta jogador, seleção mensal, histórico fechado e pódio anual pelo momentum reconstruído", () => {
  const awardPlayers = [
    { id: "g", displayName: "Goleiro", type: "goalkeeper", primaryPosition: "Goleiro" },
    { id: "d1", displayName: "Defesa 1", type: "monthly", primaryPosition: "Defesa" },
    { id: "d2", displayName: "Defesa 2", type: "monthly", primaryPosition: "Defesa" },
    { id: "m1", displayName: "Meia 1", type: "monthly", primaryPosition: "Meio-campo" },
    { id: "m2", displayName: "Meia 2", type: "monthly", primaryPosition: "Meio-campo" },
    { id: "a1", displayName: "Atacante 1", type: "monthly", primaryPosition: "Ataque" },
    { id: "a2", displayName: "Atacante 2", type: "monthly", primaryPosition: "Ataque" },
    { id: "guest", displayName: "Convidado", type: "guest", primaryPosition: "Ataque" },
  ];
  const awardMatches = [
    { id: "jan-1", separationId: "s-jan-1", title: "Janeiro 1", date: "2026-01-04", blueScore: 2, yellowScore: 1, winnerTeam: "BLUE", blueIds: ["g", "d1", "m1", "a1", "guest"], yellowIds: ["d2", "m2", "a2"], config: { winnerBonus: .1, loserPenalty: -.1 }, results: { motm: [{ playerId: "guest", momentum: 9 }, { playerId: "a1", momentum: .3 }], dotm: [{ playerId: "d2", momentum: -.3 }] } },
    { id: "jan-2", separationId: "s-jan-2", title: "Janeiro 2", date: "2026-01-11", blueScore: 1, yellowScore: 1, winnerTeam: "DRAW", blueIds: ["g", "d1", "m1", "a1"], yellowIds: ["d2", "m2", "a2"], config: { winnerBonus: .1, loserPenalty: -.1 }, results: { motm: [{ playerId: "m1", momentum: .2 }], dotm: [] } },
    { id: "feb-1", separationId: "s-feb-1", title: "Fevereiro", date: "2026-02-01", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: ["g", "d1", "m1", "a1"], yellowIds: ["d2", "m2", "a2"], config: { winnerBonus: .1, loserPenalty: -.1 }, results: { motm: [{ playerId: "a1", momentum: .3 }], dotm: [] } },
  ];
  const result = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-03-15", "2026-01", "2026-03-01");
  assert.equal(result.focus.playerOfMonth.player.id, "a1");
  assert.equal(result.focus.playerOfMonth.totalMomentum, .4);
  assert.deepEqual(result.focus.playerOfMonth.momentumDetails.map(entry => ({ date: entry.date, result: entry.result, resultMomentum: entry.resultMomentum, votingMomentum: entry.votingMomentum, totalMomentum: entry.totalMomentum })), [
    { date: "2026-01-11", result: "DRAW", resultMomentum: 0, votingMomentum: 0, totalMomentum: 0 },
    { date: "2026-01-04", result: "WIN", resultMomentum: .1, votingMomentum: .3, totalMomentum: .4 },
  ]);
  assert.deepEqual(result.focus.playerOfMonth.momentumDetails[1].votes, [{ label: "Craque da rodada", momentum: .3 }]);
  assert.equal(result.focus.playerOfMonth.momentumDetails.reduce((sum, entry) => sum + entry.totalMomentum, 0), result.focus.playerOfMonth.totalMomentum);
  assert.equal(result.focusMonthClosed, true);
  assert.ok(result.focus.selection.every(member => member.player.id !== "guest"));
  assert.deepEqual(result.focus.selection.map(member => member.role), ["Goleiro", "Defesa", "Defesa", "Meio-campo", "Meio-campo", "Ataque", "Ataque"]);
  assert.deepEqual(result.history.map(month => month.month), ["2026-02", "2026-01"]);
  assert.equal(result.annualMvp[0].player.id, "a1");
  assert.equal(result.annualMvp[0].selections, 2);
  assert.equal(result.annualMvp[0].playerOfMonthAwards, 2);
  assert.equal(result.annualMvp[0].medal, "Bola de Ouro");

  const hidden = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-03-15", "2026-01", "2026-12-31");
  assert.equal(hidden.annualMvpAvailable, false);
  assert.deepEqual(hidden.annualMvp, []);

  const currentMonth = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-02-15", "2026-02", "2026-12-31");
  assert.equal(currentMonth.focusMonthClosed, false);
  assert.equal(currentMonth.focus, null, "o mês em andamento não deve publicar a premiação");

  const preservedFebruary = structuredClone(result.history.find(award => award.month === "2026-02"));
  const currentMonthFinalizedEarly = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-02-15", "2026-02", "2026-12-31", [preservedFebruary]);
  assert.equal(currentMonthFinalizedEarly.focusMonthClosed, true);
  assert.equal(currentMonthFinalizedEarly.focus.month, "2026-02", "um retrato persistido deve publicar o mês antes do fim do calendário");

  const preservedJanuary = structuredClone(result.history.find(award => award.month === "2026-01"));
  preservedJanuary.playerOfMonth.player.displayName = "Destaque preservado";
  delete preservedJanuary.playerOfMonth.momentumDetails;
  for (const member of preservedJanuary.selection) delete member.momentumDetails;
  const withFinalizedSnapshot = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-03-15", "2026-01", "2026-12-31", [preservedJanuary]);
  assert.equal(withFinalizedSnapshot.focus.playerOfMonth.player.displayName, "Destaque preservado", "o retrato mensal finalizado deve prevalecer sobre recálculos posteriores");
  assert.equal(withFinalizedSnapshot.focus.playerOfMonth.momentumDetails.length, 2, "a resposta pode enriquecer um retrato legado sem substituir seus dados consolidados");

  const compactFormation = buildMonthlyCareerHighlights(awardPlayers, awardMatches, 2026, "2026-03-15", "2026-02", "2026-12-31", [], { goalkeepers: 1, defenders: 1, midfielders: 1, attackers: 1 });
  assert.deepEqual(compactFormation.focus.formation, { goalkeepers: 1, defenders: 1, midfielders: 1, attackers: 1 });
  assert.deepEqual(compactFormation.focus.selection.map(member => member.role), ["Goleiro", "Defesa", "Meio-campo", "Ataque"]);
});

test("seleção mensal exige o mínimo configurado somente quando o mês tem mais de duas partidas", () => {
  const eligible = [
    { id: "regular", displayName: "Regular", type: "monthly", primaryPosition: "Ataque" },
    { id: "one-game", displayName: "Uma partida", type: "monthly", primaryPosition: "Ataque" },
  ];
  const monthlyMatches = [
    { id: "minimum-1", separationId: "minimum-s1", title: "Jogo 1", date: "2026-04-01", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: ["one-game"], yellowIds: ["regular"], results: { motm: [{ playerId: "one-game", momentum: 1 }] } },
    { id: "minimum-2", separationId: "minimum-s2", title: "Jogo 2", date: "2026-04-08", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: ["regular"], yellowIds: [] },
    { id: "minimum-3", separationId: "minimum-s3", title: "Jogo 3", date: "2026-04-15", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: ["regular"], yellowIds: [] },
  ];
  const formation = { goalkeepers: 0, defenders: 0, midfielders: 0, attackers: 1 };
  const playerMap = new Map(eligible.map(player => [player.id, player]));
  const normalMonth = buildMonthAward("2026-04", monthlyMatches, playerMap, formation, 2);
  assert.equal(normalMonth.playerOfMonth.player.id, "one-game", "o filtro solicitado altera a seleção, não o prêmio individual");
  assert.deepEqual(normalMonth.selection.map(entry => entry.player.id), ["regular"]);
  const shortMonth = buildMonthAward("2026-04", monthlyMatches.slice(0, 2), playerMap, formation, 3);
  assert.deepEqual(shortMonth.selection.map(entry => entry.player.id), ["one-game"], "meses com até dois jogos ignoram o mínimo configurado");
});

test("reconstrói detalhes de snapshots legados sem alterar o resultado consolidado", () => {
  const gustavo = { id: "gustavo", displayName: "Gustavo", type: "monthly", primaryPosition: "Defesa" };
  const formation = { goalkeepers: 0, defenders: 1, midfielders: 0, attackers: 0 };
  const octoberMatches = [
    { id: "oct-11", separationId: "sep-11", title: "Rodada 11", date: "2026-10-11", blueScore: 2, yellowScore: 1, winnerTeam: "BLUE", blueIds: ["gustavo"], yellowIds: [], config: { winnerBonus: 0, loserPenalty: 0 }, results: { motm: [{ playerId: "gustavo", momentum: .3, place: 1 }] } },
    { id: "oct-18", separationId: "sep-18", title: "Rodada 18", date: "2026-10-18", blueScore: 1, yellowScore: 1, winnerTeam: "DRAW", blueIds: ["gustavo"], yellowIds: [], config: { winnerBonus: 0, loserPenalty: 0 }, results: { fairPlay: [{ playerId: "gustavo", momentum: .1 }] } },
  ];
  const calculated = buildMonthAward("2026-10", octoberMatches, new Map([[gustavo.id, gustavo]]), formation, 2);
  const legacy = structuredClone(calculated);
  delete legacy.playerOfMonth.momentumDetails;
  delete legacy.selection[0].momentumDetails;
  legacy.playerOfMonth.player.displayName = "Gustavo consolidado";

  const hydrated = hydrateMonthlyAwardDetails(legacy, calculated);
  assert.equal(hydrated.playerOfMonth.player.displayName, "Gustavo consolidado", "os dados do snapshot devem prevalecer");
  assert.equal(hydrated.playerOfMonth.votingMomentum, .4);
  assert.equal(hydrated.playerOfMonth.momentumDetails.flatMap(entry => entry.votes).length, 2);
  assert.deepEqual(hydrated.playerOfMonth.momentumDetails.flatMap(entry => entry.votes).map(vote => vote.label), ["Fair Play", "Craque da rodada · 1º lugar"]);
  assert.equal(legacy.playerOfMonth.momentumDetails, undefined, "a hidratação não deve regravar nem mutar o snapshot");
});

test("não anexa detalhes reconstruídos quando os totais divergem do snapshot", () => {
  const player = { id: "legacy", displayName: "Legado", type: "monthly", primaryPosition: "Ataque" };
  const formation = { goalkeepers: 0, defenders: 0, midfielders: 0, attackers: 1 };
  const calculated = buildMonthAward("2026-09", [{ id: "sep", separationId: "sep", title: "Jogo", date: "2026-09-01", blueScore: 1, yellowScore: 0, winnerTeam: "BLUE", blueIds: [player.id], yellowIds: [], config: { winnerBonus: .1 }, results: {} }], new Map([[player.id, player]]), formation, 1);
  const legacy = structuredClone(calculated);
  delete legacy.playerOfMonth.momentumDetails;
  delete legacy.selection[0].momentumDetails;
  legacy.playerOfMonth.totalMomentum = .2;
  legacy.selection[0].totalMomentum = .2;

  const hydrated = hydrateMonthlyAwardDetails(legacy, calculated);
  assert.equal(hydrated.playerOfMonth.momentumDetails, undefined);
  assert.equal(hydrated.selection[0].momentumDetails, undefined);
  assert.equal(hydrated.playerOfMonth.totalMomentum, .2);
});
