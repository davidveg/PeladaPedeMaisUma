import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSelfhostBindings } from "../server/selfhost-runtime.mjs";
import { moveGoal, resizeGoalList } from "../lib/goal-order.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const [{ setRuntimeBindings }, { db, ensureDb }, { createMobileSession }, { createCareerMatch }, goalOrder, web, mobile] =
  await Promise.all([
    import("../lib/runtime-bindings.ts"), import("../lib/database.ts"), import("../lib/mobile-auth.ts"),
    import("../lib/career-service.ts"), import("../app/api/career/match/goal-order/route.ts"),
    import("../app/api/separations/route.ts"), import("../app/api/mobile/separations/route.ts"),
  ]);

const goals = [
  { team: "BLUE", scorerPlayerId: "b1", assistPlayerId: "b2" },
  { team: "YELLOW", scorerPlayerId: "b2", ownGoal: true },
  { team: "BLUE", scorerPlayerId: "b1" },
];

test("o editor web preserva a sequência entre os times ao ajustar o placar", () => {
  assert.equal(moveGoal(goals, 0, -1), goals);
  const reordered = moveGoal(goals, 0, 1);
  assert.deepEqual(reordered, [goals[1], goals[0], goals[2]]);
  assert.deepEqual(resizeGoalList(reordered, 1, 1), [goals[1], goals[0]]);
  const expanded = resizeGoalList(reordered, 2, 2);
  assert.deepEqual(expanded.slice(0, 3), reordered);
  assert.deepEqual(expanded[3], { team: "YELLOW", scorerPlayerId: "", assistPlayerId: "", ownGoal: false });
});

test("a ordem confirmada é compartilhada pelo site e app e só altera a posição dos lances", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ppm-goal-order-"));
  const bindings = await createSelfhostBindings(directory);
  setRuntimeBindings({ ...bindings, APP_BASE_URL: "https://pelada.example" });
  try {
    await ensureDb();
    const database = db();
    const now = new Date().toISOString();
    const players = ["b1", "b2", "b3", "b4", "y1", "y2", "y3"].map(id => ({ id, displayName: id, primaryPosition: "Ataque" }));
    const snapshot = JSON.stringify({ blue: players.slice(0, 4), yellow: players.slice(4) });
    await database.batch([
      ...players.map(player => database.prepare(`
        INSERT INTO players (id,full_name,display_name,primary_position,speed,skill,created_at,updated_at)
        VALUES (?,?,?,'Ataque',3,3,?,?)
      `).bind(player.id, player.displayName, player.displayName, now, now)),
      database.prepare(`
        INSERT INTO team_separations (id,match_title,original_text,snapshot,balance_score,balance_classification,confirmed_at,created_at,updated_at)
        VALUES ('separation','Partida de teste','',?,0,'Bom',?,?,?)
      `).bind(snapshot, now, now, now),
      database.prepare(`UPDATE career_configuration SET enabled=1,track_contributions=1 WHERE id=1`),
      database.prepare(`
        INSERT INTO administrators (id,email,password_hash,must_change_password,created_at,updated_at)
        VALUES ('admin','admin@example.com','fixture',0,?,?)
      `).bind(now, now),
      database.prepare(`
        INSERT INTO sessions (id,administrator_id,expires_at,created_at) VALUES ('web-admin','admin','2099-01-01',?)
      `).bind(now),
    ]);

    const match = await createCareerMatch("separation", 2, 1, "admin", goals, {
      reviewed: true, blueIds: ["b1", "b2", "b3", "b4"], yellowIds: ["y1", "y2", "y3"],
    });
    const session = await createMobileSession({ id: "admin", accountType: "administrator" });
    const webHeaders = { cookie: "ppm_session=web-admin" };
    const mobileHeaders = { authorization: `Bearer ${session.accessToken}` };
    const request = (path, headers, body) => new Request(`https://pelada.example${path}`, body
      ? { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }
      : { headers });
    const read = async (route, prefix, headers) => {
      const response = await route.GET(request(`${prefix}/separations?id=separation`, headers));
      assert.equal(response.status, 200);
      return (await response.json()).separations[0].career;
    };
    const save = (headers, previousOrder, goalIds) => goalOrder.PUT(request("/api/career/match/goal-order", headers, {
      matchId: match.id, previousOrder, goalIds,
    }));

    const initial = await read(web, "/api", webHeaders);
    assert.deepEqual(initial.contributions.map(goal => [goal.team, goal.scorerPlayerId, goal.assistPlayerId, goal.ownGoal]), [
      ["BLUE", "b1", "b2", false], ["YELLOW", "b2", null, true], ["BLUE", "b1", null, false],
    ]);

    // Rows from older releases have no position and share the same timestamp.
    await database.prepare("UPDATE career_match_contributions SET goal_position=NULL WHERE career_match_id=?").bind(match.id).run();
    assert.deepEqual((await read(web, "/api", webHeaders)).contributions, initial.contributions);

    const original = initial.contributions.map(goal => goal.id);
    const reordered = [original[2], original[0], original[1]];
    const stale = [original[1], original[2], original[0]];
    const momentum = () => database.prepare("SELECT id,momentum FROM players ORDER BY id").all();
    const beforeMomentum = (await momentum()).results;
    assert.equal((await save({}, original, reordered)).status, 401);
    assert.equal((await save(webHeaders, original, [original[0], original[0], original[2]])).status, 400);
    const changes = await Promise.all([save(mobileHeaders, original, reordered), save(webHeaders, original, stale)]);
    assert.deepEqual(changes.map(response => response.status).sort(), [200, 409]);

    const order = changes[0].ok ? reordered : stale;
    const expected = order.map(id => initial.contributions.find(goal => goal.id === id));
    const after = await read(web, "/api", webHeaders);
    assert.deepEqual(after, { ...initial, contributions: expected });
    assert.deepEqual((await read(mobile, "/api/mobile", mobileHeaders)).contributions, expected);
    assert.deepEqual((await momentum()).results, beforeMomentum);
    assert.equal((await save(webHeaders, original, order)).status, 200);
    assert.equal(await database.prepare("SELECT COUNT(*) total FROM audit_logs WHERE action='CAREER_GOAL_ORDER_UPDATED'").first("total"), 1);
  } finally {
    bindings.DB.close();
    setRuntimeBindings(undefined);
    await rm(directory, { recursive: true, force: true });
  }
});
