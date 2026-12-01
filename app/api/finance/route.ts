/* eslint-disable @typescript-eslint/no-explicit-any */
import { playerAccountRequired, staffRequired } from "../../../lib/database";
import { isFinanceEnabled } from "../../../lib/finance-feature";
import {
  cancelCharge, cancelExpense, cancelRecurringExpense, closeMonth, createCharge, createExpense, createRecurringExpense,
  FinanceError, generateMonthlyFees, generateRecurringExpenses, loadFinance, payExpense,
  registerPayment, reopenMonth, reverseExpensePayment, reversePayment, saveSettings, toggleChargeExemption,
} from "../../../lib/finance-service";

const noStore = { "cache-control": "private, no-store", vary: "Cookie, Authorization" };

export async function GET(request: Request) {
  if (!(await isFinanceEnabled())) return disabled();
  request = financeAuthRequest(request);
  const viewer: any = await playerAccountRequired(request);
  if (!viewer) return Response.json({ error: "Não autorizado." }, { status: 401, headers: noStore });
  const parameters = new URL(request.url).searchParams;
  const selfOnly = parameters.get("view") === "self";
  const manager: any = selfOnly ? null : await staffRequired(request, "FINANCE_MANAGE");
  try { return Response.json(await loadFinance(parameters.get("competence"), manager || viewer, selfOnly, Boolean(manager)), { headers: noStore }); }
  catch (error: any) { return failure(error); }
}

export async function POST(request: Request) {
  if (!(await isFinanceEnabled())) return disabled();
  request = financeAuthRequest(request);
  const admin: any = await staffRequired(request, "FINANCE_MANAGE");
  if (!admin) {
    if (!(await playerAccountRequired(request))) return Response.json({ error: "Não autorizado." }, { status: 401, headers: noStore });
    return Response.json({ error: "Sem permissão para administrar o financeiro." }, { status: 403, headers: noStore });
  }
  const payload = await request.json().catch(() => ({})) as any;
  try {
    const actions: Record<string, (body: any, account: any) => Promise<any>> = {
      "save-settings": saveSettings, "generate-monthly": generateMonthlyFees, "create-charge": createCharge,
      "register-payment": registerPayment, "reverse-payment": reversePayment, "cancel-charge": cancelCharge,
      "toggle-charge-exemption": toggleChargeExemption,
      "create-expense": createExpense, "pay-expense": payExpense, "cancel-expense": cancelExpense,
      "reverse-expense-payment": reverseExpensePayment,
      "create-recurring-expense": createRecurringExpense, "generate-recurring-expenses": generateRecurringExpenses,
      "cancel-recurring-expense": cancelRecurringExpense,
      "close-month": closeMonth, "reopen-month": reopenMonth,
    };
    const action = String(payload?.action || "");
    if (!Object.hasOwn(actions, action)) throw new FinanceError("Ação financeira inválida.");
    return Response.json(await actions[action](payload, admin), { headers: noStore });
  } catch (error: any) { return failure(error); }
}

function financeAuthRequest(request: Request) {
  if (!/^Bearer\s+/i.test(request.headers.get("authorization") || "") || !request.headers.has("cookie")) return request;
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  return new Request(request, { headers });
}

function failure(error: any) {
  const status = error instanceof FinanceError ? error.status : 500;
  return Response.json({ error: status === 500 ? "Não foi possível concluir a operação financeira." : error.message }, { status, headers: noStore });
}

function disabled() {
  return Response.json({ error: "O módulo financeiro está desativado." }, { status: 404, headers: noStore });
}
