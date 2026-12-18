import { useEffect, useRef, useState } from "react";
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { captureRef, releaseCapture } from "react-native-view-shot";
import { useMobileBranding, useThemedStyles } from "./branding";
import { mixColor, type Appearance, type MobilePalette } from "./theme";
import { Button } from "./components";
import { Avatar, Metric, Note, Panel, Person, Select, useStatisticsStyles } from "./statistics-ui";
import { closedAward, dateLabel, formationRows, monthLabel, momentum as signed, pitchColumns, type GeneralStatistics, type MonthlyAward, type MonthlyMomentumDetail, type MonthlyStanding } from "./statistics";

export function MonthlyHonors({ highlights, onSelectStanding }: { highlights: GeneralStatistics["careerHighlights"]; onSelectStanding(standing: MonthlyStanding & { role: string }): void }) {
  const styles = useThemedStyles(createStyles);
  const { palette, appearance } = useMobileBranding();
  const s = useStatisticsStyles();
  const [selectedMonth, setSelectedMonth] = useState("");
  const availableMonth = highlights.history.some(entry => entry.month === selectedMonth) ? selectedMonth : "";
  const award = closedAward(highlights, availableMonth);
  const weights = highlights.mvpRules?.weights;
  return <>
    <Panel title="Jogador e seleção do mês" note="Destaques pelo momentum de resultados e votações. Somente mensalistas e goleiros elegíveis; convidados não participam.">
      <Select label="Histórico de premiações" value={availableMonth} options={[
        { value: "", label: `Mês consultado · ${monthLabel(highlights.focusMonth)}` },
        ...highlights.history.map(entry => ({ value: entry.month, label: monthLabel(entry.month) })),
      ]} onChange={setSelectedMonth}/>
      {award ? <>
        <Text style={s.title}>{monthLabel(award.month)}</Text>
        <Note>{award.matchCount} partidas consideradas · resultado mensal fechado e preservado</Note>
        <PlayerOfMonth standing={award.playerOfMonth}/>
        <MonthlyPitch award={award} onSelectStanding={onSelectStanding}/>
      </> : <View style={[s.metric, { flexBasis: "auto", flexGrow: 0, gap: 8 }]}>
        <Ionicons name={highlights.focusMonthClosed ? "calendar-outline" : "hourglass-outline"} size={26} color={appearance === "dark" ? palette.green : "#174D3A"}/>
        <Text style={s.title}>{highlights.focusMonthClosed ? "Sem premiação neste mês" : "Premiação em apuração"}</Text>
        <Note>{highlights.focusMonthClosed ? "Não houve partidas suficientes para registrar os destaques." : "Os resultados aparecerão após o fechamento do mês, o encerramento da última votação ou a antecipação feita por um administrador."}</Note>
      </View>}
    </Panel>
    <Panel title={`MVPs de ${highlights.year}`} note={weights ? "Como a nota é calculada" : "Critérios da época em ordem de classificação. Seleções mensais, prêmios de Jogador do Mês e momentum acumulado nas seleções."}>
      {weights && <>
        <Note>{`${weights.selections}% Seleções do Mês · ${weights.playerOfMonthAwards}% Prêmios de Jogador do Mês · ${weights.momentum}% Momentum nas seleções · ${weights.ipi}% IPI da temporada · ${weights.participation}% Participação`}</Note>
        <Note>Os três primeiros critérios usam o maior total da temporada como referência. Momentum negativo vale zero nesse critério. O IPI vai de 0 a 100 e a participação é a proporção de jogos disputados entre as partidas com resultado confirmado.</Note>
        <Note>Com a nota igual em duas casas decimais, prevalece quem disputou mais jogos, seguido por mais Seleções do Mês, mais prêmios de Jogador do Mês e ordem alfabética.</Note>
      </>}
      {highlights.annualMvpAwaitingReveal && <View style={{ gap: 10 }}>
        <Ionicons name="lock-closed-outline" size={26} color={appearance === "dark" ? palette.green : "#174D3A"}/>
        <Text style={s.text}>Revelação na cerimônia</Text>
        <Note>As posições serão publicadas uma a uma, do 3º ao 1º lugar.</Note>
      </View>}
      {!highlights.annualMvpAvailable ? !highlights.annualMvpAwaitingReveal && <View style={{ gap: 10 }}>
        <Ionicons name="lock-closed-outline" size={26} color={appearance === "dark" ? palette.green : "#174D3A"}/>
        <Text style={s.text}>Premiação ainda em disputa</Text>
        <Note>Ouro, Prata e Bronze serão revelados no encerramento da temporada, previsto para {dateLabel(highlights.annualMvpAvailableAt)}.</Note>
      </View> : highlights.annualMvp.length ? [...highlights.annualMvp].sort((a, b) => b.place - a.place).map(entry => <View key={entry.player.id} style={[styles.medal, { borderColor: entry.place === 1 ? "#C99A20" : entry.place === 2 ? "#98A8AF" : "#AC7045" }]}>
        <Text style={s.label}>{entry.place}º · {entry.medal}</Text>
        <Person player={entry.player} detail={`${entry.selections} seleções · ${entry.playerOfMonthAwards}× jogador do mês`}/>
        {entry.score != null && <Note>{entry.score.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pontos de 100 · {entry.games} jogos</Note>}
        <Note>{signed(entry.momentum)} momentum acumulado</Note>
      </View>) : <Note>Não houve meses encerrados suficientes para formar o pódio.</Note>}
    </Panel>
  </>;
}

export function PlayerOfMonth({ standing }: { standing: MonthlyStanding | null }) {
  const styles = useThemedStyles(createStyles);
  const s = useStatisticsStyles();
  const { config: brand, palette, appearance } = useMobileBranding();
  const highlightRef = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  if (!standing) return <Note>Sem jogador elegível.</Note>;
  const shareHighlight=async()=>{let uri="";setSharing(true);try{if(!await Sharing.isAvailableAsync())throw new Error("O compartilhamento de arquivos não está disponível neste aparelho.");uri=await captureRef(highlightRef,{format:"png",quality:1,result:"tmpfile"});await Clipboard.setStringAsync(`⭐ Jogador do mês · ${standing.player.displayName}\n${signed(standing.totalMomentum)} de momentum · ${brand.appName}`);await Sharing.shareAsync(uri,{dialogTitle:`Jogador do mês · ${standing.player.displayName}`,mimeType:"image/png",UTI:"public.png"});Alert.alert("Legenda copiada","Escolha o WhatsApp e cole a legenda na conversa após anexar a imagem.")}catch(error:any){Alert.alert("Compartilhamento indisponível",error?.message||"Não foi possível gerar a imagem do destaque.")}finally{if(uri)releaseCapture(uri);setSharing(false)}};
  return <View style={{gap:12}}><View ref={highlightRef} collapsable={false}><LinearGradient colors={appearance === "dark" ? [palette.card, palette.header] : ["#205F48", "#123E30"]} style={styles.champion}>
    <View style={s.row}><Ionicons name="star" size={22} color={styles.championLabel.color}/><Text style={styles.championLabel}>JOGADOR DO MÊS</Text></View>
    <View style={styles.portrait}><Avatar player={standing.player} size={112}/></View>
    <View style={{ gap: 6, alignItems: "center" }}>
      <Text style={styles.championName}>{standing.player.displayName}</Text>
      <Text style={styles.championNote}>{standing.player.primaryPosition || "Jogador"}</Text>
    </View>
    <Text style={styles.momentum}>{signed(standing.totalMomentum)}</Text>
    <Text style={styles.championLabel}>MOMENTUM TOTAL</Text>
    <View style={[s.grid, { width: "100%" }]}>
      <Metric label="Resultados" value={signed(standing.resultMomentum)}/>
      <Metric label="Votações" value={signed(standing.votingMomentum)}/>
    </View>
    <Text style={styles.championNote}>{standing.games} jogos · {standing.wins}V · {standing.draws}E · {standing.losses}D</Text>
  </LinearGradient></View><Button title={sharing ? "Gerando imagem…" : "Compartilhar destaque no WhatsApp"} icon="whatsapp" busy={sharing} onPress={shareHighlight}/></View>;
}

export function MonthlyPitch({ award, onSelectStanding }: { award: MonthlyAward; onSelectStanding(standing: MonthlyStanding & { role: string }): void }) {
  const styles = useThemedStyles(createStyles);
  const s = useStatisticsStyles();
  const { fontScale } = useWindowDimensions();
  const { config: brand } = useMobileBranding();
  const selectionRef = useRef<View>(null);
  const [width, setWidth] = useState(0), [sharing, setSharing] = useState(false);
  const rows = formationRows(award), total = rows.reduce((sum, row) => sum + row.slots, 0);
  const columns = pitchColumns(width || 270, fontScale);
  const shareSelection=async()=>{let uri="";setSharing(true);try{if(!await Sharing.isAvailableAsync())throw new Error("O compartilhamento de arquivos não está disponível neste aparelho.");uri=await captureRef(selectionRef,{format:"png",quality:1,result:"tmpfile"});await Clipboard.setStringAsync(`⚽ Seleção do mês · ${monthLabel(award.month)}\n${brand.appName}`);await Sharing.shareAsync(uri,{dialogTitle:`Seleção do mês · ${monthLabel(award.month)}`,mimeType:"image/png",UTI:"public.png"});Alert.alert("Legenda copiada","Escolha o WhatsApp e cole a legenda na conversa após anexar a imagem.")}catch(error:any){Alert.alert("Compartilhamento indisponível",error?.message||"Não foi possível gerar a imagem da seleção.")}finally{if(uri)releaseCapture(uri);setSharing(false)}};
  return <View style={{ gap: 12 }}>
    <View ref={selectionRef} collapsable={false} style={styles.selectionCapture}>
    <View style={s.row}><View style={[s.grow,{gap:2}]}><Text style={s.title}>Seleção do mês</Text><Text style={s.label}>{monthLabel(award.month)}</Text></View><Text style={s.label}>{award.selection.length}/{total}</Text></View>
    <View testID="monthly-pitch" onLayout={event => setWidth(event.nativeEvent.layout.width)} style={styles.pitch}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={styles.stripes}>{Array.from({ length: 6 }, (_, index) => <View key={index} style={{ flex: 1, backgroundColor: index % 2 ? "transparent" : "rgba(255,255,255,.035)" }}/>)}</View>
        <View style={styles.halfway}/><View style={styles.centerCircle}/><View style={[styles.box, { top: 0 }]}/><View style={[styles.box, { bottom: 0 }]}/>
      </View>
      {rows.map(row => <View key={row.role} style={styles.fieldRow}>
        <Text style={styles.fieldLabel}>{row.role.toLocaleUpperCase("pt-BR")}</Text>
        <View style={styles.formation}>
          {row.players.map(entry => <Pressable accessibilityRole="button" accessibilityLabel={`Ver composição do momentum de ${entry.player.displayName}`} onPress={() => onSelectStanding(entry)} key={entry.player.id} style={({ pressed }) => [styles.fieldPlayer, { width: `${100 / columns}%` }, pressed && styles.fieldPlayerPressed]}>
            <View style={styles.fieldPhoto}><Avatar player={entry.player} size={52}/></View>
            <Text style={styles.fieldName}>{entry.player.displayName}</Text>
            <Text style={styles.fieldScore}>{signed(entry.totalMomentum)} momentum</Text>
          </Pressable>)}
          {Array.from({ length: Math.max(0, row.slots - row.players.length) }, (_, index) => <View key={`vacant-${index}`} style={[styles.fieldPlayer, { width: `${100 / columns}%` }]}>
            <View style={styles.vacant}><Ionicons name="person-outline" size={25} color="#E0F0E5"/></View>
            <Text style={styles.fieldScore}>Vaga disponível</Text>
          </View>)}
        </View>
      </View>)}
    </View>
    </View>
    <Button title={sharing ? "Gerando imagem…" : "Compartilhar seleção no WhatsApp"} icon="whatsapp" busy={sharing} onPress={shareSelection}/>
  </View>;
}

function resultLabel(value: MonthlyMomentumDetail["result"]) {
  return value === "WIN" ? "Vitória" : value === "DRAW" ? "Empate" : value === "LOSS" ? "Derrota" : "Reconhecimento";
}

function momentumDetailItems(entry: MonthlyMomentumDetail) {
  return [
    ...(entry.resultMomentum ? [{ label: resultLabel(entry.result), momentum: entry.resultMomentum }] : entry.result !== "VOTE" ? [{ label: resultLabel(entry.result), momentum: null }] : []),
    ...entry.votes.map(vote => ({ label: vote.label, momentum: vote.momentum })),
    ...(entry.attendanceBonus ? [{ label: "Presença", momentum: entry.attendanceBonus }] : []),
  ];
}

export function MomentumDetailOverlay({ standing, onClose, onOpenMatch }: { standing: MonthlyStanding; onClose(): void; onOpenMatch(separationId: string): void }) {
  const styles = useThemedStyles(createStyles);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => subscription.remove();
  }, [onClose]);
  const detailsAvailable = Array.isArray(standing.momentumDetails);
  const details = standing.momentumDetails || [];
  const recognitions = details.reduce((sum, entry) => sum + entry.votes.length, 0);
  const recognitionLabel = detailsAvailable ? `${recognitions} ${recognitions === 1 ? "premiação" : "premiações"} nas votações` : "Detalhamento indisponível";
  return <View testID="monthly-momentum-overlay" accessibilityViewIsModal style={styles.modalBackdrop}>
      <Pressable accessibilityRole="button" accessibilityLabel="Fechar detalhamento do momentum" onPress={onClose} style={StyleSheet.absoluteFill}/>
      <View style={styles.momentumPanel}>
        <View style={styles.momentumHeader}>
          <Avatar player={standing.player} size={64}/>
          <View style={styles.momentumIdentity}><Text style={styles.momentumEyebrow}>COMPOSIÇÃO DO MÊS</Text><Text style={styles.momentumName}>{standing.player.displayName}</Text><Text style={styles.momentumPosition}>{standing.player.primaryPosition || "Jogador"}</Text></View>
          <View style={styles.momentumTotal}><Text style={styles.momentumTotalValue}>{signed(standing.totalMomentum)}</Text><Text style={styles.momentumTotalLabel}>MOMENTUM TOTAL</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar detalhamento" hitSlop={10} onPress={onClose} style={styles.closeButton}><Ionicons name="close" size={22} color="#FFFFFF"/></Pressable>
        </View>
        <Text style={styles.momentumIntro}>A pontuação reúne os resultados das partidas e os reconhecimentos recebidos nas votações do mês.</Text>
        <View style={styles.momentumSummary}>
          <View style={styles.momentumSummaryRow}><View><Text style={styles.momentumSummaryTitle}>Resultados</Text><Text style={styles.momentumSummaryNote}>{standing.wins}V · {standing.draws}E · {standing.losses}D</Text></View><Text style={[styles.momentumSummaryValue, standing.resultMomentum < 0 && styles.negative]}>{signed(standing.resultMomentum)}</Text></View>
          <View style={styles.momentumSummaryRow}><View><Text style={styles.momentumSummaryTitle}>Votações</Text><Text style={styles.momentumSummaryNote}>{recognitionLabel}</Text></View><Text style={[styles.momentumSummaryValue, standing.votingMomentum < 0 && styles.negative]}>{signed(standing.votingMomentum)}</Text></View>
        </View>
        <View style={styles.momentumListHead}><Text style={styles.momentumListTitle}>PARTIDAS E VOTOS</Text><Text style={styles.momentumListOrder}>mais recente primeiro</Text></View>
        <ScrollView style={styles.momentumList} contentContainerStyle={styles.momentumListContent} showsVerticalScrollIndicator={false}>
          {details.length ? details.map(entry => <Pressable accessibilityRole="button" accessibilityLabel={`Abrir ${entry.title}`} onPress={() => onOpenMatch(entry.separationId)} key={entry.matchId} style={({ pressed }) => [styles.momentumMatch, pressed && styles.momentumMatchPressed]}>
            <Text style={styles.momentumDate}>{new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(`${entry.date}T12:00:00Z`)).replace(".", "")}</Text>
            <View style={styles.momentumMatchCopy}><Text style={styles.momentumMatchTitle}>{resultLabel(entry.result)} · {entry.title}</Text><View style={styles.momentumDetailTags}>{momentumDetailItems(entry).length ? momentumDetailItems(entry).map((item, index) => <View key={`${item.label}-${index}`} style={styles.momentumDetailTag}><Text numberOfLines={1} style={styles.momentumDetailLabel}>{item.label}</Text>{item.momentum !== null && <Text style={[styles.momentumDetailValue, item.momentum < 0 && styles.negative]}>{signed(item.momentum)}</Text>}</View>) : <View style={styles.momentumDetailTag}><Text style={styles.momentumDetailLabel}>Sem alteração no momentum</Text></View>}</View></View>
            <Text style={[styles.momentumMatchValue, entry.totalMomentum < 0 && styles.negative]}>{signed(entry.totalMomentum)}</Text>
          </Pressable>) : <Text style={styles.momentumEmpty}>O detalhamento por partida não estava disponível quando este mês foi consolidado.</Text>}
        </ScrollView>
        <View style={styles.momentumFooter}><Text style={styles.momentumEquation}>{signed(standing.resultMomentum)} RESULTADOS + {signed(standing.votingMomentum)} VOTAÇÕES</Text><Text style={styles.momentumEquationTotal}>= {signed(standing.totalMomentum)}</Text></View>
      </View>
  </View>;
}

const createStyles = (colors: MobilePalette, appearance: Appearance) => StyleSheet.create({
  champion: { padding: 18, borderRadius: 18, gap: 12, alignItems: "center" },
  championLabel: { color: (appearance === "dark" ? colors.primary : "#DCFA6B"), fontSize: 11, fontWeight: "900", letterSpacing: .7, flexShrink: 1, textAlign: "center" },
  championName: { color: "#FFFFFF", fontSize: 26, fontWeight: "900", textAlign: "center" },
  championNote: { color: "#E0F0E5", fontSize: 13, lineHeight: 20, textAlign: "center" },
  portrait: { padding: 14, borderRadius: 90, borderWidth: 1, borderColor: (appearance === "dark" ? colors.outline : "#82AE96"), marginTop: 4 },
  momentum: { color: (appearance === "dark" ? colors.primary : "#DCFA6B"), fontSize: 38, fontWeight: "900", fontVariant: ["tabular-nums"] },
  medal: { borderWidth: 1, borderLeftWidth: 5, borderRadius: 14, padding: 14, gap: 10, backgroundColor: (appearance === "dark" ? colors.surface : "#F8FAF8") },
  selectionCapture: { gap: 12, padding: 12, marginHorizontal: -12, backgroundColor: appearance === "dark" ? colors.card : "#FFFFFF" },
  pitch: { backgroundColor: (appearance === "dark" ? mixColor("#216D45", colors.card, .46) : "#216D45"), borderWidth: 3, borderColor: (appearance === "dark" ? colors.outline : "#BFDDC9"), borderRadius: 16, paddingVertical: 18, paddingHorizontal: 8, overflow: "hidden", gap: 14 },
  stripes: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" },
  halfway: { position: "absolute", top: "50%", width: "100%", borderTopWidth: 1, borderColor: (appearance === "dark" ? colors.outline : "#8EBDA1") },
  centerCircle: { position: "absolute", top: "50%", left: "50%", width: 80, height: 80, borderRadius: 40, borderWidth: 1, borderColor: (appearance === "dark" ? colors.outline : "#8EBDA1"), transform: [{ translateX: -40 }, { translateY: -40 }] },
  box: { position: "absolute", left: "22%", width: "56%", height: 36, borderWidth: 1, borderColor: (appearance === "dark" ? colors.outline : "#8EBDA1") },
  fieldRow: { gap: 8 }, fieldLabel: { color: "#DEF0E3", fontSize: 10, fontWeight: "800", paddingHorizontal: 6 },
  formation: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", rowGap: 14 },
  fieldPlayer: { alignItems: "center", paddingHorizontal: 4, gap: 5, minWidth: 0 },
  fieldPlayerPressed: { opacity: .72, transform: [{ scale: .98 }] },
  fieldPhoto: { borderRadius: 30, borderWidth: 2, borderColor: "#FFFFFF", overflow: "hidden" },
  fieldName: { color: "#FFFFFF", backgroundColor: (appearance === "dark" ? colors.header : "#103F2B"), borderRadius: 6, overflow: "hidden", paddingVertical: 4, paddingHorizontal: 6, textAlign: "center", fontSize: 12, fontWeight: "800", maxWidth: "100%" },
  fieldScore: { color: "#FFFFFF", fontSize: 10, lineHeight: 15, textAlign: "center" },
  vacant: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, borderStyle: "dashed", borderColor: "#C5DFC9", justifyContent: "center", alignItems: "center" },
  modalBackdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, elevation: 20, justifyContent: "flex-end", backgroundColor: "rgba(4, 18, 13, .62)" },
  momentumPanel: { maxHeight: "91%", backgroundColor: (appearance === "dark" ? colors.card : "#0C3026"), borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0, borderColor: (appearance === "dark" ? colors.warning : "#C99A20"), padding: 16, gap: 14, overflow: "hidden" },
  momentumHeader: { flexDirection: "row", alignItems: "center", gap: 11, paddingRight: 30 },
  momentumIdentity: { flex: 1, minWidth: 0, gap: 2 },
  momentumEyebrow: { color: (appearance === "dark" ? colors.warning : "#E0B43C"), fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  momentumName: { color: "#FFFFFF", fontSize: 20, fontWeight: "900" },
  momentumPosition: { color: (appearance === "dark" ? colors.muted : "#AFC9BF"), fontSize: 11 },
  momentumTotal: { alignItems: "flex-end", gap: 1 },
  momentumTotalValue: { color: (appearance === "dark" ? colors.warning : "#F4C53D"), fontSize: 23, fontWeight: "900", fontVariant: ["tabular-nums"] },
  momentumTotalLabel: { color: (appearance === "dark" ? colors.muted : "#83AA9A"), fontSize: 7, fontWeight: "900", letterSpacing: .6 },
  closeButton: { position: "absolute", top: -2, right: 0, width: 28, height: 28, borderRadius: 14, backgroundColor: (appearance === "dark" ? colors.border : "rgba(255,255,255,.08)"), alignItems: "center", justifyContent: "center" },
  momentumIntro: { color: (appearance === "dark" ? colors.text : "#D2E2DB"), fontSize: 12, lineHeight: 18, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,.11)" },
  momentumSummary: { gap: 0 },
  momentumSummaryRow: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, borderBottomColor: (appearance === "dark" ? colors.selectedSoft : "rgba(255,255,255,.1)") },
  momentumSummaryTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  momentumSummaryNote: { color: (appearance === "dark" ? colors.muted : "#8FB0A2"), fontSize: 9, marginTop: 2 },
  momentumSummaryValue: { color: (appearance === "dark" ? colors.success : "#43E69B"), fontSize: 17, fontWeight: "900", fontVariant: ["tabular-nums"] },
  negative: { color: (appearance === "dark" ? colors.danger : "#FF8D84") },
  momentumListHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  momentumListTitle: { color: (appearance === "dark" ? colors.muted : "#B7CCC3"), fontSize: 9, fontWeight: "900", letterSpacing: .7 },
  momentumListOrder: { color: (appearance === "dark" ? colors.muted : "#79988B"), fontSize: 8 },
  momentumList: { flexGrow: 0, maxHeight: 250 },
  momentumListContent: { gap: 8 },
  momentumMatch: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 10, borderRadius: 12, backgroundColor: (appearance === "dark" ? colors.surface : "rgba(255,255,255,.045)"), borderWidth: 1, borderColor: (appearance === "dark" ? colors.border : "rgba(255,255,255,.08)") },
  momentumMatchPressed: { backgroundColor: (appearance === "dark" ? colors.selectedSoft : "rgba(255,255,255,.1)") },
  momentumDate: { width: 37, paddingTop: 2, color: (appearance === "dark" ? colors.muted : "#AFC6BC"), fontSize: 9, fontWeight: "800", textTransform: "uppercase" },
  momentumMatchCopy: { flex: 1, minWidth: 0, gap: 5 },
  momentumMatchTitle: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  momentumDetailTags: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  momentumDetailTag: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: "rgba(255,255,255,.09)", backgroundColor: (appearance === "dark" ? colors.input : "rgba(255,255,255,.055)") },
  momentumDetailLabel: { flexShrink: 1, color: (appearance === "dark" ? colors.muted : "#BBD0C7"), fontSize: 8, lineHeight: 10 },
  momentumDetailValue: { color: (appearance === "dark" ? colors.success : "#59E6A0"), fontSize: 8, fontWeight: "900", fontVariant: ["tabular-nums"] },
  momentumMatchValue: { paddingTop: 2, color: (appearance === "dark" ? colors.success : "#43E69B"), fontSize: 12, fontWeight: "900", fontVariant: ["tabular-nums"] },
  momentumEmpty: { color: (appearance === "dark" ? colors.muted : "#AFC6BC"), fontSize: 11, lineHeight: 17, paddingVertical: 16, textAlign: "center" },
  momentumFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, borderWidth: 1, borderColor: (appearance === "dark" ? colors.warning : "#C99A20"), borderRadius: 12, padding: 12, backgroundColor: (appearance === "dark" ? colors.warningSoft : "rgba(201,154,32,.07)") },
  momentumEquation: { flex: 1, color: (appearance === "dark" ? colors.warning : "#E4B940"), fontSize: 8, fontWeight: "900" },
  momentumEquationTotal: { color: (appearance === "dark" ? colors.warning : "#F4C53D"), fontSize: 18, fontWeight: "900", fontVariant: ["tabular-nums"] },
});
