/* Financial domain for the single-pelada instance. Monetary values are integer cents. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { db, ensureDb } from "./database";
import { canHaveMonthlyFee } from "./player-types";

export const FINANCIAL_SCOPE = "instance:1";
export const PAYMENT_METHODS = new Set(["PIX", "CASH", "TRANSFER", "CARD", "OTHER"]);
export const CHARGE_TYPES = new Set(["MONTHLY_FEE", "SINGLE_MATCH", "EXTRA", "OTHER"]);
const EXPENSE_CATEGORIES = new Set(["FIELD", "REFEREE", "WATER", "BALLS", "BIBS", "EQUIPMENT", "SOCIAL", "MAINTENANCE", "OTHER"]);
const EXPENSE_TYPES = new Set(["STANDARD", "GOALKEEPER_SINGLE_MATCH"]);
const TEMPORARY_MONTHLY_CANCELLATION_REASON = "Jogador voltou a ser convidado";
const portugueseNameCollator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

export class FinanceError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export function normalizeCompetence(value: unknown) {
  const competence = String(value || "").trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competence)) throw new FinanceError("Informe uma competência válida no formato AAAA-MM.");
  return competence;
}

export function currentCompetence(now = new Date()) { return now.toISOString().slice(0, 7); }

export function cents(value: unknown, field = "valor", allowZero = false) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0 || (!allowZero && amount === 0)) throw new FinanceError(`Informe um ${field} válido em centavos.`);
  return amount;
}

function signedCents(value: unknown, field = "valor") {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new FinanceError(`Informe um ${field} válido em centavos.`);
  return amount;
}

function text(value: unknown, field: string, max = 300, required = true) {
  const result = String(value || "").trim();
  if ((required && !result) || result.length > max) throw new FinanceError(`Revise o campo ${field}.`);
  return result || null;
}

function dateOnly(value: unknown, field: string) {
  const result = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(new Date(`${result}T12:00:00.000Z`).getTime())) throw new FinanceError(`Informe uma ${field} válida.`);
  return result;
}

function occurredAt(value: unknown, field: string) {
  const raw = String(value || "");
  const date = new Date(raw.length === 10 ? `${raw}T12:00:00.000Z` : raw);
  if (!Number.isFinite(date.getTime())) throw new FinanceError(`Informe uma ${field} válida.`);
  return date.toISOString();
}

function method(value: unknown) {
  const result = String(value || "").toUpperCase();
  if (!PAYMENT_METHODS.has(result)) throw new FinanceError("Selecione um método de pagamento válido.");
  return result;
}

function uniqueKey(value: unknown) {
  const result = String(value || "").trim();
  if (result.length < 8 || result.length > 120) throw new FinanceError("A chave de idempotência é inválida.");
  return result;
}

function dueDateFor(competence: string, dueDay: number) {
  const [year, month] = competence.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${competence}-${String(Math.min(dueDay, lastDay)).padStart(2, "0")}`;
}

function competenceLabel(competence: string) {
  const [year, month] = competence.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function registrationCompetence(createdAt: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).formatToParts(new Date(createdAt));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}`;
}

async function assertCompetencesOpen(...competences: string[]) {
  for (const competence of [...new Set(competences.filter(Boolean))]) {
    const closure = await db().prepare(`SELECT id FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first();
    if (closure) throw new FinanceError(`A competência ${competenceLabel(competence)} está fechada. Reabra o mês antes de alterar seus lançamentos.`, 409);
  }
}

// A failed check aborts the same database batch that writes the ledger and its audit.
// Successful checks insert no rows.
function rejectFinanceWrite(condition: string, ...parameters: (string | number)[]) {
  return db().prepare(`INSERT INTO financial_write_checks (violation) SELECT 1 WHERE ${condition}`).bind(...parameters);
}

function checkOpenCompetences(...values: string[]) {
  const competences = [...new Set(values)];
  return rejectFinanceWrite(`EXISTS (SELECT 1 FROM financial_monthly_closures WHERE scope_id=? AND competence IN (${competences.map(() => "?").join(",")}))`, FINANCIAL_SCOPE, ...competences);
}

function isWriteConflict(error: unknown) {
  return /financial_write_conflict/i.test(String(error));
}

async function writeFinance(statements: Parameters<ReturnType<typeof db>["batch"]>[0], competences: string[] = []) {
  const uniqueCompetences = [...new Set(competences)];
  const checks: D1PreparedStatement[] = [];
  for (let offset = 0; offset < uniqueCompetences.length; offset += 80) {
    checks.push(checkOpenCompetences(...uniqueCompetences.slice(offset, offset + 80)));
  }
  try {
    await db().batch([...checks, ...statements]);
  } catch (error) {
    if (!isWriteConflict(error)) throw error;
    await assertCompetencesOpen(...competences);
    throw new FinanceError("Os dados financeiros mudaram enquanto a ação era processada. Confira os valores atualizados e tente novamente.", 409);
  }
}

function comparableClosure(summary: any, monthlyPlayers: number) {
  return {
    currentBalanceCents: Number(summary?.currentBalanceCents || 0), incomeCents: Number(summary?.incomeCents || 0), expenseCents: Number(summary?.expenseCents || 0),
    resultCents: Number(summary?.resultCents || 0), receivableCents: Number(summary?.receivableCents || 0), payableCents: Number(summary?.payableCents || 0),
    previousBalanceCents: Number(summary?.previousBalanceCents || 0), monthlyPlayers: Number(monthlyPlayers || 0),
    players: { current: Number(summary?.players?.current || 0), pending: Number(summary?.players?.pending || 0), overdue: Number(summary?.players?.overdue || 0) },
  };
}

function auditStatement(adminId: string, action: string, entityType: string, entityId: string, next?: unknown, previous?: unknown) {
  return db().prepare(`INSERT INTO audit_logs (id,administrator_id,action,entity_type,entity_id,previous_data,new_data,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), adminId, action, entityType, entityId, previous === undefined ? null : JSON.stringify(previous), next === undefined ? null : JSON.stringify(next), new Date().toISOString());
}

function rowCharge(row: any) {
  const paidCents = Number(row.paid_cents || 0), amountCents = Number(row.amount_cents);
  const overdue = row.status === "PENDING" && row.due_date < new Date().toISOString().slice(0, 10);
  return {
    id: row.id, playerId: row.player_id, playerName: row.player_name || null, playerType: row.player_type || null, matchId: row.match_id,
    type: row.type, origin: row.origin || "MANUAL", description: row.description, category: row.category, amountCents, paidCents,
    remainingCents: Math.max(0, amountCents - paidCents), competence: row.competence, dueDate: row.due_date,
    status: overdue ? "OVERDUE" : row.status, storedStatus: row.status, lastPaidAt: row.last_paid_at || null, createdAt: row.created_at,
  };
}

function rowExpense(row: any) {
  const overdue = row.status === "PENDING" && row.due_date < new Date().toISOString().slice(0, 10);
  return {
    id: row.id, recurringExpenseId: row.recurring_expense_id, type: row.type || "STANDARD", playerId: row.player_id,
    playerName: row.player_name || null, matchId: row.match_id, matchTitle: row.match_title || null, matchAt: row.match_at || null,
    description: row.description, category: row.category,
    amountCents: Number(row.amount_cents), competence: row.competence, dueDate: row.due_date, paidAt: row.paid_at,
    method: row.method, status: overdue ? "OVERDUE" : row.status, storedStatus: row.status, supplier: row.supplier,
    notes: row.notes, createdAt: row.created_at,
  };
}

export async function loadFinance(competenceInput: unknown, viewer: any, selfOnly = false, canManage = viewer?.accountType === "administrator") {
  await ensureDb();
  const competence = normalizeCompetence(competenceInput || currentCompetence());
  if (!canManage || selfOnly) return loadPlayerFinance(viewer, competence);
  await syncRecurringExpenses(competence, viewer, true);
  const [settings, chargeRows, expenseRows, movementRows, recurringRows, playerRows, matchRows, closure] = await Promise.all([
    db().prepare(`SELECT * FROM financial_settings WHERE scope_id=?`).bind(FINANCIAL_SCOPE).first<any>(),
    db().prepare(`SELECT c.*,p.display_name player_name,p.type player_type,COALESCE(SUM(CASE WHEN fp.status='COMPLETED' THEN fp.amount_cents ELSE 0 END),0) paid_cents,MAX(CASE WHEN fp.status='COMPLETED' THEN fp.paid_at END) last_paid_at FROM financial_charges c LEFT JOIN players p ON p.id=c.player_id LEFT JOIN financial_payments fp ON fp.charge_id=c.id WHERE c.scope_id=? AND c.competence=? GROUP BY c.id ORDER BY c.due_date,c.created_at`).bind(FINANCIAL_SCOPE, competence).all(),
    db().prepare(`SELECT e.*,p.display_name player_name,m.title match_title,m.match_at FROM financial_expenses e LEFT JOIN players p ON p.id=e.player_id LEFT JOIN scheduled_matches m ON m.id=e.match_id WHERE e.scope_id=? AND e.competence=? ORDER BY e.due_date,e.created_at`).bind(FINANCIAL_SCOPE, competence).all(),
    db().prepare(`SELECT m.*,p.display_name player_name FROM financial_movements m LEFT JOIN players p ON p.id=m.player_id WHERE m.scope_id=? AND substr(m.occurred_at,1,7)=? ORDER BY m.occurred_at DESC,m.created_at DESC`).bind(FINANCIAL_SCOPE, competence).all(),
    db().prepare(`SELECT * FROM financial_recurring_expenses WHERE scope_id=? ORDER BY active DESC,description`).bind(FINANCIAL_SCOPE).all(),
    db().prepare(`SELECT p.id,p.display_name,p.type,p.primary_position,p.active,f.monthly_enabled,f.custom_monthly_fee_cents FROM players p LEFT JOIN financial_player_settings f ON f.player_id=p.id AND f.scope_id=? WHERE p.deleted_at IS NULL ORDER BY p.display_name`).bind(FINANCIAL_SCOPE).all(),
    db().prepare(`SELECT id,title,match_at FROM scheduled_matches WHERE status<>'CANCELLED' ORDER BY match_at DESC LIMIT 30`).all(),
    db().prepare(`SELECT id,snapshot,closed_at FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first<any>(),
  ]);
  const mappedCharges = chargeRows.results.map(rowCharge), monthlyCharges = mappedCharges.filter(item => item.type === "MONTHLY_FEE").sort((left, right) => portugueseNameCollator.compare(left.playerName || left.description, right.playerName || right.description));
  const charges = [...monthlyCharges, ...mappedCharges.filter(item => item.type !== "MONTHLY_FEE")], expenses = expenseRows.results.map(rowExpense);
  const summary = await calculateSummary(competence, charges, expenses, Number(settings?.opening_balance_cents || 0));
  const closureSnapshot = closure ? JSON.parse(closure.snapshot) : null, monthlyPlayers = charges.filter(item => item.type === "MONTHLY_FEE").length;
  const closureOutdated = Boolean(closureSnapshot && JSON.stringify(comparableClosure(closureSnapshot.summary, closureSnapshot.monthlyPlayers)) !== JSON.stringify(comparableClosure(summary, monthlyPlayers)));
  return {
    viewer: { accountType: viewer.accountType, role: viewer.role, email: viewer.email, canManage: true }, competence,
    settings: { defaultMonthlyFeeCents: Number(settings?.default_monthly_fee_cents || 0), defaultDueDay: Number(settings?.default_due_day || 10), openingBalanceCents: Number(settings?.opening_balance_cents || 0), initialCompetence: settings?.initial_competence || "", pixKey: settings?.pix_key || "" },
    summary, charges, expenses,
    movements: movementRows.results.map((row: any) => ({ id: row.id, direction: row.direction, category: row.category, description: row.description, amountCents: Number(row.amount_cents), occurredAt: row.occurred_at, method: row.method, playerId: row.player_id, playerName: row.player_name, chargeId: row.charge_id, paymentId: row.payment_id, expenseId: row.expense_id, status: row.status })),
    recurringExpenses: recurringRows.results.map((row: any) => ({ id: row.id, description: row.description, category: row.category, amountCents: Number(row.amount_cents), recurrence: row.recurrence, dueDay: Number(row.due_day), supplier: row.supplier, notes: row.notes, active: !!row.active, createdAt: row.created_at })),
    players: playerRows.results.map((row: any) => ({ id: row.id, displayName: row.display_name, type: row.type, primaryPosition: row.primary_position, active: !!row.active, monthlyEnabled: canHaveMonthlyFee(String(row.type)) && (row.monthly_enabled === null ? true : !!row.monthly_enabled), customMonthlyFeeCents: canHaveMonthlyFee(String(row.type)) && row.custom_monthly_fee_cents !== null ? Number(row.custom_monthly_fee_cents) : null })).sort((left, right) => portugueseNameCollator.compare(left.displayName, right.displayName)),
    matches: matchRows.results.map((row: any) => ({ id: row.id, title: row.title, matchAt: row.match_at })),
    closure: closure ? { id: closure.id, ...closureSnapshot, closedAt: closure.closed_at, isOutdated: closureOutdated, liveSummary: summary, liveMonthlyPlayers: monthlyPlayers } : null,
  };
}

async function calculateSummary(competence: string, charges: any[], expenses: any[], openingBalanceCents: number) {
  const [year, month] = competence.split("-").map(Number), nextCompetence = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
  const totals: any = await db().prepare(`SELECT COALESCE(SUM(CASE WHEN occurred_at<? AND direction='IN' THEN amount_cents WHEN occurred_at<? AND direction='OUT' THEN -amount_cents ELSE 0 END),0) balance_delta,COALESCE(SUM(CASE WHEN substr(occurred_at,1,7)=? AND direction='IN' THEN amount_cents ELSE 0 END),0) income_month,COALESCE(SUM(CASE WHEN substr(occurred_at,1,7)=? AND direction='OUT' THEN amount_cents ELSE 0 END),0) expense_month,COALESCE(SUM(CASE WHEN occurred_at<? AND direction='IN' THEN amount_cents WHEN occurred_at<? AND direction='OUT' THEN -amount_cents ELSE 0 END),0) previous_delta FROM financial_movements WHERE scope_id=? AND status='ACTIVE'`).bind(`${nextCompetence}-01`, `${nextCompetence}-01`, competence, competence, `${competence}-01`, `${competence}-01`, FINANCIAL_SCOPE).first();
  const monthly = charges.filter(item => item.type === "MONTHLY_FEE" && item.storedStatus !== "CANCELLED");
  const playerStatus = { current: 0, pending: 0, overdue: 0 };
  for (const charge of monthly) {
    if (charge.storedStatus === "PAID" || charge.storedStatus === "EXEMPT") playerStatus.current++;
    else if (charge.status === "OVERDUE") playerStatus.overdue++;
    else playerStatus.pending++;
  }
  const receivableCents = charges.filter(item => !["CANCELLED", "EXEMPT", "PAID"].includes(item.storedStatus)).reduce((sum, item) => sum + item.remainingCents, 0);
  const payableCents = expenses.filter(item => item.storedStatus === "PENDING").reduce((sum, item) => sum + item.amountCents, 0);
  const incomeCents = Number(totals?.income_month || 0), expenseCents = Number(totals?.expense_month || 0);
  return {
    currentBalanceCents: openingBalanceCents + Number(totals?.balance_delta || 0), incomeCents, expenseCents,
    resultCents: incomeCents - expenseCents, receivableCents, payableCents,
    previousBalanceCents: openingBalanceCents + Number(totals?.previous_delta || 0), players: playerStatus,
    nextExpenses: expenses.filter(item => item.storedStatus === "PENDING").slice(0, 5),
  };
}

async function loadPlayerFinance(viewer: any, competence: string) {
  if (!viewer.playerId) throw new FinanceError("Associe sua conta a um jogador para consultar o financeiro.", 403);
  const rows = await db().prepare(`SELECT c.*,p.display_name player_name,p.type player_type,COALESCE(SUM(CASE WHEN fp.status='COMPLETED' THEN fp.amount_cents ELSE 0 END),0) paid_cents,MAX(CASE WHEN fp.status='COMPLETED' THEN fp.paid_at END) last_paid_at FROM financial_charges c JOIN players p ON p.id=c.player_id LEFT JOIN financial_payments fp ON fp.charge_id=c.id WHERE c.scope_id=? AND c.player_id=? GROUP BY c.id ORDER BY c.competence DESC,c.due_date DESC`).bind(FINANCIAL_SCOPE, viewer.playerId).all();
  const charges = rows.results.map(rowCharge);
  let payments: any[] = [];
  if (charges.length) {
    const result = await db().prepare(`SELECT p.id,p.charge_id,p.amount_cents,p.paid_at,p.method,p.notes,p.status
      FROM financial_payments p JOIN financial_charges c ON c.id=p.charge_id AND c.scope_id=p.scope_id
      WHERE p.scope_id=? AND c.player_id=? ORDER BY p.paid_at DESC`).bind(FINANCIAL_SCOPE, viewer.playerId).all();
    payments = result.results.map((row: any) => ({ id: row.id, chargeId: row.charge_id, amountCents: Number(row.amount_cents), paidAt: row.paid_at, method: row.method, notes: row.notes, status: row.status }));
  }
  return { viewer: { accountType: viewer.accountType, email: viewer.email, playerId: viewer.playerId }, competence, charges, payments, totalPendingCents: charges.filter(item => !["CANCELLED", "EXEMPT", "PAID"].includes(item.storedStatus)).reduce((sum, item) => sum + item.remainingCents, 0) };
}

export async function saveSettings(payload: any, admin: any) {
  await ensureDb();
  const defaultMonthlyFeeCents = cents(payload.defaultMonthlyFeeCents, "valor padrão", true);
  const openingBalanceCents = signedCents(payload.openingBalanceCents, "saldo inicial");
  const defaultDueDay = Number(payload.defaultDueDay);
  if (!Number.isInteger(defaultDueDay) || defaultDueDay < 1 || defaultDueDay > 31) throw new FinanceError("O vencimento deve ficar entre os dias 1 e 31.");
  const initialCompetence = payload.initialCompetence ? normalizeCompetence(payload.initialCompetence) : null;
  const pixKey = text(payload.pixKey, "chave Pix", 180, false);
  const now = new Date().toISOString();
  const previous = await db().prepare(`SELECT * FROM financial_settings WHERE scope_id=?`).bind(FINANCIAL_SCOPE).first();
  if (previous && Number(previous.opening_balance_cents || 0) !== openingBalanceCents) {
    const closure = await db().prepare(`SELECT competence FROM financial_monthly_closures WHERE scope_id=? ORDER BY competence LIMIT 1`).bind(FINANCIAL_SCOPE).first<any>();
    if (closure) throw new FinanceError(`O saldo inicial não pode ser alterado porque já existe um fechamento em ${competenceLabel(closure.competence)}. Reabra as competências fechadas antes de ajustar esse valor.`, 409);
  }
  const statements = [
    rejectFinanceWrite(`EXISTS (SELECT 1 FROM financial_settings s JOIN financial_monthly_closures c ON c.scope_id=s.scope_id WHERE s.scope_id=? AND s.opening_balance_cents<>?)`, FINANCIAL_SCOPE, openingBalanceCents),
    db().prepare(`UPDATE financial_settings SET default_monthly_fee_cents=?,default_due_day=?,opening_balance_cents=?,initial_competence=?,pix_key=?,updated_at=? WHERE scope_id=?`).bind(defaultMonthlyFeeCents, defaultDueDay, openingBalanceCents, initialCompetence, pixKey, now, FINANCIAL_SCOPE)];
  const normalizedPlayers: any[] = [];
  let updatedPendingCharges = 0;
  if (Array.isArray(payload.players)) for (const item of payload.players) {
    const player: any = await db().prepare(`SELECT id,type FROM players WHERE id=? AND deleted_at IS NULL`).bind(String(item.playerId || "")).first();
    if (!player) throw new FinanceError("Um dos jogadores informados não existe.");
    if (!canHaveMonthlyFee(String(player.type))) {
      statements.push(db().prepare(`INSERT INTO financial_player_settings (scope_id,player_id,monthly_enabled,custom_monthly_fee_cents,created_at,updated_at) VALUES (?,?,0,NULL,?,?) ON CONFLICT(scope_id,player_id) DO UPDATE SET monthly_enabled=0,custom_monthly_fee_cents=NULL,updated_at=excluded.updated_at`).bind(FINANCIAL_SCOPE, String(item.playerId), now, now));
      normalizedPlayers.push({ playerId: String(item.playerId), monthlyEnabled: false, customMonthlyFeeCents: null });
      continue;
    }
    const custom = item.customMonthlyFeeCents === null || item.customMonthlyFeeCents === "" || item.customMonthlyFeeCents === undefined ? null : cents(item.customMonthlyFeeCents, "valor personalizado", true);
    statements.push(db().prepare(`INSERT INTO financial_player_settings (scope_id,player_id,monthly_enabled,custom_monthly_fee_cents,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(scope_id,player_id) DO UPDATE SET monthly_enabled=excluded.monthly_enabled,custom_monthly_fee_cents=excluded.custom_monthly_fee_cents,updated_at=excluded.updated_at`).bind(FINANCIAL_SCOPE, String(item.playerId), item.monthlyEnabled ? 1 : 0, custom, now, now));
    normalizedPlayers.push({ playerId: String(item.playerId), monthlyEnabled: !!item.monthlyEnabled, customMonthlyFeeCents: custom });
    const effectiveMonthlyFeeCents = custom === null ? defaultMonthlyFeeCents : custom;
    if (effectiveMonthlyFeeCents > 0) {
      const pendingCharges = await db().prepare(`SELECT c.* FROM financial_charges c WHERE c.scope_id=? AND c.player_id=? AND c.type='MONTHLY_FEE' AND c.status='PENDING' AND c.amount_cents<>? AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED') AND NOT EXISTS (SELECT 1 FROM financial_monthly_closures mc WHERE mc.scope_id=c.scope_id AND mc.competence=c.competence)`).bind(FINANCIAL_SCOPE, String(item.playerId), effectiveMonthlyFeeCents).all();
      for (const charge of pendingCharges.results as any[]) {
        statements.push(
          db().prepare(`UPDATE financial_charges SET amount_cents=?,updated_at=? WHERE id=? AND status='PENDING' AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=financial_charges.id AND p.status='COMPLETED') AND NOT EXISTS (SELECT 1 FROM financial_monthly_closures mc WHERE mc.scope_id=financial_charges.scope_id AND mc.competence=financial_charges.competence)`).bind(effectiveMonthlyFeeCents, now, charge.id),
          auditStatement(admin.id, "FINANCIAL_MONTHLY_CHARGE_AMOUNT_UPDATED", "financial_charge", String(charge.id), { amountCents: effectiveMonthlyFeeCents, source: "player_settings" }, { amountCents: Number(charge.amount_cents), competence: charge.competence }),
        );
        updatedPendingCharges++;
      }
    }
  }
  statements.push(auditStatement(admin.id, "FINANCIAL_SETTINGS_UPDATED", "financial_settings", FINANCIAL_SCOPE, { defaultMonthlyFeeCents, defaultDueDay, openingBalanceCents, initialCompetence, pixKey, players: normalizedPlayers, updatedPendingCharges }, previous));
  await writeFinance(statements);
  const updatedMessage = updatedPendingCharges === 0 ? "" : updatedPendingCharges === 1 ? " 1 mensalidade pendente foi atualizada." : ` ${updatedPendingCharges} mensalidades pendentes foram atualizadas.`;
  return { message: `Configurações financeiras salvas.${updatedMessage}`, updatedPendingCharges };
}

export async function addMonthlyPlayerToGeneratedCompetences(playerId: string, admin: any, fromCompetenceInput: unknown = currentCompetence()) {
  await ensureDb();
  const fromCompetence = normalizeCompetence(fromCompetenceInput);
  const [financeEnabled, player, settings, playerSettings] = await Promise.all([
    db().prepare(`SELECT finance_enabled FROM instance_configuration WHERE id=1`).first<any>(),
    db().prepare(`SELECT id,display_name,type,active FROM players WHERE id=? AND deleted_at IS NULL`).bind(playerId).first<any>(),
    db().prepare(`SELECT default_monthly_fee_cents,default_due_day FROM financial_settings WHERE scope_id=?`).bind(FINANCIAL_SCOPE).first<any>(),
    db().prepare(`SELECT custom_monthly_fee_cents FROM financial_player_settings WHERE scope_id=? AND player_id=?`).bind(FINANCIAL_SCOPE, playerId).first<any>(),
  ]);
  if (Number(financeEnabled?.finance_enabled ?? 1) === 0 || !player || player.type !== "monthly" || !player.active) return { created: 0, competences: [] as string[] };

  const amountCents = playerSettings?.custom_monthly_fee_cents === null || playerSettings?.custom_monthly_fee_cents === undefined
    ? Number(settings?.default_monthly_fee_cents || 0)
    : Number(playerSettings.custom_monthly_fee_cents);
  const now = new Date().toISOString();
  const statements = [
    db().prepare(`INSERT INTO financial_player_settings (scope_id,player_id,monthly_enabled,custom_monthly_fee_cents,created_at,updated_at) VALUES (?,?,1,?,?,?) ON CONFLICT(scope_id,player_id) DO UPDATE SET monthly_enabled=1,updated_at=excluded.updated_at`).bind(FINANCIAL_SCOPE, playerId, playerSettings?.custom_monthly_fee_cents ?? null, now, now),
  ];
  const createdCompetences: string[] = [], reactivatedCompetences: string[] = [];
  if (amountCents > 0) {
    const generated = await db().prepare(`SELECT c.competence,(SELECT existing.id FROM financial_charges existing WHERE existing.scope_id=c.scope_id AND existing.type='MONTHLY_FEE' AND existing.competence=c.competence AND existing.player_id=? LIMIT 1) existing_id,(SELECT existing.status FROM financial_charges existing WHERE existing.scope_id=c.scope_id AND existing.type='MONTHLY_FEE' AND existing.competence=c.competence AND existing.player_id=? LIMIT 1) existing_status,(SELECT existing.cancellation_reason FROM financial_charges existing WHERE existing.scope_id=c.scope_id AND existing.type='MONTHLY_FEE' AND existing.competence=c.competence AND existing.player_id=? LIMIT 1) existing_cancellation_reason FROM financial_charges c WHERE c.scope_id=? AND c.type='MONTHLY_FEE' AND c.competence>=? AND NOT EXISTS (SELECT 1 FROM financial_monthly_closures mc WHERE mc.scope_id=c.scope_id AND mc.competence=c.competence) GROUP BY c.competence ORDER BY c.competence`).bind(playerId, playerId, playerId, FINANCIAL_SCOPE, fromCompetence).all();
    for (const row of generated.results as any[]) {
      const competence = String(row.competence), dueDate = dueDateFor(competence, Number(settings?.default_due_day || 10));
      if (!row.existing_id) {
        const chargeId = crypto.randomUUID();
        statements.push(
          db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,'MONTHLY_FEE',?,'MONTHLY_FEE',?,?,?,'PENDING',?,?,?)`).bind(chargeId, FINANCIAL_SCOPE, playerId, `Mensalidade de ${player.display_name}`, amountCents, competence, dueDate, admin.id, now, now),
          auditStatement(admin.id, "FINANCIAL_MONTHLY_CHARGE_ADDED_FOR_NEW_MONTHLY_PLAYER", "financial_charge", chargeId, { playerId, competence, amountCents, dueDate, source: "player_became_monthly" }),
        );
        createdCompetences.push(competence);
      } else if (row.existing_status === "CANCELLED" && row.existing_cancellation_reason === TEMPORARY_MONTHLY_CANCELLATION_REASON) {
        statements.push(
          db().prepare(`UPDATE financial_charges SET amount_cents=?,due_date=?,status='PENDING',cancelled_at=NULL,cancelled_by_administrator_id=NULL,cancellation_reason=NULL,updated_at=? WHERE id=? AND status='CANCELLED' AND cancellation_reason=? AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=financial_charges.id AND p.status='COMPLETED')`).bind(amountCents, dueDate, now, row.existing_id, TEMPORARY_MONTHLY_CANCELLATION_REASON),
          auditStatement(admin.id, "FINANCIAL_MONTHLY_CHARGE_REACTIVATED", "financial_charge", String(row.existing_id), { status: "PENDING", playerId, competence, amountCents, dueDate, source: "player_became_monthly_again" }, { status: "CANCELLED", reason: TEMPORARY_MONTHLY_CANCELLATION_REASON }),
        );
        reactivatedCompetences.push(competence);
      }
    }
  }
  statements.push(auditStatement(admin.id, "FINANCIAL_MONTHLY_PLAYER_ACTIVATED", "player", playerId, { fromCompetence, amountCents, generatedCompetences: createdCompetences, reactivatedCompetences }));
  await db().batch(statements);
  return { created: createdCompetences.length, reactivated: reactivatedCompetences.length, competences: [...createdCompetences, ...reactivatedCompetences].sort() };
}

export async function cancelFutureMonthlyChargesForFormerMonthlyPlayer(playerId: string, admin: any, currentCompetenceInput: unknown = currentCompetence()) {
  await ensureDb();
  const current = normalizeCompetence(currentCompetenceInput), now = new Date().toISOString();
  const charges = await db().prepare(`SELECT c.* FROM financial_charges c WHERE c.scope_id=? AND c.player_id=? AND c.type='MONTHLY_FEE' AND c.competence>? AND c.status='PENDING' AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED') AND NOT EXISTS (SELECT 1 FROM financial_monthly_closures mc WHERE mc.scope_id=c.scope_id AND mc.competence=c.competence) ORDER BY c.competence`).bind(FINANCIAL_SCOPE, playerId, current).all();
  const statements: any[] = [], cancelledCompetences: string[] = [];
  for (const charge of charges.results as any[]) {
    statements.push(
      db().prepare(`UPDATE financial_charges SET status='CANCELLED',cancelled_at=?,cancelled_by_administrator_id=?,cancellation_reason=?,updated_at=? WHERE id=? AND status='PENDING' AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=financial_charges.id AND p.status='COMPLETED')`).bind(now, admin.id, TEMPORARY_MONTHLY_CANCELLATION_REASON, now, charge.id),
      auditStatement(admin.id, "FINANCIAL_MONTHLY_CHARGE_CANCELLED_FOR_FORMER_MONTHLY_PLAYER", "financial_charge", String(charge.id), { status: "CANCELLED", reason: TEMPORARY_MONTHLY_CANCELLATION_REASON, competence: charge.competence }, { status: charge.status, amountCents: Number(charge.amount_cents) }),
    );
    cancelledCompetences.push(String(charge.competence));
  }
  statements.push(auditStatement(admin.id, "FINANCIAL_MONTHLY_PLAYER_DEACTIVATED", "player", playerId, { currentCompetence: current, cancelledCompetences }));
  await db().batch(statements);
  return { cancelled: cancelledCompetences.length, competences: cancelledCompetences };
}

export async function generateMonthlyFees(payload: any, admin: any) {
  await ensureDb();
  const competence = normalizeCompetence(payload.competence), now = new Date().toISOString();
  const includeGoalkeepers = payload.includeGoalkeepers === true, goalkeepersOnly = payload.goalkeepersOnly === true;
  if (goalkeepersOnly && !includeGoalkeepers) throw new FinanceError("Confirme a inclusão dos goleiros nesta competência.");
  await assertCompetencesOpen(competence);
  const settings: any = await db().prepare(`SELECT * FROM financial_settings WHERE scope_id=?`).bind(FINANCIAL_SCOPE).first();
  if (settings?.initial_competence && competence < settings.initial_competence) throw new FinanceError("A competência é anterior ao início configurado.");
  const result = await db().prepare(`SELECT p.id,p.display_name,p.type,COALESCE(f.monthly_enabled,1) monthly_enabled,f.custom_monthly_fee_cents FROM players p LEFT JOIN financial_player_settings f ON f.player_id=p.id AND f.scope_id=? WHERE p.active=1 AND p.deleted_at IS NULL AND p.type IN ('monthly','goalkeeper')`).bind(FINANCIAL_SCOPE).all();
  const existingGoalkeeperIds = new Set<string>();
  if (goalkeepersOnly) {
    const existing = await db().prepare(`SELECT player_id FROM financial_charges WHERE scope_id=? AND competence=? AND type='MONTHLY_FEE'`).bind(FINANCIAL_SCOPE, competence).all();
    for (const row of existing.results as any[]) existingGoalkeeperIds.add(String(row.player_id));
  }
  const eligible = result.results.filter((row: any) => {
    if (row.type === "goalkeeper") return includeGoalkeepers && !existingGoalkeeperIds.has(String(row.id));
    return !goalkeepersOnly && !!row.monthly_enabled;
  });
  if (!eligible.length) throw new FinanceError(goalkeepersOnly ? "Todos os goleiros ativos já foram incluídos nesta competência." : "Nenhum jogador mensalista está habilitado.", 409);
  const dueDate = dueDateFor(competence, Number(settings?.default_due_day || 10)), statements: any[] = [], createdIds: string[] = [];
  for (const player of eligible as any[]) {
    const amount = player.custom_monthly_fee_cents === null ? Number(settings?.default_monthly_fee_cents || 0) : Number(player.custom_monthly_fee_cents);
    if (amount <= 0) throw new FinanceError(`Configure um valor de mensalidade para ${player.display_name}.`);
    const id = crypto.randomUUID(); createdIds.push(id);
    statements.push(db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,'MONTHLY_FEE',?,'MONTHLY_FEE',?,?,?,'PENDING',?,?,?)`).bind(id, FINANCIAL_SCOPE, player.id, `Mensalidade de ${player.display_name}`, amount, competence, dueDate, admin.id, now, now));
  }
  statements.push(auditStatement(admin.id, "MONTHLY_FEES_GENERATED", "financial_charge_batch", competence, { competence, dueDate, chargeIds: createdIds, includeGoalkeepers, goalkeepersOnly }));
  try { await writeFinance(statements, [competence]); }
  catch (error: any) { if (/unique|constraint/i.test(String(error?.message))) throw new FinanceError("As mensalidades desta competência já foram geradas.", 409); throw error; }
  const message = goalkeepersOnly
    ? createdIds.length === 1 ? "1 goleiro incluído nesta competência." : `${createdIds.length} goleiros incluídos nesta competência.`
    : `${createdIds.length} mensalidades geradas.`;
  return { message, created: createdIds.length };
}

export async function createCharge(payload: any, admin: any) {
  await ensureDb();
  const type = String(payload.type || "").toUpperCase();
  if (!CHARGE_TYPES.has(type) || type === "MONTHLY_FEE") throw new FinanceError("Selecione um tipo de cobrança avulsa válido.");
  const playerId = text(payload.playerId, "jogador", 80, type === "SINGLE_MATCH"), matchId = payload.matchId ? String(payload.matchId) : null;
  if (playerId && !await db().prepare(`SELECT id FROM players WHERE id=? AND deleted_at IS NULL`).bind(playerId).first()) throw new FinanceError("Jogador não encontrado.", 404);
  if (matchId && !await db().prepare(`SELECT id FROM scheduled_matches WHERE id=?`).bind(matchId).first()) throw new FinanceError("Partida não encontrada.", 404);
  if (type === "SINGLE_MATCH" && !matchId) throw new FinanceError("Selecione a partida da cobrança avulsa.");
  const id = crypto.randomUUID(), now = new Date().toISOString();
  const data = { description: text(payload.description, "descrição", 180), category: text(payload.category || type, "categoria", 60), amountCents: cents(payload.amountCents), competence: normalizeCompetence(payload.competence), dueDate: dateOnly(payload.dueDate, "data de vencimento") };
  await assertCompetencesOpen(data.competence);
  await writeFinance([
    db().prepare(`INSERT INTO financial_charges (id,scope_id,player_id,match_id,type,description,category,amount_cents,competence,due_date,status,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'PENDING',?,?,?)`).bind(id, FINANCIAL_SCOPE, playerId, matchId, type, data.description, data.category, data.amountCents, data.competence, data.dueDate, admin.id, now, now),
    auditStatement(admin.id, "FINANCIAL_CHARGE_CREATED", "financial_charge", id, { ...data, type, playerId, matchId }),
  ], [data.competence]);
  return { id, message: "Cobrança criada." };
}

export async function registerPayment(payload: any, admin: any) {
  await ensureDb();
  const chargeId = String(payload.chargeId || ""), idempotencyKey = uniqueKey(payload.idempotencyKey);
  const amountCents = cents(payload.amountCents);
  const paidAt = occurredAt(payload.paidAt, "data de pagamento"), paymentMethod = method(payload.method), notes = text(payload.notes, "observação", 1000, false);
  const replay = (payment: any) => {
    if (payment.charge_id !== chargeId || payment.amount_cents !== amountCents || payment.paid_at !== paidAt || payment.method !== paymentMethod || (payment.notes || null) !== notes) {
      throw new FinanceError("Esta chave já foi usada em outro registro de pagamento.", 409);
    }
    return { id: payment.id, chargeId, message: "Pagamento já registrado.", idempotent: true };
  };
  const prior: any = await db().prepare(`SELECT id,charge_id,amount_cents,paid_at,method,notes FROM financial_payments WHERE scope_id=? AND idempotency_key=?`).bind(FINANCIAL_SCOPE, idempotencyKey).first();
  if (prior) return replay(prior);
  const charge: any = await db().prepare(`SELECT c.*,COALESCE(SUM(CASE WHEN p.status='COMPLETED' THEN p.amount_cents ELSE 0 END),0) paid_cents FROM financial_charges c LEFT JOIN financial_payments p ON p.charge_id=c.id WHERE c.id=? AND c.scope_id=? GROUP BY c.id`).bind(chargeId, FINANCIAL_SCOPE).first();
  if (!charge) throw new FinanceError("Cobrança não encontrada.", 404);
  if (["CANCELLED", "EXEMPT"].includes(charge.status)) throw new FinanceError("Esta cobrança não aceita pagamentos.", 409);
  const remaining = Number(charge.amount_cents) - Number(charge.paid_cents || 0);
  if (amountCents > remaining) throw new FinanceError("O pagamento não pode ser maior que o valor restante.", 409);
  const expected = payload.expectedRemainingCents == null ? null : cents(payload.expectedRemainingCents, "saldo restante", true);
  if (expected !== null && expected !== remaining) throw new FinanceError("O saldo da cobrança mudou. Confira o valor restante antes de registrar o pagamento.", 409);
  await assertCompetencesOpen(String(charge.competence), paidAt.slice(0, 7));
  const id = crypto.randomUUID(), movementId = crypto.randomUUID(), now = new Date().toISOString();
  const months = [String(charge.competence), paidAt.slice(0, 7)];
  const remainingBalance = `c.amount_cents - COALESCE((SELECT SUM(p.amount_cents) FROM financial_payments p WHERE p.charge_id=c.id AND p.scope_id=c.scope_id AND p.status='COMPLETED'),0)`;
  const statements = [
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_charges c WHERE c.id=? AND c.scope_id=? AND c.competence=?
      AND c.status='PENDING' AND ${remainingBalance}>=?${expected === null ? "" : ` AND ${remainingBalance}=?`})`,
    chargeId, FINANCIAL_SCOPE, months[0], amountCents, ...(expected === null ? [] : [expected])),
    db().prepare(`INSERT INTO financial_payments (id,scope_id,charge_id,amount_cents,paid_at,method,notes,status,created_by_administrator_id,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,'COMPLETED',?,?,?)`).bind(id, FINANCIAL_SCOPE, chargeId, amountCents, paidAt, paymentMethod, notes, admin.id, idempotencyKey, now),
    db().prepare(`INSERT INTO financial_movements (id,scope_id,direction,category,description,amount_cents,occurred_at,method,player_id,charge_id,payment_id,status,created_by_administrator_id,created_at) VALUES (?,?,'IN',?,?,?,?,?,?,?,?,'ACTIVE',?,?)`).bind(movementId, FINANCIAL_SCOPE, charge.category, charge.description, amountCents, paidAt, paymentMethod, charge.player_id, chargeId, id, admin.id, now),
    db().prepare(`UPDATE financial_charges SET status=CASE WHEN (SELECT COALESCE(SUM(amount_cents),0) FROM financial_payments WHERE charge_id=? AND status='COMPLETED')>=amount_cents THEN 'PAID' ELSE 'PENDING' END,updated_at=? WHERE id=?`).bind(chargeId, now, chargeId),
    auditStatement(admin.id, "FINANCIAL_PAYMENT_REGISTERED", "financial_payment", id, { chargeId, amountCents, paidAt, method: paymentMethod, notes }),
  ];
  try { await writeFinance(statements, months); }
  catch (error: any) {
    if ((error instanceof FinanceError && error.status === 409) || /unique|constraint/i.test(String(error?.message))) {
      const duplicate: any = await db().prepare(`SELECT id,charge_id,amount_cents,paid_at,method,notes FROM financial_payments WHERE scope_id=? AND idempotency_key=?`).bind(FINANCIAL_SCOPE, idempotencyKey).first();
      if (duplicate) return replay(duplicate);
    }
    throw error;
  }
  return { id, chargeId, message: amountCents === remaining ? "Pagamento integral registrado." : "Pagamento parcial registrado." };
}

export async function reversePayment(payload: any, admin: any) {
  await ensureDb();
  const paymentId = String(payload.paymentId || ""), reason = text(payload.reason, "motivo", 500);
  const payment: any = await db().prepare(`SELECT p.*,c.competence charge_competence FROM financial_payments p JOIN financial_charges c ON c.id=p.charge_id WHERE p.id=? AND p.scope_id=?`).bind(paymentId, FINANCIAL_SCOPE).first();
  if (!payment) throw new FinanceError("Pagamento não encontrado.", 404);
  if (payment.status === "REVERSED") return { message: "Pagamento já estava estornado.", idempotent: true };
  await assertCompetencesOpen(String(payment.charge_competence), String(payment.paid_at).slice(0, 7));
  const now = new Date().toISOString();
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_payments WHERE id=? AND scope_id=? AND status='COMPLETED')`, paymentId, FINANCIAL_SCOPE),
    db().prepare(`UPDATE financial_payments SET status='REVERSED',reversed_at=?,reversed_by_administrator_id=?,reversal_reason=? WHERE id=? AND status='COMPLETED'`).bind(now, admin.id, reason, paymentId),
    db().prepare(`UPDATE financial_movements SET status='REVERSED' WHERE payment_id=?`).bind(paymentId),
    db().prepare(`UPDATE financial_charges SET status=CASE WHEN (SELECT COALESCE(SUM(amount_cents),0) FROM financial_payments WHERE charge_id=? AND status='COMPLETED' AND id<>?)>=amount_cents THEN 'PAID' ELSE 'PENDING' END,updated_at=? WHERE id=?`).bind(payment.charge_id, paymentId, now, payment.charge_id),
    auditStatement(admin.id, "FINANCIAL_PAYMENT_REVERSED", "financial_payment", paymentId, { status: "REVERSED", reason }, payment),
  ], [String(payment.charge_competence), String(payment.paid_at).slice(0, 7)]);
  return { message: "Pagamento estornado e caixa atualizado." };
}

export async function cancelCharge(payload: any, admin: any) {
  await ensureDb();
  const id = String(payload.chargeId || ""), reason = text(payload.reason, "motivo", 500);
  const charge: any = await db().prepare(`SELECT c.*,EXISTS(SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED') has_payment FROM financial_charges c WHERE c.id=? AND c.scope_id=?`).bind(id, FINANCIAL_SCOPE).first();
  if (!charge) throw new FinanceError("Cobrança não encontrada.", 404);
  if (charge.status === "CANCELLED") return { message: "Cobrança já estava cancelada.", idempotent: true };
  await assertCompetencesOpen(String(charge.competence));
  if (charge.has_payment) throw new FinanceError("Estorne os pagamentos antes de cancelar a cobrança.", 409);
  const now = new Date().toISOString();
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_charges c WHERE c.id=? AND c.scope_id=? AND c.status=? AND c.competence=? AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED'))`, id, FINANCIAL_SCOPE, charge.status, charge.competence),
    db().prepare(`UPDATE financial_charges SET status='CANCELLED',cancelled_at=?,cancelled_by_administrator_id=?,cancellation_reason=?,updated_at=? WHERE id=?`).bind(now, admin.id, reason, now, id), auditStatement(admin.id, "FINANCIAL_CHARGE_CANCELLED", "financial_charge", id, { status: "CANCELLED", reason }, charge)], [String(charge.competence)]);
  return { message: "Cobrança cancelada sem excluir o histórico." };
}

export async function toggleChargeExemption(payload: any, admin: any) {
  await ensureDb();
  const id = String(payload.chargeId || ""), charge: any = await db().prepare(`SELECT c.*,EXISTS(SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED') has_payment FROM financial_charges c WHERE c.id=? AND c.scope_id=?`).bind(id, FINANCIAL_SCOPE).first();
  if (!charge) throw new FinanceError("Cobrança não encontrada.", 404);
  if (payload.expectedStatus && payload.expectedStatus !== charge.status) throw new FinanceError("A situação da cobrança mudou. Atualize a consulta antes de alterar a isenção.", 409);
  if (charge.status === "CANCELLED" || charge.has_payment) throw new FinanceError("Cobranças canceladas ou com pagamento não podem ser isentadas.", 409);
  await assertCompetencesOpen(String(charge.competence));
  const next = charge.status === "EXEMPT" ? "PENDING" : "EXEMPT", now = new Date().toISOString();
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_charges c WHERE c.id=? AND c.scope_id=? AND c.status=? AND c.competence=? AND NOT EXISTS (SELECT 1 FROM financial_payments p WHERE p.charge_id=c.id AND p.status='COMPLETED'))`, id, FINANCIAL_SCOPE, charge.status, charge.competence),
    db().prepare(`UPDATE financial_charges SET status=?,updated_at=? WHERE id=?`).bind(next, now, id), auditStatement(admin.id, next === "EXEMPT" ? "FINANCIAL_CHARGE_EXEMPTED" : "FINANCIAL_CHARGE_EXEMPTION_REMOVED", "financial_charge", id, { status: next }, charge)], [String(charge.competence)]);
  return { message: next === "EXEMPT" ? "Jogador isentado nesta cobrança." : "Isenção removida." };
}

export async function createExpense(payload: any, admin: any) {
  await ensureDb();
  const type = String(payload.type || "STANDARD").toUpperCase();
  if (!EXPENSE_TYPES.has(type)) throw new FinanceError("Selecione um tipo de despesa válido.");
  const category = String(payload.category || "OTHER").toUpperCase();
  if (!EXPENSE_CATEGORIES.has(category)) throw new FinanceError("Selecione uma categoria de despesa válida.");
  let playerId: string | null = null, matchId: string | null = null, description: string | null = null;
  if (type === "GOALKEEPER_SINGLE_MATCH") {
    playerId = text(payload.playerId, "goleiro", 80);
    matchId = text(payload.matchId, "partida", 80);
    const [player, match] = await Promise.all([
      db().prepare(`SELECT id,display_name FROM players WHERE id=? AND type='casual' AND primary_position='Goleiro' AND active=1 AND deleted_at IS NULL`).bind(playerId).first<any>(),
      db().prepare(`SELECT id,title FROM scheduled_matches WHERE id=? AND status<>'CANCELLED'`).bind(matchId).first<any>(),
    ]);
    if (!player) throw new FinanceError("Selecione um jogador cadastrado como goleiro avulso.", 404);
    if (!match) throw new FinanceError("Selecione uma partida válida e não cancelada.", 404);
    description = `Goleiro avulso — ${player.display_name} — ${match.title}`.slice(0, 180);
  } else description = text(payload.description, "descrição", 180);
  const id = crypto.randomUUID(), now = new Date().toISOString();
  const data = { type, playerId, matchId, description, category, amountCents: cents(payload.amountCents), competence: normalizeCompetence(payload.competence), dueDate: dateOnly(payload.dueDate, "data de vencimento"), supplier: text(payload.supplier, "fornecedor", 180, false), notes: text(payload.notes, "observação", 1000, false) };
  await assertCompetencesOpen(data.competence);
  try {
    await writeFinance([
      db().prepare(`INSERT INTO financial_expenses (id,scope_id,type,player_id,match_id,description,category,amount_cents,competence,due_date,status,supplier,notes,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?)`).bind(id, FINANCIAL_SCOPE, type, playerId, matchId, data.description, category, data.amountCents, data.competence, data.dueDate, data.supplier, data.notes, admin.id, now, now),
      auditStatement(admin.id, "FINANCIAL_EXPENSE_CREATED", "financial_expense", id, data),
    ], [data.competence]);
  } catch (error: any) {
    if (type === "GOALKEEPER_SINGLE_MATCH" && /unique|constraint/i.test(String(error?.message || error))) throw new FinanceError("Este goleiro já possui uma despesa vinculada a esta partida.", 409);
    throw error;
  }
  return { id, message: "Despesa cadastrada." };
}

export async function cancelPendingGoalkeeperExpensesForMatch(matchId: string, admin: any) {
  await ensureDb();
  const rows = await db().prepare(
    `SELECT e.*,EXISTS(SELECT 1 FROM financial_monthly_closures mc WHERE mc.scope_id=e.scope_id AND mc.competence=e.competence) closed_competence
     FROM financial_expenses e WHERE e.scope_id=? AND e.match_id=? AND e.type='GOALKEEPER_SINGLE_MATCH'`,
  ).bind(FINANCIAL_SCOPE, matchId).all();
  let cancelled = 0;
  for (const expense of rows.results as any[]) {
    if (expense.status !== "PENDING" || expense.closed_competence) continue;
    const now = new Date().toISOString();
    await db().batch([
      db().prepare(`UPDATE financial_expenses SET status='CANCELLED',cancelled_at=?,cancelled_by_administrator_id=?,cancellation_reason='Partida cancelada',updated_at=? WHERE id=? AND status='PENDING'`).bind(now, admin.id, now, expense.id),
      auditStatement(admin.id, "FINANCIAL_EXPENSE_CANCELLED", "financial_expense", String(expense.id), { status: "CANCELLED", reason: "Partida cancelada" }, expense),
    ]);
    cancelled++;
  }
  return { cancelled };
}

export async function payExpense(payload: any, admin: any) {
  await ensureDb();
  const expenseId = String(payload.expenseId || ""), idempotencyKey = uniqueKey(payload.idempotencyKey);
  const expense: any = await db().prepare(`SELECT * FROM financial_expenses WHERE id=? AND scope_id=?`).bind(expenseId, FINANCIAL_SCOPE).first();
  if (!expense) throw new FinanceError("Despesa não encontrada.", 404);
  const paidAt = occurredAt(payload.paidAt, "data do pagamento"), paymentMethod = method(payload.method);
  const previousPayment = async () => {
    const movement: any = await db().prepare(`SELECT expense_id,status,occurred_at,method FROM financial_movements WHERE scope_id=? AND payment_idempotency_key=?`).bind(FINANCIAL_SCOPE, idempotencyKey).first();
    if (!movement) return null;
    if (movement.expense_id !== expenseId || movement.occurred_at !== paidAt || movement.method !== paymentMethod) {
      throw new FinanceError("Esta chave já foi usada em outro pagamento de despesa.", 409);
    }
    return { message: movement.status === "REVERSED" ? "Esta operação de pagamento foi estornada anteriormente." : "Despesa já estava paga.", idempotent: true };
  };
  const prior = await previousPayment();
  if (prior) return prior;
  if (expense.status === "PAID") return { message: "Despesa já estava paga.", idempotent: true };
  if (expense.status === "CANCELLED") throw new FinanceError("Uma despesa cancelada não pode ser paga.", 409);
  if (expense.payment_idempotency_key === idempotencyKey) return { message: "Esta operação de pagamento foi estornada anteriormente.", idempotent: true };
  await assertCompetencesOpen(String(expense.competence), paidAt.slice(0, 7));
  const now = new Date().toISOString(), movementId = crypto.randomUUID();
  try {
    await writeFinance([
      rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_expenses WHERE id=? AND scope_id=? AND competence=? AND status='PENDING' AND payment_idempotency_key IS ?)`, expenseId, FINANCIAL_SCOPE, expense.competence, expense.payment_idempotency_key),
      db().prepare(`UPDATE financial_expenses SET status='PAID',paid_at=?,method=?,paid_by_administrator_id=?,payment_idempotency_key=?,updated_at=? WHERE id=? AND status='PENDING'`).bind(paidAt, paymentMethod, admin.id, idempotencyKey, now, expenseId),
      db().prepare(`INSERT INTO financial_movements (id,scope_id,direction,category,description,amount_cents,occurred_at,method,player_id,expense_id,status,created_by_administrator_id,created_at,payment_idempotency_key) VALUES (?,?,'OUT',?,?,?,?,?,?,?,'ACTIVE',?,?,?)`).bind(movementId, FINANCIAL_SCOPE, expense.category, expense.description, expense.amount_cents, paidAt, paymentMethod, expense.player_id, expenseId, admin.id, now, idempotencyKey),
      auditStatement(admin.id, "FINANCIAL_EXPENSE_PAID", "financial_expense", expenseId, { status: "PAID", paidAt, method: paymentMethod }, expense),
    ], [String(expense.competence), paidAt.slice(0, 7)]);
  } catch (error) {
    const replay = await previousPayment();
    if (replay) return replay;
    throw error;
  }
  return { message: "Pagamento da despesa registrado." };
}

export async function reverseExpensePayment(payload: any, admin: any) {
  await ensureDb();
  const id = String(payload.expenseId || ""), reason = text(payload.reason, "motivo", 500);
  const expense: any = await db().prepare(`SELECT e.*,(SELECT id FROM financial_movements m WHERE m.expense_id=e.id AND m.status='ACTIVE' LIMIT 1) movement_id,(SELECT occurred_at FROM financial_movements m WHERE m.expense_id=e.id AND m.status='ACTIVE' LIMIT 1) movement_occurred_at FROM financial_expenses e WHERE e.id=? AND e.scope_id=?`).bind(id, FINANCIAL_SCOPE).first();
  if (!expense) throw new FinanceError("Despesa não encontrada.", 404);
  if (expense.status !== "PAID") return { message: "A despesa não possui pagamento ativo.", idempotent: true };
  if (payload.movementId && payload.movementId !== expense.movement_id) throw new FinanceError("O pagamento da despesa mudou. Confira a movimentação antes de estornar.", 409);
  await assertCompetencesOpen(String(expense.competence), String(expense.movement_occurred_at || expense.paid_at).slice(0, 7));
  const now = new Date().toISOString();
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_expenses WHERE id=? AND scope_id=? AND status='PAID' AND payment_idempotency_key IS ?)`, id, FINANCIAL_SCOPE, expense.payment_idempotency_key),
    db().prepare(`UPDATE financial_expenses SET status='PENDING',updated_at=? WHERE id=? AND status='PAID'`).bind(now, id),
    db().prepare(`UPDATE financial_movements SET status='REVERSED' WHERE expense_id=? AND status='ACTIVE'`).bind(id),
    auditStatement(admin.id, "FINANCIAL_EXPENSE_PAYMENT_REVERSED", "financial_expense", id, { status: "PENDING", reason }, expense),
  ], [String(expense.competence), String(expense.movement_occurred_at || expense.paid_at).slice(0, 7)]);
  return { message: "Pagamento da despesa estornado e caixa atualizado." };
}

export async function cancelExpense(payload: any, admin: any) {
  await ensureDb();
  const id = String(payload.expenseId || ""), reason = text(payload.reason, "motivo", 500);
  const expense: any = await db().prepare(`SELECT * FROM financial_expenses WHERE id=? AND scope_id=?`).bind(id, FINANCIAL_SCOPE).first();
  if (!expense) throw new FinanceError("Despesa não encontrada.", 404);
  if (expense.status === "CANCELLED") return { message: "Despesa já estava cancelada.", idempotent: true };
  await assertCompetencesOpen(String(expense.competence));
  if (expense.status === "PAID") throw new FinanceError("Uma despesa paga exige estorno antes do cancelamento.", 409);
  const now = new Date().toISOString();
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_expenses WHERE id=? AND scope_id=? AND status='PENDING')`, id, FINANCIAL_SCOPE),
    db().prepare(`UPDATE financial_expenses SET status='CANCELLED',cancelled_at=?,cancelled_by_administrator_id=?,cancellation_reason=?,updated_at=? WHERE id=?`).bind(now, admin.id, reason, now, id), auditStatement(admin.id, "FINANCIAL_EXPENSE_CANCELLED", "financial_expense", id, { status: "CANCELLED", reason }, expense)], [String(expense.competence)]);
  return { message: "Despesa cancelada sem excluir o histórico." };
}

export async function createRecurringExpense(payload: any, admin: any) {
  await ensureDb();
  const category = String(payload.category || "OTHER").toUpperCase(), dueDay = Number(payload.dueDay);
  if (!EXPENSE_CATEGORIES.has(category) || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw new FinanceError("Revise a categoria e o dia de vencimento.");
  const id = crypto.randomUUID(), now = new Date().toISOString(), competence = payload.competence ? normalizeCompetence(payload.competence) : null;
  const startsAt = registrationCompetence(now), shouldGenerate = Boolean(competence && competence >= startsAt);
  const data = { description: text(payload.description, "descrição", 180), category, amountCents: cents(payload.amountCents), dueDay, supplier: text(payload.supplier, "fornecedor", 180, false), notes: text(payload.notes, "observação", 1000, false), startsAt };
  if (shouldGenerate && competence) await assertCompetencesOpen(competence);
  const statements = [db().prepare(`INSERT INTO financial_recurring_expenses (id,scope_id,description,category,amount_cents,recurrence,due_day,supplier,notes,active,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,?,?,'MONTHLY',?,?,?,1,?,?,?)`).bind(id, FINANCIAL_SCOPE, data.description, category, data.amountCents, dueDay, data.supplier, data.notes, admin.id, now, now), auditStatement(admin.id, "FINANCIAL_RECURRING_EXPENSE_CREATED", "financial_recurring_expense", id, data)];
  if (shouldGenerate && competence) {
    const expenseId = crypto.randomUUID();
    statements.push(
      db().prepare(`INSERT INTO financial_expenses (id,scope_id,recurring_expense_id,description,category,amount_cents,competence,due_date,status,supplier,notes,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?)`).bind(expenseId, FINANCIAL_SCOPE, id, data.description, category, data.amountCents, competence, dueDateFor(competence, dueDay), data.supplier, data.notes, admin.id, now, now),
      auditStatement(admin.id, "FINANCIAL_RECURRING_EXPENSE_GENERATED", "financial_expense", expenseId, { competence, recurringExpenseId: id }),
    );
  }
  await writeFinance(statements, shouldGenerate && competence ? [competence] : []);
  return { id, message: shouldGenerate ? "Despesa recorrente configurada e lançamento da competência gerado." : `Despesa recorrente configurada. Os lançamentos começam em ${competenceLabel(startsAt)}.` };
}

export async function generateRecurringExpenses(payload: any, admin: any) {
  await ensureDb();
  const competence = normalizeCompetence(payload.competence);
  const created = await syncRecurringExpenses(competence, admin, false);
  return { message: created ? `${created} despesas recorrentes geradas.` : "As despesas recorrentes desta competência já estão atualizadas.", created };
}

async function syncRecurringExpenses(competence: string, admin: any, skipClosed: boolean, retry = true) {
  const closure = await db().prepare(`SELECT id FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first();
  if (closure) {
    if (skipClosed) return 0;
    await assertCompetencesOpen(competence);
  }
  const active = await db().prepare(`SELECT COUNT(*) total FROM financial_recurring_expenses WHERE scope_id=? AND active=1`).bind(FINANCIAL_SCOPE).first<number>("total");
  if (!active) {
    if (skipClosed) return 0;
    throw new FinanceError("Nenhuma despesa recorrente ativa foi configurada.");
  }
  const rows = await db().prepare(
    `SELECT r.* FROM financial_recurring_expenses r
     LEFT JOIN financial_expenses e ON e.scope_id=r.scope_id AND e.recurring_expense_id=r.id AND e.competence=?
     WHERE r.scope_id=? AND r.active=1 AND e.id IS NULL ORDER BY r.description`,
  ).bind(competence, FINANCIAL_SCOPE).all();
  const eligibleRows = rows.results.filter((row: any) => registrationCompetence(String(row.created_at)) <= competence);
  if (!eligibleRows.length) return 0;
  const now = new Date().toISOString(), ids: string[] = [], statements: any[] = [];
  for (const row of eligibleRows as any[]) {
    const id = crypto.randomUUID(); ids.push(id);
    statements.push(rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_recurring_expenses WHERE id=? AND scope_id=? AND active=1)`, row.id, FINANCIAL_SCOPE));
    statements.push(db().prepare(`INSERT INTO financial_expenses (id,scope_id,recurring_expense_id,description,category,amount_cents,competence,due_date,status,supplier,notes,created_by_administrator_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?)`).bind(id, FINANCIAL_SCOPE, row.id, row.description, row.category, row.amount_cents, competence, dueDateFor(competence, Number(row.due_day)), row.supplier, row.notes, admin.id, now, now));
  }
  statements.push(auditStatement(admin.id, "FINANCIAL_RECURRING_EXPENSES_GENERATED", "financial_expense_batch", competence, { competence, expenseIds: ids }));
  try {
    await writeFinance(statements, [competence]);
  } catch (error) {
    if (retry && ((error instanceof FinanceError && error.status === 409) || /UNIQUE constraint/i.test(String(error)))) {
      return syncRecurringExpenses(competence, admin, skipClosed, false);
    }
    throw error;
  }
  return ids.length;
}

export async function cancelRecurringExpense(payload: any, admin: any) {
  await ensureDb();
  const id = String(payload.recurringExpenseId || "");
  const recurring: any = await db().prepare(`SELECT * FROM financial_recurring_expenses WHERE id=? AND scope_id=?`).bind(id, FINANCIAL_SCOPE).first();
  if (!recurring) throw new FinanceError("Configuração de despesa recorrente não encontrada.", 404);
  if (!recurring.active) return { message: "A recorrência já estava cancelada.", idempotent: true };
  const now = new Date().toISOString(), cancelledFrom = registrationCompetence(now);
  const futurePending = await db().prepare(
    `SELECT e.* FROM financial_expenses e
     LEFT JOIN financial_monthly_closures mc ON mc.scope_id=e.scope_id AND mc.competence=e.competence
     WHERE e.scope_id=? AND e.recurring_expense_id=? AND e.status='PENDING' AND e.competence>? AND mc.id IS NULL
     ORDER BY e.competence`,
  ).bind(FINANCIAL_SCOPE, id, cancelledFrom).all();
  const statements: any[] = [
    db().prepare(`UPDATE financial_recurring_expenses SET active=0,updated_at=? WHERE id=? AND scope_id=?`).bind(now, id, FINANCIAL_SCOPE),
  ];
  for (const expense of futurePending.results as any[]) {
    statements.push(
      db().prepare(`UPDATE financial_expenses SET status='CANCELLED',cancelled_at=?,cancelled_by_administrator_id=?,cancellation_reason='Configuração recorrente cancelada',updated_at=? WHERE id=? AND status='PENDING' AND NOT EXISTS (SELECT 1 FROM financial_monthly_closures c WHERE c.scope_id=financial_expenses.scope_id AND c.competence=financial_expenses.competence)`).bind(now, admin.id, now, expense.id),
      auditStatement(admin.id, "FINANCIAL_EXPENSE_CANCELLED", "financial_expense", String(expense.id), { status: "CANCELLED", reason: "Configuração recorrente cancelada" }, expense),
    );
  }
  statements.push(auditStatement(admin.id, "FINANCIAL_RECURRING_EXPENSE_CANCELLED", "financial_recurring_expense", id, { active: false, cancelledFutureExpenses: futurePending.results.length }, recurring));
  await writeFinance(statements, futurePending.results.map((expense: any) => String(expense.competence)));
  const count = futurePending.results.length;
  return { message: count ? `Configuração recorrente cancelada e ${count} ${count === 1 ? "lançamento futuro pendente foi cancelado" : "lançamentos futuros pendentes foram cancelados"}.` : "Configuração recorrente cancelada. Não havia lançamentos futuros pendentes.", cancelledFutureExpenses: count };
}

export async function closeMonth(payload: any, admin: any) {
  await ensureDb();
  const competence = normalizeCompetence(payload.competence);
  const existing: any = await db().prepare(`SELECT id FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first();
  if (existing) return { id: existing.id, message: "Esta competência já foi fechada.", idempotent: true };
  await syncRecurringExpenses(competence, admin, true);
  const ledgerVersion = `SELECT COALESCE(MAX(rowid),0) AS version FROM audit_logs WHERE entity_type GLOB 'financial_*'`;
  const version = Number(await db().prepare(ledgerVersion).first("version"));
  const view: any = await loadFinance(competence, admin, false, true), id = crypto.randomUUID(), now = new Date().toISOString();
  const snapshot = { competence, summary: view.summary, monthlyPlayers: view.charges.filter((item: any) => item.type === "MONTHLY_FEE").length };
  if (payload.expectedSummary && JSON.stringify(comparableClosure(payload.expectedSummary, payload.expectedMonthlyPlayers))
    !== JSON.stringify(comparableClosure(snapshot.summary, snapshot.monthlyPlayers))) {
    throw new FinanceError("Os valores da competência mudaram. Confira a nova prévia antes de registrar o fechamento.", 409);
  }
  try {
    await writeFinance([
      rejectFinanceWrite(`(${ledgerVersion})<>?`, version),
      db().prepare(`INSERT INTO financial_monthly_closures (id,scope_id,competence,snapshot,closed_by_administrator_id,closed_at) VALUES (?,?,?,?,?,?)`).bind(id, FINANCIAL_SCOPE, competence, JSON.stringify(snapshot), admin.id, now),
      auditStatement(admin.id, "FINANCIAL_MONTH_CLOSED", "financial_monthly_closure", id, snapshot),
    ], [competence]);
  } catch (error) {
    const closed: any = await db().prepare(`SELECT id FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first();
    if (closed) return { id: closed.id, message: "Esta competência já foi fechada.", idempotent: true };
    throw error;
  }
  return { id, message: "Fechamento mensal registrado." };
}

export async function reopenMonth(payload: any, admin: any) {
  await ensureDb();
  const competence = normalizeCompetence(payload.competence);
  const closure: any = await db().prepare(`SELECT * FROM financial_monthly_closures WHERE scope_id=? AND competence=?`).bind(FINANCIAL_SCOPE, competence).first();
  if (!closure) return { message: "A competência já está aberta.", idempotent: true };
  if (payload.closureId && payload.closureId !== closure.id) throw new FinanceError("O fechamento mudou. Confira os valores antes de reabrir.", 409);
  const previous = { competence, snapshot: JSON.parse(closure.snapshot), closedAt: closure.closed_at, closedByAdministratorId: closure.closed_by_administrator_id };
  await writeFinance([
    rejectFinanceWrite(`NOT EXISTS (SELECT 1 FROM financial_monthly_closures WHERE id=? AND scope_id=?)`, closure.id, FINANCIAL_SCOPE),
    db().prepare(`DELETE FROM financial_monthly_closures WHERE id=? AND scope_id=?`).bind(closure.id, FINANCIAL_SCOPE),
    auditStatement(admin.id, "FINANCIAL_MONTH_REOPENED", "financial_monthly_closure", closure.id, { competence, status: "OPEN" }, previous),
  ]);
  return { message: `A competência ${competenceLabel(competence)} foi reaberta para correções.` };
}
