import type { PropsWithChildren } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useMobileBranding } from "@/branding";
import { Card } from "@/components";
import { financeStatusLabels, money } from "@/finance";

export function FinanceText({ children, muted = false, heading = false }: PropsWithChildren<{ muted?: boolean; heading?: boolean }>) {
  const { palette } = useMobileBranding();
  return <Text accessibilityRole={heading ? "header" : undefined} style={[heading && styles.heading, muted && styles.muted, { color: muted ? palette.muted : palette.text }]}>{children}</Text>;
}

export function FinanceTabs({ options, value, onChange, compact = false }: { options: { value: string; label: string }[]; value: string; onChange(value: string): void; compact?: boolean }) {
  const { palette } = useMobileBranding();
  return <View style={[styles.tabs, !compact && { backgroundColor: palette.surface, padding: 4 }]}>
    {options.map(item => {
      const selected = item.value === value;
      return <Pressable key={item.value} accessibilityRole={compact ? "button" : "tab"} accessibilityState={{ selected }}
        onPress={() => onChange(item.value)}
        style={[styles.tab, !compact && styles.grow, compact && { borderColor: palette.border, borderWidth: 1 }, { backgroundColor: selected ? palette.selectedSoft : compact ? palette.card : "transparent" }]}>
        <Text style={[styles.tabLabel, { color: selected ? palette.selectedText : palette.muted }]}>{item.label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function FinanceRow({ title, detail, value, status, onPress }: { title: string; detail: string; value: string; status?: string; onPress?: () => void }) {
  const { palette } = useMobileBranding();
  const content = <View style={styles.row}>
    <View style={styles.copy}>
      <Text style={[styles.rowTitle, { color: palette.text }]}>{title}</Text>
      <FinanceText muted>{detail}</FinanceText>
    </View>
    <View style={styles.amount}>
      <Text style={[styles.rowTitle, { color: palette.text }]}>{value}</Text>
      {status && <FinanceStatus status={status}/>}
    </View>
    {onPress && <Ionicons name="chevron-forward" color={palette.muted} size={16}/>}
  </View>;
  return <Card>{onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{content}</Pressable> : content}</Card>;
}

function FinanceStatus({ status }: { status: string }) {
  const { palette } = useMobileBranding();
  const tone = ["PAID", "EXEMPT", "COMPLETED", "ACTIVE"].includes(status) ? [palette.success, palette.successSoft]
    : status === "OVERDUE" ? [palette.danger, palette.dangerSoft]
    : status === "PENDING" ? [palette.warning, palette.warningSoft]
    : [palette.muted, palette.surface];
  return <Text style={[styles.badge, { color: tone[0], backgroundColor: tone[1] }]}>{financeStatusLabels[status] ?? status}</Text>;
}

export function FinanceMetrics({ values }: { values: { label: string; amount: number; tone?: "positive" | "negative" }[] }) {
  const { palette } = useMobileBranding();
  return <View style={styles.metrics}>{values.map(({ label, amount, tone }) => <Card key={label} style={styles.metric}>
    <FinanceText muted>{label}</FinanceText>
    <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.metricValue, { color: tone === "positive" ? palette.success : tone === "negative" ? palette.danger : palette.text }]}>{money(amount)}</Text>
  </Card>)}</View>;
}

const styles = StyleSheet.create({
  heading: { fontSize: 19, fontWeight: "800" },
  muted: { fontSize: 13, lineHeight: 19 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 4, borderRadius: 14 },
  tab: { minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 11, paddingHorizontal: 8 },
  grow: { flexGrow: 1 },
  tabLabel: { fontSize: 13, textAlign: "center", fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 9 },
  rowTitle: { fontSize: 15, fontWeight: "800" },
  copy: { flex: 1, gap: 3 },
  amount: { alignItems: "flex-end", gap: 5 },
  badge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10, overflow: "hidden", fontSize: 11, fontWeight: "700" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metric: { width: "47%", flexGrow: 1, gap: 6, minHeight: 75 },
  metricValue: { fontSize: 20, fontWeight: "900" },
});
