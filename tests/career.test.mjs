import assert from "node:assert/strict";
import test from "node:test";
import { addSeasonMonths, careerSeasonProgress, careerVoteForAuthenticatedPlayer, defaultCareerConfig, defaultSeasonResetAt, matchWinner, nextSeasonResetAt, rankCareerRecognition, rankCareerVotes, teamMomentumForResult, validateCareerConfig, validateCareerVote } from "../lib/career.ts";

const participantIds=["a","b","c","d","e","f","g"];
const valid={voterPlayerId:"a",motmThirdId:"b",motmSecondId:"c",motmFirstId:"d",dotmThirdId:"e",dotmSecondId:"f",dotmFirstId:"g",partnerId:"b",fairPlayId:"c",defenseId:"d"};

test("determina vencedor e empate pelo placar",()=>{assert.equal(matchWinner(3,1),"BLUE");assert.equal(matchWinner(0,2),"YELLOW");assert.equal(matchWinner(2,2),"DRAW")});
test("calcula o momentum da equipe e a diferença necessária ao corrigir o resultado",()=>{
 assert.equal(teamMomentumForResult("BLUE","BLUE",.1,-.1),.1);
 assert.equal(teamMomentumForResult("BLUE","YELLOW",.1,-.1),-.1);
 assert.equal(teamMomentumForResult("DRAW","BLUE",.1,-.1),0);
 const correction=teamMomentumForResult("YELLOW","BLUE",.1,-.1)-teamMomentumForResult("BLUE","BLUE",.1,-.1);
 assert.ok(Math.abs(correction-(-.2))<Number.EPSILON*4);
});
test("valida os valores padrão do Modo Carreira",()=>assert.equal(validateCareerConfig(defaultCareerConfig),true));
test("mantém o bônus especial desativado por padrão e com valor 0,1",()=>{assert.equal(defaultCareerConfig.attendanceBonusEnabled,false);assert.equal(defaultCareerConfig.attendanceBonusDefaultValue,.1);assert.equal(validateCareerConfig({...defaultCareerConfig,attendanceBonusDefaultValue:1.1}),false)});
test("limita o multiplicador de momentum entre zero e cinco",()=>{assert.equal(validateCareerConfig({...defaultCareerConfig,momentumMultiplier:0}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,momentumMultiplier:5}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,momentumMultiplier:-.1}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,momentumMultiplier:5.1}),false)});
test("limita também o multiplicador de vitórias e derrotas entre zero e cinco",()=>{assert.equal(validateCareerConfig({...defaultCareerConfig,resultMomentumMultiplier:0}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,resultMomentumMultiplier:5}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,resultMomentumMultiplier:-.1}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,resultMomentumMultiplier:5.1}),false)});
test("limita a duração da temporada entre um e cento e vinte meses inteiros",()=>{assert.equal(validateCareerConfig({...defaultCareerConfig,seasonDurationMonths:1}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,seasonDurationMonths:120}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,seasonDurationMonths:0}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,seasonDurationMonths:12.5}),false)});
test("valida a formação configurável da Seleção do Mês",()=>{assert.equal(validateCareerConfig({...defaultCareerConfig,monthlyTeamGoalkeepers:1,monthlyTeamDefenders:4,monthlyTeamMidfielders:4,monthlyTeamAttackers:2}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlyTeamGoalkeepers:0,monthlyTeamDefenders:0,monthlyTeamMidfielders:0,monthlyTeamAttackers:0}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlyTeamDefenders:12}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlyTeamAttackers:1.5}),false)});
test("valida o mínimo de partidas para a Seleção do Mês",()=>{assert.equal(defaultCareerConfig.monthlySelectionMinimumMatches,2);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlySelectionMinimumMatches:1}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlySelectionMinimumMatches:100}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlySelectionMinimumMatches:0}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,monthlySelectionMinimumMatches:2.5}),false)});
test("agenda a primeira virada para o fim do ano corrente no fuso da pelada",()=>assert.equal(defaultSeasonResetAt(new Date("2026-08-03T12:00:00.000Z")).toISOString(),"2027-01-01T03:00:00.000Z"));
test("avança a temporada por meses, respeitando fim do mês e períodos vencidos",()=>{assert.equal(addSeasonMonths("2026-01-31T03:00:00.000Z",1).toISOString(),"2026-02-28T03:00:00.000Z");assert.equal(nextSeasonResetAt("2026-01-01T03:00:00.000Z",6,new Date("2027-02-01T00:00:00.000Z")).toISOString(),"2027-07-01T03:00:00.000Z")});
test("calcula o mês corrente da temporada pela data de início",()=>{
 const season={durationMonths:12,startedAt:"2026-01-15T03:00:00.000Z",nextResetAt:"2027-01-15T03:00:00.000Z"};
 const firstMonth=careerSeasonProgress(season,new Date("2026-01-15T03:00:00.000Z"));
 assert.deepEqual({currentMonth:firstMonth.currentMonth,totalMonths:firstMonth.totalMonths},{currentMonth:1,totalMonths:12});
 assert.ok(Math.abs(firstMonth.percentage-100/12)<1e-12);
 assert.equal(careerSeasonProgress(season,new Date("2026-08-14T03:00:00.000Z")).currentMonth,7);
 assert.equal(careerSeasonProgress(season,new Date("2026-08-15T03:00:00.000Z")).currentMonth,7);
 assert.equal(careerSeasonProgress(season,new Date("2026-09-01T03:00:00.000Z")).currentMonth,8);
 assert.deepEqual(careerSeasonProgress(season,new Date("2027-01-15T03:00:00.000Z")),{seasonYear:2026,currentMonth:12,totalMonths:12,percentage:100});
 const decemberSeason={durationMonths:6,startedAt:"2026-12-22T13:24:29.429Z",nextResetAt:"2027-06-22T13:24:29.429Z"};
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2026-12-22T15:00:00.000Z")).currentMonth,1);
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2026-12-22T15:00:00.000Z")).seasonYear,2027);
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2027-01-01T12:00:00.000Z")).currentMonth,1);
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2027-01-22T13:24:29.429Z")).currentMonth,1);
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2027-02-01T02:59:59.999Z")).currentMonth,1);
 assert.deepEqual(careerSeasonProgress(decemberSeason,new Date("2027-02-01T03:00:00.000Z")),{seasonYear:2027,currentMonth:2,totalMonths:6,percentage:200/6});
 assert.equal(careerSeasonProgress(decemberSeason,new Date("2027-03-01T03:00:00.000Z")).currentMonth,3);
});
test("temporada anual cadastrada em agosto com virada em janeiro mostra dezembro como mês 12", () => {
  const season = { durationMonths: 12, startedAt: "2026-08-03T19:17:48Z", nextResetAt: "2027-01-01T03:00:00Z" };
  assert.equal(careerSeasonProgress(season, new Date("2026-12-01T02:59:59Z")).currentMonth, 11);
  assert.deepEqual(careerSeasonProgress(season, new Date("2026-12-01T03:00:00Z")), {
    seasonYear: 2026, currentMonth: 12, totalMonths: 12, percentage: 100,
  });
});

test("temporada anual antecipada em dezembro mantém janeiro como primeiro mês", () => {
  const season = { durationMonths: 12, startedAt: "2026-12-22T13:24:29Z", nextResetAt: "2027-12-22T13:24:29Z" };
  const opening = careerSeasonProgress(season, new Date("2026-12-23T12:00:00Z"));
  assert.equal(opening.seasonYear, 2027);
  assert.equal(opening.currentMonth, 1);
  assert.equal(careerSeasonProgress(season, new Date("2027-02-01T02:59:59Z")).currentMonth, 1);
  assert.equal(careerSeasonProgress(season, new Date("2027-02-01T03:00:00Z")).currentMonth, 2);
});

test("temporada iniciada no dia primeiro avança na próxima virada local",()=>{
 const season={durationMonths:12,startedAt:"2027-01-01T12:00:00.000Z",nextResetAt:"2028-01-01T12:00:00.000Z"};
 const now=new Date("2027-02-01T03:00:00.000Z");
 assert.equal(careerSeasonProgress(season,now,"America/Sao_Paulo").currentMonth,2);
 assert.equal(careerSeasonProgress(season,now,"America/Manaus").currentMonth,1);
});
test("valida os limites crescentes dos níveis de card",()=>{assert.equal(validateCareerConfig({...defaultCareerConfig,cardBronzeMax:2.4,cardSilverMax:3.9,cardGoldMax:4.5}),true);assert.equal(validateCareerConfig({...defaultCareerConfig,cardBronzeMax:4,cardSilverMax:3.9}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,cardGoldMax:5}),false);assert.equal(validateCareerConfig({...defaultCareerConfig,cardSilverMax:3.95}),false)});
test("impede auto voto, repetição entre categorias e não participantes",()=>{
 assert.match(validateCareerVote({...valid,motmFirstId:"a"},participantIds),/si mesmo/);
 assert.match(validateCareerVote({...valid,dotmFirstId:"b"},participantIds),/somente uma vez/);
 assert.match(validateCareerVote({...valid,partnerId:"a"},participantIds),/si mesmo/);
 assert.match(validateCareerVote({...valid,voterPlayerId:"x"},participantIds),/não participou/);
 assert.equal(validateCareerVote(valid,participantIds),null);
});
test("reconhecimentos contam todos os votos com o mesmo peso",()=>{
 const ranking=rankCareerRecognition([{partner_id:"b"},{partner_id:"c"},{partner_id:"b"}],"partner_id");
 assert.deepEqual(ranking,[{playerId:"b",votes:2,place:1}]);
});
test("mantém compatibilidade com votos enviados por versões antigas do aplicativo",()=>{
 const legacyVote={...valid}; delete legacyVote.partnerId; delete legacyVote.fairPlayId; delete legacyVote.defenseId;
 assert.equal(validateCareerVote(legacyVote,participantIds),null);
 assert.equal(validateCareerVote({...legacyVote,partnerId:"b"},participantIds),"Preencha os três reconhecimentos da rodada.");
});
test("usa o jogador associado à conta e ignora identidade enviada pelo cliente",()=>{
 const vote=careerVoteForAuthenticatedPlayer({...valid,voterPlayerId:"fraudador"},"a");
 assert.equal(vote.voterPlayerId,"a");
 assert.equal(validateCareerVote(vote,participantIds),null);
});
test("classifica votos por pesos 3, 2 e 1 com desempate por primeiros lugares",()=>{
 const votes=[
  {motm_third_id:"b",motm_second_id:"c",motm_first_id:"d"},
  {motm_third_id:"c",motm_second_id:"b",motm_first_id:"d"},
  {motm_third_id:"d",motm_second_id:"b",motm_first_id:"c"},
 ];
 const ranking=rankCareerVotes(votes,"motm");
 assert.deepEqual(ranking.map(entry=>entry.playerId),["d","c","b"]);
 assert.deepEqual(ranking.map(entry=>entry.place),[1,2,3]);
});
