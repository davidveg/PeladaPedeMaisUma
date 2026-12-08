import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNetInfo } from "@react-native-community/netinfo";
import { Alert, Text, View } from "react-native";
import { ApiError, apiFetch, jsonMutation } from "@/api";
import { useMobileBranding } from "@/branding";
import { Button, Card } from "@/components";

type Pick = { name: string };
type Ballot = {
  id: string; voterName: string; matchSelection?: Pick[]; motm: Pick[]; dotm: Pick[];
  partner?: Pick | null; fairPlay?: Pick | null; defense?: Pick | null;
};

export function VotingManagement({ matchId, accountId, onChanged }: { matchId: string; accountId: string; onChanged(): Promise<unknown> }) {
  const { palette } = useMobileBranding();
  const { isConnected, isInternetReachable } = useNetInfo();
  const offline = isConnected === false || isInternetReachable === false;
  const [expanded, setExpanded] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["management-ballots", accountId, matchId],
    queryFn: () => apiFetch<{ matches: { id: string; votes: Ballot[] }[] }>(`/api/career/admin?matchId=${encodeURIComponent(matchId)}`),
    enabled: expanded && !offline,
  });
  const action = useMutation({
    networkMode: "always",
    mutationFn: (voteId: string | null) => voteId
      ? apiFetch<{ message: string }>(`/api/career/admin?voteId=${encodeURIComponent(voteId)}`, { method: "DELETE" })
      : apiFetch<{ message: string }>("/api/career/admin", jsonMutation("POST", { matchId })),
    onSuccess: async result => { await Promise.all([query.refetch(), onChanged()]); Alert.alert("Votação", result.message); },
    onError: async (error: Error) => {
      if (error instanceof ApiError && [401, 403, 409].includes(error.status)) await Promise.all([query.refetch(), onChanged()]);
      Alert.alert("Não foi possível concluir", error.message);
    },
  });
  const match = query.isError ? null : query.data?.matches[0];
  const muted = { color: palette.muted, lineHeight: 19 };

  return <Card style={{ gap: 10 }}>
    <Text style={{ color: palette.text, fontSize: 17, fontWeight: "800" }}>Gestão da votação</Text>
    <Button title={expanded ? "Recolher" : "Revisar votos"} variant="secondary" disabled={offline || action.isPending} onPress={() => setExpanded(value => !value)}/>
    {expanded && (offline ? <Text style={muted}>Conecte-se para consultar e alterar os votos.</Text> :
      query.isError ? <><Text accessibilityRole="alert" style={{ color: palette.danger }}>{query.error.message}</Text>
        <Button title="Tentar novamente" variant="secondary" onPress={() => void query.refetch()}/></> :
      query.isPending ? <Text style={muted}>Carregando votos…</Text> :
      match ? <>
        <Text style={muted}>{match.votes.length} {match.votes.length === 1 ? "voto registrado" : "votos registrados"}</Text>
        {match.votes.map(vote => <View key={vote.id} style={{ paddingTop: 8, gap: 6, borderTopWidth: 1, borderColor: palette.border }}>
          <Button title={vote.voterName} variant="secondary" accessibilityState={{ expanded: reviewId === vote.id }}
            disabled={action.isPending} onPress={() => setReviewId(id => id === vote.id ? null : vote.id)}/>
          {reviewId === vote.id && <>
            {vote.matchSelection ? <Text style={muted}>Seleção · {vote.matchSelection.map(pick => pick.name).join(", ")}</Text> :
              <><Text style={muted}>Melhores · {vote.motm.map(pick => pick.name).join(", ")}</Text>
                <Text style={muted}>Flops · {vote.dotm.map(pick => pick.name).join(", ")}</Text></>}
            {vote.partner && <Text style={muted}>Parceiro · {vote.partner.name}</Text>}
            {vote.fairPlay && <Text style={muted}>Fair play · {vote.fairPlay.name}</Text>}
            {vote.defense && <Text style={muted}>Defesa · {vote.defense.name}</Text>}
            <Button title="Remover voto" variant="danger" disabled={action.isPending}
              onPress={() => Alert.alert("Remover este voto?", `${vote.voterName} poderá votar novamente enquanto a votação estiver aberta.`, [
                { text: "Voltar", style: "cancel" }, { text: "Remover", style: "destructive", onPress: () => action.mutate(vote.id) },
              ])}/>
          </>}
        </View>)}
        <Button title="Encerrar votação" variant="danger" disabled={action.isPending}
          onPress={() => Alert.alert("Encerrar a votação?", "O servidor vai consolidar os votos e aplicar o Momentum previsto nas regras da partida.", [
            { text: "Voltar", style: "cancel" }, { text: "Encerrar", style: "destructive", onPress: () => action.mutate(null) },
          ])}/>
      </> : <Text style={muted}>Esta votação já foi encerrada.</Text>)}
  </Card>;
}
