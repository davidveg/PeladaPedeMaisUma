import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSelfhostBindings } from "../server/selfhost-runtime.mjs";
import { matchSelectionFormationFromMonthly, rankMatchSelection, selectionRequirements, validateSelectionPicks } from "../lib/match-selection.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const [{ setRuntimeBindings }, { db, ensureDb }, { createMobileSession }, service, vote, admin] = await Promise.all([
  import("../lib/runtime-bindings.ts"), import("../lib/database.ts"), import("../lib/mobile-auth.ts"),
  import("../lib/career-service.ts"), import("../app/api/career/vote/route.ts"), import("../app/api/career/admin/route.ts"),
]);

test("apuração mantém as vagas por posição e resolve empates na última vaga de forma estável", async () => {
  const ballots = ["a", "b", "c"].map(id => [{ playerId: id, position: "Defesa" }, { playerId: "g", position: "Goleiro" }]);
  const result = await rankMatchSelection(ballots, "match", .1);
  assert.deepEqual(result, await rankMatchSelection([...ballots].reverse(), "match", .1));
  assert.equal(result.filter(entry => entry.position === "Defesa").length, 2);
  assert.deepEqual(result.filter(entry => entry.position === "Goleiro"), [{ playerId: "g", position: "Goleiro", votes: 3, momentum: .1 }]);
  assert.equal(result.length, 3);
});

test("posições com zero vagas ficam fora do voto e da apuração", async () => {
  const formation = matchSelectionFormationFromMonthly({ goalkeepers: 0, defenders: 1, midfielders: 0, attackers: 0 });
  const players = [
    { id: "voter", selectionPosition: "Defesa" },
    { id: "candidate", selectionPosition: "Defesa" },
    { id: "keeper", selectionPosition: "Goleiro" },
  ];
  const picks = [{ playerId: "candidate", position: "Defesa" }];
  const extra = { playerId: "keeper", position: "Goleiro" };
  assert.deepEqual(selectionRequirements(players, "voter", formation).map(row => row.required), [0, 0, 1, 0]);
  assert.equal(validateSelectionPicks(picks, players, "voter", true, formation), true);
  assert.equal(validateSelectionPicks([...picks, extra], players, "voter", true, formation), false);
  assert.deepEqual(await rankMatchSelection([[...picks, extra]], "match", .1, formation),
    [{ ...picks[0], votes: 1, momentum: .1 }]);
});

test("formação mensal fica gravada por partida; votos e momentum são consistentes entre web e app", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ppm-selection-vote-"));
  const bindings = await createSelfhostBindings(directory);
  setRuntimeBindings({ ...bindings, APP_BASE_URL: "https://pelada.example" });
  try {
    await ensureDb();
    const now = new Date().toISOString(), expires = "2099-01-01T00:00:00.000Z";
    const players = [["a", "Goleiro"], ["b", "Ataque"], ["c", "Ataque"], ["d", "Meio-campo"],
      ["e", "Meio-campo"], ["f", "Meio-campo"], ["g", "Defesa"], ["h", "Defesa"], ["i", "Meio-campo"]]
      .map(([id, primaryPosition]) => ({ id, primaryPosition, displayName: id.toUpperCase() }));
    for (const player of players) {
      await db().prepare(`INSERT INTO players (id,full_name,display_name,primary_position,speed,skill,created_at,updated_at)
        VALUES (?,?,?,?,3,3,?,?)`).bind(player.id, player.displayName, player.displayName, player.primaryPosition, now, now).run();
    }
    const blueIds = ["a", "b", "d", "g"], yellowIds = ["c", "e", "f", "h", "i"];
    const lineup = { blue: players.filter(player => blueIds.includes(player.id)), yellow: players.filter(player => yellowIds.includes(player.id)) };
    for (const id of ["classic", "selection"]) {
      await db().prepare(`INSERT INTO team_separations (id,match_title,original_text,snapshot,balance_score,balance_classification,confirmed_at,created_at,updated_at)
        VALUES (?,?,'',?,0,'Bom',?,?,?)`).bind(id, id, JSON.stringify(lineup), now, now, now).run();
    }
    await db().prepare(`INSERT INTO member_accounts (id,email,password_hash,created_at,updated_at) VALUES ('member','player@example.com','fixture',?,?)`).bind(now, now).run();
    await db().prepare(`INSERT INTO player_account_links (player_id,account_type,account_id,created_at) VALUES ('a','member','member',?)`).bind(now).run();
    await db().prepare(`INSERT INTO member_sessions (id,member_account_id,expires_at,created_at) VALUES ('browser-session','member',?,?)`).bind(expires, now).run();
    await db().prepare(`INSERT INTO administrators (id,email,password_hash,must_change_password,created_at,updated_at) VALUES ('admin','admin@example.com','fixture',0,?,?)`).bind(now, now).run();
    await db().prepare(`INSERT INTO sessions (id,administrator_id,expires_at,created_at) VALUES ('admin-session','admin',?,?)`).bind(expires, now).run();
    const webHeaders = { cookie: "ppm_member_session=browser-session" };
    const adminHeaders = { cookie: "ppm_session=admin-session" };
    const mobileSession = await createMobileSession({ id: "member", accountType: "member" });
    const mobileHeaders = { authorization: `Bearer ${mobileSession.accessToken}`, "X-Career-Selection": "1" };
    const request = (path, headers, method = "GET", body) => new Request(`https://pelada.example${path}`, {
      method, headers: { ...headers, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const setConfig = async changes => {
      const config = await service.getCareerConfig();
      const response = await admin.PUT(request("/api/career/admin", adminHeaders, "PUT", { ...config, ...changes }));
      assert.equal(response.status, 200, await response.text());
    };
    await setConfig({ trackContributions: false });
    const participation = { reviewed: true, blueIds, yellowIds };
    const classic = await service.createCareerMatch("classic", 0, 0, "admin", [], participation);
    await db().prepare(`UPDATE career_matches SET config_snapshot=json_remove(config_snapshot,'$.votingMode') WHERE id=?`).bind(classic.id).run();
    await setConfig({ votingMode: "MATCH_SELECTION", matchSelectionBonus: .12, winnerBonus: .2, loserPenalty: -.15, monthlyTeamMidfielders: 3, monthlyTeamAttackers: 1 });
    const selection = await service.createCareerMatch("selection", 1, 0, "admin", [], {
      ...participation, selectionPositions: { f: "Defesa" },
    });
    await setConfig({ votingMode: "CLASSIC", matchSelectionBonus: .25, loserPenalty: -.3, monthlyTeamMidfielders: 2, monthlyTeamAttackers: 2 });

    const classicBody = { token: classic.votingToken, motmFirstId: "b", motmSecondId: "c", motmThirdId: "d",
      dotmFirstId: "e", dotmSecondId: "f", dotmThirdId: "g", partnerId: "b", fairPlayId: "d", defenseId: "g" };
    assert.equal((await vote.POST(request("/api/career/vote", webHeaders, "POST", classicBody))).status, 201);
    const classicClosed = await service.finalizeCareerMatch(classic.id, "admin");
    assert.equal(classicClosed.results.partner[0].playerId, "b");
    assert.equal(classicClosed.results.matchSelection, undefined);

    const selectionUrl = `/api/career/vote?token=${selection.votingToken}`;
    const state = await (await vote.GET(request(selectionUrl, mobileHeaders))).json();
    assert.equal(state.match.config.votingMode, "MATCH_SELECTION");
    assert.equal(state.players.find(player => player.id === "f").selectionPosition, "Defesa");
    assert.deepEqual(state.match.config.matchSelectionFormation.map(row => row.slots), [1, 3, 2, 1]);
    assert.deepEqual(state.selectionRequirements.map(row => row.required), [1, 3, 2, 0]);
    assert.equal((await vote.GET(request(selectionUrl, { authorization: mobileHeaders.authorization }))).status, 426);

    const selectionPicks = [ ["b", "Ataque"], ["d", "Meio-campo"], ["e", "Meio-campo"], ["i", "Meio-campo"], ["f", "Defesa"], ["g", "Defesa"] ]
      .map(([playerId, position]) => ({ playerId, position }));
    const body = { token: selection.votingToken, selectionPicks };
    const send = (headers, ballot) => vote.POST(request("/api/career/vote", headers, "POST", ballot));
    assert.equal((await send(webHeaders, { ...body, selectionPicks: [...selectionPicks, { playerId: "a", position: "Goleiro" }] })).status, 400);
    assert.equal((await send(webHeaders, { ...body, selectionPicks: [...selectionPicks.slice(0, -1), { playerId: "g", position: "Ataque" }] })).status, 400);
    assert.equal((await send(webHeaders, { ...body, selectionPicks: selectionPicks.slice(0, -1) })).status, 400);
    const responses = await Promise.all([send(webHeaders, body), send(mobileHeaders, body)]);
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
    assert.equal((await (await vote.GET(request(selectionUrl, mobileHeaders))).json()).viewer.hasVoted, true);
    const listed = await (await admin.GET(request("/api/career/admin", adminHeaders))).json();
    assert.equal(listed.matches.find(match => match.id === selection.id).votes[0].matchSelection.length, 6);

    const [closed, competingClose] = await Promise.allSettled([
      service.finalizeCareerMatch(selection.id, "admin"), service.finalizeCareerMatch(selection.id, "admin"),
    ]);
    const final = (closed.status === "fulfilled" ? closed : competingClose).value;
    assert.equal(final.results.voteCount, 1);
    assert.equal(final.results.matchSelection.length, 6);
    assert.equal(final.results.matchSelection.filter(entry => entry.position === "Meio-campo").length, 3);
    assert.equal(final.results.matchSelection.filter(entry => entry.position === "Ataque").length, 1);
    assert.equal(final.results.defense, undefined);
    assert.equal(final.results.matchSelection.find(entry => entry.playerId === "f").momentum, .12);
    assert.equal((await send(webHeaders, body)).status, 409);
    const balances = async id => ({ ...await db().prepare(`SELECT result_momentum, voting_momentum FROM players WHERE id=?`).bind(id).first() });
    assert.deepEqual(await balances("f"), { result_momentum: -.15, voting_momentum: -.08 });
    assert.deepEqual(await balances("h"), { result_momentum: -.15, voting_momentum: 0 });

    const corrected = await service.editCareerMatch(selection.id, 1, 0, "admin", [], {
      ...participation, selectionPositions: { f: "Ataque" },
    });
    assert.deepEqual(corrected.results, { voteCount: 0, matchSelection: [] });
    assert.deepEqual(await balances("f"), { result_momentum: -.15, voting_momentum: -.2 });
    assert.equal((await db().prepare(`SELECT COUNT(*) count FROM career_votes`).first()).count, 1);
  } finally {
    bindings.DB.close();
    await rm(directory, { recursive: true, force: true });
  }
});
