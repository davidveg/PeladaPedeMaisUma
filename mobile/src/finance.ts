import type { Account } from "./types";

export type FinanceCharge = {
  id: string;
  playerId?: string | null;
  playerName?: string | null;
  type: string;
  origin?: string;
  description: string;
  amountCents: number;
  paidCents: number;
  remainingCents: number;
  competence: string;
  dueDate: string;
  status: string;
  storedStatus: string;
  lastPaidAt?: string | null;
};

export type FinanceExpense = {
  id: string;
  type: string;
  description: string;
  category: string;
  amountCents: number;
  dueDate: string;
  status: string;
  storedStatus: string;
  matchTitle?: string | null;
  supplier?: string | null;
  recurringExpenseId?: string | null;
};

export type FinanceMovement = {
  id: string;
  direction: "IN" | "OUT";
  description: string;
  category: string;
  amountCents: number;
  occurredAt: string;
  method: string | null;
  playerName: string | null;
  chargeId: string | null;
  paymentId: string | null;
  expenseId: string | null;
  status: string;
};

export type FinanceSettings = {
  defaultMonthlyFeeCents: number;
  defaultDueDay: number;
  openingBalanceCents: number;
  initialCompetence: string;
  pixKey?: string | null;
};

export type FinancePlayer = {
  id: string;
  displayName: string;
  type: string;
  primaryPosition: string | null;
  active: boolean;
  monthlyEnabled: boolean;
  customMonthlyFeeCents: number | null;
};

export type FinanceSummary = {
  currentBalanceCents: number;
  incomeCents: number;
  expenseCents: number;
  resultCents: number;
  receivableCents: number;
  payableCents: number;
  previousBalanceCents: number;
  players: { current: number; pending: number; overdue: number };
  nextExpenses: FinanceExpense[];
};

type FinanceBase = {
  competence: string;
  charges: FinanceCharge[];
};

export type ManagerFinance = FinanceBase & {
  viewer: { canManage: true };
  settings: FinanceSettings;
  summary: FinanceSummary;
  expenses: FinanceExpense[];
  movements: FinanceMovement[];
  players: FinancePlayer[];
  matches: { id: string; title: string; matchAt: string }[];
  recurringExpenses: { id: string; description: string; category: string; amountCents: number; dueDay: number; active: boolean }[];
  closure: { id: string; closedAt: string; summary: FinanceSummary; monthlyPlayers: number; isOutdated: boolean; liveSummary: FinanceSummary } | null;
};

export type PlayerFinance = FinanceBase & {
  viewer: { canManage?: false; playerId: string };
  payments: { id: string; chargeId: string; amountCents: number; paidAt: string; method: string; status: string }[];
  totalPendingCents: number;
};

export type FinancePayload = ManagerFinance | PlayerFinance;

export function canManageFinance(data: FinancePayload): data is ManagerFinance {
  return data.viewer.canManage === true;
}

export const financeStatusLabels: Record<string, string> = {
  PAID: "Pago", PENDING: "Pendente", OVERDUE: "Atrasado", EXEMPT: "Isento", CANCELLED: "Cancelado",
  COMPLETED: "Confirmado", ACTIVE: "Confirmado", REVERSED: "Estornado",
};

export const paymentMethods = [
  { value: "PIX", label: "Pix" }, { value: "CASH", label: "Dinheiro" }, { value: "TRANSFER", label: "Transferência" },
  { value: "CARD", label: "Cartão" }, { value: "OTHER", label: "Outro" },
];

export const expenseCategories = [
  { value: "FIELD", label: "Aluguel do campo" }, { value: "REFEREE", label: "Arbitragem" }, { value: "WATER", label: "Água" },
  { value: "BALLS", label: "Bolas" }, { value: "BIBS", label: "Coletes" }, { value: "EQUIPMENT", label: "Equipamentos" },
  { value: "SOCIAL", label: "Confraternização" }, { value: "MAINTENANCE", label: "Manutenção" }, { value: "OTHER", label: "Outras" },
];

export function financeEntryVisible(account: Account | null | undefined, enabled: boolean) {
  if (!enabled || !account) return false;
  return Boolean(account.playerId || account.role === "admin" || (account.role === "moderator" && account.permissions?.includes("FINANCE_MANAGE")));
}

export function money(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0) / 100).replace(/\u00a0/g, " ");
}

export function competenceLabel(value: string) {
  const [year, month] = value.split("-").map(Number);
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  return label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1);
}

export function moveCompetence(value: string, delta: number) {
  const [year, month] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function localFinanceDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}

export function financeDateLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export function parseFinanceDate(value: string) {
  const date = /^\d{2}\/\d{2}\/\d{4}$/.test(value.trim()) ? value.trim().split("/").reverse().join("-") : value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

export function parseFinanceAmount(value: string) {
  const match = /^(-?)(\d+|\d{1,3}(?:\.\d{3})+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[2].replace(/\./g, "")) * 100 + Number((match[3] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? (match[1] ? -cents : cents) : null;
}

export function financeAmountInput(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export function monthlyPaymentsMessage(data: FinanceBase & { settings?: Pick<FinanceSettings, "defaultMonthlyFeeCents" | "pixKey"> }) {
  const charges = data.charges
    .filter(charge => charge.type === "MONTHLY_FEE" && charge.playerName && charge.storedStatus !== "CANCELLED")
    .sort((left, right) => String(left.playerName).localeCompare(String(right.playerName), "pt-BR", { sensitivity: "base" }));
  const lines = charges.map((charge, index) => `${index + 1} - ${charge.playerName}: ${paymentMarker(charge)}`.trimEnd());
  const activeAmounts = new Set(charges.map(charge => charge.amountCents));
  const standard = data.settings?.defaultMonthlyFeeCents || 0;
  const amount = activeAmounts.size === 1
    ? `Valor: ${money([...activeAmounts][0] ?? standard)}`
    : activeAmounts.size > 1
      ? `Valor padrão: ${money(standard)}\n_Alguns mensalistas possuem valor personalizado._`
      : `Valor: ${money(standard)}`;
  const pix = String(data.settings?.pixKey || "").trim();
  const month = competenceLabel(data.competence).toLocaleLowerCase("pt-BR").replace(" de ", " ");
  return `*Pagamento ${month}:*\n\n${lines.join("\n")}${pix ? `\n\n*ATENÇÃO: PIX para pagamento:* ${pix}` : ""}\n\n${amount}`;
}

function paymentMarker(charge: FinanceCharge) {
  if (charge.storedStatus === "PAID") return `✅${charge.lastPaidAt?.slice(0, 7) && charge.lastPaidAt.slice(0, 7) < charge.competence ? " (antecipou)" : ""}`;
  if (charge.storedStatus === "EXEMPT") return "ISENTO";
  if (charge.storedStatus === "CANCELLED") return "CANCELADO";
  if (charge.paidCents > 0) return `🟡 parcial: ${money(charge.paidCents)} de ${money(charge.amountCents)}`;
  return "";
}
