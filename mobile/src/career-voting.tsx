import { useEffect, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE_URL, apiFetch, jsonMutation } from "./api";
import { Button, Card, ErrorState, Header } from "./components";
import { mixColor, readableColor } from "./theme";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useMobileBranding } from "./branding";
import { mobilePlayerPhotoUrl } from "./player-photo-url";

type VoteField =
  | "motmThirdId"
  | "motmSecondId"
  | "motmFirstId"
  | "dotmThirdId"
  | "dotmSecondId"
  | "dotmFirstId"
  | "partnerId"
  | "fairPlayId"
  | "defenseId";
type VotePlayer = { id: string; displayName: string; photoUrl?: string | null; primaryPosition?: string; team: "BLUE" | "YELLOW" };
type VoteState = Record<VoteField, string>;
type VoteContext = {
  enabled: boolean;
  match: { id: string; status: string; closesAt: string };
  players: VotePlayer[];
  viewer: {
    authenticated: boolean;
    hasPlayerAssociation: boolean;
    player: { id: string; displayName: string; photoUrl?: string | null; team: "BLUE" | "YELLOW" } | null;
    isParticipant: boolean;
    hasVoted: boolean;
    canVote: boolean;
  };
};

const emptyVote: VoteState = {
  motmThirdId: "", motmSecondId: "", motmFirstId: "",
  dotmThirdId: "", dotmSecondId: "", dotmFirstId: "",
  partnerId: "", fairPlayId: "", defenseId: "",
};
const podiumFields: VoteField[] = ["motmThirdId", "motmSecondId", "motmFirstId", "dotmThirdId", "dotmSecondId", "dotmFirstId"];
const recognitionFields: VoteField[] = ["partnerId", "fairPlayId", "defenseId"];
const recognitions = [
  { field: "partnerId" as VoteField, icon: "🤝", title: "Parceiro da rodada", description: "Quem mais ajudou a organizar, apoiou o grupo ou contribuiu dentro e fora de campo." },
  { field: "fairPlayId" as VoteField, icon: "🟢", title: "Fair Play", description: "Quem se destacou pelo respeito, honestidade nos lances e espírito esportivo." },
  { field: "defenseId" as VoteField, icon: "🧤", title: "Defesa da rodada", description: "Quem fez a defesa ou salvada mais marcante, seja goleiro ou jogador de linha." },
];
const podiums: { title: string; description: string; tone: "success" | "danger"; fields: { field: VoteField; place: string }[] }[] = [
  {
    title: "Man of the Match", description: "Escolha quem mais se destacou.", tone: "success",
    fields: [{ field: "motmFirstId", place: "1º lugar" }, { field: "motmSecondId", place: "2º lugar" }, { field: "motmThirdId", place: "3º lugar" }],
  },
  {
    title: "Flop of the Match", description: "Escolha quem teve o desempenho mais abaixo.", tone: "danger",
    fields: [{ field: "dotmFirstId", place: "1º lugar" }, { field: "dotmSecondId", place: "2º lugar" }, { field: "dotmThirdId", place: "3º lugar" }],
  },
];

export function CareerVoting({ token, onChanged }: { token: string; onChanged: () => void }) {
  const { palette: colors, appearance } = useMobileBranding();
  const client = useQueryClient();
  const [vote, setVote] = useState<VoteState>(emptyVote);
  const [picker, setPicker] = useState<{ field: VoteField; title: string } | null>(null);
  const query = useQuery({
    queryKey: ["career-vote", token],
    queryFn: () => apiFetch<VoteContext>(`/api/career/vote?token=${encodeURIComponent(token)}`),
    refetchInterval: data => data.state.data?.match.status === "OPEN" ? 30_000 : false,
  });
  const submit = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/career/vote", jsonMutation("POST", { token, ...vote })),
    onSuccess: async data => {
      setVote(emptyVote);
      await client.invalidateQueries({ queryKey: ["career-vote", token] });
      onChanged();
      Alert.alert("Voto registrado", data.message || "Seu voto foi salvo.");
    },
    onError: async (error: Error) => {
      await client.invalidateQueries({ queryKey: ["career-vote", token] });
      Alert.alert("Não foi possível votar", error.message);
    },
  });

  useEffect(() => {
    if (query.data?.match.status && query.data.match.status !== "OPEN") onChanged();
  }, [onChanged, query.data?.match.status]);

  if (query.isLoading) return <Card><Text style={{ color: colors.muted, textAlign: "center" }}>Verificando sua votação…</Text></Card>;
  if (query.isError) return <ErrorState message={(query.error as Error).message} retry={() => query.refetch()}/>;
  const data = query.data;
  if (!data) return null;
  if (!data.enabled) return <VotingNotice title="Votação indisponível" message="O Modo Carreira está desativado neste momento."/>;
  if (data.match.status !== "OPEN") return <VotingNotice title="Votação encerrada" message="Os resultados finais estão sendo atualizados."/>;
  if (!data.viewer.hasPlayerAssociation) return <VotingNotice title="Associação pendente" message="Sua conta precisa estar associada a um jogador para participar. Solicite a aprovação de um administrador."/>;
  if (!data.viewer.isParticipant) return <VotingNotice title="Votação da partida" message="Somente jogadores que participaram desta escalação podem votar."/>;
  if (data.viewer.hasVoted) return <VotingNotice title="Seu voto já foi registrado" message="O voto é único por partida. Se você votou pelo site, ele também vale no aplicativo — e vice-versa."/>;
  if (!data.viewer.canVote) return <VotingNotice title="Votação indisponível" message="Não é possível registrar um voto nesta partida."/>;

  const usedIds = podiumFields.map(field => vote[field]);
  const complete = [...podiumFields, ...recognitionFields].every(field => Boolean(vote[field])) && new Set(usedIds).size === 6;
  const currentPickerValue = picker ? vote[picker.field] : "";
  const restrictToUniquePodium = picker ? podiumFields.includes(picker.field) : false;
  const available = data.players.filter(player => player.id !== data.viewer.player?.id && (!restrictToUniquePodium || !usedIds.includes(player.id) || currentPickerValue === player.id));
  const names = Object.fromEntries(data.players.map(player => [player.id, player.displayName]));

  return <>
    <Card style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <VotePlayerPhoto player={data.viewer.player || undefined} size={54}/>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ color: colors.greenLight, fontSize: 12, fontWeight: "900", letterSpacing: 1 }}>VOTAÇÃO ABERTA</Text>
          <Text style={{ color: colors.text, fontSize: 21, fontWeight: "900" }}>Destaques da partida</Text>
          <Text style={{ color: colors.muted }}>Você vota como <Text style={{ color: colors.text, fontWeight: "800" }}>{data.viewer.player?.displayName}</Text>.</Text>
        </View>
      </View>
      <Text style={{ color: colors.muted }}>Toque em cada posição para ver a foto e escolher o jogador. Nos dois pódios, cada pessoa pode aparecer apenas uma vez.</Text>
      {podiums.map(podium => <View key={podium.title} style={{ gap: 8 }}>
        <View>
          <Text style={{ color: colors[podium.tone], fontSize: 17, fontWeight: "900" }}>{podium.title}</Text>
          <Text style={{ color: colors.muted }}>{podium.description}</Text>
        </View>
        {podium.fields.map(({ field, place }) => <Pressable
          key={field}
          accessibilityRole="button"
          accessibilityLabel={`${place} de ${podium.title}`}
          onPress={() => setPicker({ field, title: `${place} — ${podium.title}` })}
          style={({ pressed }) => ({
            minHeight: 54, padding: 12, borderRadius: 12, borderWidth: 1,
            borderColor: vote[field] ? colors[podium.tone] : colors.border, backgroundColor: colors.input,
            flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? .75 : 1,
          })}
        >
          <Text style={{ width: 76, color: colors[podium.tone], fontWeight: "900" }}>{place}</Text>
          {vote[field] ? <VotePlayerPhoto player={data.players.find(player => player.id === vote[field])} size={46}/> : null}
          <Text style={{ flex: 1, color: vote[field] ? colors.text : colors.muted, fontWeight: vote[field] ? "800" : "600" }}>{names[vote[field]] || "Selecionar jogador"}</Text>
          <Text style={{ color: colors.muted }}>›</Text>
        </Pressable>)}
      </View>)}
      <View style={{ gap: 9 }}>
        <View><Text style={{ color: colors.text, fontSize: 17, fontWeight: "900" }}>Reconhecimentos da rodada</Text><Text style={{ color: colors.muted }}>Uma escolha por categoria. Todos os votos têm o mesmo peso.</Text></View>
        {recognitions.map(category => <View key={category.field} style={{ borderWidth: 1, borderColor: (appearance === "dark" ? colors.border : "#DED7B8"), borderRadius: 13, backgroundColor: (appearance === "dark" ? colors.surface : "#FBF8EA"), padding: 12, gap: 7 }}>
          <View style={{ flexDirection: "row", gap: 9, alignItems: "flex-start" }}><Text style={{ fontSize: 23 }}>{category.icon}</Text><View style={{ flex: 1, gap: 2 }}><Text style={{ color: colors.text, fontWeight: "900" }}>{category.title}</Text><Text style={{ color: colors.muted, lineHeight: 19 }}>{category.description}</Text></View></View>
          <Pressable accessibilityRole="button" accessibilityLabel={category.title} onPress={() => setPicker({ field: category.field, title: category.title })} style={({ pressed }) => ({ minHeight: 54, padding: 10, borderRadius: 11, borderWidth: 1, borderColor: vote[category.field] ? colors.success : colors.border, backgroundColor: colors.input, flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? .75 : 1 })}>
            {vote[category.field] ? <VotePlayerPhoto player={data.players.find(player => player.id === vote[category.field])} size={46}/> : null}<Text style={{ flex: 1, color: vote[category.field] ? colors.text : colors.muted, fontWeight: vote[category.field] ? "800" : "600" }}>{names[vote[category.field]] || "Selecionar jogador"}</Text><Text style={{ color: colors.muted }}>›</Text>
          </Pressable>
        </View>)}
      </View>
      <Button
        title="Confirmar meu voto" busy={submit.isPending} disabled={!complete}
        onPress={() => Alert.alert("Confirmar voto?", "O voto será definitivo e ficará registrado tanto no site quanto no aplicativo.", [
          { text: "Revisar", style: "cancel" },
          { text: "Confirmar", onPress: () => submit.mutate() },
        ])}
      />
    </Card>
    <PlayerPicker
      visible={Boolean(picker)} title={picker?.title || "Selecionar jogador"} players={available}
      selectedId={currentPickerValue} onClose={() => setPicker(null)}
      onSelect={playerId => {
        if (picker) setVote(current => ({ ...current, [picker.field]: playerId }));
        setPicker(null);
      }}
    />
  </>;
}

function VotingNotice({ title, message }: { title: string; message: string }) {
  const { palette: colors } = useMobileBranding();
  return <Card style={{ gap: 6 }}>
    <Text style={{ color: colors.text, fontSize: 18, fontWeight: "900" }}>{title}</Text>
    <Text style={{ color: colors.muted, lineHeight: 21 }}>{message}</Text>
  </Card>;
}

function PlayerPicker({ visible, title, players, selectedId, onClose, onSelect }: {
  visible: boolean; title: string; players: VotePlayer[]; selectedId: string;
  onClose: () => void; onSelect: (playerId: string) => void;
}) {
  const { config: brand, palette, appearance } = useMobileBranding();
  const dark = appearance === "dark";
  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.cream }}>
      <StatusBar style={dark ? "light" : "dark"}/>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 10, flexGrow: 1 }}>
        <Header title={title}/>
        {players.map(player => {
          const blue = player.team === "BLUE";
          const team = blue ? palette.blue : palette.yellow;
          const selected = player.id === selectedId;
          const surface = dark && selected ? mixColor(palette.card, team, .21) : blue ? palette.blueSoft : palette.yellowSoft;
          const teamLabel = dark ? readableColor(team, [surface], 5.5) : team;
          const outline = dark ? readableColor(team, [surface], 3.1) : team;
          const photoSurface = dark ? mixColor(surface, team, .20) : undefined;
          const avatarTone = photoSurface ? readableColor(teamLabel, [photoSurface]) : undefined;
          return <Pressable
            key={player.id}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            onPress={() => onSelect(player.id)}
            style={({ pressed }) => ({
              minHeight: 76, padding: 10, borderRadius: 14, borderWidth: selected ? 2 : 1,
              borderColor: outline, backgroundColor: surface, flexDirection: "row", alignItems: "center", gap: 10,
              opacity: pressed ? .75 : 1,
            })}
          >
            <VotePlayerPhoto player={player} size={60} tone={avatarTone} surface={photoSurface}/>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.text, fontWeight: "900" }}>{player.displayName}</Text>
              <Text style={{ color: teamLabel }}>{blue ? `Time ${brand.teamBlueName}` : `Time ${brand.teamYellowName}`}</Text>
            </View>
            {selected ? <Ionicons name="checkmark-circle" color={teamLabel} size={22}/> : null}
          </Pressable>;
        })}
        <Button title="Cancelar" variant="secondary" onPress={onClose}/>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

function VotePlayerPhoto({ player, size = 46, tone, surface }: { player?: VotePlayer; size?: number; tone?: string; surface?: string }) {
  const { palette: colors, appearance } = useMobileBranding();
  const photoUrl = player?.photoUrl;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const style = { width: size, height: size, borderRadius: Math.round(size * .27), backgroundColor: surface ?? (appearance === "dark" ? colors.surface : "#E4EEE8"), borderWidth: 1, borderColor: colors.border };

  if (photoUrl && failedUrl !== photoUrl) {
    const uri = mobilePlayerPhotoUrl(photoUrl, API_BASE_URL)!;
    return <Image alt={`Foto de ${player?.displayName || "jogador"}`} accessibilityLabel={`Foto de ${player?.displayName || "jogador"}`} source={{ uri }} resizeMode="cover" onError={() => setFailedUrl(photoUrl)} style={style}/>;
  }
  return <View accessibilityLabel={`Foto padrão de ${player?.displayName || "jogador"}`} style={[style, { alignItems: "center", justifyContent: "center" }]}><Ionicons name="person" size={Math.round(size * .43)} color={tone || colors.muted}/></View>;
}
