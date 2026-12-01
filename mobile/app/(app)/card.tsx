import { useRef, useState } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { captureRef, releaseCapture } from "react-native-view-shot";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiFetch, API_BASE_URL } from "@/api";
import { useMobileBranding, useThemedStyles, useThemeColors } from "@/branding";
import { passportResultStyle } from "@/passport-style";
import { Button, Card, EmptyState, ErrorState, Field, Header, Screen, UpdatedAt } from "@/components";
import {
  playerAttributes,
  playerCardTier,
  playerCardTierLabel,
  playerOverall,
  playerRatingBreakdown,
  PLAYER_RATING_HELP,
  type PlayerCardTier,
} from "@/player-card";
import { type MobilePalette, type Appearance } from "@/theme";
import { AchievementBadge } from "@/achievement-badge";
import { CollectiveBadge } from "@/collective-badge";
import type { AchievementRarity, CareerAchievement, Player, PlayerEngagement, ProfilePayload } from "@/types";

const achievementRarityPalette: Record<AchievementRarity, { label: string; color: string; background: string }> = {
  common: { label: "COMUM", color: "#52675D", background: "#EDF2EF" },
  rare: { label: "RARA", color: "#1769AA", background: "#E8F3FB" },
  epic: { label: "ÉPICA", color: "#7436A5", background: "#F2EAFB" },
  legendary: { label: "LENDÁRIA", color: "#946500", background: "#FFF3C9" },
};

const palettes = {
  default: {
    gradient: ["#0F5A43", "#0B3D2E", "#072C22"],
    border: "#176B4D", text: "#FFFFFF", muted: "#D7EEE5",
    badge: "rgba(255,255,255,0.12)", badgeBorder: "rgba(255,255,255,0.24)",
    panel: "rgba(255,255,255,0.10)", panelBorder: "rgba(255,255,255,0.08)",
    stats: "#F6F4EC", statsBorder: "#DDE4DF", statsText: "#17221D",
    photo: "#DDE4DF", photoBorder: "#BFE3D4", shine: "rgba(255,255,255,0.04)",
  },
  bronze: {
    gradient: ["#E8B487", "#BD7448", "#824328"],
    border: "#9A5836", text: "#321F17", muted: "#5D3826",
    badge: "#F3D1B8", badgeBorder: "#A96642",
    panel: "rgba(255,242,223,0.25)", panelBorder: "rgba(89,53,34,0.16)",
    stats: "rgba(255,244,232,0.90)", statsBorder: "rgba(89,53,34,0.22)", statsText: "#321F17",
    photo: "#D9A47E", photoBorder: "#F3D1B8", shine: "rgba(255,242,223,0.12)",
  },
  silver: {
    gradient: ["#F0F3F4", "#C5CDD1", "#919CA3"],
    border: "#A4AFB5", text: "#263238", muted: "#4D5B62",
    badge: "#F7F9FA", badgeBorder: "#89969C",
    panel: "rgba(255,255,255,0.30)", panelBorder: "rgba(69,84,91,0.16)",
    stats: "rgba(250,252,253,0.90)", statsBorder: "rgba(69,84,91,0.20)", statsText: "#263238",
    photo: "#D7DDE0", photoBorder: "#F7F9FA", shine: "rgba(255,255,255,0.20)",
  },
  gold: {
    gradient: ["#F5E2A5", "#D7BB68", "#B38E37"],
    border: "#CFB057", text: "#2C281C", muted: "#5B4817",
    badge: "#FFF1B8", badgeBorder: "#A98A35",
    panel: "rgba(255,248,214,0.28)", panelBorder: "rgba(91,72,23,0.16)",
    stats: "rgba(255,250,231,0.90)", statsBorder: "rgba(91,72,23,0.20)", statsText: "#2C281C",
    photo: "#EADB9F", photoBorder: "#FFF1B8", shine: "rgba(255,244,182,0.18)",
  },
  legendary: {
    gradient: ["#17295C", "#331C58", "#090E25"],
    border: "#7E58CB", text: "#FFFFFF", muted: "#E8D992",
    badge: "#65D8E5", badgeBorder: "#EFD679",
    panel: "rgba(7,17,43,0.38)", panelBorder: "rgba(243,216,117,0.45)",
    stats: "rgba(7,17,43,0.58)", statsBorder: "rgba(243,216,117,0.45)", statsText: "#FFFFFF",
    photo: "#283665", photoBorder: "#9FEAFA", shine: "rgba(69,217,240,0.13)",
  },
} as const;

type StatTone = "default" | "positive" | "negative" | "special";
type PhotoAction = "choose" | "remove";
type PhotoResult = { cancelled: true } | { cancelled: false; photoUrl: string | null };
type ProfileDraft = { fullName: string; nickname: string; primaryPosition: string; secondaryPosition: string; notes: string };
const MAX_PHOTO_SIZE = 5_000_000;

export default function MyCard() {
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [showOverallBreakdown, setShowOverallBreakdown] = useState(false);
  const query = useQuery({
    queryKey: ["profile"],
    queryFn: () => apiFetch<ProfilePayload>("/api/member-profile"),
    refetchOnMount: true,
  });
  const photoMutation = useMutation({
    mutationFn: async (action: PhotoAction): Promise<PhotoResult> => {
      const current = query.data?.player;
      if (!current) throw new Error("O jogador associado não foi encontrado.");

      let photoUrl: string | null = null;
      if (action === "choose") {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) throw new Error("Permita o acesso às fotos para escolher uma imagem para o card.");
        const selection = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.9,
        });
        if (selection.canceled) return { cancelled: true };

        const optimized = await ImageManipulator.manipulateAsync(
          selection.assets[0].uri,
          [{ resize: { width: 1200 } }],
          { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG },
        );
        const localResponse = await fetch(optimized.uri);
        const blob = await localResponse.blob();
        if (!blob.size || blob.size > MAX_PHOTO_SIZE) throw new Error("A foto deve ter no máximo 5 MB.");
        const uploaded = await apiFetch<{ url: string }>("/api/upload", {
          method: "POST",
          headers: { "content-type": "image/jpeg" },
          body: blob,
        });
        try {
          const thumbnail = await ImageManipulator.manipulateAsync(
            optimized.uri,
            [{ resize: { width: 192 } }],
            { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG },
          );
          const thumbnailResponse = await fetch(thumbnail.uri);
          const thumbnailBlob = await thumbnailResponse.blob();
          if (thumbnailBlob.size && thumbnailBlob.size <= 250_000) {
            await apiFetch("/api/upload", {
              method: "POST",
              headers: { "content-type": "image/jpeg", "x-upload-thumbnail-for": encodeURIComponent(uploaded.url) },
              body: thumbnailBlob,
            });
          }
        } catch {
          console.warn("A foto foi enviada, mas a miniatura não pôde ser preparada.");
        }
        photoUrl = uploaded.url;
      }

      await apiFetch("/api/member-profile", {
        method: "PUT",
        body: JSON.stringify({
          fullName: current.fullName || current.displayName,
          nickname: current.nickname || "",
          primaryPosition: current.primaryPosition,
          secondaryPosition: current.secondaryPosition || "",
          notes: current.notes || "",
          photoUrl,
        }),
      });
      return { cancelled: false, photoUrl };
    },
    onSuccess: result => {
      if (result.cancelled) return;
      queryClient.setQueryData<ProfilePayload>(["profile"], current => current?.player
        ? { ...current, player: { ...current.player, photoUrl: result.photoUrl } }
        : current);
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      Alert.alert("Foto atualizada", result.photoUrl ? "A nova foto já está disponível no seu card." : "A foto foi removida do seu card.");
    },
    onError: (error: Error) => Alert.alert("Não foi possível atualizar a foto", error.message),
  });

  if (query.isError && !query.data) {
    return <Screen><Header title="Meu card"/><ErrorState message={(query.error as Error).message} retry={() => query.refetch()}/></Screen>;
  }
  if (query.data && !query.data.player) {
    return <Screen><Header title="Meu card"/><EmptyState title="Conta sem jogador associado" message="A associação deve ser aprovada por um administrador. O aplicativo não permite escolher um jogador."/></Screen>;
  }

  const player = query.data?.player;
  const config = query.data?.config;
  if (!player) return <Screen><Header eyebrow="SEU DESEMPENHO" title="Meu card"/></Screen>;

  const overall = playerOverall(player, config);
  const tier = playerCardTier(overall, config);
  const palette = palettes[tier];
  const evolution = Number(player.careerRatingAdjustment ?? 0);
  const momentum = Number(player.momentum ?? 0);
  const ratingBreakdown = playerRatingBreakdown(player, config);
  const momentumColor = momentum > 0 ? (tier === "legendary" ? "#75F0B0" : "#155E3D") : momentum < 0 ? (tier === "legendary" ? "#FF8F82" : "#8F3028") : palette.text;
  const career = player.careerStats;
  const openPhotoMenu = () => Alert.alert("Foto do jogador", "Escolha como deseja atualizar a foto exibida no card.", [
    { text: "Escolher da galeria", onPress: () => photoMutation.mutate("choose") },
    ...(player.photoUrl ? [{ text: "Remover foto", style: "destructive" as const, onPress: () => photoMutation.mutate("remove") }] : []),
    { text: "Cancelar", style: "cancel" },
  ]);
  const stats: Array<{ label: string; value: number; tone: StatTone }> = [
    { label: "Jogos", value: career?.games ?? 0, tone: "default" },
    { label: "Vitórias", value: career?.wins ?? 0, tone: "positive" },
    { label: "Derrotas", value: career?.losses ?? 0, tone: "negative" },
    ...(config?.showContributions
      ? [
          { label: "Gols", value: career?.goals ?? 0, tone: "special" as const },
          { label: "Assist.", value: career?.assists ?? 0, tone: "special" as const },
        ]
      : []),
  ];

  return <Screen>
    <UpdatedAt value={query.dataUpdatedAt}/>
    <ScrollView contentContainerStyle={styles.content}>
      <LinearGradient
        colors={palette.gradient}
        start={{ x: 0.12, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[styles.playerCard, { borderColor: palette.border }]}
      >
        <View pointerEvents="none" style={[styles.shine, { backgroundColor: palette.shine }]}/>
        {tier === "legendary" ? <>
          <View pointerEvents="none" style={[styles.glow, styles.glowCyan]}/>
          <View pointerEvents="none" style={[styles.glow, styles.glowPurple]}/>
        </> : null}

        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={player.photoUrl ? "Alterar foto do jogador" : "Adicionar foto do jogador"}
            disabled={photoMutation.isPending}
            onPress={openPhotoMenu}
            style={({ pressed }) => [styles.photoButton, pressed && styles.photoPressed]}
          >
            {player.photoUrl
              ? <Image
                  alt={`Foto de ${player.displayName}`}
                  source={{ uri: player.photoUrl.startsWith("http") ? player.photoUrl : `${API_BASE_URL}${player.photoUrl}` }}
                  style={[styles.photo, { backgroundColor: palette.photo, borderColor: palette.photoBorder }]}
                />
              : <View style={[styles.photo, styles.photoFallback, { backgroundColor: palette.photo, borderColor: palette.photoBorder }]}><Text style={styles.ball}>⚽</Text></View>}
            <View style={[styles.cameraBadge, { backgroundColor: palette.badge, borderColor: palette.badgeBorder }]}>
              <Ionicons name="camera" size={14} color={palette.text}/>
            </View>
            {photoMutation.isPending ? <View style={styles.photoLoading}><ActivityIndicator color="#FFFFFF"/></View> : null}
          </Pressable>
          <View style={styles.identity}>
            <Text style={[styles.tierBadge, { backgroundColor: palette.badge, borderColor: palette.badgeBorder, color: palette.text }]}>{playerCardTierLabel(tier)}</Text>
            <Text numberOfLines={2} style={[styles.name, { color: palette.text }]}>{player.displayName}</Text>
            <Text style={[styles.role, { color: palette.muted }]}>Principal: {player.primaryPosition}{player.secondaryPosition ? ` · Secundária: ${player.secondaryPosition}` : ""} · {typeLabel(player.type)}</Text>
          </View>
          <View style={styles.topMetrics}>
            <View style={styles.overall}>
              <Text style={[styles.overallValue, { color: palette.text }]}>{overall.toFixed(1)}</Text>
              <Text style={[styles.overallLabel, { color: palette.muted }]}>OVERALL</Text>
            </View>
            <View style={[styles.featuredRating, { backgroundColor: palette.stats, borderColor: palette.statsBorder }]}>
              <Text style={[styles.featuredRatingValue, { color: palette.text }]}>{evolution > 0 ? "+" : ""}{evolution.toFixed(1)}</Text>
              <View style={styles.featuredRatingLabelRow}><Text style={[styles.featuredRatingLabel, { color: palette.muted }]}>EVOLUÇÃO</Text><Pressable accessibilityRole="button" accessibilityLabel="Ver explicação de Evolução" hitSlop={8} onPress={()=>Alert.alert("Evolução",PLAYER_RATING_HELP.evolution)} style={styles.featuredRatingHelp}><Ionicons name="help-circle-outline" size={16} color={palette.muted}/></Pressable></View>
            </View>
          </View>
        </View>

        <View style={styles.attributes}>
          {playerAttributes(player).map(([label, value]) => { const momentumAttribute=label==="Momentum",help=momentumAttribute?PLAYER_RATING_HELP.momentum:null;return <View key={label} style={[styles.attribute, momentumAttribute&&styles.momentumAttribute, { backgroundColor: palette.panel, borderColor: momentumAttribute?momentumColor:palette.panelBorder }]}>
            <View style={styles.attributeHeading}><Text style={[styles.attributeLabel, { color: palette.muted }]}>{momentumAttribute?"Momentum acumulado":label}</Text>{help?<Pressable accessibilityRole="button" accessibilityLabel={`Ver explicação de ${label}`} hitSlop={8} onPress={()=>Alert.alert(label,help)} style={styles.attributeHelp}><Ionicons name="help-circle-outline" size={17} color={palette.muted}/></Pressable>:null}</View>
            <Text style={[styles.attributeValue, { color: momentumAttribute ? momentumColor : palette.text }]}>{value > 0 && momentumAttribute ? "+" : ""}{Number(value).toFixed(1)}</Text>
            {momentumAttribute?<Pressable accessibilityRole="button" accessibilityLabel={`${signedMobile(ratingBreakdown.momentumImpact,2)} no Overall. Ver composição`} onPress={()=>setShowOverallBreakdown(true)} style={[styles.momentumImpact,Math.abs(ratingBreakdown.accumulatedMomentum)<.0001?styles.momentumImpactNeutral:ratingBreakdown.momentumImpact<0?styles.momentumImpactNegative:null]}><Text style={styles.momentumImpactText}>{signedMobile(ratingBreakdown.momentumImpact,2)} NO OVR</Text></Pressable>:null}
          </View>})}
        </View>

        <View style={[styles.careerStats, { backgroundColor: palette.stats, borderColor: palette.statsBorder }]}>
          {stats.map(item => <View key={item.label} style={styles.careerStat}>
            <Text style={[styles.careerValue, { color: statColor(tier, item.tone, palette.statsText) }]}>{item.value}</Text>
            <Text numberOfLines={1} style={[styles.careerLabel, { color: tier === "legendary" ? palette.muted : palette.muted }]}>{item.label}</Text>
          </View>)}
        </View>
      </LinearGradient>
      <Button title="Ver estatísticas avançadas" icon="line-chart" variant="secondary" onPress={() => router.push({ pathname: "/advanced-statistics" as never, params: { player: player.id } })}/>
      {query.data?.engagement ? <MobileEngagement engagement={query.data.engagement} player={player}/> : null}
      <Card style={styles.profileCard}>
        <View style={styles.profileHeading}>
          <Text style={styles.profileEyebrow}>MEU PERFIL</Text>
          <Text accessibilityRole="header" style={styles.profileTitle}>Informações do jogador</Text>
          <Text style={styles.profileDescription}>Mantenha seus dados pessoais atualizados. As notas esportivas, a evolução de carreira e o Momentum continuam sob responsabilidade dos administradores.</Text>
        </View>
        <View style={styles.profileGrid}>
          <ProfileInfo label="Nome completo" value={player.fullName || player.displayName}/>
          <ProfileInfo label="Apelido" value={player.nickname || "Não informado"}/>
          <ProfileInfo label="Posição" value={player.primaryPosition}/>
          {player.secondaryPosition ? <ProfileInfo label="Posição secundária" value={player.secondaryPosition}/> : null}
          <ProfileInfo label="Observações" value={player.notes || "Nenhuma observação"}/>
        </View>
        <Button title="Editar minhas informações" onPress={() => setEditing(true)}/>
      </Card>
    </ScrollView>
    {editing ? <ProfileEditor player={player} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void queryClient.invalidateQueries({ queryKey: ["profile"] }); }}/> : null}
    <OverallBreakdownSheet visible={showOverallBreakdown} breakdown={ratingBreakdown} onClose={()=>setShowOverallBreakdown(false)}/>
  </Screen>;
}

const decimalMobile=(value:number,digits=2)=>value.toLocaleString("pt-BR",{minimumFractionDigits:digits,maximumFractionDigits:digits});
const signedMobile=(value:number,digits=2)=>`${value>0?"+":""}${decimalMobile(value,digits)}`;

function OverallBreakdownSheet({visible,breakdown,onClose}:{visible:boolean;breakdown:ReturnType<typeof playerRatingBreakdown>;onClose():void}){
  const styles = useThemedStyles(createStyles);
  const insets=useSafeAreaInsets();
  const note=breakdown.limited
    ?`O cálculo chegou a ${decimalMobile(breakdown.calculatedOverall)}, mas o Overall respeita o limite de ${breakdown.calculatedOverall>5?"5,0":"1,0"}.`
    :breakdown.rounded
      ?`O cálculo chegou a ${decimalMobile(breakdown.limitedOverall)}, e o Overall é exibido com uma casa decimal.`
      :`O Momentum acumulado é ${signedMobile(breakdown.accumulatedMomentum,1)}, mas o impacto aplicado ao OVR é ${signedMobile(breakdown.momentumImpact)}.`;
  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent={false} onRequestClose={onClose}>
    <View style={styles.breakdownBackdrop}><Pressable accessibilityRole="button" accessibilityLabel="Fechar composição do Overall" style={StyleSheet.absoluteFill} onPress={onClose}/><View accessibilityViewIsModal style={[styles.breakdownSheet,{paddingBottom:Math.max(insets.bottom,20)}]}>
      <View style={styles.breakdownHandle}/><View style={styles.breakdownHeader}><View style={{flex:1}}><Text style={styles.breakdownEyebrow}>TRANSPARÊNCIA DO CARD</Text><Text accessibilityRole="header" style={styles.breakdownTitle}>Como chegamos ao OVR</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Fechar composição do Overall" onPress={onClose} style={styles.breakdownClose}><Ionicons name="close" size={24} color="#FFFFFF"/></Pressable></View>
      <ScrollView style={styles.breakdownScroll} contentContainerStyle={styles.breakdownScrollContent} showsVerticalScrollIndicator persistentScrollbar>
        <Text style={styles.breakdownDescription}>Atributos, evolução e os dois saldos de Momentum formam o valor final.</Text>
        <BreakdownRow label="OVR-base pelos atributos" value={decimalMobile(breakdown.base)}/><BreakdownRow label="Evolução permanente" value={signedMobile(breakdown.evolution)} tone={breakdown.evolution}/>
        <BreakdownRow label="Resultados" detail={`${signedMobile(breakdown.resultMomentum,1)} × ${decimalMobile(breakdown.resultMultiplier,1)}`} chip={`${decimalMobile(breakdown.resultMultiplier,1)}×`} value={signedMobile(breakdown.resultImpact)} tone={breakdown.resultImpact}/>
        <BreakdownRow label="Votações" detail={`${signedMobile(breakdown.votingMomentum,1)} × ${decimalMobile(breakdown.votingMultiplier,1)}`} chip={`${decimalMobile(breakdown.votingMultiplier,1)}×`} value={signedMobile(breakdown.votingImpact)} tone={breakdown.votingImpact}/>
        <BreakdownRow label="Overall calculado" value={decimalMobile(breakdown.calculatedOverall)} strong/>
        <View style={styles.breakdownDisplayed}><Text style={styles.breakdownDisplayedLabel}>OVERALL EXIBIDO</Text><Text style={styles.breakdownDisplayedValue}>{decimalMobile(breakdown.displayedOverall,1)}</Text></View>
        <View style={styles.breakdownNote}><Text style={styles.breakdownNoteIcon}>i</Text><Text style={styles.breakdownNoteText}>{note}</Text></View>
      </ScrollView>
    </View></View>
  </Modal>;
}

function BreakdownRow({label,detail,chip,value,tone=0,strong=false}:{label:string;detail?:string;chip?:string;value:string;tone?:number;strong?:boolean}){
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.breakdownRow,strong&&styles.breakdownRowStrong]}><View style={styles.breakdownRowLabel}><Text style={[styles.breakdownLabel,strong&&styles.breakdownStrong]}>{label}</Text>{detail?<Text style={styles.breakdownDetail}>{detail}</Text>:null}{chip?<Text style={styles.breakdownChip}>{chip}</Text>:null}</View><Text style={[styles.breakdownValue,strong&&styles.breakdownStrong,tone>0&&styles.breakdownPositive,tone<0&&styles.breakdownNegative]}>{value}</Text></View>;
}

function MobileEngagement({ engagement, player }: { engagement: PlayerEngagement; player: Player }) {
  const styles = useThemedStyles(createStyles);
  const colors = useThemeColors();
  const season = engagement.retrospective, passport = engagement.passport, router = useRouter(), { palette, appearance } = useMobileBranding();
  const [sharedAchievement,setSharedAchievement]=useState<CareerAchievement|null>(null);
  return <View style={styles.engagementStack}>
    <Card style={styles.engagementCard}>
      <View style={styles.hallEntry}><View style={[styles.hallEntryIcon,{borderColor:palette.green,backgroundColor:`${palette.green}12`}]}><Text style={[styles.hallEntryStar,{color:palette.green}]}>★</Text></View><View style={{flex:1,gap:4}}><Text style={[styles.profileEyebrow,{color:palette.green}]}>MEMÓRIA DA PELADA</Text><Text style={styles.profileTitle}>Hall da Fama</Text><Text style={styles.profileDescription}>Ídolos, classes anuais, recordistas e feitos que ficaram para a história.</Text></View></View>
      <Button title="Conhecer o Hall da Fama" icon="trophy" variant="secondary" onPress={()=>router.push("/hall-of-fame" as never)}/>
    </Card>
    {engagement.collective ? <Card style={styles.engagementCard}>
      <View style={styles.engagementHeader}><View style={{flex:1,gap:4}}><Text style={[styles.profileEyebrow,{color:palette.green}]}>META DA COMUNIDADE</Text><Text style={styles.profileTitle}>A pelada está chegando lá</Text><Text style={styles.profileDescription}>{engagement.collective.summary.officialMatches} partidas · {engagement.collective.summary.totalGoals} gols · {engagement.collective.summary.differentPlayers} jogadores na história.</Text></View><Text style={styles.collectiveTrophy}>🏟️</Text></View>
      <View style={styles.collectiveProgressList}>{engagement.collective.progress.map(item=><View style={styles.collectiveProgressItem} key={item.id}><View style={styles.collectiveProgressHead}><CollectiveBadge kind={item.kind} icon={item.icon} title={item.title} size={46}/><View style={{flex:1}}><Text style={styles.achievementTitle}>{item.title}</Text><Text style={styles.achievementDescription}>{item.description}</Text></View><Text style={[styles.collectivePercent,{color:palette.green}]}>{item.percent}%</Text></View><View style={styles.passportProgress}><View style={[styles.passportProgressValue,{width:`${item.percent}%`,backgroundColor:palette.greenLight}]}/></View><Text style={styles.collectiveCount}>{item.current} de {item.target}</Text></View>)}</View>
    </Card> : null}
    <Card style={styles.engagementCard}>
      <View style={styles.engagementHeader}><View style={{flex:1,gap:4}}><Text style={styles.profileEyebrow}>PASSAPORTE DA TEMPORADA</Text><Text style={styles.profileTitle}>Sua trajetória</Text><Text style={styles.profileDescription}>{passport.summary.appearances} de {passport.summary.totalMatches} partidas · {passport.summary.attendanceRate}% de assiduidade</Text></View><View style={styles.passportRate}><Text style={styles.passportRateValue}>{passport.summary.attendanceRate}%</Text><Text style={styles.achievementCountLabel}>PRESENÇA</Text></View></View>
      <View style={styles.passportProgress}><View style={[styles.passportProgressValue,{width:`${passport.summary.perfectSeasonProgress}%`}]}/></View><Text style={styles.passportProgressHelp}>Meta de {passport.summary.perfectSeasonTarget}% para a conquista Temporada perfeita</Text>
      {passport.recentStamps.length ? <View style={styles.passportStampGrid}>{passport.recentStamps.map(stamp=>{const resultStyle=passportResultStyle(stamp.result, appearance, palette);return <View key={stamp.id} style={[styles.passportStamp,{backgroundColor:resultStyle.backgroundColor,borderColor:resultStyle.borderColor,borderTopColor:stamp.team==="BLUE"?colors.blue:stamp.team==="YELLOW"?colors.yellow:colors.muted},stamp.result==="ABSENT"&&styles.passportStampAbsent]}><Text style={styles.passportStampRound}>ROD. {stamp.round}</Text><Text style={[styles.passportStampResult,{color:resultStyle.textColor,backgroundColor:resultStyle.badgeBackgroundColor,borderColor:resultStyle.borderColor}]}>{stamp.result==="WIN"?"V":stamp.result==="DRAW"?"E":stamp.result==="LOSS"?"D":"—"}</Text><Text style={styles.passportStampIcon}>{stamp.primaryIcon}</Text></View>})}</View> : <Text style={styles.profileDescription}>Os carimbos aparecerão após o primeiro resultado oficial.</Text>}
      <Button title="Ver passaporte completo" variant="secondary" onPress={()=>router.push("/passport" as never)}/>
    </Card>
    <Card style={styles.engagementCard}>
      <View style={styles.engagementHeader}><View style={{flex:1,gap:4}}><Text style={styles.profileEyebrow}>CONQUISTAS</Text><Text style={styles.profileTitle}>Minha coleção</Text><Text style={styles.profileDescription}>Marcos liberados pelos resultados oficiais.</Text></View><View style={styles.achievementCount}><Text style={styles.achievementCountValue}>{engagement.achievements.unlocked.length}</Text><Text style={styles.achievementCountLabel}>LIBERADAS</Text></View></View>
      {engagement.achievements.unlocked.length ? <View style={styles.mobileAchievementGrid}>{engagement.achievements.unlocked.map(item=>{const rarity=item.rarity?achievementRarityPalette[item.rarity.tier]:null;return <View key={item.id} style={[styles.mobileAchievement,rarity&&{borderLeftColor:rarity.color,borderLeftWidth:4}]}><AchievementBadge id={item.id} icon={item.icon} title={item.title} size={58}/><View style={{flex:1}}><Text style={styles.achievementTitle}>{item.title}</Text><Text style={styles.achievementDescription}>{item.description}</Text>{rarity&&item.rarity?<View style={styles.mobileAchievementRarity}><Text style={[styles.mobileAchievementRarityBadge,{color:rarity.color,backgroundColor:rarity.background}]}>{rarity.label}</Text><Text style={[styles.mobileAchievementRarityCount,{color:rarity.color}]}>{item.rarity.holders} de {item.rarity.eligiblePlayers} jogadores · {item.rarity.percentage}%</Text></View>:null}<Pressable accessibilityRole="button" accessibilityLabel={`Compartilhar conquista ${item.title}`} onPress={()=>setSharedAchievement(item)} style={styles.mobileAchievementShare}><Ionicons name="share-social-outline" size={15} color={palette.green}/><Text style={[styles.mobileAchievementShareText,{color:palette.green}]}>Compartilhar conquista</Text></Pressable></View></View>})}</View> : <Text style={styles.profileDescription}>A primeira conquista aparecerá após um resultado oficial.</Text>}
      {engagement.achievements.next.slice(0,3).map(item=><View key={item.id} style={styles.mobileProgress}><View style={styles.mobileProgressLabel}><Text style={styles.achievementTitle}>{item.label}</Text><Text style={styles.achievementDescription}>{item.current} de {item.target}</Text></View><View style={styles.mobileProgressTrack}><View style={[styles.mobileProgressValue,{width:`${item.percent}%`}]}/></View></View>)}
    </Card>
    {sharedAchievement?<AchievementShareModal achievement={sharedAchievement} player={player} onClose={()=>setSharedAchievement(null)}/>:null}
    <Card style={styles.engagementCard}>
      <Text style={styles.profileEyebrow}>RETROSPECTIVA PESSOAL</Text><Text style={styles.profileTitle}>{season.title}</Text><Text style={styles.profileDescription}>{season.summary}</Text>
      <View style={styles.seasonNumbers}>{[[season.games,"Jogos"],[season.wins,"Vitórias"],[season.draws,"Empates"],[season.goals,"Gols"],[season.assists,"Assist."],[`${season.winRate}%`,"Aproveit."]].map(([value,label])=><View key={String(label)} style={styles.seasonNumber}><Text style={styles.seasonNumberValue}>{value}</Text><Text style={styles.seasonNumberLabel}>{label}</Text></View>)}</View>
      <View style={styles.seasonStories}><Text style={styles.seasonStory}>🔥 Melhor sequência: <Text style={styles.seasonStoryStrong}>{season.bestWinningStreak} vitórias</Text></Text><Text style={styles.seasonStory}>🤝 Parceria: <Text style={styles.seasonStoryStrong}>{season.topPartner?`${season.topPartner.displayName} (${season.topPartner.games} jogos)`:"sem dados"}</Text></Text><Text style={styles.seasonStory}>⭐ Reconhecimentos: <Text style={styles.seasonStoryStrong}>{season.motmAwards}× craque · {season.partnerAwards}× parceiro · {season.fairPlayAwards}× Fair Play · {season.defenseAwards}× defesa</Text></Text><Text style={styles.seasonStory}>🏅 Temporada: <Text style={styles.seasonStoryStrong}>{season.monthlySelections}× seleção do mês · {season.playerOfMonthAwards}× jogador do mês</Text></Text></View>
      <Button title="Compartilhar retrospectiva" icon="share-alt" onPress={()=>Share.share({title:season.title,message:season.shareText}).catch(error=>Alert.alert("Compartilhamento indisponível",error.message))}/>
    </Card>
  </View>;
}

function AchievementShareModal({achievement,player,onClose}:{achievement:CareerAchievement;player:Player;onClose():void}){
  const styles = useThemedStyles(createStyles);
  const {config:brand}=useMobileBranding(),cardRef=useRef<View>(null),[sharing,setSharing]=useState(false),rarity=achievement.rarity?achievementRarityPalette[achievement.rarity.tier]:achievementRarityPalette.common,date=achievementDate(achievement.achievedAt);
  const share=async()=>{let uri="";setSharing(true);try{if(!await Sharing.isAvailableAsync())throw new Error("O compartilhamento de arquivos não está disponível neste aparelho.");uri=await captureRef(cardRef,{format:"png",quality:1,result:"tmpfile"});const link=achievement.matchId&&API_BASE_URL?`${API_BASE_URL.replace(/\/$/,"")}/separacoes-salvas?separation=${encodeURIComponent(achievement.matchId)}`:"";const message=[`🏆 *${player.displayName} desbloqueou ${achievement.title}*`,achievement.description,`📅 ${date}`,`⚽ ${achievement.matchTitle||"Premiação oficial da pelada"}`,link].filter(Boolean).join("\n");await Clipboard.setStringAsync(message);await Sharing.shareAsync(uri,{dialogTitle:`${achievement.title} · ${player.displayName}`,mimeType:"image/png",UTI:"public.png"});Alert.alert("Legenda copiada","A legenda e o link estão na área de transferência. Cole-os após enviar a imagem.")}catch(error:any){Alert.alert("Compartilhamento indisponível",error?.message||"Não foi possível gerar o cartão da conquista.")}finally{if(uri)releaseCapture(uri);setSharing(false)}};
  return <Modal transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.achievementModalBackdrop}><View style={styles.achievementModalContent}>
      <View ref={cardRef} collapsable={false} style={[styles.achievementShareCard,{borderColor:rarity.color}]}>
        <LinearGradient colors={["#F8DF82","#C38D1E","#F1CE62","#B87912"]} start={{x:0,y:0}} end={{x:1,y:1}} style={styles.achievementShareBrand}>
          <Text style={styles.achievementShareBrandIcon}>⚽</Text>
          <Text numberOfLines={1} style={styles.achievementShareBrandName}>{brand.appName}</Text>
          <Text style={[styles.achievementShareEyebrow,{color:"#171208"}]}>CONQUISTA</Text>
        </LinearGradient>
        <View style={styles.achievementShareMain}><View style={[styles.achievementShareBadge,{borderColor:rarity.color}]}><AchievementBadge id={achievement.id} icon={achievement.icon} title={achievement.title} size={112}/></View><Text style={[styles.achievementShareRarity,{color:rarity.color,borderColor:rarity.color}]}>{rarity.label}</Text><Text style={styles.achievementShareTitle}>{achievement.title}</Text><Text style={styles.achievementShareDescription}>{achievement.description}</Text><View style={styles.achievementSharePlayer}>{player.photoUrl?<Image source={{uri:player.photoUrl}} style={[styles.achievementSharePhoto,{borderColor:rarity.color}]}/>:<View style={[styles.achievementSharePhotoPlaceholder,{borderColor:rarity.color}]}><Text style={{fontSize:25}}>👤</Text></View>}<View><Text style={styles.achievementSharePlayerLabel}>CONQUISTA DE</Text><Text style={styles.achievementSharePlayerName}>{player.displayName}</Text></View></View></View>
        <View style={styles.achievementShareFooter}><View><Text style={styles.achievementShareFooterLabel}>DATA</Text><Text style={styles.achievementShareFooterValue}>{date}</Text></View><View style={{flex:1}}><Text style={styles.achievementShareFooterLabel}>PARTIDA</Text><Text style={styles.achievementShareFooterValue}>{achievement.matchTitle||"Premiação oficial da pelada"}</Text></View></View>
      </View>
      <View style={styles.achievementModalActions}><Button title="Cancelar" variant="secondary" disabled={sharing} onPress={onClose}/><Button title="Compartilhar imagem" icon="share-alt" busy={sharing} onPress={share}/></View>
    </View></View>
  </Modal>;
}

function achievementDate(value:string){return new Date(`${value.slice(0,10)}T12:00:00`).toLocaleDateString("pt-BR",{day:"2-digit",month:"long",year:"numeric"})}

function ProfileInfo({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.profileInfo}><Text style={styles.profileInfoLabel}>{label}</Text><Text style={styles.profileInfoValue}>{value}</Text></View>;
}

function ProfileEditor({ player, onClose, onSaved }: { player: Player; onClose(): void; onSaved(): void }) {
  const styles = useThemedStyles(createStyles);
  const colors = useThemeColors();
  const [draft, setDraft] = useState<ProfileDraft>({
    fullName: player?.fullName || player?.displayName || "",
    nickname: player?.nickname || "",
    primaryPosition: player?.primaryPosition || "Meio-campo",
    secondaryPosition: player?.secondaryPosition || "",
    notes: player?.notes || "",
  });
  const save = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/member-profile", {
      method: "PUT",
      body: JSON.stringify({ ...draft, photoUrl: player?.photoUrl || null }),
    }),
    onSuccess: result => { Alert.alert("Perfil atualizado", result.message); onSaved(); },
    onError: (error: Error) => Alert.alert("Não foi possível atualizar o perfil", error.message),
  });
  const set = (key: keyof ProfileDraft, value: string) => setDraft(current => ({ ...current, [key]: value }));
  const setPrimaryPosition = (primaryPosition: string) => setDraft(current => ({ ...current, primaryPosition, secondaryPosition: primaryPosition === "Goleiro" || current.secondaryPosition === primaryPosition ? "" : current.secondaryPosition }));
  const valid = draft.fullName.trim().length >= 2 && draft.fullName.trim().length <= 120 && draft.nickname.trim().length <= 60 && draft.notes.trim().length <= 1000;
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.editorScreen}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.editorContent}>
        <View style={styles.editorHeading}><View style={{ flex: 1 }}><Text style={styles.profileEyebrow}>MEU PERFIL</Text><Text accessibilityRole="header" style={styles.editorTitle}>Editar informações</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Fechar edição" onPress={onClose} style={styles.editorClose}><Ionicons name="close" size={24} color={colors.text}/></Pressable></View>
        <Text style={styles.profileDescription}>Você pode editar seus dados pessoais. As avaliações esportivas são alteradas somente pelos administradores.</Text>
        <Field label="Nome completo" value={draft.fullName} maxLength={120} autoCapitalize="words" onChangeText={value => set("fullName", value)}/>
        <Field label="Apelido" value={draft.nickname} maxLength={60} autoCapitalize="words" onChangeText={value => set("nickname", value)}/>
        <View style={styles.positionField}><Text style={styles.positionLabel}>Posição principal</Text><View style={styles.positionOptions}>{["Defesa", "Meio-campo", "Ataque", "Goleiro"].map(position => <Pressable key={position} accessibilityRole="radio" accessibilityState={{ checked: draft.primaryPosition === position }} onPress={() => setPrimaryPosition(position)} style={[styles.positionOption, draft.primaryPosition === position && styles.positionOptionSelected]}><Text style={[styles.positionOptionText, draft.primaryPosition === position && styles.positionOptionTextSelected]}>{position}</Text></Pressable>)}</View></View>
        {draft.primaryPosition !== "Goleiro" ? <View style={styles.positionField}><Text style={styles.positionLabel}>Posição secundária (opcional)</Text><View style={styles.positionOptions}><Pressable accessibilityRole="radio" accessibilityState={{ checked: !draft.secondaryPosition }} onPress={() => set("secondaryPosition", "")} style={[styles.positionOption, !draft.secondaryPosition && styles.positionOptionSelected]}><Text style={[styles.positionOptionText, !draft.secondaryPosition && styles.positionOptionTextSelected]}>Nenhuma</Text></Pressable>{["Defesa", "Meio-campo", "Ataque"].filter(position => position !== draft.primaryPosition).map(position => <Pressable key={position} accessibilityRole="radio" accessibilityState={{ checked: draft.secondaryPosition === position }} onPress={() => set("secondaryPosition", position)} style={[styles.positionOption, draft.secondaryPosition === position && styles.positionOptionSelected]}><Text style={[styles.positionOptionText, draft.secondaryPosition === position && styles.positionOptionTextSelected]}>{position}</Text></Pressable>)}</View><Text style={styles.positionHint}>Usada apenas quando melhorar o equilíbrio dos times.</Text></View> : null}
        <Field label="Observações" value={draft.notes} maxLength={1000} multiline numberOfLines={5} onChangeText={value => set("notes", value)}/>
        <View style={styles.editorActions}><Button title="Cancelar" variant="secondary" disabled={save.isPending} onPress={onClose}/><Button title="Salvar alterações" busy={save.isPending} disabled={!valid} onPress={() => save.mutate()}/></View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

function statColor(tier: PlayerCardTier, tone: StatTone, fallback: string) {
  if (tier !== "legendary") return fallback;
  if (tone === "positive") return "#75F0B0";
  if (tone === "negative") return "#FF8F82";
  if (tone === "special") return "#7EE9FF";
  return fallback;
}

const typeLabel = (value: string) => value === "goalkeeper" ? "Goleiro Mensalista" : value === "casual" ? "Avulso" : value === "monthly" ? "Mensalista" : "Convidado";

const createStyles = (colors: MobilePalette, appearance: Appearance) => StyleSheet.create({
  content: { padding: 20, paddingTop: 8, paddingBottom: 28, gap: 16 },
  playerCard: { borderWidth: 5, borderRadius: 28, overflow: "hidden", padding: 18, gap: 18 },
  shine: { position: "absolute", width: 500, height: 70, top: 105, left: -115, transform: [{ rotate: "-24deg" }] },
  glow: { position: "absolute", width: 180, height: 180, borderRadius: 90 },
  glowCyan: { top: -90, right: -45, backgroundColor: "rgba(69,217,240,0.20)" },
  glowPurple: { top: 150, left: -95, backgroundColor: "rgba(169,82,255,0.18)" },
  top: { flexDirection: "row", gap: 13, alignItems: "center" },
  photoButton: { width: 88, height: 88, alignItems: "center", justifyContent: "center" },
  photoPressed: { opacity: 0.78 },
  photo: { width: 84, height: 84, borderRadius: 42, borderWidth: 3 },
  photoFallback: { alignItems: "center", justifyContent: "center" },
  ball: { fontSize: 34 },
  cameraBadge: { position: "absolute", right: -1, bottom: -1, width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  photoLoading: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, margin: 2, borderRadius: 42, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  identity: { flex: 1, alignItems: "flex-start", gap: 4 },
  tierBadge: { overflow: "hidden", borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, lineHeight: 12, fontWeight: "900", letterSpacing: 1 },
  name: { fontSize: 24, lineHeight: 28, fontWeight: "900" },
  role: { fontSize: 14, fontWeight: "600" },
  topMetrics: { alignSelf: "stretch", minWidth: 64, alignItems: "center", justifyContent: "space-between" },
  overall: { alignItems: "center", minWidth: 54 },
  overallValue: { fontSize: 34, lineHeight: 38, fontWeight: "900" },
  overallLabel: { marginTop: 2, fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  featuredRating: { minWidth: 72, minHeight: 62, alignItems: "center", justifyContent: "center", paddingVertical: 6, paddingHorizontal: 4, borderWidth: 1, borderRadius: 12 },
  featuredRatingValue: { fontSize: 23, lineHeight: 26, fontWeight: "900" },
  featuredRatingLabelRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  featuredRatingLabel: { fontSize: 7, fontWeight: "900", letterSpacing: .7 },
  featuredRatingHelp: { width: 22, height: 22, alignItems: "center", justifyContent: "center", marginRight: -8 },
  attributes: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  attribute: { flexGrow: 1, flexBasis: "46%", borderWidth: 1, borderRadius: 14, padding: 14 },
  attributeHeading: { width: "100%", flexDirection: "row", alignItems: "flex-start", gap: 5 },
  attributeLabel: { flex: 1, minWidth: 0, fontSize: 12, lineHeight: 17, fontWeight: "800" },
  attributeHelp: { flexShrink: 0, minWidth: 24, minHeight: 24, alignItems: "center", justifyContent: "center", marginTop: -4, marginRight: -2 },
  attributeValue: { marginTop: 5, fontSize: 24, fontWeight: "900" },
  momentumAttribute: { borderWidth: 1.5 },
  momentumImpact: { alignSelf: "flex-start", marginTop: 8, borderRadius: 99, backgroundColor: "#176D49", paddingHorizontal: 10, paddingVertical: 6 },
  momentumImpactNegative: { backgroundColor: "#A53A32" },
  momentumImpactNeutral: { backgroundColor: "#65736C" },
  momentumImpactText: { color: "#FFFFFF", fontSize: 9, lineHeight: 11, fontWeight: "900", letterSpacing: .5 },
  breakdownBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(3,18,13,.72)" },
  breakdownSheet: { maxHeight: "88%", borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, borderColor: (appearance === "dark" ? colors.warning : "#9A713B"), backgroundColor: (appearance === "dark" ? colors.card : "#0A3026"), paddingHorizontal: 20, paddingTop: 10 },
  breakdownHandle: { alignSelf: "center", width: 54, height: 5, marginBottom: 14, borderRadius: 99, backgroundColor: "rgba(255,255,255,.28)" },
  breakdownHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  breakdownEyebrow: { color: (appearance === "dark" ? colors.warning : "#D6A72D"), fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  breakdownTitle: { marginTop: 3, color: "#FFFFFF", fontFamily: "serif", fontSize: 25, lineHeight: 31, fontWeight: "900" },
  breakdownClose: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 20, backgroundColor: "rgba(255,255,255,.08)" },
  breakdownScroll: { flexShrink: 1, marginTop: 8 },
  breakdownScrollContent: { paddingBottom: 4 },
  breakdownDescription: { marginBottom: 8, color: (appearance === "dark" ? colors.muted : "#BED2C9"), fontSize: 12, lineHeight: 18 },
  breakdownRow: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,.16)" },
  breakdownRowStrong: { marginTop: 3, borderTopColor: "#B8874B" },
  breakdownRowLabel: { minWidth: 0, flex: 1, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 7 },
  breakdownLabel: { color: "#F2F7F4", fontSize: 12, fontWeight: "700" },
  breakdownDetail: { color: "#9FB7AD", fontSize: 11, fontVariant: ["tabular-nums"] },
  breakdownChip: { overflow: "hidden", borderWidth: 1, borderColor: "rgba(255,255,255,.18)", borderRadius: 99, backgroundColor: "rgba(255,255,255,.08)", paddingHorizontal: 7, paddingVertical: 3, color: "#E8F0EC", fontSize: 9, fontWeight: "900" },
  breakdownValue: { color: "#FFFFFF", fontSize: 14, fontWeight: "900", fontVariant: ["tabular-nums"] },
  breakdownStrong: { fontWeight: "900" },
  breakdownPositive: { color: (appearance === "dark" ? colors.success : "#42E18D") },
  breakdownNegative: { color: (appearance === "dark" ? colors.danger : "#FF8F82") },
  breakdownDisplayed: { minHeight: 58, marginTop: 3, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: (appearance === "dark" ? colors.warning : "#9A7412"), borderRadius: 12, backgroundColor: "rgba(139,105,15,.18)", paddingHorizontal: 13 },
  breakdownDisplayedLabel: { color: (appearance === "dark" ? colors.warning : "#FFD447"), fontSize: 11, fontWeight: "900", letterSpacing: .8 },
  breakdownDisplayedValue: { color: (appearance === "dark" ? colors.warning : "#FFD447"), fontFamily: "serif", fontSize: 25, fontWeight: "900" },
  breakdownNote: { flexDirection: "row", alignItems: "center", gap: 11, marginTop: 14, borderWidth: 1, borderColor: (appearance === "dark" ? colors.outline : "#218656"), borderRadius: 12, backgroundColor: (appearance === "dark" ? colors.surface : "#08281F"), padding: 12 },
  breakdownNoteIcon: { width: 25, height: 25, overflow: "hidden", borderWidth: 2, borderColor: (appearance === "dark" ? colors.warning : "#F0BE32"), borderRadius: 13, color: (appearance === "dark" ? colors.warning : "#F0BE32"), textAlign: "center", textAlignVertical: "center", fontFamily: "serif", fontSize: 14, lineHeight: 21, fontWeight: "900" },
  breakdownNoteText: { flex: 1, color: "#D6E6DF", fontSize: 11, lineHeight: 16 },
  careerStats: { flexDirection: "row", borderWidth: 1, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 6 },
  careerStat: { flex: 1, minWidth: 0, alignItems: "center" },
  careerValue: { fontSize: 21, fontWeight: "900" },
  careerLabel: { marginTop: 3, fontSize: 10, fontWeight: "600" },
  profileCard: { gap: 16 },
  profileHeading: { gap: 5 },
  profileEyebrow: { color: colors.green, fontSize: 11, fontWeight: "900", letterSpacing: 1.2 },
  profileTitle: { color: colors.text, fontSize: 22, lineHeight: 27, fontWeight: "900" },
  profileDescription: { color: colors.muted, lineHeight: 20 },
  profileGrid: { gap: 9 },
  profileInfo: { backgroundColor: (appearance === "dark" ? colors.surface : "#F1F5F2"), borderRadius: 12, padding: 13, gap: 4 },
  profileInfoLabel: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 0.7, textTransform: "uppercase" },
  profileInfoValue: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: "800" },
  engagementStack: { gap: 16 },
  engagementCard: { gap: 14 },
  engagementHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  hallEntry: { flexDirection: "row", alignItems: "center", gap: 13 },
  hallEntryIcon: { width: 58, height: 58, alignItems: "center", justifyContent: "center", borderRadius: 29, borderWidth: 1 },
  hallEntryStar: { fontSize: 27, fontWeight: "900" },
  collectiveTrophy: { fontSize: 30 },
  collectiveProgressList: { gap: 9 },
  collectiveProgressItem: { gap: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: (appearance === "dark" ? colors.surface : "#F7FAF8"), padding: 11 },
  collectiveProgressHead: { flexDirection: "row", alignItems: "center", gap: 9 },
  collectiveIcon: { fontSize: 22 },
  collectivePercent: { fontSize: 16, fontWeight: "900" },
  collectiveCount: { color: colors.muted, fontSize: 8, fontWeight: "800", textAlign: "right" },
  passportRate: { minWidth: 72, alignItems: "center", borderRadius: 13, backgroundColor: (appearance === "dark" ? colors.selectedSoft : "#E9F4ED"), padding: 10 },
  passportRateValue: { color: colors.green, fontSize: 21, fontWeight: "900" },
  passportProgress: { height: 8, overflow: "hidden", borderRadius: 99, backgroundColor: (appearance === "dark" ? colors.border : "#E7EDE9") },
  passportProgressValue: { height: "100%", borderRadius: 99, backgroundColor: colors.greenLight },
  passportProgressHelp: { color: colors.muted, fontSize: 10, lineHeight: 14 },
  passportStampGrid: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  passportStamp: { width: "22%", flexGrow: 1, minHeight: 82, alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderTopWidth: 4, borderColor: colors.border, borderRadius: 11, backgroundColor: (appearance === "dark" ? colors.surface : "#F8FAF8"), padding: 7 },
  passportStampAbsent: { opacity: .68 },
  passportStampRound: { color: colors.muted, fontSize: 7, fontWeight: "900", letterSpacing: .5 },
  passportStampResult: { alignSelf: "flex-start", minWidth: 26, height: 26, textAlign: "center", textAlignVertical: "center", overflow: "hidden", borderWidth: 1, borderRadius: 8, fontSize: 14, lineHeight: 24, fontWeight: "900" },
  passportStampIcon: { fontSize: 20 },
  achievementCount: { minWidth: 72, alignItems: "center", borderRadius: 14, padding: 10, backgroundColor: (appearance === "dark" ? colors.selectedSoft : "#E7F3EB") },
  achievementCountValue: { color: colors.green, fontSize: 25, lineHeight: 28, fontWeight: "900" },
  achievementCountLabel: { color: colors.muted, fontSize: 8, fontWeight: "900", letterSpacing: .6 },
  mobileAchievementGrid: { gap: 8 },
  mobileAchievement: { flexDirection: "row", alignItems: "center", gap: 10, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: (appearance === "dark" ? colors.surface : "#FBFCFB") },
  achievementTitle: { color: colors.text, fontSize: 13, fontWeight: "900" },
  achievementDescription: { marginTop: 2, color: colors.muted, fontSize: 11, lineHeight: 15 },
  mobileAchievementRarity: { marginTop: 7, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  mobileAchievementRarityBadge: { overflow: "hidden", borderRadius: 99, paddingHorizontal: 7, paddingVertical: 4, fontSize: 8, fontWeight: "900", letterSpacing: .5 },
  mobileAchievementRarityCount: { fontSize: 9, fontWeight: "800" },
  mobileAchievementShare: { minHeight: 34, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, marginTop: 6 },
  mobileAchievementShareText: { fontSize: 10, fontWeight: "900" },
  achievementModalBackdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 18, backgroundColor: "rgba(3,14,11,.82)" },
  achievementModalContent: { width: "100%", maxWidth: 380, gap: 13 },
  achievementShareCard: { width: "100%", aspectRatio: .8, overflow: "hidden", borderWidth: 2, borderRadius: 18, backgroundColor: "#123F31" },
  achievementShareBrand: { height: 54, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: "#704908", backgroundColor: "#D6A72D" },
  achievementShareBrandIcon: { overflow: "hidden", borderWidth: 1, borderColor: "rgba(82,52,5,.3)", borderRadius: 6, backgroundColor: "rgba(255,255,255,.58)", padding: 4, fontSize: 17 },
  achievementShareBrandName: { flex: 1, color: "#171208", fontFamily: "serif", fontSize: 12, fontWeight: "900", textShadowColor: "rgba(255,255,255,.4)", textShadowOffset: {width:0,height:1}, textShadowRadius: 0 },
  achievementShareEyebrow: { fontFamily: "serif", fontSize: 8, fontWeight: "900", letterSpacing: 1, textShadowColor: "rgba(255,255,255,.4)", textShadowOffset: {width:0,height:1}, textShadowRadius: 0 },
  achievementShareMain: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 30 },
  achievementShareBadge: { width: 132, height: 132, alignItems: "center", justifyContent: "center", borderWidth: 2, borderRadius: 66, backgroundColor: "rgba(255,255,255,.07)" },
  achievementShareRarity: { marginTop: 15, overflow: "hidden", borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4, fontSize: 8, fontWeight: "900", letterSpacing: .8 },
  achievementShareTitle: { marginTop: 9, color: "#FFFFFF", fontFamily: "serif", fontSize: 29, lineHeight: 33, fontWeight: "900", textAlign: "center" },
  achievementShareDescription: { marginTop: 5, color: "#D8E7E0", fontFamily: "serif", fontSize: 12, lineHeight: 17, textAlign: "center" },
  achievementSharePlayer: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 15 },
  achievementSharePhoto: { width: 46, height: 46, borderWidth: 2, borderRadius: 23 },
  achievementSharePhotoPlaceholder: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderWidth: 2, borderRadius: 23, backgroundColor: "#DCE8E2" },
  achievementSharePlayerLabel: { color: "#A9C4B9", fontSize: 7, fontWeight: "900", letterSpacing: .8 },
  achievementSharePlayerName: { maxWidth: 210, marginTop: 2, color: "#FFFFFF", fontSize: 15, fontWeight: "900" },
  achievementShareFooter: { minHeight: 67, flexDirection: "row", gap: 18, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,.18)", backgroundColor: "rgba(3,20,15,.42)" },
  achievementShareFooterLabel: { color: "#A9C4B9", fontSize: 7, fontWeight: "900", letterSpacing: .8 },
  achievementShareFooterValue: { marginTop: 4, color: "#FFFFFF", fontSize: 10, lineHeight: 13, fontWeight: "800" },
  achievementModalActions: { flexDirection: "row", gap: 9 },
  mobileProgress: { gap: 6 },
  mobileProgressLabel: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  mobileProgressTrack: { height: 8, overflow: "hidden", borderRadius: 99, backgroundColor: (appearance === "dark" ? colors.border : "#E6EDE8") },
  mobileProgressValue: { height: 8, borderRadius: 99, backgroundColor: colors.green },
  seasonNumbers: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  seasonNumber: { flexGrow: 1, flexBasis: "29%", alignItems: "center", borderRadius: 12, padding: 10, backgroundColor: (appearance === "dark" ? colors.surface : "#F0F5F2") },
  seasonNumberValue: { color: colors.green, fontSize: 21, fontWeight: "900" },
  seasonNumberLabel: { marginTop: 2, color: colors.muted, fontSize: 9, fontWeight: "800" },
  seasonStories: { gap: 7, padding: 12, borderRadius: 12, backgroundColor: (appearance === "dark" ? colors.surface : "#F7F9F7") },
  seasonStory: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  seasonStoryStrong: { color: colors.text, fontWeight: "900" },
  editorScreen: { flex: 1, backgroundColor: colors.cream },
  editorContent: { flexGrow: 1, padding: 22, paddingBottom: 36, gap: 16 },
  editorHeading: { flexDirection: "row", alignItems: "center", gap: 12 },
  editorTitle: { color: colors.text, fontSize: 27, lineHeight: 33, fontWeight: "900" },
  editorClose: { width: 42, height: 42, borderRadius: 21, backgroundColor: (appearance === "dark" ? colors.surface : "#E8EEEA"), alignItems: "center", justifyContent: "center" },
  positionField: { gap: 8 },
  positionLabel: { color: colors.text, fontWeight: "700" },
  positionHint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  positionOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  positionOption: { minHeight: 42, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: (appearance === "dark" ? colors.input : "#FFFFFF"), alignItems: "center", justifyContent: "center" },
  positionOptionSelected: { borderColor: colors.green, backgroundColor: (appearance === "dark" ? colors.selectedSoft : "#E5F0E9") },
  positionOptionText: { color: colors.muted, fontWeight: "700" },
  positionOptionTextSelected: { color: colors.green, fontWeight: "900" },
  editorActions: { gap: 10, marginTop: 4 },
});
