import { ActivityIndicator, View } from "react-native";
import { Redirect } from "expo-router";
import { useAuth } from "@/auth";
import { useMobileBranding } from "@/branding";

export default function Index() { const { account, loading } = useAuth(); const { palette: colors } = useMobileBranding(); return loading ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.cream }}><ActivityIndicator size="large" color={colors.green}/></View> : <Redirect href={account ? "/separations" : "/login"}/>; }
