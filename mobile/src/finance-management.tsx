import { useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import type { ApiError } from "@/api";
import { useMobileBranding } from "@/branding";
import { Button, Card, EmptyState, Field } from "@/components";
import { FinanceFormModal, type FinanceForm } from "@/finance-forms";
import { FinanceMetrics, FinanceRow, FinanceTabs, FinanceText } from "@/finance-ui";
import {
  competenceLabel, expenseCategories, financeDateLabel, money, monthlyPaymentsMessage, paymentMethods,
  type FinanceSummary, type ManagerFinance,
} from "@/finance";
import { shareText } from "@/sharing";
import { Select } from "@/statistics-ui";

const sections = options(["summary", "Resumo"], ["charges", "Cobranças"], ["expenses", "Despesas"], ["more", "Mais"]);
const extraSections = options(["movements", "Movimentações"], ["closing", "Fechamento"]);
const chargeTypes = options(["monthly", "Mensalidades"], ["other", "Avulsas"]);
const expenseTypes = options(["expenses", "Lançamentos"], ["recurrences", "Recorrências"]);
const chargeFilters = options(["ALL", "Todas"], ["PENDING", "Pendentes"], ["OVERDUE", "Atrasadas"], ["PAID", "Pagas"]);
const expenseFilters = options(["ALL", "Todas"], ["PENDING", "A pagar"], ["PAID", "Pagas"]);
const directions = options(["ALL", "Todas"], ["IN", "Entradas"], ["OUT", "Saídas"]);
const movementStatus = options(["ACTIVE", "Confirmadas"], ["REVERSED", "Estornadas"], ["ALL", "Todas"]);

type ManageProps = { data: ManagerFinance; readOnly: boolean; open(form: FinanceForm): void };

export function FinanceManagement({ data, stale, refresh, refreshAfterWrite, section, onSection, newCharge, clearNewCharge }: {
  data: ManagerFinance;
  stale: boolean;
  refresh(): Promise<unknown>;
  refreshAfterWrite(): Promise<unknown>;
  section: string;
  onSection(value: string): void;
  newCharge?: string;
  clearNewCharge?: () => void;
}) {
  const [extraSection, setExtraSection] = useState("movements");
  const [form, setForm] = useState<FinanceForm | null>(null);
  const [notice, setNotice] = useState("");
  const [reloading, setReloading] = useState(false);
  const { palette } = useMobileBranding();
  const readOnly = stale || reloading;
  const locked = readOnly || !!data.closure;
  const manage = { data, readOnly, open };

  useEffect(() => {
    if (!newCharge) return;
    clearNewCharge?.();
    onSection("charges");
    if (locked) {
      setNotice(data.closure ? "A competência está fechada." : "Atualize o financeiro antes de criar uma cobrança.");
      return;
    }
    setNotice("");
    setForm({ kind: "charge" });
  }, [newCharge, clearNewCharge, onSection, locked, data.closure]);

  function open(next: FinanceForm) {
    if (readOnly) return;
    setNotice("");
    setForm(next);
  }

  function onSaved(message: string) {
    setForm(null);
    setNotice(message);
    setReloading(true);
    void refreshAfterWrite().finally(() => setReloading(false));
  }

  function onRejected(error: ApiError) {
    if ([401, 403, 404, 409].includes(error.status) || error.kind === "network" || error.status >= 500) void refresh();
  }

  const usesOpenMonth = form && !(form.kind === "settings" || (form.kind === "confirm" && ["reopen-month", "cancel-recurring-expense"].includes(form.write.action)));
  return <>
    <FinanceTabs value={section} onChange={onSection} options={sections}/>
    {notice && <Card style={{ backgroundColor: palette.successSoft }}><Text accessibilityLiveRegion="polite" style={{ color: palette.success }}>{notice}</Text></Card>}
    {data.closure && !(section === "more" && extraSection === "closing") && <Card style={[styles.gap, { backgroundColor: data.closure.isOutdated ? palette.warningSoft : palette.selectedSoft }]}>
      <FinanceText heading>{data.closure.isOutdated ? "Fechamento desatualizado" : "Competência fechada"}</FinanceText>
      <FinanceText muted>Consulte o fechamento para revisar os valores ou reabrir a competência.</FinanceText>
      <Button title="Ver fechamento" variant="secondary" onPress={() => { setExtraSection("closing"); onSection("more"); }}/>
    </Card>}
    {section === "summary" && <Summary data={data}/>}
    {section === "charges" && <Charges {...manage}/>}
    {section === "expenses" && <Expenses {...manage}/>}
    {section === "more" && <>
      <FinanceTabs value={extraSection} onChange={setExtraSection} options={extraSections}/>
      {extraSection === "movements" ? <Movements {...manage}/> : <Closing {...manage}/>}
    </>}
    {form && <FinanceFormModal form={form} data={data} blocked={Boolean(usesOpenMonth && locked) || reloading}
      onClose={() => setForm(null)} onSaved={onSaved} onRejected={onRejected}/>}
  </>;
}

function Summary({ data }: { data: ManagerFinance }) {
  const { palette } = useMobileBranding();
  const s = data.summary;
  async function share() {
    try { await shareText(monthlyPaymentsMessage(data)); }
    catch (cause) { Alert.alert("Não foi possível compartilhar", cause instanceof Error ? cause.message : "Tente novamente."); }
  }

  return <>
    <Card style={[styles.gap, { backgroundColor: palette.header }]}>
      <Text style={{ color: palette.headerText }}>Saldo atual</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.balance, { color: palette.headerText }]}>{money(s.currentBalanceCents)}</Text>
      <Text style={{ color: palette.headerAccent }}>Resultado do mês · {money(s.resultCents)}</Text>
    </Card>
    <FinanceMetrics values={monthMetrics(s)}/>
    <Card style={styles.gap}>
      <FinanceText heading>Situação dos mensalistas</FinanceText>
      <View style={styles.players}>
        <FinanceText>{s.players.current} em dia</FinanceText>
        <FinanceText>{s.players.pending} pendentes</FinanceText>
        <FinanceText>{s.players.overdue} atrasados</FinanceText>
      </View>
    </Card>
    <Button title="Compartilhar parcial no WhatsApp" icon="whatsapp" variant="secondary"
      disabled={!data.charges.some(charge => charge.type === "MONTHLY_FEE" && charge.storedStatus !== "CANCELLED")} onPress={() => void share()}/>
    {!!s.nextExpenses?.length && <>
      <FinanceText heading>Próximas despesas</FinanceText>
      {s.nextExpenses.map(expense => <FinanceRow key={expense.id} title={expense.description} detail={`Vence em ${financeDateLabel(expense.dueDate)}`}
        value={money(expense.amountCents)} status={expense.status}/>)}
    </>}
  </>;
}

function Charges({ data, readOnly, open }: ManageProps) {
  const [type, setType] = useState("monthly");
  const [filter, setFilter] = useState("ALL");
  const [selection, setSelection] = useState<string | null>(null);
  const monthly = type === "monthly";
  const charges = data.charges.filter(charge => (charge.type === "MONTHLY_FEE") === monthly);
  const shown = charges.filter(charge => filter === "ALL" || charge.status === filter);
  const billedIds = new Set(charges.map(charge => charge.playerId));
  const missingGoalkeepers = data.players.some(player => player.active && player.type === "goalkeeper" && !billedIds.has(player.id));
  const locked = readOnly || !!data.closure;

  return <>
    <FinanceTabs value={type} onChange={setType} options={chargeTypes}/>
    {monthly ? <>
      {(!charges.length || missingGoalkeepers) && <Button title={charges.length ? "Incluir goleiros" : "Gerar mensalidades"} icon="plus-circle" disabled={locked}
        onPress={() => open({ kind: "generate", includeGoalkeepers: missingGoalkeepers, goalkeepersOnly: charges.length > 0 })}/>}
      <Button title="Configurar mensalidades" icon="gear" variant="secondary" disabled={readOnly} onPress={() => open({ kind: "settings" })}/>
    </> : <Button title="Nova cobrança avulsa" icon="plus-circle" disabled={locked} onPress={() => open({ kind: "charge" })}/>}
    <FinanceTabs value={filter} onChange={setFilter} options={chargeFilters} compact/>
    {shown.map(charge => {
      const title = charge.playerName || charge.description;
      const cancellable = charge.storedStatus !== "CANCELLED" && charge.paidCents === 0;
      const payable = charge.storedStatus === "PENDING" && charge.remainingCents > 0;
      const active = selection === charge.id && !locked;
      return <View key={charge.id} style={styles.gap}>
        <FinanceRow title={title} detail={[
          charge.playerName && !monthly ? charge.description : null,
          `Vence em ${financeDateLabel(charge.dueDate)}`,
          `Pago ${money(charge.paidCents)}`, `Restante ${money(charge.remainingCents)}`,
          charge.origin === "AUTO_GUEST_ATTENDANCE" ? "Gerada automaticamente" : null,
        ].filter(Boolean).join(" · ")} value={money(charge.amountCents)} status={charge.status}
          onPress={!locked && (payable || cancellable) ? () => setSelection(active ? null : charge.id) : undefined}/>
        {active && (payable || cancellable) && <Card style={styles.gap}>
          {payable && <Button title="Registrar pagamento" onPress={() => open({ kind: "receive", charge })}/>}
          {cancellable && <>
            {monthly && <Button title={charge.storedStatus === "EXEMPT" ? "Remover isenção" : "Isentar cobrança"} variant="secondary"
              onPress={() => open({ kind: "confirm", title: charge.storedStatus === "EXEMPT" ? "Remover isenção?" : "Isentar cobrança?", detail: title, write: { action: "toggle-charge-exemption", chargeId: charge.id, expectedStatus: charge.storedStatus } })}/>}
            <Button title="Cancelar cobrança" variant="secondary" onPress={() => open({ kind: "reason", title: "Cancelar cobrança", detail: title, write: { action: "cancel-charge", chargeId: charge.id } })}/>
          </>}
        </Card>}
      </View>;
    })}
    {!shown.length && <EmptyState title="Nenhuma cobrança" message="Nenhuma cobrança corresponde à seleção."/>}
  </>;
}

function Expenses({ data, readOnly, open }: ManageProps) {
  const [type, setType] = useState("expenses");
  const [filter, setFilter] = useState("ALL");
  const [selection, setSelection] = useState<string | null>(null);
  const shown = data.expenses.filter(expense => filter === "ALL" || expense.storedStatus === filter);
  const locked = readOnly || !!data.closure;
  const list = type === "expenses";

  return <>
    <FinanceTabs options={expenseTypes} value={type} onChange={setType}/>
    <Button title={list ? "Nova despesa" : "Nova recorrência"} icon="plus-circle" disabled={locked} onPress={() => open({ kind: list ? "expense" : "recurring" })}/>
    {list ? <>
      <FinanceTabs options={expenseFilters} value={filter} onChange={setFilter} compact/>
      {shown.map(expense => {
        const pending = expense.storedStatus === "PENDING";
        const selected = selection === expense.id && pending && !locked;
        return <View key={expense.id} style={styles.gap}>
          <FinanceRow title={expense.description} detail={[
            `Vence em ${financeDateLabel(expense.dueDate)}`,
            expense.matchTitle || expenseCategories.find(item => item.value === expense.category)?.label,
            expense.supplier, expense.recurringExpenseId ? "Recorrente" : null,
          ].filter(Boolean).join(" · ")} value={money(expense.amountCents)} status={expense.status}
            onPress={pending && !locked ? () => setSelection(selected ? null : expense.id) : undefined}/>
          {selected && <Card style={styles.gap}>
            <Button title="Registrar pagamento" onPress={() => open({ kind: "pay", expense })}/>
            <Button title="Cancelar despesa" variant="secondary" onPress={() => open({ kind: "reason", title: "Cancelar despesa", detail: expense.description, write: { action: "cancel-expense", expenseId: expense.id } })}/>
          </Card>}
        </View>;
      })}
      {!shown.length && <EmptyState title="Nenhuma despesa" message="Nenhuma despesa corresponde à seleção."/>}
    </> : <>
      <Button title="Gerar despesas do mês" variant="secondary" disabled={locked || !data.recurringExpenses.some(item => item.active)}
        onPress={() => open({ kind: "confirm", title: "Gerar despesas recorrentes?", detail: competenceLabel(data.competence), write: { action: "generate-recurring-expenses", competence: data.competence } })}/>
      {data.recurringExpenses.map(item => {
        const selected = selection === item.id && item.active && !readOnly;
        return <View key={item.id} style={styles.gap}>
          <FinanceRow title={item.description} detail={`Vence no dia ${item.dueDay} · ${item.active ? "Ativa" : "Cancelada"}`} value={money(item.amountCents)}
            onPress={item.active && !readOnly ? () => setSelection(selected ? null : item.id) : undefined}/>
          {selected && <Button title="Cancelar recorrência" variant="secondary" onPress={() => open({
            kind: "confirm", title: "Cancelar recorrência?", detail: `${item.description} · Despesas futuras pendentes em competências abertas serão canceladas.`,
            write: { action: "cancel-recurring-expense", recurringExpenseId: item.id },
          })}/>}
        </View>;
      })}
      {!data.recurringExpenses.length && <EmptyState title="Nenhuma recorrência" message="Cadastre despesas mensais para gerar os lançamentos."/>}
    </>}
  </>;
}

function Movements({ data, readOnly, open }: ManageProps) {
  const [direction, setDirection] = useState("ALL");
  const [status, setStatus] = useState("ACTIVE");
  const [method, setMethod] = useState("ALL");
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase("pt-BR");
  const shown = data.movements.filter(item =>
    (direction === "ALL" || item.direction === direction) && (status === "ALL" || item.status === status) && (method === "ALL" || item.method === method) &&
    `${item.description} ${item.playerName || ""} ${item.category} ${expenseCategories.find(category => category.value === item.category)?.label || ""}`.toLocaleLowerCase("pt-BR").includes(query));

  return <>
    <Field label="Buscar movimentações" accessibilityLabel="Buscar por descrição, jogador ou categoria" value={search} onChangeText={setSearch} placeholder="Descrição, jogador ou categoria"/>
    <FinanceTabs options={directions} value={direction} onChange={setDirection} compact/>
    <Select label="Método de pagamento" value={method} onChange={setMethod} options={[{ value: "ALL", label: "Todos os métodos" }, ...paymentMethods]}/>
    <Select label="Status" value={status} onChange={setStatus} options={movementStatus}/>
    {shown.map(item => {
      const reversible = !readOnly && !data.closure && item.status === "ACTIVE" && (item.paymentId || item.expenseId);
      const detail = [financeDateLabel(item.occurredAt), item.playerName, paymentMethods.find(method => method.value === item.method)?.label, item.chargeId ? "Cobrança" : item.expenseId ? "Despesa" : null].filter(Boolean).join(" · ");
      return <FinanceRow key={item.id} title={item.description} detail={detail} value={`${item.direction === "IN" ? "+" : "−"} ${money(item.amountCents)}`} status={item.status}
        onPress={reversible ? () => open({
          kind: "reason", title: "Estornar pagamento", detail: `${item.description} · ${money(item.amountCents)}`,
          write: item.paymentId ? { action: "reverse-payment", paymentId: item.paymentId } : { action: "reverse-expense-payment", expenseId: item.expenseId, movementId: item.id },
        }) : undefined}/>;
    })}
    {!shown.length && <EmptyState title="Nenhuma movimentação" message="Nenhuma movimentação corresponde aos filtros."/>}
  </>;
}

function Closing({ data, readOnly, open }: ManageProps) {
  const { closure, competence } = data;
  const summary = closure?.summary ?? data.summary;
  return <>
    <Card style={styles.gap}>
      <FinanceText heading>{closure ? "Competência fechada" : "Prévia do fechamento"}</FinanceText>
      <FinanceText muted>{closure ? `Fechada em ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(closure.closedAt))}`
        : "O fechamento registra os valores desta competência e bloqueia alterações nos lançamentos."}</FinanceText>
    </Card>
    {closure?.isOutdated && <Card style={styles.gap}>
      <FinanceText heading>Fechamento desatualizado</FinanceText>
      <FinanceText muted>Os cartões mostram os valores registrados no fechamento. O caixa atualizado tem resultado de {money(closure.liveSummary.resultCents)} e saldo de {money(closure.liveSummary.currentBalanceCents)}.</FinanceText>
    </Card>}
    <FinanceMetrics values={[
      ...monthMetrics(summary), { label: "Resultado do mês", amount: summary.resultCents, tone: summary.resultCents < 0 ? "negative" : "positive" },
      { label: "Saldo anterior", amount: summary.previousBalanceCents }, { label: "Saldo final", amount: summary.currentBalanceCents },
    ]}/>
    <FinanceText muted>Mensalidades lançadas · {closure?.monthlyPlayers ?? data.charges.filter(charge => charge.type === "MONTHLY_FEE").length}</FinanceText>
    <Button title={closure ? "Reabrir competência" : "Registrar fechamento"} disabled={readOnly} variant={closure ? "secondary" : "primary"}
      onPress={() => open({
        kind: "confirm", title: closure ? "Reabrir competência?" : "Registrar fechamento?",
        detail: closure ? `${competenceLabel(competence)} voltará a aceitar alterações. Depois das correções, registre um novo fechamento.`
          : `${competenceLabel(competence)} ficará bloqueada para novos lançamentos, baixas e estornos.`,
        write: closure ? { action: "reopen-month", competence, closureId: closure.id } : {
          action: "close-month", competence, expectedSummary: data.summary,
          expectedMonthlyPlayers: data.charges.filter(charge => charge.type === "MONTHLY_FEE").length,
        },
      })}/>
  </>;
}

function monthMetrics(summary: FinanceSummary) {
  return [
    { label: "Receitas recebidas", amount: summary.incomeCents, tone: "positive" as const },
    { label: "Despesas pagas", amount: summary.expenseCents, tone: "negative" as const },
    { label: "A receber", amount: summary.receivableCents },
    { label: "A pagar", amount: summary.payableCents },
  ];
}

function options(...entries: [string, string][]) {
  return entries.map(([value, label]) => ({ value, label }));
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  balance: { fontSize: 33, fontWeight: "900" },
  players: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
});
