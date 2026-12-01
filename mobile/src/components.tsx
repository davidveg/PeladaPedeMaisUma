import type { ComponentProps, PropsWithChildren, ReactNode } from "react";
import { FontAwesome } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { shadow } from "./theme";
import { useMobileBranding } from "./branding";

export function Screen({ children }: PropsWithChildren) {
  const { palette } = useMobileBranding();
  return <SafeAreaView edges={["left", "right", "bottom"]} style={[styles.screen, { backgroundColor: palette.cream }]}>{children}</SafeAreaView>;
}

export function Header({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  const { palette } = useMobileBranding();
  return <View style={styles.header}>
    <View style={{ flex: 1 }}>
      {eyebrow ? <Text style={[styles.eyebrow, { color: palette.greenLight }]}>{eyebrow}</Text> : null}
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{title}</Text>
    </View>
    {action}
  </View>;
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { palette, appearance } = useMobileBranding();
  return <View style={[styles.card, appearance === "light" && shadow, { backgroundColor: palette.card, borderColor: palette.border }, style]}>{children}</View>;
}

export function Button({ title, busy, icon, variant = "primary", disabled, style, ...props }: PressableProps & { title: string; busy?: boolean; icon?: ComponentProps<typeof FontAwesome>["name"]; variant?: "primary" | "secondary" | "danger" }) {
  const { palette } = useMobileBranding();
  const foreground = variant === "secondary" ? palette.green : variant === "danger" ? palette.onDanger : palette.onPrimary;
  const background = variant === "secondary" ? palette.secondary : variant === "danger" ? palette.danger : palette.primary;
  const iconColor = icon === "whatsapp" && variant === "secondary" ? "#25D366" : foreground;
  return <Pressable
    {...props}
    accessibilityRole="button"
    disabled={busy || disabled}
    style={state => [
      styles.button, { backgroundColor: background },
      variant === "secondary" && { borderWidth: 1, borderColor: palette.outline },
      (busy || disabled) && styles.disabled, state.pressed && { opacity: .8 },
      typeof style === "function" ? style(state) : style,
    ]}
  >
    {busy ? <ActivityIndicator color={foreground}/> : <View style={styles.buttonContent}>
      {icon ? <FontAwesome name={icon} size={19} color={iconColor}/> : null}
      <Text style={[styles.buttonText, { color: foreground }]}>{title}</Text>
    </View>}
  </Pressable>;
}

export function Field({ label, error, style, ...props }: TextInputProps & { label: string; error?: string }) {
  const { palette, appearance } = useMobileBranding();
  return <View style={styles.field}>
    <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
    <TextInput
      placeholderTextColor={palette.placeholder}
      keyboardAppearance={appearance}
      {...props}
      style={[
        styles.input, { backgroundColor: palette.input, color: palette.text, borderColor: appearance === "dark" ? palette.outline : palette.border },
        props.multiline && { minHeight: 120, textAlignVertical: "top" }, error && { borderColor: palette.danger }, style,
      ]}
    />
    {error ? <Text accessibilityRole="alert" style={[styles.error, { color: palette.danger }]}>{error}</Text> : null}
  </View>;
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  const { palette } = useMobileBranding();
  return <View style={styles.empty}>
    <Text style={[styles.emptyTitle, { color: palette.text }]}>{title}</Text>
    <Text style={[styles.muted, { color: palette.muted }]}>{message}</Text>
  </View>;
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  const { palette } = useMobileBranding();
  return <Card style={[styles.errorCard, { backgroundColor: palette.dangerSoft }]}>
    <Text accessibilityRole="alert" style={[styles.error, { color: palette.danger }]}>{message}</Text>
    {retry ? <Button title="Tentar novamente" variant="secondary" onPress={retry}/> : null}
  </Card>;
}

export function UpdatedAt({ value, offline }: { value?: number; offline?: boolean }) {
  const { palette } = useMobileBranding();
  return <Text style={[styles.updated, { color: palette.muted }]}>
    {offline ? "Dados salvos no aparelho · " : ""}
    {value ? `Atualizado ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(value)}` : ""}
  </Text>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { padding: 20, paddingBottom: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.2 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "800" },
  card: { borderRadius: 18, borderWidth: 1, padding: 16 },
  button: { minHeight: 48, borderRadius: 14, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  buttonContent: { maxWidth: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  disabled: { opacity: .5 },
  buttonText: { flexShrink: 1, fontWeight: "800", fontSize: 16, textAlign: "center" },
  field: { gap: 7 },
  label: { fontWeight: "700" },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  error: { fontWeight: "600" },
  muted: { lineHeight: 21 },
  empty: { flex: 1, minHeight: 220, justifyContent: "center", alignItems: "center", padding: 32, gap: 8 },
  emptyTitle: { fontSize: 20, fontWeight: "800" },
  errorCard: { margin: 20, gap: 12 },
  updated: { fontSize: 12, paddingHorizontal: 20, paddingBottom: 8 },
});
