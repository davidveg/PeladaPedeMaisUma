import { Image, StyleSheet, Text, View } from "react-native";
import { useState, type ReactNode } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { API_BASE_URL } from "./api";
import { mobilePlayerPhotoUrl } from "./player-photo-url";
import type { SelectionFormation, SelectionPosition } from "./types";

export const defaultSelectionFormation: SelectionFormation = [
  { position: "Ataque", slots: 2 },
  { position: "Meio-campo", slots: 2 },
  { position: "Defesa", slots: 2 },
  { position: "Goleiro", slots: 1 },
];

export function MatchSelectionField({ formation, renderSlot }: {
  formation: SelectionFormation; renderSlot: (position: SelectionPosition, index: number) => ReactNode;
}) {
  return <View style={styles.field}>
    <View style={styles.lines} pointerEvents="none" accessible={false}>
      <View style={styles.stripes}>{Array.from({ length: 8 }, (_, index) => <View key={index} style={{ flex: 1, backgroundColor: index % 2 ? "#276f47" : "#226841" }}/>)}</View>
      <View style={styles.middle}/><View style={styles.circle}/><View style={styles.topBox}/><View style={styles.bottomBox}/>
    </View>
    {formation.filter(row => row.slots > 0).map(({ position, slots }) => <View key={position} style={styles.row}>
      <Text accessibilityRole="header" style={styles.position}>{position}</Text>
      <View style={styles.slots}>{Array.from({ length: slots }, (_, index) => (
        <View key={index} style={styles.slot}>{renderSlot(position, index)}</View>
      ))}</View>
    </View>)}
  </View>;
}

export function SelectionAvatar({ player, vacant = false }: { player?: { photoUrl?: string | null }; vacant?: boolean }) {
  const uri = player?.photoUrl ? mobilePlayerPhotoUrl(player.photoUrl, API_BASE_URL) : null;
  const [failed, setFailed] = useState<string | null>(null);
  if (uri && uri !== failed) return <Image source={{ uri }} style={styles.avatar} resizeMode="cover" onError={() => setFailed(uri)}/>;
  return <View style={[styles.avatar, styles.fallback, !player && styles.empty]}>
    <Ionicons name={player ? "person" : vacant ? "remove" : "add"} size={24} color="#fff"/>
  </View>;
}

export function SelectionPlayerLabel({ name, children }: { name: string; children?: ReactNode }) {
  return <><Text style={styles.name}>{name}</Text>{children && <Text style={styles.detail}>{children}</Text>}</>;
}

export function formatSelectionMomentum(value: number) {
  return (value > 0 ? "+" : "") + value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const styles = StyleSheet.create({
  field: { width: "100%", maxWidth: 560, alignSelf: "center", padding: 13, borderRadius: 16, overflow: "hidden", backgroundColor: "#226841", gap: 8 },
  lines: { position: "absolute", top: 6, bottom: 6, left: 6, right: 6, borderRadius: 10, borderColor: "#FFFFFF80", borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  stripes: StyleSheet.absoluteFill,
  middle: { position: "absolute", width: "100%", borderTopWidth: 1, borderColor: "#FFFFFF80" },
  circle: { width: 70, height: 70, borderRadius: 35, borderWidth: 1, borderColor: "#FFFFFF80" },
  topBox: { position: "absolute", top: -1, height: "11%", width: "45%", borderWidth: 1, borderColor: "#FFFFFF80" },
  bottomBox: { position: "absolute", bottom: -1, height: "11%", width: "45%", borderWidth: 1, borderColor: "#FFFFFF80" },
  row: { alignItems: "center", gap: 4 },
  position: { color: "#fff", backgroundColor: "#0d3927", borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3, fontWeight: "800" },
  slots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", width: "100%", gap: 8 },
  slot: { flexBasis: 68, flexGrow: 1, maxWidth: 165, minWidth: 0 },
  avatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: "#E4EEE8", backgroundColor: "#153f31" },
  fallback: { alignItems: "center", justifyContent: "center" },
  empty: { borderStyle: "dashed" },
  name: { color: "#fff", backgroundColor: "#133f31", borderRadius: 9, textAlign: "center", paddingHorizontal: 8, paddingVertical: 2, fontSize: 13, fontWeight: "700" },
  detail: { color: "#fff", textAlign: "center", fontSize: 11 },
});
