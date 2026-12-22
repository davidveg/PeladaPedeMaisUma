import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSelfhostBindings } from "../server/selfhost-runtime.mjs";

registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const [{ setRuntimeBindings }, database, seasonRating, careerAwards, awardsRoute, statisticsRoute, hallRoute] = await Promise.all([
  import("../lib/runtime-bindings.ts"),
  import("../lib/database.ts"),
  import("../lib/season-rating.ts"),
  import("../lib/career-awards.ts"),
  import("../app/api/career/awards/route.ts"),
  import("../app/api/public-statistics/route.ts"),
  import("../app/api/hall-of-fame/route.ts"),
]);
const { calculateSeasonRatingEntries, createSeasonRatingReview, applySeasonRatingReview } = seasonRating;
const { db, ensureDb } = database;

const candidate = (overrides = {}) => ({
  playerId: "p1", displayName: "Jogador", position: "Defesa", games: 15,
  currentAdjustment: 0, baseOverall: 3.5, ipi: 70, rawIpi: 70,
  plusMinusPerGame: 1, utilization: 70, consistency: 75,
  availableComponents: ["result", "impact", "consistency"], ...overrides,
});

test("propõe evolução em passos conservadores de 0,05", () => {
  const [entry] = calculateSeasonRatingEntries([candidate()]);
  assert.equal(entry.eligible, true);
  assert.equal(entry.confidence, 1);
  assert.equal(entry.proposedDelta, .1);
  assert.equal(entry.newAdjustment, .1);
  assert.equal(entry.newOverall, 3.6);
});

test("reduz o efeito para amostra parcial e ignora menos de cinco jogos", () => {
  const [partial] = calculateSeasonRatingEntries([candidate({ games: 6, rawIpi: 100 })]);
  const [insufficient] = calculateSeasonRatingEntries([candidate({ games: 4, rawIpi: 100 })]);
  assert.equal(partial.proposedDelta, .1);
  assert.equal(insufficient.proposedDelta, 0);
  assert.equal(insufficient.reason, "INSUFFICIENT_GAMES");
});

test("respeita os limites por temporada e acumulado da carreira", () => {
  const [seasonLimit] = calculateSeasonRatingEntries([candidate({ rawIpi: 100 })]);
  const [careerLimit] = calculateSeasonRatingEntries([candidate({ rawIpi: 100, currentAdjustment: .55 })]);
  assert.equal(seasonLimit.proposedDelta, .2);
  assert.equal(careerLimit.proposedDelta, .05);
  assert.equal(careerLimit.newAdjustment, .6);
  assert.equal(careerLimit.reason, "CAREER_CAP");
});

test("fecha a temporada e mantém o pódio em sigilo até a revelação manual", async t => {
  const directory = await mkdtemp(join(tmpdir(), "ppm-season-rating-"));
  const bindings = await createSelfhostBindings(directory);
  setRuntimeBindings(bindings);
  try {
    await ensureDb();
    const rows = (await db().prepare(`SELECT id,display_name,primary_position FROM players ORDER BY display_name LIMIT 4`).all()).results;
    assert.equal(rows.length, 4);
    const participant = row => ({ id: row.id, displayName: row.display_name, primaryPosition: row.primary_position });
    const snapshot = { blue: rows.slice(0, 2).map(participant), yellow: rows.slice(2).map(participant) };
    const now = "2026-12-31T12:00:00.000Z";
    t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
    await db().prepare(`UPDATE career_configuration SET season_number=1,season_started_at='2026-01-01T00:00:00.000Z',next_season_reset_at='2027-01-01T00:00:00.000Z' WHERE id=1`).run();
    await db().prepare(`INSERT INTO administrators (id,email,password_hash,active,must_change_password,created_at,updated_at) VALUES ('admin','ceremony@example.com','test',1,0,?,?)`).bind(now, now).run();
    await db().prepare(`INSERT INTO sessions (id,administrator_id,expires_at,created_at) VALUES ('ceremony-session','admin','2027-02-01T00:00:00.000Z',?)`).bind(now).run();
    const headers = { cookie: "ppm_session=ceremony-session" };
    function awardAction(action, extra = {}, signedIn = true) {
      return awardsRoute.POST(new Request("https://pelada.example/api/career/awards", {
        method: "POST", headers: signedIn ? headers : {},
        body: JSON.stringify({ action, confirmation: action, seasonNumber: 1, ...extra }),
      }));
    }
    async function highlights() {
      const response = await statisticsRoute.GET(new Request("https://pelada.example/api/public-statistics?from=2026-01-01&to=2026-12-31", { headers }));
      assert.equal(response.status, 200);
      return (await response.json()).careerHighlights;
    }
    async function hallData() {
      const response = await hallRoute.GET();
      return response.json();
    }
    async function hallPlaces() {
      return (await hallData()).classes.flatMap(item => item.members.map(member => member.place));
    }
    assert.equal((await awardAction("ENABLE_MANUAL_MVP")).status, 200);
    const pendingControl = await awardsRoute.GET(new Request("https://pelada.example/api/career/awards", { headers }));
    assert.equal((await pendingControl.json()).awards.mvpReveals[0].canDisable, true);
    assert.equal((await awardAction("DISABLE_MANUAL_MVP", {}, false)).status, 401);
    assert.equal((await awardAction("DISABLE_MANUAL_MVP")).status, 200);
    assert.equal(await db().prepare(`SELECT 1 FROM career_mvp_reveals WHERE season_number=1`).first(), null);
    assert.equal((await awardAction("DISABLE_MANUAL_MVP")).status, 200);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='CAREER_MVP_REVEAL_DISABLED'`).first("total"), 1);
    assert.equal((await awardAction("ENABLE_MANUAL_MVP")).status, 200);
    for (let index = 0; index < 5; index++) {
      const separationId = `rating-separation-${index}`, matchId = `rating-match-${index}`, date = `2026-0${index + 1}-15`;
      await db().prepare(`INSERT INTO team_separations (id,match_title,match_date,original_text,snapshot,manually_adjusted,balance_score,balance_classification,confirmed_at,created_at,updated_at) VALUES (?,?,?,?,?,0,?,'Equilibrado',?,?,?)`)
        .bind(separationId, `Rodada ${index + 1}`, date, "", JSON.stringify(snapshot), .1, now, now, now).run();
      await db().prepare(`INSERT INTO career_matches (id,separation_id,blue_score,yellow_score,winner_team,voting_token,status,closes_at,closed_at,created_by_administrator_id,config_snapshot,participation_snapshot,team_momentum_applied,votes_momentum_applied,created_at,updated_at) VALUES (?,?,?,?,?,?,'CLOSED',?,?,?,?,?,1,1,?,?)`)
        .bind(matchId, separationId, 3, 1, "BLUE", `rating-token-${index}`, now, now, "admin", JSON.stringify({ seasonNumber: 1, trackContributions: false }), JSON.stringify(snapshot), now, now).run();
    }
    for (const month of ["01", "02", "03", "04", "05"]) {
      await careerAwards.finalizeMonthlyCareerAward(`2026-${month}`, "MANUAL_SEASON", "admin", now);
    }
    await db().prepare(`INSERT INTO career_match_contributions (id,career_match_id,scorer_player_id,assist_player_id,team,is_own_goal,created_at) VALUES (?,?,?,?,?,?,?)`)
      .bind("season-goal", "rating-match-0", rows[0].id, rows[1].id, "BLUE", 0, now).run();
    const beforeClosing = await highlights();
    assert.equal(beforeClosing.annualMvpAwaitingReveal, true);
    assert.deepEqual(beforeClosing.annualMvp, [], "a data final não antecipa a divulgação");
    const awardParams = { seasonNumber: 1, startedAt: "2026-01-01", endedAt: "2026-12-31", administratorId: "admin" };
    const previewMvp = await careerAwards.loadSeasonMvp(awardParams);
    const seasonAward = await careerAwards.finalizeSeasonAwards(awardParams);
    assert.equal(seasonAward.created, true);
    assert.equal(seasonAward.snapshot.mvpReferences.participation, 5);
    assert.equal(previewMvp.podium.length, 3);
    assert.deepEqual(seasonAward.snapshot.annualMvp, previewMvp.podium);
    assert.deepEqual(seasonAward.snapshot.contributionAwards, [
      { kind: "goals", playerId: rows[0].id, value: 1 },
      { kind: "assists", playerId: rows[1].id, value: 1 },
    ]);
    assert.equal((await hallData()).featured.some(entry => entry.seasonAwards?.length), false);
    const reloadedAward = await careerAwards.finalizeSeasonAwards(awardParams);
    assert.equal(reloadedAward.created, false);
    assert.deepEqual(reloadedAward.snapshot, seasonAward.snapshot);
    assert.equal((await awardAction("REVEAL_MVP_PLACE", { place: 3 })).status, 409);
    assert.equal((await awardAction("DISABLE_MANUAL_MVP")).status, 409);
    const preview = await awardAction("PREVIEW_SEASON");
    assert.equal(preview.status, 200);
    let { ratingReview: review, seasonAwards: visibleAwards } = await preview.json();
    assert.deepEqual(visibleAwards.annualMvp, []);
    assert.equal(review.status, "PROPOSED");
    assert.equal(review.players.length, 4);
    assert.ok(review.players.some(player => player.proposedDelta !== 0));
    assert.match(review.sourceHash, /^[a-f0-9]{64}$/);
    await db().prepare(`UPDATE career_matches SET blue_score=4,updated_at=? WHERE id='rating-match-0'`).bind(new Date().toISOString()).run();
    await assert.rejects(
      applySeasonRatingReview({ seasonNumber: 1, administratorId: "admin", now: new Date(now) }),
      /Recalcule a prévia/,
    );
    review = await createSeasonRatingReview(awardParams);
    assert.equal(review.status, "PROPOSED");
    t.mock.timers.setTime(new Date("2027-01-10T12:00:00.000Z").getTime());
    const applied = await applySeasonRatingReview({ seasonNumber: 1, administratorId: "admin", now: new Date() });
    assert.equal(applied.status, "APPLIED");
    assert.equal(applied.nextSeasonNumber, 2);
    assert.equal(Number(await db().prepare(`SELECT COUNT(*) total FROM player_season_rating_adjustments WHERE season_number=1`).first("total")), 4);
    assert.equal(Number(await db().prepare(`SELECT season_number FROM career_configuration WHERE id=1`).first("season_number")), 2);
    assert.equal(await db().prepare(`SELECT status FROM career_season_rating_reviews WHERE season_number=1`).first("status"), "APPLIED");

    assert.deepEqual((await highlights()).annualMvp, []);
    assert.deepEqual(await hallPlaces(), []);
    await db().prepare(`DELETE FROM career_match_contributions WHERE id='season-goal'`).run();
    const gallery = (await hallData()).featured;
    assert.equal(gallery.find(entry => entry.player.id === rows[0].id)?.seasonAwards[0].label, "Artilheiro da temporada 1 · 1 gol");
    assert.equal(gallery.find(entry => entry.player.id === rows[1].id)?.seasonAwards[0].label, "Garçom da temporada 1 · 1 assistência");
    assert.ok(gallery.every(entry => entry.mvpSeason === undefined));
    assert.equal((await awardAction("REVEAL_MVP_PLACE", { place: 3 }, false)).status, 401);
    assert.equal((await awardAction("REVEAL_MVP_PLACE", { place: 1 })).status, 409);
    const control = await awardsRoute.GET(new Request("https://pelada.example/api/career/awards", { headers }));
    assert.deepEqual((await control.json()).awards.mvpReveals, [
      { seasonNumber: 1, year: 2026, nextPlace: 3, canReveal: true, canDisable: false, places: [3, 2, 1], revealed: [] },
    ]);
    for (const place of [3, 2, 1]) {
      const response = await awardAction("REVEAL_MVP_PLACE", { place });
      assert.equal(response.status, 200);
      const { ceremony } = await response.json();
      assert.deepEqual(ceremony.places, [3, 2, 1]);
      assert.equal(ceremony.nextPlace, place === 1 ? null : place - 1);
      assert.deepEqual(ceremony.revealed.map(({ breakdown, ...entry }) => entry), previewMvp.podium
        .filter(entry => entry.place >= place).reverse()
        .map(({ place, medal, player, score }) => ({ place, medal, name: player.displayName, photoUrl: player.photoUrl ?? null, score })));
      for (const { score, breakdown } of ceremony.revealed) {
        assert.deepEqual(breakdown.maximum, previewMvp.rules.weights);
        assert.equal(Object.values(breakdown.earned).reduce((sum, value) => sum + Math.round(value * 100), 0), Math.round(score * 100));
      }
      const visible = await highlights();
      assert.deepEqual(visible.annualMvp, previewMvp.podium.filter(entry => entry.place >= place));
      assert.deepEqual(await hallPlaces(), visible.annualMvp.map(entry => entry.place));
      assert.equal(visible.annualMvpAwaitingReveal, place > 1);
    }
    assert.equal((await awardAction("REVEAL_MVP_PLACE", { place: 3 })).status, 200);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='CAREER_MVP_PLACE_REVEALED'`).first("total"), 3);
    const legacySnapshot = { ...seasonAward.snapshot, annualMvp: seasonAward.snapshot.annualMvp.map(({ criterionPoints, ...entry }) => entry) };
    await db().prepare(`UPDATE career_season_awards SET snapshot=? WHERE season_number=1`).bind(JSON.stringify(legacySnapshot)).run();
    const legacyCeremony = (await (await awardAction("REVEAL_MVP_PLACE", { place: 1 })).json()).ceremony;
    assert.equal(legacyCeremony.revealed.length, 3);
    assert.ok(legacyCeremony.revealed.every(entry => entry.breakdown));
  } finally {
    bindings.DB.close();
    await rm(directory, { recursive: true, force: true });
  }
});
