import { useCallback, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { ApiError, apiFetch } from "@/api";
import { useAuth } from "@/auth";
import { useMobileBranding } from "@/branding";
import { Card, EmptyState, ErrorState, Header, Screen } from "@/components";
import { canManageFinance, competenceLabel, financeDateLabel, localFinanceDate, money, moveCompetence, paymentMethods, type FinancePayload, type PlayerFinance } from "@/finance";
import { FinanceManagement } from "@/finance-management";
import { FinanceRow, FinanceTabs, FinanceText } from "@/finance-ui";

export default function FinanceScreen() {
  const { config, palette } = useMobileBranding();
  const { account } = useAuth();
  const router = useRouter();
  const { newCharge } = useLocalSearchParams<{ newCharge?: string }>();
  const clearNewCharge = useCallback(() => router.setParams({ newCharge: undefined }), [router]);
  const queryClient = useQueryClient();
  const [competence, setCompetence] = useState(() => localFinanceDate().slice(0, 7));
  const [section, setSection] = useState("summary");
  const query = useQuery({
    queryKey: ["finance", account?.id, competence],
    queryFn: () => apiFetch<FinancePayload>(`/api/finance?competence=${competence}`),
    enabled: config.financeEnabled && !!account,
    staleTime: 0,
    retry: (count, error) => count < 1 && (!(error instanceof ApiError) || !error.status || error.status >= 500),
  });
  const { refetch } = query;
  useFocusEffect(useCallback(() => {
    if (config.financeEnabled && account) void refetch();
  }, [account, config.financeEnabled, refetch]));

  if (!config.financeEnabled) return <Screen><Header title="Financeiro"/><EmptyState title="Módulo indisponível" message="A gestão financeira está desativada para esta pelada."/></Screen>;

  const accessError = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  const data = !accessError && account ? query.data : undefined;
  const manager = data && canManageFinance(data);
  return <Screen>
    <Header title={manager ? "Financeiro da pelada" : data ? "Minhas cobranças" : "Financeiro"}/>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={
      <RefreshControl refreshing={query.isRefetching} onRefresh={() => void refetch()} tintColor={palette.green}/>
    }>
      <MonthPicker value={competence} onChange={setCompetence}/>
      {query.isError && <ErrorState message={query.error.message} retry={() => void refetch()}/>}
      {data && (canManageFinance(data)
        ? <FinanceManagement data={data} stale={query.isError} refresh={refetch}
          refreshAfterWrite={() => queryClient.invalidateQueries({ queryKey: ["finance", account?.id] })} section={section} onSection={setSection}
          newCharge={newCharge} clearNewCharge={clearNewCharge}/>
        : <PlayerFinanceContent data={data}/>)}
      {query.isPending && !query.isError && <FinanceText muted>Carregando informações financeiras…</FinanceText>}
    </ScrollView>
  </Screen>;
}

function MonthPicker({ value, onChange }: { value: string; onChange(value: string): void }) {
  const { palette } = useMobileBranding();
  return <View style={[styles.monthPicker, { borderColor: palette.border, backgroundColor: palette.card }]}>
    <Pressable accessibilityRole="button" accessibilityLabel="Mês anterior" style={styles.monthButton} onPress={() => onChange(moveCompetence(value, -1))}><Ionicons name="chevron-back" size={23} color={palette.green}/></Pressable>
    <Text style={[styles.monthValue, { color: palette.text }]}>{competenceLabel(value)}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Próximo mês" style={styles.monthButton} onPress={() => onChange(moveCompetence(value, 1))}><Ionicons name="chevron-forward" size={23} color={palette.green}/></Pressable>
  </View>;
}

function PlayerFinanceContent({ data }: { data: PlayerFinance }) {
  const [tab, setTab] = useState("charges");
  const { palette } = useMobileBranding();
  const charges = data.charges.filter(charge => charge.competence === data.competence);
  const byId = new Map(data.charges.map(charge => [charge.id, charge]));
  const payments = data.payments.filter(payment => payment.paidAt.slice(0, 7) === data.competence);
  const pending = charges.filter(charge => charge.storedStatus === "PENDING").reduce((total, charge) => total + charge.remainingCents, 0);
  return <>
    <Card style={styles.pending}>
      <FinanceText muted>Pendente nesta competência</FinanceText>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.pendingValue, { color: pending ? palette.danger : palette.success }]}>{money(pending)}</Text>
      <FinanceText muted>Em aberto em todas as competências · {money(data.totalPendingCents)}</FinanceText>
    </Card>
    <FinanceTabs value={tab} onChange={setTab} options={[{ value: "charges", label: "Cobranças" }, { value: "payments", label: "Pagamentos" }]}/>
    {tab === "charges" ? charges.map(charge => <FinanceRow key={charge.id} title={charge.description}
      detail={`Vence em ${financeDateLabel(charge.dueDate)} · Pago ${money(charge.paidCents)} · Restante ${money(charge.remainingCents)}`}
      value={money(charge.amountCents)} status={charge.status}/>) : payments.map(payment => <FinanceRow key={payment.id}
      title={byId.get(payment.chargeId)?.description ?? "Pagamento"}
      detail={`${financeDateLabel(payment.paidAt)} · ${paymentMethods.find(method => method.value === payment.method)?.label ?? payment.method}`}
      value={money(payment.amountCents)} status={payment.status}/>)}
    {(tab === "charges" ? !charges.length : !payments.length) && <EmptyState title={tab === "charges" ? "Nenhuma cobrança" : "Nenhum pagamento"} message="Nenhum registro neste mês."/>}
  </>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 4, paddingBottom: 34, gap: 12 },
  monthPicker: { minHeight: 54, borderWidth: 1, borderRadius: 17, flexDirection: "row", alignItems: "center" },
  monthButton: { width: 54, minHeight: 52, alignItems: "center", justifyContent: "center" },
  monthValue: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "800" },
  pending: { gap: 6 },
  pendingValue: { fontSize: 30, fontWeight: "900" },
});
