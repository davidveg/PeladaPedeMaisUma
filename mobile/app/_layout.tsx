import "react-native-gesture-handler";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { View } from "react-native";
import { AuthProvider } from "@/auth";
import { QueryProvider } from "@/query-provider";
import { NotificationCoordinator } from "@/notifications";
import { AppUpdateCoordinator } from "@/app-updates";
import { MobileBrandingProvider, useMobileBranding } from "@/branding";
import { ServerConnectionGate } from "@/server-connection-gate";

export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <MobileBrandingProvider>
        <ServerConnectionGate>
          <QueryProvider>
            <AuthProvider>
              <AppUpdateCoordinator/>
              <NotificationCoordinator/>
              <BrandedStack/>
            </AuthProvider>
          </QueryProvider>
        </ServerConnectionGate>
      </MobileBrandingProvider>
    </SafeAreaProvider>
  </GestureHandlerRootView>;
}

function BrandedStack() {
  const { appearance, palette } = useMobileBranding();
  const navigationTheme = appearance === "dark" ? {
    ...DarkTheme,
    colors: {
      primary: palette.primary, background: palette.cream, card: palette.navigation,
      text: palette.text, border: palette.border, notification: palette.danger,
    },
  } : DefaultTheme;

  return <ThemeProvider value={navigationTheme}>
    <View style={{ flex: 1, backgroundColor: palette.cream }}>
      <StatusBar style="light"/>
      <Stack screenOptions={{
        headerStyle: { backgroundColor: palette.header },
        headerTintColor: palette.headerText,
        headerTitleStyle: { fontWeight: "700" },
      }}>
        <Stack.Screen name="index" options={{ headerShown: false }}/>
        <Stack.Screen name="login" options={{ headerShown: false }}/>
        <Stack.Screen name="(app)" options={{ headerShown: false }}/>
      </Stack>
    </View>
  </ThemeProvider>;
}
