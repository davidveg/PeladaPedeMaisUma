import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSelfhostBindings } from "../server/selfhost-runtime.mjs";

registerHooks({ resolve(specifier, context, nextResolve) { try { return nextResolve(specifier, context); } catch (error) { if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context); throw error; } } });
const [{ setRuntimeBindings }, database, financeRoute, playersRoute, financeService] = await Promise.all([
  import("../lib/runtime-bindings.ts"), import("../lib/database.ts"), import("../app/api/finance/route.ts"), import("../app/api/players/route.ts"), import("../lib/finance-service.ts"),
]);
const { db, ensureDb, hashPassword } = database;

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "ppm-finance-")), bindings = await createSelfhostBindings(directory);
  setRuntimeBindings({ ...bindings, APP_BASE_URL: "https://pelada.example" });
  await ensureDb();
  await db().prepare(`DELETE FROM players`).run();
  const now = new Date().toISOString(), adminId = "finance-admin", playerA = "finance-player-a", playerB = "finance-player-b", memberId = "finance-member";
  await db().batch([
    db().prepare(`INSERT INTO administrators (id,email,password_hash,active,must_change_password,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`).bind(adminId, "finance-admin@example.com", await hashPassword("finance-password"), 1, 0, now, now),
    db().prepare(`INSERT INTO sessions (id,administrator_id,expires_at,created_at) VALUES (?,?,?,?)`).bind("finance-admin-session", adminId, "2099-01-01T00:00:00.000Z", now),
    db().prepare(`INSERT INTO players (id,full_name,display_name,aliases,type,primary_position,speed,skill,marking,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(playerA, "Jogador A", "Jogador A", "[]", "monthly", "Defesa", 3, 3, 3, 1, now, now),
    db().prepare(`INSERT INTO players (id,full_name,display_name,aliases,type,primary_position,speed,skill,marking,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(playerB, "Jogador B", "Jogador B", "[]", "monthly", "Ataque", 3, 3, 3, 1, now, now),
    db().prepare(`INSERT INTO member_accounts (id,email,password_hash,active,created_at,updated_at) VALUES (?,?,?,?,?,?)`).bind(memberId, "finance-member@example.com", await hashPassword("member-password"), 1, now, now),
    db().prepare(`INSERT INTO member_sessions (id,member_account_id,expires_at,created_at) VALUES (?,?,?,?)`).bind("finance-member-session", memberId, "2099-01-01T00:00:00.000Z", now),
    db().prepare(`INSERT INTO player_account_links (player_id,account_type,account_id,created_at) VALUES (?,?,?,?)`).bind(playerA, "member", memberId, now),
  ]);
  return { directory, bindings, adminId, playerA, playerB, cleanup: async () => { bindings.DB.close(); setRuntimeBindings(undefined); await rm(directory, { recursive: true, force: true }); } };
}

test("gera mensalidades com valor personalizado e impede competência duplicada", async () => {
  const f = await fixture();
  try {
    await Promise.all([
      db().prepare(`UPDATE players SET display_name='Zulu' WHERE id=?`).bind(f.playerA).run(),
      db().prepare(`UPDATE players SET display_name='Álvaro' WHERE id=?`).bind(f.playerB).run(),
    ]);
    assert.equal((await post({ action: "save-settings", defaultMonthlyFeeCents: 10000, defaultDueDay: 10, openingBalanceCents: 35000, initialCompetence: "2026-08", pixKey: "financeiro@example.com", players: [{ playerId: f.playerA, monthlyEnabled: true, customMonthlyFeeCents: null }, { playerId: f.playerB, monthlyEnabled: true, customMonthlyFeeCents: 8000 }] })).status, 200);
    const generated = await post({ action: "generate-monthly", competence: "2026-08" });
    assert.equal(generated.status, 200); assert.equal((await generated.json()).created, 2);
    const charges = await db().prepare(`SELECT player_id,amount_cents,due_date,status FROM financial_charges ORDER BY player_id`).all();
    assert.deepEqual(charges.results.map(row => ({ ...row })), [
      { player_id: f.playerA, amount_cents: 10000, due_date: "2026-08-10", status: "PENDING" },
      { player_id: f.playerB, amount_cents: 8000, due_date: "2026-08-10", status: "PENDING" },
    ]);
    const view = await get("2026-08");
    assert.equal(view.settings.pixKey, "financeiro@example.com");
    assert.deepEqual(view.charges.map(item => item.playerName), ["Álvaro", "Zulu"]);
    assert.deepEqual(view.players.slice(0, 2).map(item => item.displayName), ["Álvaro", "Zulu"]);
    assert.equal((await post({ action: "generate-monthly", competence: "2026-08" })).status, 409);
  } finally { await f.cleanup(); }
});

test("propaga novos valores somente para mensalidades abertas sem pagamento", async () => {
  const f = await fixture();
  try {
    const initialSettings = {
      action: "save-settings", defaultMonthlyFeeCents: 10000, defaultDueDay: 10, openingBalanceCents: 0, initialCompetence: "2026-08",
      players: [{ playerId: f.playerA, monthlyEnabled: true, customMonthlyFeeCents: null }, { playerId: f.playerB, monthlyEnabled: true, customMonthlyFeeCents: 8000 }],
    };
    await post(initialSettings);
    for (const competence of ["2026-08", "2026-09", "2026-10", "2026-11"]) await post({ action: "generate-monthly", competence });

    const augustA = await db().prepare(`SELECT id FROM financial_charges WHERE player_id=? AND competence='2026-08'`).bind(f.playerA).first("id");
    const septemberB = await db().prepare(`SELECT id FROM financial_charges WHERE player_id=? AND competence='2026-09'`).bind(f.playerB).first("id");
    await post({ action: "register-payment", chargeId: augustA, amountCents: 10000, paidAt: "2026-08-10", method: "PIX", idempotencyKey: "paid-charge-history" });
    await post({ action: "register-payment", chargeId: septemberB, amountCents: 1000, paidAt: "2026-09-10", method: "PIX", idempotencyKey: "partial-charge-history" });
    await post({ action: "close-month", competence: "2026-10" });

    const response = await post({
      ...initialSettings, defaultMonthlyFeeCents: 9000,
      players: [{ playerId: f.playerA, monthlyEnabled: true, customMonthlyFeeCents: null }, { playerId: f.playerB, monthlyEnabled: true, customMonthlyFeeCents: 6000 }],
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).updatedPendingCharges, 4);

    const charges = await db().prepare(`SELECT player_id,competence,amount_cents,status FROM financial_charges ORDER BY competence,player_id`).all();
    assert.deepEqual(charges.results.map(row => ({ ...row })), [
      { player_id: f.playerA, competence: "2026-08", amount_cents: 10000, status: "PAID" },
      { player_id: f.playerB, competence: "2026-08", amount_cents: 6000, status: "PENDING" },
      { player_id: f.playerA, competence: "2026-09", amount_cents: 9000, status: "PENDING" },
      { player_id: f.playerB, competence: "2026-09", amount_cents: 8000, status: "PENDING" },
      { player_id: f.playerA, competence: "2026-10", amount_cents: 10000, status: "PENDING" },
      { player_id: f.playerB, competence: "2026-10", amount_cents: 8000, status: "PENDING" },
      { player_id: f.playerA, competence: "2026-11", amount_cents: 9000, status: "PENDING" },
      { player_id: f.playerB, competence: "2026-11", amount_cents: 6000, status: "PENDING" },
    ]);
    assert.equal(await db().prepare(`SELECT amount_cents FROM financial_payments WHERE charge_id=? AND status='COMPLETED'`).bind(augustA).first("amount_cents"), 10000);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_MONTHLY_CHARGE_AMOUNT_UPDATED'`).first("total"), 4);
  } finally { await f.cleanup(); }
});

test("inclui novo mensalista nas competências atual e futuras que já foram geradas", async () => {
  const f = await fixture();
  try {
    const current = financeService.currentCompetence(), previous = shiftCompetence(current, -1), next = shiftCompetence(current, 1), closedFuture = shiftCompetence(current, 2), later = shiftCompetence(current, 3);
    await db().prepare(`UPDATE players SET type='guest' WHERE id=?`).bind(f.playerB).run();
    await post({
      action: "save-settings", defaultMonthlyFeeCents: 7000, defaultDueDay: 10, openingBalanceCents: 0, initialCompetence: previous,
      players: [{ playerId: f.playerA, monthlyEnabled: true }, { playerId: f.playerB, monthlyEnabled: true }],
    });
    for (const competence of [previous, current, next, closedFuture]) await post({ action: "generate-monthly", competence });
    await post({ action: "close-month", competence: closedFuture });

    const response = await playersRoute.PUT(new Request("https://pelada.example/api/players", {
      method: "PUT", headers: { "content-type": "application/json", cookie: "ppm_session=finance-admin-session" },
      body: JSON.stringify({ id: f.playerB, fullName: "Jogador B", displayName: "Jogador B", type: "monthly", primaryPosition: "Ataque", secondaryPosition: null, speed: 3, skill: 3, marking: 3, tacticalIntelligence: 3, competitiveness: 3, active: true }),
    }));
    assert.equal(response.status, 200);

    let charges = await db().prepare(`SELECT competence,amount_cents,status FROM financial_charges WHERE player_id=? ORDER BY competence`).bind(f.playerB).all();
    assert.deepEqual(charges.results.map(row => ({ ...row })), [
      { competence: current, amount_cents: 7000, status: "PENDING" },
      { competence: next, amount_cents: 7000, status: "PENDING" },
    ]);
    assert.equal(await db().prepare(`SELECT monthly_enabled FROM financial_player_settings WHERE player_id=?`).bind(f.playerB).first("monthly_enabled"), 1);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_MONTHLY_CHARGE_ADDED_FOR_NEW_MONTHLY_PLAYER' AND entity_type='financial_charge'`).first("total"), 2);

    assert.equal((await post({ action: "generate-monthly", competence: later })).status, 200);
    charges = await db().prepare(`SELECT competence FROM financial_charges WHERE player_id=? ORDER BY competence`).bind(f.playerB).all();
    assert.deepEqual(charges.results.map(row => row.competence), [current, next, later]);
  } finally { await f.cleanup(); }
});

test("preserva o histórico e cancela somente mensalidades futuras sem pagamento quando o mensalista volta a convidado", async () => {
  const f = await fixture();
  try {
    const current = financeService.currentCompetence(), next = shiftCompetence(current, 1), paidFuture = shiftCompetence(current, 2), closedFuture = shiftCompetence(current, 3);
    await db().prepare(`UPDATE players SET type='guest' WHERE id=?`).bind(f.playerB).run();
    await post({
      action: "save-settings", defaultMonthlyFeeCents: 7000, defaultDueDay: 10, openingBalanceCents: 0, initialCompetence: current,
      players: [{ playerId: f.playerA, monthlyEnabled: true }, { playerId: f.playerB, monthlyEnabled: true }],
    });
    for (const competence of [current, next, paidFuture, closedFuture]) await post({ action: "generate-monthly", competence });
    await post({ action: "close-month", competence: closedFuture });

    assert.equal((await updatePlayerType(f.playerB, "monthly")).status, 200);
    const paidFutureChargeId = await db().prepare(`SELECT id FROM financial_charges WHERE player_id=? AND competence=?`).bind(f.playerB, paidFuture).first("id");
    assert.equal((await post({ action: "register-payment", chargeId: paidFutureChargeId, amountCents: 1000, paidAt: `${current}-15`, method: "PIX", idempotencyKey: "temporary-monthly-advance" })).status, 200);

    assert.equal((await updatePlayerType(f.playerB, "guest")).status, 200);
    let charges = await db().prepare(`SELECT competence,status,cancellation_reason FROM financial_charges WHERE player_id=? ORDER BY competence`).bind(f.playerB).all();
    assert.deepEqual(charges.results.map(row => ({ ...row })), [
      { competence: current, status: "PENDING", cancellation_reason: null },
      { competence: next, status: "CANCELLED", cancellation_reason: "Jogador voltou a ser convidado" },
      { competence: paidFuture, status: "PENDING", cancellation_reason: null },
    ]);
    assert.equal(await db().prepare(`SELECT amount_cents FROM financial_payments WHERE charge_id=? AND status='COMPLETED'`).bind(paidFutureChargeId).first("amount_cents"), 1000);

    assert.equal((await updatePlayerType(f.playerB, "monthly")).status, 200);
    charges = await db().prepare(`SELECT competence,status,cancellation_reason FROM financial_charges WHERE player_id=? ORDER BY competence`).bind(f.playerB).all();
    assert.deepEqual(charges.results.map(row => ({ ...row })), [
      { competence: current, status: "PENDING", cancellation_reason: null },
      { competence: next, status: "PENDING", cancellation_reason: null },
      { competence: paidFuture, status: "PENDING", cancellation_reason: null },
    ]);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM financial_charges WHERE player_id=? AND competence=?`).bind(f.playerB, next).first("total"), 1);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_MONTHLY_CHARGE_CANCELLED_FOR_FORMER_MONTHLY_PLAYER'`).first("total"), 1);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_MONTHLY_CHARGE_REACTIVATED'`).first("total"), 1);
  } finally { await f.cleanup(); }
});

test("mantém goleiros isentos por padrão e permite incluí-los somente na competência escolhida", async () => {
  const f = await fixture();
  try {
    const now = new Date().toISOString();
    const goalkeeperId = "finance-goalkeeper", casualId = "finance-casual", guestId = "finance-guest";
    await db().batch([
      db().prepare(`INSERT INTO players (id,full_name,display_name,aliases,type,primary_position,speed,skill,marking,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(goalkeeperId, "Goleiro Mensalista", "Goleiro Mensalista", "[]", "goalkeeper", "Goleiro", 3, 3, 3, 1, now, now),
      db().prepare(`INSERT INTO players (id,full_name,display_name,aliases,type,primary_position,speed,skill,marking,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(casualId, "Goleiro Avulso", "Goleiro Avulso", "[]", "casual", "Goleiro", 3, 3, 3, 1, now, now),
      db().prepare(`INSERT INTO players (id,full_name,display_name,aliases,type,primary_position,speed,skill,marking,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(guestId, "Jogador Convidado", "Jogador Convidado", "[]", "guest", "Ataque", 3, 3, 3, 1, now, now),
    ]);
    const saved = await post({
      action: "save-settings", defaultMonthlyFeeCents: 7000, defaultDueDay: 10, openingBalanceCents: 0, initialCompetence: "2026-09",
      players: [
        { playerId: f.playerA, monthlyEnabled: true },
        { playerId: f.playerB, monthlyEnabled: false },
        { playerId: goalkeeperId, monthlyEnabled: true },
        { playerId: casualId, monthlyEnabled: true, customMonthlyFeeCents: 5000 },
        { playerId: guestId, monthlyEnabled: true, customMonthlyFeeCents: 5000 },
      ],
    });
    assert.equal(saved.status, 200);

    const generated = await post({ action: "generate-monthly", competence: "2026-09" });
    assert.equal(generated.status, 200);
    assert.equal((await generated.json()).created, 1);
    const defaultCharges = await db().prepare(`SELECT p.type FROM financial_charges c JOIN players p ON p.id=c.player_id WHERE c.competence='2026-09' ORDER BY p.type`).all();
    assert.deepEqual(defaultCharges.results.map(row => row.type), ["monthly"]);

    const addedGoalkeepers = await post({ action: "generate-monthly", competence: "2026-09", includeGoalkeepers: true, goalkeepersOnly: true });
    assert.equal(addedGoalkeepers.status, 200);
    assert.equal((await addedGoalkeepers.json()).created, 1);
    const septemberCharges = await db().prepare(`SELECT p.type,c.amount_cents FROM financial_charges c JOIN players p ON p.id=c.player_id WHERE c.competence='2026-09' ORDER BY p.type`).all();
    assert.deepEqual(septemberCharges.results.map(row => ({ ...row })), [
      { type: "goalkeeper", amount_cents: 7000 },
      { type: "monthly", amount_cents: 7000 },
    ]);
    assert.equal((await post({ action: "generate-monthly", competence: "2026-09", includeGoalkeepers: true, goalkeepersOnly: true })).status, 409);

    const generatedWithGoalkeepers = await post({ action: "generate-monthly", competence: "2026-10", includeGoalkeepers: true });
    assert.equal(generatedWithGoalkeepers.status, 200);
    assert.equal((await generatedWithGoalkeepers.json()).created, 2);
    const octoberCharges = await db().prepare(`SELECT p.type FROM financial_charges c JOIN players p ON p.id=c.player_id WHERE c.competence='2026-10' ORDER BY p.type`).all();
    assert.deepEqual(octoberCharges.results.map(row => row.type), ["goalkeeper", "monthly"]);

    const view = await get("2026-09");
    assert.equal(view.charges.find(charge => charge.playerId === goalkeeperId).playerType, "goalkeeper");
    assert.equal(view.players.find(player => player.id === casualId).monthlyEnabled, false);
    assert.equal(view.players.find(player => player.id === guestId).monthlyEnabled, false);
    const excludedSettings = await db().prepare(`SELECT player_id,monthly_enabled,custom_monthly_fee_cents FROM financial_player_settings WHERE player_id IN (?,?) ORDER BY player_id`).bind(casualId, guestId).all();
    assert.deepEqual(excludedSettings.results.map(row => ({ ...row })), [
      { player_id: casualId, monthly_enabled: 0, custom_monthly_fee_cents: null },
      { player_id: guestId, monthly_enabled: 0, custom_monthly_fee_cents: null },
    ]);
    await db().prepare(`UPDATE financial_player_settings SET monthly_enabled=1,custom_monthly_fee_cents=5000 WHERE player_id=?`).bind(casualId).run();
    const legacyView = await get("2026-09");
    assert.equal(legacyView.players.find(player => player.id === casualId).monthlyEnabled, false);
    assert.equal(legacyView.players.find(player => player.id === casualId).customMonthlyFeeCents, null);
  } finally { await f.cleanup(); }
});

test("módulo desativado bloqueia consultas e operações sem alterar os dados", async () => {
  const f = await fixture();
  try {
    await db().prepare("UPDATE instance_configuration SET finance_enabled=0 WHERE id=1").run();
    const getResponse = await financeRoute.GET(new Request("https://pelada.example/api/finance?competence=2026-08", { headers: { cookie: "ppm_session=finance-admin-session" } }));
    assert.equal(getResponse.status, 404);
    assert.match((await getResponse.json()).error, /desativado/);
    const postResponse = await post({ action: "create-expense", description: "Não deve entrar", category: "OTHER", amountCents: 1000, competence: "2026-08", dueDate: "2026-08-10" });
    assert.equal(postResponse.status, 404);
    assert.equal(await db().prepare("SELECT COUNT(*) total FROM financial_expenses").first("total"), 0);
  } finally { await f.cleanup(); }
});

test("pagamento parcial, integral e idempotente atualiza cobrança, caixa e valores a receber", async () => {
  const f = await fixture();
  try {
    await post({ action: "save-settings", defaultMonthlyFeeCents: 10000, defaultDueDay: 10, openingBalanceCents: 5000, initialCompetence: "2026-08", players: [{ playerId: f.playerA, monthlyEnabled: true }, { playerId: f.playerB, monthlyEnabled: false }] });
    await post({ action: "generate-monthly", competence: "2026-08" });
    const chargeId = await db().prepare(`SELECT id FROM financial_charges WHERE player_id=?`).bind(f.playerA).first("id");
    const partialBody = { action: "register-payment", chargeId, amountCents: 6000, paidAt: "2026-08-10", method: "PIX", notes: "Parcial", idempotencyKey: "payment-partial-key" };
    assert.equal((await post(partialBody)).status, 200); assert.equal((await post(partialBody)).status, 200);
    let view = await get("2026-08");
    assert.equal(view.charges[0].paidCents, 6000); assert.equal(view.charges[0].remainingCents, 4000); assert.equal(view.charges[0].storedStatus, "PENDING");
    assert.equal(view.summary.currentBalanceCents, 11000); assert.equal(view.summary.receivableCents, 4000);
    assert.equal((await post({ action: "register-payment", chargeId, amountCents: 4000, paidAt: "2026-08-12", method: "CASH", idempotencyKey: "payment-final-key" })).status, 200);
    view = await get("2026-08");
    assert.equal(view.charges[0].storedStatus, "PAID"); assert.equal(view.summary.currentBalanceCents, 15000); assert.equal(view.summary.receivableCents, 0); assert.equal(view.summary.incomeCents, 10000);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM financial_movements`).first("total"), 2);
    assert.equal((await post({ action: "register-payment", chargeId, amountCents: -1, paidAt: "2026-08-12", method: "PIX", idempotencyKey: "negative-payment" })).status, 400);
  } finally { await f.cleanup(); }
});

test("despesas pontuais e recorrentes preservam histórico, saldo, idempotência e estorno", async () => {
  const f = await fixture();
  try {
    await post({ action: "save-settings", defaultMonthlyFeeCents: 10000, defaultDueDay: 10, openingBalanceCents: 200000, players: [] });
    assert.equal((await post({ action: "create-expense", description: "Água", category: "WATER", amountCents: 5000, competence: "2026-08", dueDate: "2026-08-08", supplier: "Mercado" })).status, 200);
    assert.equal((await post({ action: "create-recurring-expense", description: "Campo", category: "FIELD", amountCents: 120000, dueDay: 5, supplier: "Arena" })).status, 200);
    await db().prepare(`UPDATE financial_recurring_expenses SET created_at='2026-08-01T12:00:00.000Z' WHERE description='Campo'`).run();
    assert.equal((await post({ action: "generate-recurring-expenses", competence: "2026-08" })).status, 200);
    const repeatedGeneration = await post({ action: "generate-recurring-expenses", competence: "2026-08" });
    assert.equal(repeatedGeneration.status, 200);
    assert.equal((await repeatedGeneration.json()).created, 0);
    const waterId = await db().prepare(`SELECT id FROM financial_expenses WHERE description='Água'`).first("id");
    const payBody = { action: "pay-expense", expenseId: waterId, paidAt: "2026-08-08", method: "TRANSFER", idempotencyKey: "expense-water-payment" };
    assert.equal((await post(payBody)).status, 200); assert.equal((await post(payBody)).status, 200);
    let view = await get("2026-08"); assert.equal(view.summary.expenseCents, 5000); assert.equal(view.summary.currentBalanceCents, 195000); assert.equal(view.summary.payableCents, 120000);
    assert.equal((await post({ action: "reverse-expense-payment", expenseId: waterId, reason: "Pagamento lançado na conta errada" })).status, 200);
    view = await get("2026-08"); assert.equal(view.summary.expenseCents, 0); assert.equal(view.summary.currentBalanceCents, 200000); assert.equal(view.summary.payableCents, 125000);
    assert.equal((await post(payBody)).status, 200); assert.equal((await get("2026-08")).summary.expenseCents, 0);
  } finally { await f.cleanup(); }
});

test("gera recorrências automaticamente, completa apenas faltantes e permite cancelar a configuração", async () => {
  const f = await fixture();
  try {
    const startsAt = financeService.currentCompetence(), previous = shiftCompetence(startsAt, -1), next = shiftCompetence(startsAt, 1), later = shiftCompetence(startsAt, 2);
    const created = await post({ action: "create-recurring-expense", description: "Campo", category: "FIELD", amountCents: 120000, dueDay: 5, supplier: "Arena", competence: previous });
    assert.equal(created.status, 200);
    const recurringExpenseId = (await created.json()).id;
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM financial_expenses WHERE recurring_expense_id=? AND competence=?`).bind(recurringExpenseId, previous).first("total"), 0);

    const second = await post({ action: "create-recurring-expense", description: "Arbitragem", category: "REFEREE", amountCents: 20000, dueDay: 31 });
    assert.equal(second.status, 200);
    const current = await get(startsAt);
    assert.deepEqual(current.expenses.map(item => item.description).sort(), ["Arbitragem", "Campo"]);
    assert.equal(current.recurringExpenses.find(item => item.id === recurringExpenseId).createdAt.length > 0, true);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM financial_expenses WHERE competence=? AND description='Campo'`).bind(startsAt).first("total"), 1);

    const generatedFuture = await get(next);
    assert.deepEqual(generatedFuture.expenses.map(item => item.description).sort(), ["Arbitragem", "Campo"]);
    const cancelled = await post({ action: "cancel-recurring-expense", recurringExpenseId });
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).cancelledFutureExpenses, 1);
    const future = await get(next);
    assert.deepEqual(future.expenses.map(item => ({ description: item.description, status: item.storedStatus })), [
      { description: "Campo", status: "CANCELLED" }, { description: "Arbitragem", status: "PENDING" },
    ]);
    assert.equal(future.recurringExpenses.find(item => item.id === recurringExpenseId).active, false);
    const laterView = await get(later);
    assert.deepEqual(laterView.expenses.map(item => item.description), ["Arbitragem"]);
    assert.equal((await get(startsAt)).expenses.find(item => item.description === "Campo").storedStatus, "PENDING");
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_RECURRING_EXPENSE_CANCELLED'`).first("total"), 1);
  } finally { await f.cleanup(); }
});

test("permissões mantêm jogador no próprio histórico e isolam outro escopo", async () => {
  const f = await fixture();
  try {
    const now = new Date().toISOString();
    await db().batch([
      db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES ('own-charge','instance:1',?,'OTHER','Própria','OTHER',2500,'2026-08','2026-08-10','PENDING',?,?,?)`).bind(f.playerA, f.adminId, now, now),
      db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES ('other-player-charge','instance:1',?,'OTHER','Outro jogador','OTHER',3000,'2026-08','2026-08-10','PENDING',?,?,?)`).bind(f.playerB, f.adminId, now, now),
      db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES ('other-scope-charge','instance:2',?,'OTHER','Outra pelada','OTHER',9000,'2026-08','2026-08-10','PENDING',?,?,?)`).bind(f.playerA, f.adminId, now, now),
    ]);
    const response = await financeRoute.GET(new Request("https://pelada.example/api/finance?competence=2026-08", { headers: { cookie: "ppm_member_session=finance-member-session" } }));
    assert.equal(response.status, 200); const body = await response.json(); assert.deepEqual(body.charges.map(item => item.id), ["own-charge"]); assert.equal(body.totalPendingCents, 2500);
    assert.equal((await financeRoute.POST(request({ action: "create-expense", description: "Ataque", category: "OTHER", amountCents: 100, competence: "2026-08", dueDate: "2026-08-10" }, "ppm_member_session=finance-member-session"))).status, 403);
  } finally { await f.cleanup(); }
});

test("moderador financeiro administra o módulo sem perder a privacidade da visão própria", async () => {
  const f = await fixture();
  try {
    const now = new Date().toISOString();
    await db().batch([
      db().prepare(`UPDATE member_accounts SET role='moderator',updated_at=? WHERE id='finance-member'`).bind(now),
      db().prepare(`INSERT INTO moderator_permissions (member_account_id,permission,enabled,updated_at,updated_by_administrator_id) VALUES ('finance-member','FINANCE_MANAGE',1,?,?)`).bind(now, f.adminId),
      db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES ('moderator-own-charge','instance:1',?,'OTHER','Própria','OTHER',2500,'2026-08','2026-08-10','PENDING',?,?,?)`).bind(f.playerA, f.adminId, now, now),
      db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES ('moderator-other-charge','instance:1',?,'OTHER','Outro jogador','OTHER',3000,'2026-08','2026-08-10','PENDING',?,?,?)`).bind(f.playerB, f.adminId, now, now),
    ]);
    const cookie = "ppm_member_session=finance-member-session";
    const managementResponse = await financeRoute.GET(new Request("https://pelada.example/api/finance?competence=2026-08", { headers: { cookie } }));
    assert.equal(managementResponse.status, 200);
    const management = await managementResponse.json();
    assert.equal(management.viewer.canManage, true);
    assert.deepEqual(management.charges.map(item => item.id).sort(), ["moderator-other-charge", "moderator-own-charge"]);
    assert.equal((await financeRoute.POST(request({ action: "create-expense", description: "Despesa do moderador", category: "OTHER", amountCents: 1500, competence: "2026-08", dueDate: "2026-08-20" }, cookie))).status, 200);

    const selfResponse = await financeRoute.GET(new Request("https://pelada.example/api/finance?competence=2026-08&view=self", { headers: { cookie } }));
    assert.equal(selfResponse.status, 200);
    const self = await selfResponse.json();
    assert.deepEqual(self.charges.map(item => item.id), ["moderator-own-charge"]);

    await db().prepare(`DELETE FROM moderator_permissions WHERE member_account_id='finance-member' AND permission='FINANCE_MANAGE'`).run();
    assert.equal((await financeRoute.POST(request({ action: "create-expense", description: "Sem acesso", category: "OTHER", amountCents: 1500, competence: "2026-08", dueDate: "2026-08-20" }, cookie))).status, 403);
    const restricted = await financeRoute.GET(new Request("https://pelada.example/api/finance?competence=2026-08", { headers: { cookie } }));
    assert.equal(restricted.status, 200);
    assert.deepEqual((await restricted.json()).charges.map(item => item.id), ["moderator-own-charge"]);
  } finally { await f.cleanup(); }
});

test("competência fechada bloqueia alterações e pode ser reaberta com auditoria", async () => {
  const f = await fixture();
  try {
    await post({ action: "save-settings", defaultMonthlyFeeCents: 8000, defaultDueDay: 10, openingBalanceCents: 0, initialCompetence: "2026-08", players: [{ playerId: f.playerA, monthlyEnabled: true }, { playerId: f.playerB, monthlyEnabled: false }] });
    await post({ action: "generate-monthly", competence: "2026-08" });
    const chargeId = await db().prepare(`SELECT id FROM financial_charges WHERE player_id=?`).bind(f.playerA).first("id");
    assert.equal((await post({ action: "close-month", competence: "2026-08" })).status, 200);

    const blockedPayment = await post({ action: "register-payment", chargeId, amountCents: 8000, paidAt: "2026-08-25", method: "PIX", idempotencyKey: "closed-month-payment" });
    assert.equal(blockedPayment.status, 409);
    assert.match((await blockedPayment.json()).error, /está fechada/);
    assert.equal((await post({ action: "create-expense", description: "Despesa tardia", category: "OTHER", amountCents: 1000, competence: "2026-08", dueDate: "2026-08-25" })).status, 409);
    assert.equal((await post({ action: "save-settings", defaultMonthlyFeeCents: 8000, defaultDueDay: 10, openingBalanceCents: 1000, initialCompetence: "2026-08", players: [] })).status, 409);

    assert.equal((await post({ action: "reopen-month", competence: "2026-08" })).status, 200);
    assert.equal((await post({ action: "register-payment", chargeId, amountCents: 8000, paidAt: "2026-08-25", method: "PIX", idempotencyKey: "reopened-month-payment" })).status, 200);
    assert.equal((await post({ action: "close-month", competence: "2026-08" })).status, 200);
    const view = await get("2026-08");
    assert.equal(view.closure.isOutdated, false);
    assert.equal(view.closure.summary.incomeCents, 8000);
    assert.equal(view.closure.summary.currentBalanceCents, view.summary.currentBalanceCents);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action='FINANCIAL_MONTH_REOPENED'`).first("total"), 1);
  } finally { await f.cleanup(); }
});

test("fechamento legado divergente é identificado para correção", async () => {
  const f = await fixture();
  try {
    await post({ action: "close-month", competence: "2026-08" });
    const now = new Date().toISOString();
    await db().prepare(`INSERT INTO financial_movements (id,scope_id,direction,category,description,amount_cents,occurred_at,method,status,created_by_administrator_id,created_at) VALUES ('legacy-late-entry','instance:1','IN','OTHER','Lançamento posterior',40000,'2026-08-25T12:00:00.000Z','PIX','ACTIVE',?,?)`).bind(f.adminId, now).run();
    const view = await get("2026-08");
    assert.equal(view.closure.isOutdated, true);
    assert.equal(view.closure.summary.incomeCents, 0);
    assert.equal(view.closure.liveSummary.incomeCents, 40000);
  } finally { await f.cleanup(); }
});

test("cancelamento exige estorno, mantém auditoria e fechamento mensal é idempotente", async () => {
  const f = await fixture();
  try {
    await post({ action: "create-charge", type: "OTHER", playerId: f.playerA, description: "Contribuição", category: "EXTRA", amountCents: 10000, competence: "2026-08", dueDate: "2026-08-10" });
    const chargeId = await db().prepare(`SELECT id FROM financial_charges`).first("id");
    await post({ action: "register-payment", chargeId, amountCents: 10000, paidAt: "2026-08-10", method: "PIX", idempotencyKey: "cancel-test-payment" });
    assert.equal((await post({ action: "cancel-charge", chargeId, reason: "Correção" })).status, 409);
    const paymentId = await db().prepare(`SELECT id FROM financial_payments`).first("id");
    assert.equal((await post({ action: "reverse-payment", paymentId, reason: "Pagamento incorreto" })).status, 200);
    assert.equal((await post({ action: "cancel-charge", chargeId, reason: "Cobrança indevida" })).status, 200);
    assert.equal(await db().prepare(`SELECT status FROM financial_charges WHERE id=?`).bind(chargeId).first("status"), "CANCELLED");
    assert.equal(await db().prepare(`SELECT status FROM financial_movements WHERE payment_id=?`).bind(paymentId).first("status"), "REVERSED");
    assert.equal((await post({ action: "close-month", competence: "2026-08" })).status, 200); assert.equal((await post({ action: "close-month", competence: "2026-08" })).status, 200);
    assert.equal(await db().prepare(`SELECT COUNT(*) total FROM financial_monthly_closures`).first("total"), 1);
    assert.ok(Number(await db().prepare(`SELECT COUNT(*) total FROM audit_logs WHERE action LIKE 'FINANCIAL_%'`).first("total")) >= 4);
  } finally { await f.cleanup(); }
});

function request(body, cookie = "ppm_session=finance-admin-session") { return new Request("https://pelada.example/api/finance", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) }); }
function post(body) { return financeRoute.POST(request(body)); }
async function get(competence) { const response = await financeRoute.GET(new Request(`https://pelada.example/api/finance?competence=${competence}`, { headers: { cookie: "ppm_session=finance-admin-session" } })); assert.equal(response.status, 200); return response.json(); }
function shiftCompetence(competence, delta) { const [year, month] = competence.split("-").map(Number); return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7); }
function updatePlayerType(id, type) { return playersRoute.PUT(new Request("https://pelada.example/api/players", { method: "PUT", headers: { "content-type": "application/json", cookie: "ppm_session=finance-admin-session" }, body: JSON.stringify({ id, fullName: "Jogador B", displayName: "Jogador B", type, primaryPosition: "Ataque", secondaryPosition: null, speed: 3, skill: 3, marking: 3, tacticalIntelligence: 3, competitiveness: 3, active: true }) })); }

test("pagamentos concorrentes pelo app e site preservam o saldo e permitem repetir a mesma operação", async () => {
  const f = await fixture();
  try {
    const { createMobileSession } = await import("../lib/mobile-auth.ts");
    const { accessToken } = await createMobileSession({ id: f.adminId, accountType: "administrator" });
    const sendMobile = body => financeRoute.POST(new Request("https://pelada.example/api/finance", {
      method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    const { id: chargeId } = await (await post({
      action: "create-charge", type: "OTHER", description: "Cobrança concorrente", amountCents: 10000, competence: "2026-08", dueDate: "2026-08-10",
    })).json();
    const first = { action: "register-payment", chargeId, amountCents: 2000, expectedRemainingCents: 10000, paidAt: "2026-08-10", method: "PIX", idempotencyKey: "concurrent-first" };
    const second = { ...first, idempotencyKey: "concurrent-second" };
    const responses = await Promise.all([post(first), sendMobile(second)]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
    const winner = responses[0].ok ? first : second;
    const replay = await sendMobile(winner);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).idempotent, true);
    assert.equal((await post({ ...winner, amountCents: 3000 })).status, 409);
    let view = await get("2026-08");
    assert.equal(view.charges[0].remainingCents, 8000);
    assert.equal(view.summary.incomeCents, 2000);
    assert.equal(view.movements.length, 1);

    // Older clients can omit the expected balance. The transaction still enforces the actual balance.
    const last = { ...first, amountCents: 6000, expectedRemainingCents: undefined, idempotencyKey: "concurrent-final-one" };
    const final = await Promise.all([post(last), sendMobile({ ...last, idempotencyKey: "concurrent-final-two" })]);
    assert.deepEqual(final.map(response => response.status).sort(), [200, 409]);
    view = await get("2026-08");
    assert.equal(view.charges[0].remainingCents, 2000);
    assert.equal(view.summary.incomeCents, 8000);
    assert.equal(view.movements.length, 2);
  } finally { await f.cleanup(); }
});

test("o fechamento impede um pagamento validado antes de o mês fechar", async () => {
  const f = await fixture();
  const originalBatch = f.bindings.DB.batch.bind(f.bindings.DB);
  try {
    const { id } = await (await post({
      action: "create-charge", type: "OTHER", description: "Cobrança", amountCents: 10000, competence: "2026-08", dueDate: "2026-08-10",
    })).json();
    let closed = false;
    f.bindings.DB.batch = async statements => {
      if (!closed && statements.some(statement => statement.sql.includes("INSERT INTO financial_payments"))) {
        closed = true;
        assert.equal((await post({ action: "close-month", competence: "2026-09" })).status, 200);
      }
      return originalBatch(statements);
    };
    const response = await post({
      action: "register-payment", chargeId: id, amountCents: 10000, paidAt: "2026-09-10", method: "PIX", idempotencyKey: "closing-concurrent-payment",
    });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /fechada/);
    assert.equal((await get("2026-08")).charges[0].remainingCents, 10000);
    const september = await get("2026-09");
    assert.equal(september.movements.length, 0);
    assert.equal(september.closure.isOutdated, false);
  } finally { f.bindings.DB.batch = originalBatch; await f.cleanup(); }
});

test("o fechamento pede nova revisão se um lançamento mudar durante o cálculo", async () => {
  const f = await fixture();
  const originalBatch = f.bindings.DB.batch.bind(f.bindings.DB);
  try {
    const reviewed = (await get("2026-08")).summary;
    let inserted = false;
    f.bindings.DB.batch = async statements => {
      if (!inserted && statements.some(statement => statement.sql.includes("INSERT INTO financial_monthly_closures"))) {
        inserted = true;
        assert.equal((await post({
          action: "create-expense", description: "Campo", category: "FIELD", amountCents: 15000, competence: "2026-08", dueDate: "2026-08-05",
        })).status, 200);
      }
      return originalBatch(statements);
    };
    assert.equal((await post({ action: "close-month", competence: "2026-08" })).status, 409);
    assert.equal((await get("2026-08")).closure, null);
    assert.equal((await post({ action: "close-month", competence: "2026-08", expectedSummary: reviewed, expectedMonthlyPlayers: 0 })).status, 409);
    const updated = (await get("2026-08")).summary;
    assert.equal((await post({ action: "close-month", competence: "2026-08", expectedSummary: updated, expectedMonthlyPlayers: 0 })).status, 200);
    assert.equal((await get("2026-08")).closure.summary.payableCents, 15000);
  } finally { f.bindings.DB.batch = originalBatch; await f.cleanup(); }
});

test("uma tentativa antiga de pagar despesa continua idempotente após novos pagamentos e estornos", async () => {
  const f = await fixture();
  try {
    const { id: expenseId } = await (await post({
      action: "create-expense", description: "Campo", category: "FIELD", amountCents: 15000, competence: "2026-08", dueDate: "2026-08-05",
    })).json();
    const pay = { action: "pay-expense", expenseId, paidAt: "2026-08-05", method: "PIX", idempotencyKey: "expense-payment-first" };
    const reverse = { action: "reverse-expense-payment", expenseId, reason: "Correção de lançamento" };
    assert.equal((await post(pay)).status, 200);
    const first = (await get("2026-08")).movements.find(row => row.status === "ACTIVE");
    assert.equal((await post({ ...reverse, movementId: first.id })).status, 200);
    assert.equal((await post({ ...pay, idempotencyKey: "expense-payment-second" })).status, 200);
    assert.equal((await post({ ...reverse, movementId: first.id })).status, 409);
    assert.equal((await post(reverse)).status, 200);
    const replay = await post(pay);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).idempotent, true);
    assert.equal((await get("2026-08")).summary.expenseCents, 0);
  } finally { await f.cleanup(); }
});

test("a migração preserva o identificador e a última chave de pagamentos de despesas existentes", async () => {
  const f = await fixture();
  try {
    const { id: expenseId } = await (await post({
      action: "create-expense", description: "Despesa existente", category: "FIELD", amountCents: 15000, competence: "2026-08", dueDate: "2026-08-05",
    })).json();
    const pay = { action: "pay-expense", expenseId, paidAt: "2026-08-05", method: "PIX", idempotencyKey: "legacy-expense-payment" };
    assert.equal((await post(pay)).status, 200);
    const [movement] = (await get("2026-08")).movements;
    await db().exec(`DROP INDEX financial_movement_expense_operation_unique;
      ALTER TABLE financial_movements DROP COLUMN payment_idempotency_key;
      DROP TABLE financial_write_checks;`);
    await db().exec(await readFile(new URL("../drizzle/0064_financial_write_checks.sql", import.meta.url), "utf8"));
    assert.equal(await db().prepare("SELECT payment_idempotency_key FROM financial_movements WHERE id=?").bind(movement.id).first("payment_idempotency_key"), pay.idempotencyKey);
    const reverse = { action: "reverse-expense-payment", expenseId, reason: "Corrigir lançamento" };
    assert.equal((await post({ ...reverse, movementId: movement.id })).status, 200);
    assert.equal((await post({ ...pay, idempotencyKey: "new-expense-payment" })).status, 200);
    assert.equal((await post(reverse)).status, 200);
    assert.equal((await (await post(pay)).json()).idempotent, true);
    assert.equal((await get("2026-08")).summary.expenseCents, 0);
  } finally { await f.cleanup(); }
});

test("o mesmo Bearer perde acesso de gestão assim que a permissão é revogada", async () => {
  const f = await fixture();
  try {
    const { createMobileSession } = await import("../lib/mobile-auth.ts");
    const now = new Date().toISOString();
    await db().batch([
      db().prepare("UPDATE member_accounts SET role='moderator' WHERE id='finance-member'"),
      db().prepare("INSERT INTO moderator_permissions (member_account_id,permission,enabled,updated_at,updated_by_administrator_id) VALUES ('finance-member','FINANCE_MANAGE',1,?,?)").bind(now, f.adminId),
    ]);
    const { accessToken } = await createMobileSession({ id: "finance-member", accountType: "member" });
    const url = "https://pelada.example/api/finance?competence=2026-08";
    const headers = { authorization: `Bearer ${accessToken}`, "content-type": "application/json" };
    const query = () => financeRoute.GET(new Request(url, { headers }));
    const close = () => financeRoute.POST(new Request(url, { method: "POST", headers, body: JSON.stringify({ action: "close-month", competence: "2026-08" }) }));
    assert.equal((await (await query()).json()).viewer.canManage, true);
    assert.equal((await close()).status, 200);
    await db().prepare("DELETE FROM moderator_permissions WHERE member_account_id='finance-member'").run();
    assert.equal((await close()).status, 403);
    const own = await (await query()).json();
    assert.equal(own.viewer.playerId, f.playerA);
    assert.equal(own.summary, undefined);
    assert.equal(own.movements, undefined);
    const mixed = await financeRoute.POST(new Request(url, {
      method: "POST", headers: { ...headers, cookie: "ppm_session=finance-admin-session" },
      body: JSON.stringify({ action: "reopen-month", competence: "2026-08" }),
    }));
    assert.equal(mixed.status, 403);
    assert.equal((await financeRoute.POST(new Request(url, { method: "POST" }))).status, 401);
  } finally { await f.cleanup(); }
});
