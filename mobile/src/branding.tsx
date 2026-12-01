import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { API_BASE_URL } from "./api";
import { colors as defaults, createMobilePalette, type Appearance, type MobilePalette } from "./theme";
export { contrastTextColor } from "./team-colors";

export type MobileInstanceConfiguration = {
  appName: string;
  appTagline: string;
  appPrimaryColor: string;
  appSecondaryColor: string;
  appBackgroundColor: string;
  appTextColor: string;
  teamBlueName: string;
  teamYellowName: string;
  teamBlueColor: string;
  teamYellowColor: string;
  tacticalFormations: Array<{ defenders: number; midfielders: number; attackers: number }>;
  logoUrl?: string | null;
  defaultMatchTitle: string;
  defaultMatchWeekday: number;
  defaultMatchTime: string;
  defaultMatchLocation: string;
  confirmationLeadMinutes: number;
  /** Legacy server compatibility only; standalone creation is no longer available. */
  manualSeparationEnabled: boolean;
  separationDraftsEnabled: boolean;
  guestPreconfirmationEnabled: boolean;
  guestConfirmationThreshold: number;
  guestSelfConfirmationEnabled: boolean;
  guestSelfConfirmationLeadHours: number;
  financeEnabled: boolean;
  delinquencyAttendanceBlockEnabled: boolean;
  timezone: string;
};

const defaultConfiguration: MobileInstanceConfiguration = {
  appName: "Pelada Pede Mais Uma",
  appTagline: "Entre para a partida",
  appPrimaryColor: defaults.green,
  appSecondaryColor: "#D9F36B",
  appBackgroundColor: defaults.cream,
  appTextColor: defaults.text,
  teamBlueName: "Azul",
  teamYellowName: "Amarelo",
  teamBlueColor: defaults.blue,
  teamYellowColor: defaults.yellow,
  tacticalFormations: [{ defenders: 2, midfielders: 3, attackers: 1 }, { defenders: 2, midfielders: 2, attackers: 2 }],
  logoUrl: null,
  defaultMatchTitle: "Pelada",
  defaultMatchWeekday: 0,
  defaultMatchTime: "09:00",
  defaultMatchLocation: "Rio de Janeiro, Brasil",
  confirmationLeadMinutes: 60,
  manualSeparationEnabled: false,
  separationDraftsEnabled: false,
  guestPreconfirmationEnabled: false,
  guestConfirmationThreshold: 16,
  guestSelfConfirmationEnabled: false,
  guestSelfConfirmationLeadHours: 48,
  financeEnabled: true,
  delinquencyAttendanceBlockEnabled: false,
  timezone: "America/Sao_Paulo",
};

const APPEARANCE_KEY = "ppm.appearance.v1";

type MobileBrandingValue = {
  config: MobileInstanceConfiguration;
  palette: MobilePalette;
  appearance: Appearance;
  appearanceReady: boolean;
  setAppearance(appearance: Appearance): Promise<void>;
  loading: boolean;
  refresh(): Promise<void>;
};

const MobileBrandingContext = createContext<MobileBrandingValue>({
  config: defaultConfiguration,
  palette: defaults,
  appearance: "light",
  appearanceReady: true,
  async setAppearance() {},
  loading: false,
  async refresh() {},
});

export function MobileBrandingProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState(defaultConfiguration);
  const [loading, setLoading] = useState(true);
  const [savedAppearance, setSavedAppearance] = useState<Appearance | null>(null);
  const appearance = savedAppearance ?? "light";
  const appearanceReady = savedAppearance !== null;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(APPEARANCE_KEY)
      .catch(() => null)
      .then(value => {
        if (active) setSavedAppearance(value === "dark" ? "dark" : "light");
      });
    return () => { active = false; };
  }, []);

  const setAppearance = useCallback(async (value: Appearance) => {
    await AsyncStorage.setItem(APPEARANCE_KEY, value);
    setSavedAppearance(value);
  }, []);

  const refresh = useCallback(async () => {
    if (!API_BASE_URL) { setLoading(false); return; }
    try {
      const response = await fetch(`${API_BASE_URL}/api/public-config`, { headers: { accept: "application/json" } });
      const payload = await response.json();
      if (response.ok && payload.instance) setConfig({ ...defaultConfiguration, ...payload.instance });
    } catch {
      // Keep the last known identity during a temporary connection failure.
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void refresh(); });
    return () => subscription.remove();
  }, [refresh]);
  const palette = useMemo(() => createMobilePalette(config, appearance), [config, appearance]);
  const value = useMemo(() => ({
    config, palette, appearance, appearanceReady, setAppearance, loading, refresh,
  }), [config, palette, appearance, appearanceReady, setAppearance, loading, refresh]);
  return <MobileBrandingContext.Provider value={value}>{children}</MobileBrandingContext.Provider>;
}

export function useMobileBranding() {
  return useContext(MobileBrandingContext);
}

export function useThemeColors() {
  const { palette, appearance } = useMobileBranding();
  return appearance === "dark" ? palette : defaults;
}

export function useThemedStyles<T>(createStyles: (colors: MobilePalette, appearance: Appearance) => T) {
  const { palette, appearance } = useMobileBranding();
  const colors = appearance === "dark" ? palette : defaults;
  return useMemo(() => createStyles(colors, appearance), [createStyles, colors, appearance]);
}
