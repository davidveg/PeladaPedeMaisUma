import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter } from "expo-router";
import { Alert, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { API_BASE_URL, ApiError, apiFetch } from "@/api";
import { useAuth } from "@/auth";
import { useMobileBranding } from "@/branding";
import { Button, Card, ErrorState, Header, Screen } from "@/components";
import { canManageFinance as isFinanceManager, competenceLabel, localFinanceDate, money, type FinancePayload } from "@/finance";
import { canLoadManagementMatches, canOpenManagement, canOpenMatchOperations, managementPlayersHref } from "@/management";
import type { MatchHubPayload } from "@/match-hub";
import { hasPermission, MODERATOR_PERMISSIONS as permissions } from "@/moderator-permissions";
import type { MatchListPayload } from "@/types";

export default function ManagementHome() {
  const { account } = useAuth();
  const { palette, config } = useMobileBranding();
  const router = useRouter();
  const allowed = canOpenManagement(account);
  const hasMatchAccess = canLoadManagementMatches(account);
  const canCreate = hasPermission(account, permissions.MATCHES_MANAGE);
  const canManagePlayers = hasPermission(account, permissions.PLAYERS_MANAGE);
  const canManageFinance = config.financeEnabled && hasPermission(account, permissions.FINANCE_MANAGE);
  const canManageWeights = hasPermission(account, permissions.BALANCE_CONFIG_MANAGE);
  const canManageResults = hasPermission(account, permissions.MATCH_RESULTS_MANAGE);
  const canManageVotes = hasPermission(account, permissions.CAREER_VOTES_MANAGE);
  const canOpenWeb = account?.role === "admin";
  const competence = localFinanceDate().slice(0, 7);
  const matches = useQuery({
    queryKey: ["management-matches", account?.id],
    queryFn: () => apiFetch<MatchListPayload>("/api/admin/matches"),
    enabled: hasMatchAccess,
  });
  const results = useQuery({
    queryKey: ["management-pending-results", account?.id],
    queryFn: () => apiFetch<MatchHubPayload>("/api/match-hub?filter=teams"),
    enabled: canManageResults,
  });
  const voting = useQuery({
    queryKey: ["management-open-votes", account?.id],
    queryFn: () => apiFetch<MatchHubPayload>("/api/match-hub?filter=finished"),
    enabled: canManageVotes,
  });
  const finance = useQuery({
    queryKey: ["finance", account?.id, competence],
    queryFn: () => apiFetch<FinancePayload>(`/api/finance?competence=${competence}`),
    enabled: canManageFinance,
  });
  const refreshMatches = matches.refetch;
  const refreshResults = results.refetch;
  const refreshVoting = voting.refetch;
  const refreshFinance = finance.refetch;
  const refresh = useCallback(() => {
    if (hasMatchAccess) void refreshMatches();
    if (canManageResults) void refreshResults();
    if (canManageVotes) void refreshVoting();
    if (canManageFinance) void refreshFinance();
  }, [hasMatchAccess, canManageResults, canManageVotes, canManageFinance, refreshMatches, refreshResults, refreshVoting, refreshFinance]);
  useFocusEffect(refresh);

  if (!allowed) return <Screen><Header title="Central de gestão"/><ErrorState message="Sua conta não tem acesso à gestão."/></Screen>;

  const open = matches.isError ? undefined : matches.data?.matches
    .filter(match => match.status === "OPEN" && Date.parse(match.matchAt) >= Date.now())
    .sort((first, second) => Date.parse(first.matchAt) - Date.parse(second.matchAt))[0];
  const pendingResult = results.isError ? undefined : results.data?.items.find(item =>
    item.status === "TEAMS" && item.date && Date.parse(item.date) <= Date.now() && (item.matchId || item.separationId));
  const openVote = voting.isError ? undefined : voting.data?.items.find(item => item.votingStatus === "OPEN" && item.separationId);
  const heading = { color: palette.text, fontSize: 18, fontWeight: "800" } as const;
  const muted = { color: palette.muted, lineHeight: 19 };
  const accessDenied = matches.error instanceof ApiError && [401, 403].includes(matches.error.status);
  const cash = canManageFinance && !finance.isError && finance.data && isFinanceManager(finance.data) ? finance.data : null;

  function openWebPanel() {
    Linking.openURL(`${API_BASE_URL}/admin`).catch(() => Alert.alert("Painel web indisponível", "Abra o site da pelada no navegador para acessar a administração."));
  }

  return <Screen>
    <Header eyebrow={config.appName} title="Central de gestão"/>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={matches.isRefetching || results.isRefetching || voting.isRefetching || finance.isRefetching} onRefresh={refresh}/>}>
      {hasMatchAccess && <Card style={styles.group}>
        <Text style={heading}>Próxima partida</Text>
        {open ? <>
          <Text style={{ color: palette.text, fontWeight: "700", fontSize: 16 }}>{open.title}</Text>
          <Text style={muted}>{new Date(open.matchAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: config.timezone })}{open.location ? ` · ${open.location}` : ""}</Text>
          <View style={styles.metrics}>
            {[[open.counts.present, "Confirmados"], [open.counts.pending, "Pendentes"], [open.counts.absent, "Ausentes"]].map(([count, label]) =>
              <View key={label} style={[styles.metric, { backgroundColor: palette.selectedSoft }]}>
                <Text style={[heading, { color: palette.selectedText }]}>{count}</Text><Text style={{ color: palette.selectedText, fontSize: 11 }}>{label}</Text>
              </View>)}
          </View>
          {Boolean(open.counts.preconfirmed) && <Text style={muted}>{open.counts.preconfirmed} na lista de espera</Text>}
          <Button title={hasPermission(account, permissions.MATCH_ATTENDANCE_MANAGE) ? "Administrar presenças" : "Abrir partida"}
            onPress={() => router.push({ pathname: "/matches/[id]", params: { id: open.id, tab: "attendance" } })}/>
          {hasPermission(account, permissions.SEPARATIONS_MANAGE) && <Button title="Fechar lista e montar times" variant="secondary"
            disabled={open.counts.present < 4} onPress={() => router.push({ pathname: "/new-separation", params: { matchId: open.id } })}/>}
        </> : <Text style={muted}>{matches.isPending ? "Consultando a agenda…" : matches.isError ?
          accessDenied ? "Seu acesso à gestão de partidas foi restringido." : "A agenda está indisponível. Puxe para atualizar." :
          "Nenhuma partida futura com a lista aberta."}</Text>}
      </Card>}
      {(canCreate || canManagePlayers || pendingResult || (cash && !cash.closure)) && <View style={styles.group}>
        <Text style={heading}>Ações rápidas</Text>
        {canCreate && <Button title="Criar partida" variant="secondary" onPress={() => router.push("/matches/manage")}/>}
        {canManagePlayers && <Button title="Cadastrar jogador" variant="secondary" onPress={() => router.push(managementPlayersHref(true))}/>}
        {cash && !cash.closure && <Button title="Nova cobrança" variant="secondary"
          onPress={() => router.push({ pathname: "/finance", params: { newCharge: String(Date.now()) } })}/>}
        {pendingResult && <Button title={`Registrar placar · ${pendingResult.title}`} variant="secondary" onPress={() => {
          if (pendingResult.matchId) router.push({ pathname: "/matches/[id]", params: { id: pendingResult.matchId, tab: "result" } });
          else if (pendingResult.separationId) router.push({ pathname: "/separations/[id]", params: { id: pendingResult.separationId, tab: "result" } });
        }}/>}
      </View>}
      {cash && <Card style={styles.group}>
        <Text style={heading}>Caixa da pelada</Text>
        <Text style={muted}>{competenceLabel(cash.competence)} · {cash.closure ? "Competência fechada" : "Competência aberta"}</Text>
        <Text style={heading}>{money(cash.summary.currentBalanceCents)}</Text>
        <Text style={muted}>{cash.summary.players.pending + cash.summary.players.overdue} com mensalidades pendentes ou atrasadas</Text>
      </Card>}
      {openVote?.separationId && <Card style={styles.group}>
        <Text style={heading}>Votação aberta</Text>
        <Text style={muted}>{openVote.title}</Text>
        <Button title="Gerenciar votação" variant="secondary" onPress={() => {
          if (openVote.separationId) router.push({ pathname: "/separations/[id]", params: { id: openVote.separationId, tab: "voting" } });
        }}/>
      </Card>}
      <Card style={styles.group}>
        <Text style={heading}>Gestão da pelada</Text>
        {canOpenMatchOperations(account) && <Button title="Partidas e súmulas" variant="secondary" onPress={() => router.push("/matches")}/>}
        {canManagePlayers && <Button title="Jogadores" variant="secondary" onPress={() => router.push(managementPlayersHref())}/>}
        {canManageFinance && <Button title="Financeiro da pelada" variant="secondary" onPress={() => router.push("/finance")}/>}
        {canManageWeights && <Button title="Pesos e equilíbrio" variant="secondary" onPress={() => router.push("/config")}/>}
        {canOpenWeb && <Button title="Configurações, acessos e auditoria · Web ↗" variant="secondary" onPress={openWebPanel}/>}
        {!canOpenMatchOperations(account) && !canManagePlayers && !canManageFinance && !canManageWeights && !canOpenWeb &&
          <Text style={muted}>Os módulos concedidos à sua conta estão desativados nesta pelada.</Text>}
      </Card>
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16, paddingBottom: 24 },
  group: { gap: 10 },
  metrics: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  metric: { flexGrow: 1, minWidth: 80, paddingVertical: 8, paddingHorizontal: 4, alignItems: "center", borderRadius: 10 },
});
