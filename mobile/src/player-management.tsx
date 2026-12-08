import { useRef, useState, type PropsWithChildren } from "react";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_BASE_URL, apiFetch } from "./api";
import { useMobileBranding } from "./branding";
import { Button, Card, Field, Header } from "./components";
import { isKeeper, playerCardTier, playerCardTierLabel, playerOverall, type CardConfig } from "./player-card";
import { mobilePlayerPhotoUrl } from "./player-photo-url";
import type { Player } from "./types";

export type ManagedPlayer = Player & { active: boolean; accountLinked: boolean; updatedAt: string };
export type PlayerManagementData = { players: ManagedPlayer[]; config: NonNullable<CardConfig> };
export type PlayerWrite = Omit<ManagedPlayer, "id" | "updatedAt" | "accountLinked"> & { id?: string; expectedUpdatedAt?: string };

const linePositions = ["Defesa", "Meio-campo", "Ataque"] as const;
const positions = [...linePositions, "Goleiro"];
const dirTypes = [{ value: "monthly", label: "Mensalista" }, { value: "guest", label: "Convidado" }];
const goalkeeperTypes = [{ value: "goalkeeper", label: "Goleiro mensalista" }, { value: "casual", label: "Goleiro avulso" }];
const typeOptions = [...dirTypes, ...goalkeeperTypes];
export const playerKindLabel = (type: string) => typeOptions.find(option => option.value === type)?.label || type;

const lineRatings = [
  ["speed", "Físico"], ["skill", "Técnica"], ["tacticalIntelligence", "Inteligência tática"],
  ["marking", "Marcação"], ["competitiveness", "Competitividade"],
] as const;
const keeperRatings = [
  ["skill", "Defesas"], ["goalkeeperPositioning", "Posicionamento"], ["goalExit", "Jogo com os pés"],
  ["goalkeeperSafety", "Segurança"], ["goalkeeperLeadership", "Liderança"],
] as const;
const ratingKeys = [...new Set([...lineRatings, ...keeperRatings].map(([key]) => key))];
type RatingKey = (typeof ratingKeys)[number];
const ratingNumber = (value: string) => /^\d(?:[,.]\d)?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN;
const formatRating = (value: number) => value.toFixed(1).replace(".", ",");
const tierColors = {
  bronze: { light: ["#f6e5d7", "#793f23"], dark: ["#493426", "#ffc69d"] },
  silver: { light: ["#e8eef2", "#3b5465"], dark: ["#334550", "#d3e5f2"] },
  gold: { light: ["#fcf1cb", "#715100"], dark: ["#4e3e16", "#ffe293"] },
  legendary: { light: ["#ece4fa", "#5a368b"], dark: ["#47335d", "#e5ccff"] },
};

export function Segments<T extends string>({ label, options, value, onChange, disabled }: {
  label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange(value: T): void; disabled?: boolean;
}) {
  const { palette } = useMobileBranding();
  return <View style={{ gap: 4 }}>
    <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
    <View style={styles.chips}>
      {options.map(option => {
        const selected = value === option.value;
        return <Pressable key={option.value} accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
          style={[styles.chip, { borderColor: palette.border, backgroundColor: selected ? palette.primary : palette.card }]}
          onPress={() => onChange(option.value)}>
          <Text style={{ color: selected ? palette.onPrimary : palette.text, fontWeight: "700", fontSize: 12 }}>{option.label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export function PlayerRating({ player, config, preview = false }: { player: Player; config: CardConfig; preview?: boolean }) {
  const { palette, appearance } = useMobileBranding();
  const overall = playerOverall(player, config);
  const tier = playerCardTier(overall, config);
  const [backgroundColor, color] = tier === "default" ? [] : tierColors[tier][appearance];
  return <View style={styles.rating} accessible accessibilityLabel={`${preview ? "Prévia do OVR" : "OVR"} ${formatRating(overall)}${tier === "default" ? "" : `, card ${playerCardTierLabel(tier).toLocaleLowerCase("pt-BR")}`}`}>
    <Text style={{ color: palette.text, fontSize: 16, fontWeight: "900" }}><Text style={{ color: palette.muted, fontSize: 11 }}>{preview ? "Prévia OVR " : "OVR "}</Text>{formatRating(overall)}</Text>
    {tier !== "default" && <Text style={[styles.tier, { backgroundColor, color }]}>{playerCardTierLabel(tier)}</Text>}
  </View>;
}

export function PlayerIdentity({ player, subtitle }: { player: Player; subtitle?: string }) {
  const { palette } = useMobileBranding();
  const uri = mobilePlayerPhotoUrl(player.photoUrl, API_BASE_URL);
  const [failed, setFailed] = useState<string | null>(null);
  const initials = player.displayName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toLocaleUpperCase("pt-BR");
  return <View style={[styles.inline, { flex: 1, minWidth: 0 }]}>
    {uri && failed !== uri ? <Image source={{ uri }} style={styles.avatar} onError={() => setFailed(uri)}/> :
      <View style={[styles.avatar, { backgroundColor: palette.selectedSoft, alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: palette.selectedText, fontWeight: "900" }}>{initials}</Text>
      </View>}
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={[styles.title, { color: palette.text }]}>{player.displayName}</Text>
      {subtitle && <Text style={[styles.help, { color: palette.muted }]}>{subtitle}</Text>}
    </View>
  </View>;
}

function PlayerSheet({ children, title, onClose, busy }: PropsWithChildren<{ title: string; onClose(): void; busy: boolean }>) {
  const { palette } = useMobileBranding();
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.cream }]}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Header title={title} action={<Button title="Voltar" variant="secondary" disabled={busy} onPress={onClose}/>}/>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{children}</ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

export function PlayerView({ player, config, online, canManageAccounts, onEdit, onClose, onSave }: {
  player: ManagedPlayer; config: CardConfig; online: boolean; canManageAccounts: boolean;
  onEdit(): void; onClose(): void; onSave(payload: PlayerWrite): Promise<void>;
}) {
  const { palette } = useMobileBranding();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const action = player.active ? "Desativar jogador" : "Reativar jogador";
  const changeStatus = () => Alert.alert(`${action}?`, player.active
    ? `${player.displayName} deixará de aparecer nas próximas convocações. O histórico será preservado. Se houver mensalidades futuras em aberto, elas podem ser afetadas.`
    : `${player.displayName} voltará a ficar disponível para as próximas partidas.`, [
    { text: "Cancelar", style: "cancel" },
    { text: player.active ? "Desativar" : "Reativar", style: player.active ? "destructive" : "default", onPress: async () => {
      if (saving.current) return;
      saving.current = true;
      setBusy(true);
      setError("");
      try { await onSave({ ...player, fullName: player.fullName || player.displayName, active: !player.active, expectedUpdatedAt: player.updatedAt }); }
      catch (cause) { setError((cause as Error).message); }
      finally { saving.current = false; setBusy(false); }
    } },
  ]);
  return <PlayerSheet title="Ficha do jogador" onClose={onClose} busy={busy}>
    <Card style={styles.inline}><PlayerIdentity player={player} subtitle={`${playerKindLabel(player.type)} · ${player.active ? "Ativo" : "Inativo"}`}/>
      <PlayerRating player={player} config={config}/></Card>
    <Card style={styles.group}>
      <Text style={[styles.title, { color: palette.text }]}>Cadastro</Text>
      <Text style={{ color: palette.text }}>{player.fullName || player.displayName}</Text>
      {player.nickname && <Text style={{ color: palette.muted }}>Apelido · {player.nickname}</Text>}
      <Text style={{ color: palette.muted }}>Posição principal · {player.primaryPosition}</Text>
      {player.secondaryPosition && <Text style={{ color: palette.muted }}>Posição secundária · {player.secondaryPosition}</Text>}
      {player.notes && <Text style={{ color: palette.text }}>{player.notes}</Text>}
    </Card>
    <Card style={styles.group}>
      <Text style={[styles.title, { color: palette.text }]}>Conta do jogador</Text>
      <Text style={{ color: palette.muted }}>{player.accountLinked ? "Conta vinculada" : "Sem conta vinculada"}</Text>
      {canManageAccounts && <Button title="Gerenciar vínculo no painel web ↗" variant="secondary" disabled={!online || busy}
        onPress={() => Linking.openURL(`${API_BASE_URL}/admin`).catch(() => Alert.alert("Painel web indisponível"))}/>}
    </Card>
    {error && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{error}</Text>}
    <Button title="Editar jogador" onPress={onEdit} disabled={!online || busy}/>
    <Button title={action} variant={player.active ? "danger" : "secondary"} disabled={!online} busy={busy} onPress={changeStatus}/>
  </PlayerSheet>;
}

export function PlayerEditor({ player, config, online, onClose, onSave }: {
  player: ManagedPlayer | null; config: CardConfig; online: boolean; onClose(): void; onSave(payload: PlayerWrite): Promise<void>;
}) {
  const { palette } = useMobileBranding();
  const [draft, setDraft] = useState({
    fullName: player?.fullName || "", displayName: player?.displayName || "", nickname: player?.nickname || "",
    primaryPosition: player?.primaryPosition || "Defesa", secondaryPosition: player?.secondaryPosition || "",
    type: player?.type || "guest", notes: player?.notes || "",
  });
  const [ratings, setRatings] = useState<Record<RatingKey, string>>(() => Object.fromEntries(ratingKeys.map(key => [
    key, formatRating(Number(player?.[key] ?? (key === "goalkeeperPositioning" ? player?.speed : key === "goalExit" ? player?.marking : 3) ?? 3)),
  ])) as Record<RatingKey, string>);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [photo, setPhoto] = useState(player?.photoUrl ?? null);
  const uploadedPhoto = useRef<{ local: string; remote: string } | null>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const keeper = draft.primaryPosition === "Goleiro";
  const activeFields = keeper ? keeperRatings : lineRatings;
  const numeric = Object.fromEntries(ratingKeys.map(key => [key, ratingNumber(ratings[key])])) as Record<RatingKey, number>;
  const validRatings = ratingKeys.every(key => Number.isFinite(numeric[key]) && numeric[key] >= 1 && numeric[key] <= 5);
  const displayName = draft.displayName.trim() || draft.fullName.trim();
  const preview: Player = { ...player, ...draft, ...numeric, id: player?.id ?? "", displayName };
  const update = <K extends keyof typeof draft,>(key: K, value: (typeof draft)[K]) => setDraft(current => ({ ...current, [key]: value }));

  function selectPosition(primaryPosition: string) {
    setShowPreview(true);
    setDraft(current => ({
      ...current, primaryPosition,
      secondaryPosition: primaryPosition === "Goleiro" || current.secondaryPosition === primaryPosition ? "" : current.secondaryPosition,
      type: primaryPosition === "Goleiro"
        ? goalkeeperTypes.some(option => option.value === current.type) ? current.type : "casual"
        : dirTypes.some(option => option.value === current.type) ? current.type : "guest",
    }));
  }

  async function choosePhoto() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error("Permita o acesso às fotos para escolher uma imagem.");
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
      if (!result.canceled) setLocalPhoto(result.assets[0].uri);
    } catch (cause) { setError((cause as Error).message); }
    finally { saving.current = false; setBusy(false); }
  }

  async function submit() {
    if (saving.current || !online) return;
    const fullName = draft.fullName.trim();
    if (fullName.length < 2 || displayName.length < 2 || !validRatings) {
      setError("Informe um nome válido e preencha os atributos com notas de 1 a 5, com até uma casa decimal.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      let photoUrl = photo;
      if (localPhoto) {
        if (uploadedPhoto.current?.local === localPhoto) photoUrl = uploadedPhoto.current.remote;
        else {
          const optimized = await ImageManipulator.manipulateAsync(localPhoto, [{ resize: { width: 1200 } }],
            { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG });
          const blob = await (await fetch(optimized.uri)).blob();
          if (!blob.size || blob.size > 5_000_000) throw new Error("A imagem deve ter no máximo 5 MB.");
          const uploaded = await apiFetch<{ url: string }>("/api/upload", { method: "POST", headers: { "content-type": "image/jpeg" }, body: blob });
          photoUrl = uploaded.url;
          uploadedPhoto.current = { local: localPhoto, remote: photoUrl };
        }
      }
      await onSave({
        ...draft, ...numeric, id: player?.id, expectedUpdatedAt: player?.updatedAt,
        fullName, displayName, nickname: draft.nickname.trim(), notes: draft.notes.trim(), photoUrl,
        aliases: player?.aliases ?? [], active: player?.active ?? true,
        secondaryPosition: keeper ? null : draft.secondaryPosition || null,
      });
    } catch (cause) { setError((cause as Error).message); }
    finally { saving.current = false; setBusy(false); }
  }

  const close = () => {
    if (!showPreview && !localPhoto && photo === (player?.photoUrl ?? null) &&
      Object.entries(draft).every(([key, value]) => value === (player?.[key as keyof Player] ?? (key === "primaryPosition" ? "Defesa" : key === "type" ? "guest" : "")))) {
      onClose();
      return;
    }
    Alert.alert("Descartar alterações?", "As mudanças ainda não foram salvas.", [
      { text: "Continuar editando", style: "cancel" }, { text: "Descartar", style: "destructive", onPress: onClose },
    ]);
  };
  const uri = localPhoto || mobilePlayerPhotoUrl(photo, API_BASE_URL);

  return <PlayerSheet title={player ? "Editar jogador" : "Cadastrar jogador"} busy={busy} onClose={close}>
    <Card style={styles.group}>
      <View style={styles.inline}>
        {uri && <Image source={{ uri }} style={styles.avatar}/>}
        <Button title={uri ? "Alterar foto" : "Adicionar foto"} variant="secondary" disabled={busy} onPress={() => void choosePhoto()}/>
        {validRatings && <PlayerRating player={preview} config={config} preview={showPreview}/>}
      </View>
      {uri && <Button title="Remover foto" variant="secondary" disabled={busy} onPress={() => { setLocalPhoto(null); setPhoto(null); }}/>}
      <Field label="Nome completo" value={draft.fullName} maxLength={120} onChangeText={value => update("fullName", value)} editable={!busy}/>
      <Field label="Nome de exibição (opcional)" value={draft.displayName} maxLength={120} onChangeText={value => update("displayName", value)} editable={!busy}/>
      <Field label="Apelido (opcional)" value={draft.nickname} maxLength={60} onChangeText={value => update("nickname", value)} editable={!busy}/>
    </Card>
    <Card style={styles.group}>
      <Segments label="Posição principal" options={positions.map(value => ({ value, label: value }))} value={draft.primaryPosition} onChange={selectPosition} disabled={busy}/>
      <Segments label="Tipo de jogador" options={keeper ? goalkeeperTypes : dirTypes} value={draft.type} onChange={value => update("type", value)} disabled={busy}/>
      {!keeper && <Segments<string> label="Posição secundária" options={[{ value: "", label: "Nenhuma" },
        ...linePositions.filter(position => position !== draft.primaryPosition).map(value => ({ value, label: value }))]}
        value={draft.secondaryPosition} onChange={value => update("secondaryPosition", value)} disabled={busy}/>}
    </Card>
    <Card style={styles.group}>
      <Text style={[styles.title, { color: palette.text }]}>{isKeeper(preview) ? "Atributos de goleiro" : "Atributos de linha"}</Text>
      <Text style={[styles.help, { color: palette.muted }]}>Notas de 1 a 5, com uma casa decimal.</Text>
      {activeFields.map(([key, label]) => <Field key={key} label={label} accessibilityLabel={label} value={ratings[key]}
        editable={!busy} keyboardType="decimal-pad" maxLength={3}
        onChangeText={value => { setShowPreview(true); setRatings(current => ({ ...current, [key]: value })); }}/>)}
    </Card>
    <Field label="Observações (opcional)" value={draft.notes} maxLength={1000} onChangeText={value => update("notes", value)} editable={!busy} multiline/>
    {error && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{error}</Text>}
    {!online && <Text style={{ color: palette.muted }}>Conecte-se à internet para salvar.</Text>}
    <Button title={player ? "Salvar alterações" : "Cadastrar jogador"} disabled={!online} busy={busy} onPress={() => void submit()}/>
  </PlayerSheet>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 24 },
  group: { gap: 10 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  title: { fontSize: 16, fontWeight: "800" },
  label: { fontSize: 13, fontWeight: "700" },
  help: { fontSize: 12, lineHeight: 17 },
  avatar: { width: 40, height: 40, borderRadius: 12 },
  rating: { alignItems: "flex-end", gap: 3, marginLeft: "auto" },
  tier: { overflow: "hidden", borderRadius: 6, paddingVertical: 2, paddingHorizontal: 7, fontSize: 10, fontWeight: "900" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  chip: { minHeight: 40, borderRadius: 12, borderWidth: 1, justifyContent: "center", paddingHorizontal: 9 },
});
