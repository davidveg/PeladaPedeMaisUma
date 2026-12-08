import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSelfhostBindings } from "../server/selfhost-runtime.mjs";
import { playerOverall, playerCardTier } from "../mobile/src/player-card.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const [{ setRuntimeBindings }, { db, ensureDb }, { createMobileSession }, players] = await Promise.all([
  import("../lib/runtime-bindings.ts"),
  import("../lib/database.ts"),
  import("../lib/mobile-auth.ts"),
  import("../app/api/players/route.ts"),
]);

test("gestão móvel usa as regras da instância, exige a permissão de jogadores e rejeita uma edição desatualizada", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ppm-mobile-player-management-"));
  const bindings = await createSelfhostBindings(directory);
  setRuntimeBindings({ ...bindings, APP_BASE_URL: "https://pelada.example" });
  try {
    await ensureDb();
    const now = new Date().toISOString();
    await db().prepare(`INSERT INTO member_accounts(id,email,password_hash,active,role,created_at,updated_at)
      VALUES(?,?,?,1,'moderator',?,?)`).bind("moderator", "moderador@pelada.example", "unused", now, now).run();
    await db().prepare(`INSERT INTO moderator_permissions(member_account_id,permission,enabled,updated_at,updated_by_administrator_id)
      VALUES(?,'SEPARATIONS_MANAGE',1,?,?)`).bind("moderator", now, "test-admin").run();
    const session = await createMobileSession({ id: "moderator", accountType: "member" }, "Teste");
    const request = (method = "GET", body, management = false) => new Request(
      `https://pelada.example/api/players${management ? "?view=management" : ""}`,
      { method, headers: { authorization: `Bearer ${session.accessToken}`, "content-type": "application/json" }, body: body && JSON.stringify(body) },
    );
    assert.equal((await players.GET(request("GET", undefined, true))).status, 403);
    assert.equal((await players.GET(request())).status, 200, "montagem de times continua consultando a API existente");

    await db().prepare(`INSERT INTO moderator_permissions(member_account_id,permission,enabled,updated_at,updated_by_administrator_id)
      VALUES(?,'PLAYERS_MANAGE',1,?,?)`).bind("moderator", now, "test-admin").run();
    await db().prepare(`UPDATE career_configuration SET card_tiers_enabled=1, card_bronze_max=2, card_silver_max=3, card_gold_max=4 WHERE id=1`).run();
    const initial = { displayName: "Rafa", fullName: "Rafael Lima", type: "guest", primaryPosition: "Ataque",
      secondaryPosition: "Defesa", speed: 4.1, skill: 4.1, marking: 4.1, tacticalIntelligence: 4.1, competitiveness: 4.1, active: true };
    const created = await players.POST(request("POST", initial));
    assert.equal(created.status, 201);
    const { id } = await created.json();
    await db().prepare(`INSERT INTO player_account_links(player_id,account_type,account_id,created_at) VALUES(?,'member',?,?)`)
      .bind(id, "moderator", now).run();
    const response = await players.GET(request("GET", undefined, true));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    const player = data.players.find(item => item.id === id);
    assert.equal(player.accountLinked, true);
    assert.equal(player.secondaryPosition, "Defesa");
    assert.equal(playerOverall(player, data.config), 4.1);
    assert.equal(playerCardTier(4.1, data.config), "legendary");
    const edited = await players.PUT(request("PUT", { ...player, active: false, expectedUpdatedAt: player.updatedAt }));
    assert.equal(edited.status, 200);
    const stale = await players.PUT(request("PUT", { ...player, displayName: "Alteração antiga", expectedUpdatedAt: player.updatedAt }));
    assert.equal(stale.status, 409);
    const stored = await db().prepare("SELECT display_name,active FROM players WHERE id=?").bind(id).first();
    assert.equal(stored.display_name, "Rafa");
    assert.equal(Number(stored.active), 0);
  } finally {
    bindings.DB.close();
    await rm(directory, { recursive: true, force: true });
  }
});
