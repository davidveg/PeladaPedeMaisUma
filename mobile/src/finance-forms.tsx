import { useRef, useState, type ReactNode } from "react";
import * as Crypto from "expo-crypto";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, apiFetch, jsonMutation } from "@/api";
import { useMobileBranding } from "@/branding";
import { Button, Field } from "@/components";
import {
  expenseCategories, financeAmountInput, financeDateLabel, localFinanceDate, money, parseFinanceAmount, parseFinanceDate, paymentMethods,
  type FinanceCharge, type FinanceExpense, type FinancePlayer, type ManagerFinance,
} from "@/finance";
import { FinanceText } from "@/finance-ui";
import { Select } from "@/statistics-ui";

export type FinanceWrite = Record<string, unknown> & { action: string };
export type FinanceForm =
  | { kind: "receive"; charge: FinanceCharge }
  | { kind: "pay"; expense: FinanceExpense }
  | { kind: "charge" }
  | { kind: "expense" }
  | { kind: "recurring" }
  | { kind: "settings" }
  | { kind: "reason"; title: string; detail: string; write: FinanceWrite }
  | { kind: "confirm"; title: string; detail: string; write: FinanceWrite }
  | { kind: "generate"; includeGoalkeepers: boolean; goalkeepersOnly: boolean };

type FormContent = { title: string; detail?: string; label?: string; danger?: boolean; children?: ReactNode; build(): FinanceWrite };
type FormProps = { onClose(): void; onSaved(message: string): void; onRejected(error: ApiError): void; blocked: boolean };

export function FinanceFormModal({ form, data, ...props }: FormProps & { form: FinanceForm; data: ManagerFinance }) {
  switch (form.kind) {
    case "receive": return <PaymentForm charge={form.charge} {...props}/>;
    case "pay": return <PaymentForm expense={form.expense} {...props}/>;
    case "charge": case "expense": case "recurring": return <NewEntry data={data} kind={form.kind} {...props}/>;
    case "settings": return <SettingsForm data={data} {...props}/>;
    case "generate": return <GenerateForm data={data} options={form} {...props}/>;
    case "reason": return <ReasonForm form={form} {...props}/>;
    case "confirm": return <FinanceDialog {...props} title={form.title} detail={form.detail} label="Confirmar" build={() => form.write}/>;
  }
}

function FinanceDialog({ title, detail, label = "Salvar", danger, children, build, onClose, onSaved, onRejected, blocked }: FormContent & FormProps) {
  const { palette } = useMobileBranding();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const inFlight = useRef(false);
  const pending = useRef<FinanceWrite | null>(null);

  async function submit() {
    if (inFlight.current || needsReview || (blocked && !pending.current)) return;
    let body: FinanceWrite;
    try { body = pending.current ?? build(); }
    catch (cause) { setError((cause as Error).message); return; }

    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch<{ message: string }>("/api/finance", jsonMutation("POST", body));
      if (typeof response.message !== "string") throw new ApiError("Resposta incompleta do servidor.", 502);
      onSaved(response.message);
    } catch (cause) {
      if (cause instanceof ApiError && (cause.kind === "network" || cause.status >= 500)) {
        const payment = body.action === "register-payment" || body.action === "pay-expense";
        pending.current = payment ? body : null;
        setUncertain(payment);
        setNeedsReview(!payment);
        setError(payment
          ? "Sem confirmação do servidor. Tente novamente para consultar ou reenviar o mesmo registro com segurança."
          : "Sem confirmação do servidor. Feche este formulário e confira os lançamentos antes de repetir a operação.");
        onRejected(cause);
      } else {
        pending.current = null;
        setUncertain(false);
        setError(cause instanceof Error ? cause.message : "Não foi possível concluir a operação.");
        if (cause instanceof ApiError) {
          if ([401, 403, 404, 409].includes(cause.status)) setNeedsReview(true);
          onRejected(cause);
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => !inFlight.current && onClose()}>
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.cream }]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.fill}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{title}</Text>
          {detail && <FinanceText muted>{detail}</FinanceText>}
          {!uncertain && !needsReview && !blocked && <View pointerEvents={busy ? "none" : "auto"} style={styles.fields}>{children}</View>}
          {blocked && !uncertain && <FinanceText muted>As alterações desta competência estão bloqueadas. Atualize a consulta ou confira o fechamento.</FinanceText>}
          {error && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{error}</Text>}
          {!needsReview && <Button title={uncertain ? "Tentar novamente" : label} busy={busy} disabled={blocked && !uncertain} variant={danger ? "danger" : "primary"} onPress={() => void submit()}/>}
          <Button title={needsReview || uncertain || blocked ? "Fechar" : "Cancelar"} disabled={busy} variant="secondary" onPress={() => !inFlight.current && onClose()}/>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

function PaymentForm({ charge, expense, ...props }: FormProps & { charge?: FinanceCharge; expense?: FinanceExpense }) {
  const [amount, setAmount] = useState(() => financeAmountInput(charge?.remainingCents ?? expense?.amountCents ?? 0));
  const [date, setDate] = useState(() => financeDateLabel(localFinanceDate()));
  const [method, setMethod] = useState("PIX");
  const [notes, setNotes] = useState("");
  const [idempotencyKey] = useState(() => Crypto.randomUUID());
  const cents = parseFinanceAmount(amount);
  return <FinanceDialog {...props} title={charge ? "Registrar pagamento" : "Registrar pagamento da despesa"}
    detail={charge ? `${charge.playerName || charge.description} · Em aberto ${money(charge.remainingCents)}` : `${expense?.description} · ${money(expense?.amountCents ?? 0)}`}
    label="Confirmar pagamento" build={() => {
      const paidAt = requiredDate(date, "data do pagamento");
      if (!charge) return { action: "pay-expense", expenseId: expense?.id, paidAt, method, idempotencyKey };
      if (cents === null || cents <= 0 || cents > charge.remainingCents) throw new Error("Informe um valor maior que zero e dentro do saldo da cobrança.");
      return { action: "register-payment", chargeId: charge.id, amountCents: cents, expectedRemainingCents: charge.remainingCents, paidAt, method, notes, idempotencyKey };
    }}>
    {!!charge && <Field label="Valor pago (R$)" accessibilityLabel="Valor pago em reais" keyboardType="decimal-pad" value={amount} onChangeText={setAmount}/>}
    <DateField label="Data do pagamento" value={date} onChange={setDate}/>
    <Select label="Método" value={method} onChange={setMethod} options={paymentMethods}/>
    {!!charge && <>
      <Field label="Observação (opcional)" accessibilityLabel="Observação" multiline maxLength={1000} value={notes} onChangeText={setNotes}/>
      {cents !== null && cents > 0 && cents <= charge.remainingCents && <FinanceText muted>Saldo após o registro · {money(charge.remainingCents - cents)}</FinanceText>}
    </>}
  </FinanceDialog>;
}

const chargeOptions = [
  { value: "EXTRA", label: "Receita extraordinária" }, { value: "SINGLE_MATCH", label: "Jogador avulso" }, { value: "OTHER", label: "Outra cobrança" },
];
const expenseOptions = [{ value: "STANDARD", label: "Despesa comum" }, { value: "GOALKEEPER_SINGLE_MATCH", label: "Goleiro avulso" }];

function NewEntry({ data, kind, ...props }: FormProps & { data: ManagerFinance; kind: "charge" | "expense" | "recurring" }) {
  const charge = kind === "charge", recurring = kind === "recurring";
  const [type, setType] = useState(charge ? "EXTRA" : "STANDARD");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("FIELD");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => financeDateLabel(`${data.competence}-${charge ? "01" : "05"}`));
  const [dueDay, setDueDay] = useState("5");
  const [playerId, setPlayerId] = useState("");
  const [matchId, setMatchId] = useState("");
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const goalkeeper = type === "GOALKEEPER_SINGLE_MATCH", requiredMatch = goalkeeper || type === "SINGLE_MATCH";
  const players = data.players.filter(p => goalkeeper ? p.type === "casual" && p.primaryPosition === "Goleiro" && p.active : true);
  const title = charge ? "Nova cobrança avulsa" : recurring ? "Nova despesa recorrente" : "Nova despesa";

  function build(): FinanceWrite {
    const amountCents = parseFinanceAmount(amount);
    if (amountCents === null || amountCents <= 0) throw new Error("Informe um valor maior que zero.");
    if (!goalkeeper && !description.trim()) throw new Error("Informe a descrição.");
    if (requiredMatch && (!playerId || !matchId)) throw new Error("Selecione o jogador e a partida.");
    const entry = { competence: data.competence, amountCents, description, category: charge ? type : category };
    if (recurring) return { action: "create-recurring-expense", ...entry, dueDay: requiredDay(dueDay), supplier, notes };
    const dueDate = requiredDate(date, "vencimento");
    if (charge) return { action: "create-charge", ...entry, type, dueDate, playerId: playerId || null, matchId: matchId || null };
    return { action: "create-expense", ...entry, type, dueDate, supplier, notes, playerId: playerId || null, matchId: matchId || null };
  }

  return <FinanceDialog {...props} title={title} build={build}>
    {!recurring && <Select label="Tipo" value={type} onChange={value => {
      setType(value);
      if (!charge) { setPlayerId(""); setMatchId(""); setCategory(value === "GOALKEEPER_SINGLE_MATCH" ? "OTHER" : "FIELD"); }
    }} options={charge ? chargeOptions : expenseOptions}/>}
    {!goalkeeper && <Field label="Descrição" accessibilityLabel="Descrição" maxLength={180} value={description} onChangeText={setDescription}/>}
    {(charge || goalkeeper) && <>
      <Select label={goalkeeper ? "Goleiro" : requiredMatch ? "Jogador" : "Jogador (opcional)"} value={playerId} onChange={setPlayerId}
        options={[{ value: "", label: "Selecione" }, ...players.map(p => ({ value: p.id, label: p.displayName }))]}/>
      <Select label={requiredMatch ? "Partida" : "Partida (opcional)"} value={matchId} onChange={setMatchId}
        options={[{ value: "", label: "Selecione" }, ...data.matches.map(m => ({ value: m.id, label: `${m.title} · ${financeDateLabel(m.matchAt)}` }))]}/>
    </>}
    {!charge && <Select label="Categoria" value={category} onChange={setCategory} options={expenseCategories}/>}
    <Field label="Valor (R$)" accessibilityLabel="Valor em reais" keyboardType="decimal-pad" value={amount} onChangeText={setAmount}/>
    {recurring ? <Field label="Dia do vencimento" accessibilityLabel="Dia do vencimento" keyboardType="number-pad" maxLength={2} value={dueDay} onChangeText={setDueDay}/>
      : <DateField label="Vencimento" value={date} onChange={setDate}/>}
    {!charge && <>
      <Field label="Fornecedor (opcional)" accessibilityLabel="Fornecedor" maxLength={180} value={supplier} onChangeText={setSupplier}/>
      <Field label="Observação (opcional)" accessibilityLabel="Observação" multiline maxLength={1000} value={notes} onChangeText={setNotes}/>
    </>}
  </FinanceDialog>;
}

function SettingsForm({ data, ...props }: FormProps & { data: ManagerFinance }) {
  const [fee, setFee] = useState(() => financeAmountInput(data.settings.defaultMonthlyFeeCents));
  const [day, setDay] = useState(() => String(data.settings.defaultDueDay));
  const [balance, setBalance] = useState(() => financeAmountInput(data.settings.openingBalanceCents));
  const [initial, setInitial] = useState(data.settings.initialCompetence);
  const [pixKey, setPixKey] = useState(data.settings.pixKey ?? "");
  const eligiblePlayers = data.players.filter(player => player.type === "monthly" || player.type === "goalkeeper");
  const [players, setPlayers] = useState(() => Object.fromEntries(eligiblePlayers.map(player => [player.id, playerDraft(player)])));
  const [search, setSearch] = useState("");

  return <FinanceDialog {...props} title="Configurar mensalidades" label="Salvar configuração" build={() => {
    const defaultMonthlyFeeCents = parseFinanceAmount(fee), openingBalanceCents = parseFinanceAmount(balance);
    if (defaultMonthlyFeeCents === null || defaultMonthlyFeeCents < 0 || openingBalanceCents === null) throw new Error("Revise o valor padrão e o saldo inicial.");
    const initialCompetence = initial.trim();
    if (initialCompetence && !/^\d{4}-(0[1-9]|1[0-2])$/.test(initialCompetence)) throw new Error("Informe a competência inicial no formato AAAA-MM.");
    const overrides = eligiblePlayers.map(player => {
      const { enabled, custom } = players[player.id] ?? playerDraft(player);
      const customMonthlyFeeCents = custom.trim() ? parseFinanceAmount(custom) : null;
      if (custom.trim() && (customMonthlyFeeCents === null || customMonthlyFeeCents < 0)) throw new Error(`Revise o valor de ${player.displayName}.`);
      return { playerId: player.id, monthlyEnabled: enabled, customMonthlyFeeCents };
    });
    return { action: "save-settings", defaultMonthlyFeeCents, defaultDueDay: requiredDay(day), openingBalanceCents, initialCompetence, pixKey, players: overrides };
  }}>
    <Field label="Valor padrão (R$)" accessibilityLabel="Valor padrão em reais" keyboardType="decimal-pad" value={fee} onChangeText={setFee}/>
    <Field label="Dia do vencimento" accessibilityLabel="Dia do vencimento" keyboardType="number-pad" maxLength={2} value={day} onChangeText={setDay}/>
    <Field label="Saldo inicial (R$)" accessibilityLabel="Saldo inicial em reais" value={balance} onChangeText={setBalance}/>
    <Field label="Competência inicial (AAAA-MM)" accessibilityLabel="Competência inicial" placeholder="AAAA-MM" maxLength={7} value={initial} onChangeText={setInitial}/>
    <Field label="Chave Pix" accessibilityLabel="Chave Pix" autoCapitalize="none" maxLength={180} value={pixKey} onChangeText={setPixKey}/>
    <FinanceText heading>Valores por jogador</FinanceText>
    <Field label="Buscar jogador" accessibilityLabel="Buscar jogador" value={search} onChangeText={setSearch}/>
    {eligiblePlayers.filter(player => player.displayName.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR"))).map(player => {
      const draft = players[player.id] ?? playerDraft(player);
      return <View key={player.id} style={styles.fields}>
        <View style={styles.switchRow}>
          <FinanceText>{player.displayName}{!player.active ? " (inativo)" : ""}</FinanceText>
          {player.type === "monthly" && <Switch value={draft.enabled} accessibilityLabel={`Cobrar mensalidade de ${player.displayName}`}
            onValueChange={enabled => setPlayers(old => ({ ...old, [player.id]: { ...draft, enabled } }))}/>}
        </View>
        <Field label="Valor personalizado (opcional)" accessibilityLabel={`Valor personalizado de ${player.displayName}`} keyboardType="decimal-pad"
          value={draft.custom} placeholder="Usar valor padrão" onChangeText={custom => setPlayers(old => ({ ...old, [player.id]: { ...draft, custom } }))}/>
      </View>;
    })}
  </FinanceDialog>;
}

function playerDraft(player: FinancePlayer) {
  return { enabled: player.monthlyEnabled, custom: player.customMonthlyFeeCents === null ? "" : financeAmountInput(player.customMonthlyFeeCents) };
}

function GenerateForm({ data, options, ...props }: FormProps & { data: ManagerFinance; options: Extract<FinanceForm, { kind: "generate" }> }) {
  const [includeGoalkeepers, setIncludeGoalkeepers] = useState(options.goalkeepersOnly);
  return <FinanceDialog {...props} title={options.goalkeepersOnly ? "Incluir goleiros" : "Gerar mensalidades"}
    detail="As cobranças usam os valores e vencimentos configurados para os jogadores." label="Gerar cobranças"
    build={() => ({ action: "generate-monthly", competence: data.competence, includeGoalkeepers, goalkeepersOnly: options.goalkeepersOnly })}>
    {options.includeGoalkeepers && <View style={styles.switchRow}><FinanceText>Incluir goleiros nesta competência</FinanceText>
      <Switch value={includeGoalkeepers} disabled={options.goalkeepersOnly} accessibilityLabel="Incluir goleiros nesta competência" onValueChange={setIncludeGoalkeepers}/></View>}
  </FinanceDialog>;
}

function ReasonForm({ form, ...props }: FormProps & { form: Extract<FinanceForm, { kind: "reason" }> }) {
  const [reason, setReason] = useState("");
  return <FinanceDialog {...props} title={form.title} detail={form.detail} label="Confirmar" danger build={() => {
    if (!reason.trim()) throw new Error("Informe o motivo.");
    return { ...form.write, reason: reason.trim() };
  }}>
    <Field label="Motivo" accessibilityLabel="Motivo" multiline maxLength={500} value={reason} onChangeText={setReason}/>
  </FinanceDialog>;
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  return <Field label={`${label} (DD/MM/AAAA)`} accessibilityLabel={label} keyboardType="number-pad" maxLength={10}
    value={value} onChangeText={text => onChange(text.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2"))}/>;
}

function requiredDate(value: string, label: string) {
  const date = parseFinanceDate(value);
  if (!date) throw new Error(`Informe uma data válida para ${label}.`);
  return date;
}

function requiredDay(value: string) {
  const day = Number(value);
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error("O vencimento deve ficar entre os dias 1 e 31.");
  return day;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  form: { padding: 22, paddingBottom: 36, gap: 15 },
  title: { fontSize: 26, fontWeight: "900" },
  fields: { gap: 12 },
  switchRow: { gap: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
