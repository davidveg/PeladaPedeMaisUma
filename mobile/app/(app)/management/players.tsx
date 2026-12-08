import { useCallback, useEffect, useState } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useNetInfo } from "@react-native-community/netinfo";
import { ApiError, apiFetch, jsonMutation } from "@/api";
import { useAuth } from "@/auth";
import { useMobileBranding } from "@/branding";
import { Button, Card, EmptyState, ErrorState, Field, Header, Screen } from "@/components";
import { hasPermission, MODERATOR_PERMISSIONS } from "@/moderator-permissions";
import { playerOverall } from "@/player-card";
import {
  PlayerEditor, PlayerIdentity, PlayerRating, PlayerView, Segments, playerKindLabel,
  type ManagedPlayer, type PlayerManagementData, type PlayerWrite,
} from "@/player-management";

const kinds = [
  { value: "all", label: "Todos" }, { value: "monthly", label: "Mensalistas" },
  { value: "guest", label: "Convidados" }, { value: "keepers", label: "Goleiros" },
] as const;
const statuses = [
  { value: "all", label: "Todos" }, { value: "active", label: "Ativos" }, { value: "inactive", label: "Inativos" },
] as const;
const orders = [{ value: "name", label: "Nome" }, { value: "ovr", label: "Maior OVR" }] as const;
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

export default function PlayersManagement() {
  const { account } = useAuth();
  const { palette } = useMobileBranding();
  const router = useRouter();
  const client = useQueryClient();
  const { create } = useLocalSearchParams<{ create?: string }>();
  const network = useNetInfo();
  const online = network.isConnected !== false && network.isInternetReachable !== false;
  const allowed = hasPermission(account, MODERATOR_PERMISSIONS.PLAYERS_MANAGE);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<(typeof kinds)[number]["value"]>("all");
  const [status, setStatus] = useState<(typeof statuses)[number]["value"]>("all");
  const [order, setOrder] = useState<(typeof orders)[number]["value"]>("name");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<ManagedPlayer | "new" | null>(null);
  const queryKey = ["management-players", account?.id];
  const query = useQuery({
    queryKey, enabled: allowed,
    queryFn: async () => {
      const data = await apiFetch<PlayerManagementData>("/api/players?view=management");
      if (!data.config) throw new Error("Atualize o servidor da pelada para habilitar a gestão de jogadores.");
      return data;
    },
  });
  const refetch = query.refetch;
  useFocusEffect(useCallback(() => { if (allowed) void refetch(); }, [allowed, refetch]));
  useEffect(() => {
    if (!create || !allowed || !query.isSuccess || !online) return;
    setSelectedId(null);
    setEditor("new");
    router.setParams({ create: undefined });
  }, [allowed, create, online, query.isSuccess, router]);

  if (!allowed) return <Screen><Header title="Jogadores"/><ErrorState message="Sua conta não pode gerenciar jogadores."/></Screen>;
  if (query.error instanceof ApiError && [401, 403].includes(query.error.status)) {
    return <Screen><Header title="Jogadores"/><ErrorState message={query.error.message} retry={() => void refetch()}/></Screen>;
  }
  const data = query.data;
  if (!data) return <Screen><Header title="Jogadores"/>{query.error ?
    <ErrorState message={query.error.message} retry={() => void refetch()}/> :
    <EmptyState title="Carregando jogadores" message="Consultando o cadastro da pelada."/>}</Screen>;

  const term = normalize(search.trim());
  const players = data.players.filter(player => {
    const matchesKind = kind === "all" || (kind === "keepers"
      ? player.primaryPosition === "Goleiro" : player.type === kind);
    const matchesStatus = status === "all" || player.active === (status === "active");
    return matchesKind && matchesStatus && [player.displayName, player.fullName, player.nickname, ...(player.aliases ?? [])]
      .some(name => normalize(name ?? "").includes(term));
  }).sort((a, b) => (order === "ovr" ? playerOverall(b, data.config) - playerOverall(a, data.config) : 0) ||
    a.displayName.localeCompare(b.displayName, "pt-BR"));
  const selected = data.players.find(player => player.id === selectedId);

  async function write(payload: PlayerWrite) {
    const result = await apiFetch<{ id?: string }>("/api/players", jsonMutation(payload.id ? "PUT" : "POST", payload));
    const id = result.id ?? payload.id ?? null;
    await Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({ queryKey: ["profile"] }),
      client.invalidateQueries({ queryKey: ["players"] }),
      client.invalidateQueries({ queryKey: ["matches"] }),
      client.invalidateQueries({ queryKey: ["management-matches"] }),
      client.invalidateQueries({ queryKey: ["finance"] }),
    ]);
    setSelectedId(id);
    setEditor(null);
  }

  return <Screen>
    <Header eyebrow="CENTRAL DE GESTÃO" title="Jogadores"/>
    <FlatList
      data={players}
      keyExtractor={player => player.id}
      contentContainerStyle={styles.content}
      refreshing={query.isRefetching}
      onRefresh={() => void refetch()}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<View style={styles.contentGroup}>
        <Field label="Buscar por nome ou apelido" placeholder="Ex.: Rafa" accessibilityLabel="Buscar por nome ou apelido"
          value={search} onChangeText={setSearch} autoCorrect={false}/>
        <Segments<(typeof kinds)[number]["value"]> label="Tipo de jogador" options={kinds} value={kind} onChange={setKind}/>
        <Segments<(typeof statuses)[number]["value"]> label="Situação" options={statuses} value={status} onChange={setStatus}/>
        <Segments<(typeof orders)[number]["value"]> label="Ordenar por" options={orders} value={order} onChange={setOrder}/>
        {!online && <Text style={{ color: palette.muted }}>Sem conexão. O cadastro está disponível para consulta.</Text>}
        {online && query.isError && <Text accessibilityRole="alert" style={{ color: palette.danger }}>Não foi possível atualizar a lista. Puxe para tentar novamente.</Text>}
        <Button title="＋ Cadastrar jogador" disabled={!online || query.isError} onPress={() => setEditor("new")}/>
        <Text accessibilityLiveRegion="polite" style={{ color: palette.muted }}>{players.length} {players.length === 1 ? "jogador" : "jogadores"}</Text>
      </View>}
      ListEmptyComponent={<EmptyState title="Nenhum jogador encontrado" message="Altere os filtros ou busque outro nome."/>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => setSelectedId(item.id)}>
        <Card style={styles.row}>
          <PlayerIdentity player={item} subtitle={`${playerKindLabel(item.type)} · ${item.primaryPosition}${item.active ? "" : " · Inativo"}`}/>
          <PlayerRating player={item} config={data.config}/>
        </Card>
      </Pressable>}
    />
    {selected && !editor && <PlayerView player={selected} config={data.config} online={online && !query.isError}
      canManageAccounts={account?.role === "admin"} onEdit={() => setEditor(selected)} onClose={() => setSelectedId(null)} onSave={write}/>}
    {editor && <PlayerEditor key={editor === "new" ? "new" : editor.id} player={editor === "new" ? null : editor}
      config={data.config} online={online && !query.isError} onClose={() => setEditor(null)} onSave={write}/>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 24, gap: 8 },
  contentGroup: { gap: 10, paddingBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12 },
});
