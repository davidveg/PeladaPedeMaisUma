"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  balanceTeams,
  defaultConfig,
  recalculateTeamBalance,
  score,
  type Player,
} from "../lib/football";
import { PlayerPhoto } from "./components/PlayerPhoto";
import { BrandedLoading } from "./components/BrandedLoading";
import { moveGoal, resizeGoalList } from "../lib/goal-order";
import { GoalOrderButtons } from "./components/GoalOrderButtons";
import { PlayerPhotoSelect } from "./components/PlayerPhotoSelect";
import { SiteHeader } from "./components/SiteHeader";
import { WhatsAppIcon } from "./components/WhatsAppIcon";
import { AchievementBadge } from "./components/AchievementBadge";
import { CollectiveBadge } from "./components/CollectiveBadge";
import { useInstanceBranding } from "./InstanceBranding";
import { playerTypeLabel } from "../lib/player-types";
import { careerVotingMode, matchSelectionFormation, normalizeSelectionPositions } from "../lib/match-selection";
import { MatchSelectionResultField } from "./components/MatchSelectionField";
import { buildVotingUrl, buildWhatsAppCareerResultsMessage, buildWhatsAppRoundRecapMessage, buildWhatsAppShareUrl, buildWhatsAppVotingMessage } from "../lib/career-sharing";
import { playerCardTier, playerCardTierLabel } from "../lib/player-card-tier";
import { PLAYER_RATING_HELP } from "../lib/player-rating-help";
import { MomentumImpactTrigger, OverallBreakdown } from "./components/OverallBreakdown";
import { contrastTextColor, teamColorMarker } from "../lib/team-colors";
import { buildTacticalLineup, tacticalFormationLabel, tacticalFormationSize, type TacticalFormationOption, type TacticalLineupMember } from "../lib/tactical-lineup";
import { renderRecapPng, shareRecapFile } from "./recap-image-client";
import QRCode from "qrcode";
import { PlayerDirectoryFilters } from "./components/PlayerDirectoryFilters";
import { filterPlayerDirectory, type PlayerDirectoryFilters as PlayerFilters } from "../lib/player-directory-filters";

type Stage = "result" | "history" | "players";
type InitialStage = Extract<Stage, "history" | "players">;
type SeparationMethod = "choose" | "automatic" | "manual";
type MatchSeparationSource = { id: string; title: string; matchAt: string; date: string; location?: string | null; presentCount: number };
function stageForCurrentRoute(fallback?: InitialStage): InitialStage | undefined {
  if (window.location.pathname === "/jogadores") return "players";
  if (window.location.pathname === "/separacoes-salvas") return "history";
  return fallback;
}

export default function FootballApp({ initialStage }: { initialStage?: InitialStage }) {
  const { config: instanceBrand } = useInstanceBranding();
  const initialized = useRef(false);
  const previousInitialStage = useRef<InitialStage | undefined>(initialStage);
  const previousAdministrator = useRef<boolean | undefined>(undefined);
  const [stage, setStage] = useState<Stage>(initialStage ?? "history");
  const [isAdmin, setIsAdmin] = useState<boolean | undefined>(undefined);
  const [canManageResults, setCanManageResults] = useState(false);
  const [publicPlayers, setPublicPlayers] = useState<Player[]>([]);
  const [publicPlayerConfig, setPublicPlayerConfig] = useState(defaultConfig);
  const [selected, setSelected] = useState<Player[]>([]);
  const [result, setResult] = useState<any>(null);
  const [nonce, setNonce] = useState(0);
  const [history, setHistory] = useState<any[]>([]);
  const [historyDetail, setHistoryDetail] = useState<any>(null);
  const [toast, setToast] = useState("");
  const [detail, setDetail] = useState<Player | null>(null);
  const [detailConfig, setDetailConfig] = useState(defaultConfig);
  const [manual, setManual] = useState(false);
  const [config, setConfig] = useState(defaultConfig);
  const [careerConfig, setCareerConfig] = useState<any>(null);
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [matchSource, setMatchSource] = useState<MatchSeparationSource | null>(null);
  const [separationDraftsEnabled, setSeparationDraftsEnabled] = useState(false);
  const [draftMode, setDraftMode] = useState(false);
  const [loadedDraft, setLoadedDraft] = useState<any>(null);
  const [separationMethod, setSeparationMethod] = useState<SeparationMethod>("choose");
  const [manualPicking, setManualPicking] = useState(false);

  const load = useCallback(async () => {
    const [auth, h, publicConfig, publicPlayersPayload] = await Promise.all([
      fetch("/api/auth", { cache: "no-store" }).then((response) => response.json()),
      fetch("/api/separations").then((response) => response.json()),
      fetch("/api/public-config", { cache: "no-store" }).then((response) => response.json()),
      fetch("/api/public-players", { cache: "no-store" }).then((response) => response.json()),
    ]);
    const permissions:string[]=Array.isArray(auth.admin?.permissions)?auth.admin.permissions:[];
    const fullAdministrator=auth.admin?.accountType==="administrator";
    const administrator=Boolean(fullAdministrator||permissions.includes("SEPARATIONS_MANAGE"));
    const resultManager=Boolean(fullAdministrator||permissions.includes("MATCH_RESULTS_MANAGE"));
    const protectedAccess=administrator||resultManager;
    const authenticationChanged = previousAdministrator.current !== undefined && previousAdministrator.current !== protectedAccess;
    const routeInitialStage = stageForCurrentRoute(initialStage);
    setIsAdmin(administrator);
    setCanManageResults(resultManager);
    const separations = h.separations || [];
    const searchParams = new URLSearchParams(window.location.search);
    const requestedSeparation=searchParams.get("separation");
    const requestedMatchId=searchParams.get("matchId");
    const requestedDraftMode=searchParams.get("draft")==="1";
    const requested=separations.find((separation:any)=>separation.id===requestedSeparation);
    const draftsEnabled=Boolean(publicConfig.instance?.separationDraftsEnabled);
    setHistory(separations);
    setSeparationDraftsEnabled(draftsEnabled);
    setDraftMode(Boolean(requestedMatchId&&requestedDraftMode));
    setPublicBaseUrl(publicConfig.baseUrl || window.location.origin);
    setPublicPlayers(publicPlayersPayload.players || []);
    setPublicPlayerConfig({ ...defaultConfig, ...(publicPlayersPayload.config || {}) });
    if (protectedAccess) {
      const [c, career] = await Promise.all([
        fetch("/api/config", { cache: "no-store" }).then((response) => response.json()),
        fetch("/api/career/admin", { cache: "no-store" }).then((response) => response.json()),
      ]);
      const nextConfig = {
        ...(c.config || defaultConfig),
        showContributions: Boolean(career.config?.trackContributions),
        cardTiersEnabled: Boolean(career.config?.cardTiersEnabled),
        cardBronzeMax: Number(career.config?.cardBronzeMax ?? 2.4),
        cardSilverMax: Number(career.config?.cardSilverMax ?? 3.9),
        cardGoldMax: Number(career.config?.cardGoldMax ?? 4.5),
      };
      setConfig(nextConfig);
      setCareerConfig(career.config || null);
      if (!initialized.current || authenticationChanged) {
        setHistoryDetail(null);
        setDetail(null);
        if(requested){setStage("history");setHistoryDetail(requested)}
        else if (requestedMatchId) {
          const proposalResponse = await fetch("/api/mobile/separations/proposal", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ matchId: requestedMatchId, nonce: 0, loadDraft: requestedDraftMode }),
          });
          const proposal = await proposalResponse.json().catch(() => ({}));
          if (!proposalResponse.ok) {
            setToast(proposal.error || "Não foi possível carregar os presentes desta partida.");
            setStage("history");
          } else {
            setMatchSource(proposal.match);
            setSelected(proposal.players || []);
            setResult(proposal.result);
            setLoadedDraft(proposal.draft||null);
            setNonce(Math.max(0, Number(proposal.result?.proposal || 1) - 1));
            const validDraft=Boolean(proposal.draft?.exists&&!proposal.draft?.stale);
            const manuallyAdjusted=Boolean(validDraft&&proposal.draft?.manuallyAdjusted);
            setManual(manuallyAdjusted);
            setSeparationMethod(validDraft?(proposal.result?.selectionMethod==="manual"?"manual":"automatic"):"choose");
            setManualPicking(false);
            setStage("result");
            if(proposal.draft?.stale)setToast("O rascunho anterior ficou desatualizado. Uma nova proposta foi gerada com os presentes atuais.");
          }
        } else {
          setMatchSource(null);
          setStage(routeInitialStage ?? "history");
        }
      }
    } else {
      setConfig(defaultConfig);
      setCareerConfig(null);
      if (!initialized.current || authenticationChanged) {
        setSelected([]);
        setResult(null);
        setMatchSource(null);
        setManual(false);
        setSeparationMethod("choose");
        setManualPicking(false);
        setDetail(null);
        setHistoryDetail(null);
        setStage(routeInitialStage ?? "history");
        if(requested){setStage("history");setHistoryDetail(requested)}
      }
    }
    previousAdministrator.current = protectedAccess;
    initialized.current = true;
    return separations;
  }, [initialStage]);

  function openSavedSeparation(item:any){setHistoryDetail(item);setStage("history");window.history.pushState({},"",`/separacoes-salvas?separation=${encodeURIComponent(item.id)}`);window.scrollTo({top:0,behavior:"smooth"})}
  function closeSavedSeparation(){setHistoryDetail(null);setStage("history");window.history.pushState({},"","/separacoes-salvas")}
  function savedSeparationUrl(item:any){return `${window.location.origin}/separacoes-salvas?separation=${encodeURIComponent(item.id)}`}
  async function shareSavedSeparation(item:any,image?:File){const url=savedSeparationUrl(item),recap=item.career?.recap,message=recap?.shareText?buildWhatsAppRoundRecapMessage(recap.shareText,url):buildWhatsAppRoundRecapMessage(`⚽ ${item.matchTitle}\nConfira os times e os detalhes desta escalação:`,url);if(image){const outcome=await shareRecapFile(image,item.matchTitle,message);if(outcome==="shared"||outcome==="cancelled")return;setToast("Imagem do jornal baixada. O WhatsApp foi aberto com o texto da resenha.")}if(recap?.shareText){window.open(buildWhatsAppShareUrl(message),'_blank','noopener,noreferrer');return}if(navigator.share){try{await navigator.share({title:item.matchTitle,text:message});return}catch(error:any){if(error?.name==="AbortError")return}}await navigator.clipboard.writeText(message);setToast("Link da escalação copiado.")}

  useEffect(() => {
    load().catch(() => setToast("Não foi possível carregar os dados."));
    const refresh = () => load().catch(() => undefined);
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const syncNavigation=()=>load().then(separations=>{const id=new URLSearchParams(window.location.search).get("separation");setStage("history");setHistoryDetail(id?separations.find((item:any)=>item.id===id)||null:null)}).catch(()=>undefined);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("popstate",syncNavigation);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => { window.removeEventListener("pageshow", refresh);window.removeEventListener("popstate",syncNavigation); document.removeEventListener("visibilitychange", refreshWhenVisible); };
  }, [load]);

  useEffect(() => {
    if (isAdmin === undefined || previousInitialStage.current === initialStage) return;
    previousInitialStage.current = initialStage;
    setHistoryDetail(null);
    setDetail(null);
    setStage(initialStage ?? "history");
  }, [initialStage, isAdmin]);

  function generate(next = false) {
    try {
      const proposal = next ? nonce + 1 : nonce;
      setNonce(proposal);
      setResult({ ...balanceTeams(selected, config, proposal), selectionMethod: "automatic" });
      setManual(false);
      setSeparationMethod("automatic");
      setManualPicking(false);
      setStage("result");
    } catch (error: any) { setToast(error.message); }
  }

  function startManualSelection() {
    setSeparationMethod("manual");
    setManualPicking(true);
    setManual(true);
  }

  function finishManualSelection(blue: Player[], yellow: Player[]) {
    setResult((current:any)=>({
      ...current,
      blue,
      yellow,
      ...recalculateTeamBalance(blue,yellow,config),
      selectionMethod:"manual",
    }));
    setManual(true);
    setSeparationMethod("manual");
    setManualPicking(false);
  }

  function move(id: string, from: "blue" | "yellow") {
    setResult((current: any) => {
      const moved = current[from].find((player: Player) => player.id === id);
      const blue = from === "blue" ? current.blue.filter((player: Player) => player.id !== id) : [...current.blue, moved];
      const yellow = from === "yellow" ? current.yellow.filter((player: Player) => player.id !== id) : [...current.yellow, moved];
      return { ...current, blue, yellow, ...recalculateTeamBalance(blue, yellow, config) };
    });
    setManual(true);
  }

  async function confirmSeparation(mode:"save-draft"|"publish"="publish") {
    if(!matchSource){setToast("Abra uma partida para montar os times pelas presenças.");return;}
    if(matchSource&&draftMode&&mode==="save-draft"){
      if(!separationDraftsEnabled){setToast("Os rascunhos de escalação estão desativados.");return}
      if(!confirm(`Salvar esta proposta como rascunho de ${matchSource.title}? A lista continuará aberta e ninguém será notificado.`))return;
      const snapshot={...result,...config,ratingSystemVersion:2};
      const response=await fetch('/api/admin/separation-drafts',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({matchId:matchSource.id,result:snapshot,manuallyAdjusted:manual})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok){setToast(payload.error||'Não foi possível salvar o rascunho.');return}
      setResult(payload.result||result);setLoadedDraft(payload.draft||null);setToast(payload.message||'Rascunho salvo. Você pode continuar ajustando ou publicar a escalação.');return;
    }
    const confirmation = `Deseja fechar a lista de ${matchSource.title}, publicar esta escalação e notificar os jogadores?`;
    if (!confirm(confirmation)) return;
    const snapshot = { ...result, ...config, ratingSystemVersion:2 };
    const response = await fetch("/api/admin/matches", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "close", matchId: matchSource.id, result: snapshot, manuallyAdjusted: manual }),
      });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) { setToast(payload.error || "Não foi possível confirmar a escalação."); if (response.status === 401) await load(); return; }
    setToast(payload.message || "Escalação confirmada e salva.");
    const separationId = payload.separationId || payload.id;
    window.location.assign(separationId ? `/partidas?separation=${encodeURIComponent(separationId)}` : "/partidas");
  }

  async function confirmCareerMatch(separationId:string,blueScore:number,yellowScore:number,contributions:any[]=[],participation?:{blueIds:string[];yellowIds:string[]},attendanceBonus?:{apply:boolean;reason:string}){
    const response=await fetch('/api/career/match',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({separationId,blueScore,yellowScore,contributions,participationReviewed:true,participation,attendanceBonus})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||'Não foi possível confirmar o placar.');
    setToast('Partida confirmada e votação aberta.');
    const separations=await load();
    setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);
  }
  async function applyAttendanceBonus(matchId:string,reason:string){
    const response=await fetch('/api/career/match',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({matchId,reason})});
    const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||'Não foi possível aplicar o bônus especial.');
    const separations=await load();setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);setToast(payload.message);
  }
  async function removeAttendanceBonus(matchId:string){
    const response=await fetch(`/api/career/match?matchId=${encodeURIComponent(matchId)}`,{method:'DELETE'});
    const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||'Não foi possível remover o bônus especial.');
    const separations=await load();setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);setToast(payload.message);
  }

  async function reorderCareerGoals(matchId: string, previousOrder: string[], goalIds: string[]) {
    const response = await fetch("/api/career/match/goal-order", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ matchId, previousOrder, goalIds }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Não foi possível salvar a ordem dos gols.");
    const separations = await load();
    setHistoryDetail((current: any) => separations.find((separation: any) => separation.id === current?.id) ?? current);
    setToast(payload.message);
  }

  async function editCareerResult(matchId:string,blueScore:number,yellowScore:number,contributions:any[]=[],participation?:{blueIds:string[];yellowIds:string[]}){
    const response=await fetch('/api/career/match',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({matchId,blueScore,yellowScore,contributions,participationReviewed:true,participation})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||'Não foi possível atualizar o resultado.');
    const separations=await load();
    setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);
    setToast(payload.message||'Resultado da partida atualizado.');
  }

  async function saveArrivalOrder(separationId:string,arrivalOrder:{blue:string[];yellow:string[]}){
    const response=await fetch('/api/separations',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:separationId,arrivalOrder})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||'Não foi possível salvar a ordem de chegada.');
    const separations=await load();
    setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);
    setToast(payload.message||'Ordem de chegada salva.');
  }

  async function saveSeparationTeams(separationId:string,blue:string[],yellow:string[]){
    const response=await fetch('/api/separations',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'teams',id:separationId,blue,yellow})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||'Não foi possível atualizar os times.');
    const separations=await load();
    setHistoryDetail((current:any)=>separations.find((separation:any)=>separation.id===current?.id)??current);
    setToast(payload.message||'Times atualizados e indicadores recalculados.');
  }

  async function copyTeams(source = result, withScores = false, titleOverride?: string) {
    const title = titleOverride || source?.matchTitle || matchSource?.title || "PELADA";
    const weights = resultConfig(source);
    const format = (player: Player, index: number) => {const goalkeeper=player.type==="goalkeeper"||player.primaryPosition==="Goleiro";const stats=goalkeeper?`Hab ${player.skill.toFixed(1)} · Pos ${(player.goalkeeperPositioning??player.speed).toFixed(1)} · Saída ${(player.goalExit??player.marking??3).toFixed(1)}`:`Vel ${player.speed.toFixed(1)} · Hab ${player.skill.toFixed(1)} · Mar ${(player.marking??3).toFixed(1)}`;return `${index + 1}. ${player.displayName}${player.id===source.extraId?" (jogador adicional)":""}${withScores ? ` — ${player.primaryPosition} · ${stats}` : ""}`};
    const output = `⚽ ${title}\n\n${teamColorMarker(instanceBrand.teamBlueColor)} TIME ${instanceBrand.teamBlueName.toUpperCase()}\n${source.blue.map(format).join("\n")}\n\n${teamColorMarker(instanceBrand.teamYellowColor)} TIME ${instanceBrand.teamYellowName.toUpperCase()}\n${source.yellow.map(format).join("\n")}\n\n📊 ${source.rating || source.balanceClassification}\nFísico: ${Math.round(weights.speedWeight * 100)}% · Técnica: ${Math.round(weights.skillWeight * 100)}% · Marcação: ${Math.round(weights.markingWeight * 100)}%\nInteligência tática: ${Math.round(weights.tacticalIntelligenceWeight * 100)}% · Competitividade: ${Math.round(weights.competitivenessWeight * 100)}%`;
    await navigator.clipboard.writeText(output);
    setToast("Times copiados com sucesso.");
  }

  if (isAdmin === undefined) return <BrandedLoading variant="page" message="Carregando escalações…"/>;
  const showPlayer = (player: Player, scoringConfig = config) => { setDetail(player); setDetailConfig(scoringConfig); };
  return <div className="app-shell">
    <SiteHeader active={stage === "players" ? "players" : stage === "history" ? "separations" : "home"} isAdmin={isAdmin}/>
    <main>
      {isAdmin && matchSource && stage === "result" && result && separationMethod==="choose" && (
        <SeparationMethodChoice source={matchSource} playerCount={selected.length} onBack={()=>window.history.back()} onAutomatic={()=>generate(false)} onManual={startManualSelection}/>
      )}
      {isAdmin && matchSource && stage === "result" && result && separationMethod==="manual" && manualPicking && (
        <ManualTeamSelection players={selected} source={matchSource} onBack={()=>{setManualPicking(false);setSeparationMethod("choose");setManual(false)}} onAutomatic={()=>generate(false)} onFinish={finishManualSelection}/>
      )}
      {isAdmin && matchSource && stage === "result" && result && separationMethod!=="choose" && !manualPicking && <ResultPresentation result={result} source={matchSource} manuallyAdjusted={manual} draftMode={draftMode} loadedDraft={loadedDraft} onBack={() => window.history.back()} onPlayer={(player:Player)=>showPlayer(player)} onMove={move} onManual={startManualSelection} onNew={() => generate(true)} onCopy={() => copyTeams(result, true)} onSaveDraft={()=>confirmSeparation("save-draft")} onConfirm={()=>confirmSeparation("publish")} />}
      {stage === "players" && <PublicPlayersView players={publicPlayers} config={publicPlayerConfig} onPlayer={(player:Player)=>showPlayer(player,publicPlayerConfig)} />}
      {stage === "history" && !historyDetail && <section className={`content ${isAdmin?"":"public-history"}`}><div className="section-head"><div><div className="eyebrow">{isAdmin?"MEMÓRIA DA PELADA":"RESULTADOS DA PELADA"}</div><h2>{isAdmin?"Escalações salvas":"Últimas escalações"}</h2><p>{isAdmin?"Clique em uma partida para rever todos os times e indicadores confirmados.":"Consulte os times confirmados, os dados dos jogadores e todas as regras aplicadas em cada escalação."}</p></div>{isAdmin&&<a className="primary" href="/partidas">Gerenciar partidas</a>}</div><div className="history-list">{history.length === 0 ? <div className="empty">Nenhuma escalação confirmada ainda.</div> : history.map((item) => <article key={item.id}><a className="history-open" href={`/separacoes-salvas?separation=${encodeURIComponent(item.id)}`} onClick={event=>{event.preventDefault();openSavedSeparation(item)}}><div className="history-date"><b>{item.matchDate ? new Date(item.matchDate + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : "—"}</b><small>{new Date(item.confirmedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small></div><div className="history-main"><h3>{item.matchTitle}</h3><p><span className="dot blue-dot"></span>{item.snapshot.blue.map((player: Player) => player.displayName).join(", ")}</p><p><span className="dot yellow-dot"></span>{item.snapshot.yellow.map((player: Player) => player.displayName).join(", ")}</p></div></a><div className="history-actions"><span>● {item.balanceClassification}</span><button onClick={() => copyTeams(item.snapshot, false, item.matchTitle)}>Copiar times</button><button onClick={()=>shareSavedSeparation(item)}>{item.career?.recap?"Compartilhar resenha":"Compartilhar link"}</button></div></article>)}</div></section>}
      {stage === "history" && historyDetail && <SavedSeparation key={`${historyDetail.id}:${historyDetail.updatedAt || historyDetail.confirmedAt}`} item={historyDetail} isAdmin={Boolean(isAdmin)} canManageResults={canManageResults} careerConfig={careerConfig} publicBaseUrl={publicBaseUrl} onConfirmCareer={confirmCareerMatch} onEditCareer={editCareerResult} onReorderGoals={reorderCareerGoals} onApplyAttendanceBonus={applyAttendanceBonus} onRemoveAttendanceBonus={removeAttendanceBonus} onSaveArrivalOrder={saveArrivalOrder} onSaveTeams={saveSeparationTeams} onBack={closeSavedSeparation} onShareLink={()=>shareSavedSeparation(historyDetail)} onPlayer={(player:Player)=>showPlayer(player,{...resultConfig(historyDetail.snapshot),showContributions:publicPlayerConfig.showContributions,cardTiersEnabled:publicPlayerConfig.cardTiersEnabled,cardBronzeMax:publicPlayerConfig.cardBronzeMax,cardSilverMax:publicPlayerConfig.cardSilverMax,cardGoldMax:publicPlayerConfig.cardGoldMax})} onCopy={(withScores: boolean) => copyTeams(historyDetail.snapshot, withScores, historyDetail.matchTitle)} />}
    </main>
    {toast && <div className="toast" onAnimationEnd={() => setToast("")}>{toast}</div>}
    {detail && <PlayerDetail player={detail} config={detailConfig} onClose={() => setDetail(null)} />}
  </div>;
}

function PublicPlayersView({players,config,onPlayer}:{players:Player[];config:any;onPlayer:(player:Player)=>void}) {
  const [filters,setFilters]=useState<PlayerFilters>({name:"",position:"",type:""});
  const filtered=useMemo(()=>filterPlayerDirectory(players,filters),[players,filters]);
  const goalkeepers=filtered.filter(player=>player.type==="goalkeeper"||player.primaryPosition==="Goleiro");
  const linePlayers=filtered.filter(player=>player.type!=="goalkeeper"&&player.primaryPosition!=="Goleiro");
  return <section className="content public-players"><div className="section-head"><div><div className="eyebrow">ELENCO DA PELADA</div><h2>Jogadores</h2><p>Consulte os atributos e clique em um jogador para abrir seu card completo.</p></div><div className="public-player-total"><b>{players.length}</b><span>jogadores ativos</span></div></div><div className="public-player-search"><PlayerDirectoryFilters filters={filters} onChange={setFilters} idPrefix="public"/></div><PublicPlayerList title="Jogadores de linha" subtitle="Físico, técnica, marcação, inteligência tática e competitividade" players={linePlayers} config={config} onPlayer={onPlayer}/><PublicPlayerList title="Goleiros" subtitle="Defesas, posicionamento, jogo com os pés, segurança e liderança" players={goalkeepers} config={config} onPlayer={onPlayer} goalkeeper/></section>;
}

type PublicPlayerSortKey="name"|"type"|"position"|"primaryRating"|"skill"|"secondaryRating"|"fourthRating"|"fifthRating"|"momentum"|"games"|"overall";
type PublicPlayerSort={key:PublicPlayerSortKey;direction:"asc"|"desc"};

function PublicPlayerList({title,subtitle,players,config,onPlayer,goalkeeper=false}:{title:string;subtitle:string;players:Player[];config:any;onPlayer:(player:Player)=>void;goalkeeper?:boolean}) {
  const [sort,setSort]=useState<PublicPlayerSort>({key:"name",direction:"asc"});
  const headers:{label:string;key:PublicPlayerSortKey}[]=goalkeeper?[{label:"Goleiro",key:"name"},{label:"Defesas",key:"skill"},{label:"Posicionamento",key:"primaryRating"},{label:"Jogo com os pés",key:"secondaryRating"},{label:"Segurança",key:"fourthRating"},{label:"Liderança",key:"fifthRating"},{label:"Momentum",key:"momentum"},{label:"J / V / D",key:"games"},{label:"Overall",key:"overall"}]:[{label:"Jogador",key:"name"},{label:"Tipo",key:"type"},{label:"Posição",key:"position"},{label:"Físico",key:"primaryRating"},{label:"Técnica",key:"skill"},{label:"Marcação",key:"secondaryRating"},{label:"Inteligência tática",key:"fourthRating"},{label:"Competitividade",key:"fifthRating"},{label:"Momentum",key:"momentum"},{label:"J / V / D",key:"games"},{label:"Overall",key:"overall"}];
  const sorted=useMemo(()=>[...players].sort((a,b)=>comparePublicPlayers(a,b,sort,config,goalkeeper)),[players,sort,config,goalkeeper]);
  const toggle=(key:PublicPlayerSortKey)=>setSort(current=>({key,direction:current.key===key&&current.direction==="asc"?"desc":"asc"}));
  return <section className="public-player-section"><div className="public-player-list-title"><div><h3>{title}</h3><p>{subtitle}</p></div><b>{players.length}</b></div><div className="public-player-table" role="table"><div className={`public-player-tr ${goalkeeper?"goalkeeper":"line"} th`} role="row">{headers.map(header=>{const active=sort.key===header.key;return <button type="button" role="columnheader" aria-sort={active?(sort.direction==="asc"?"ascending":"descending"):"none"} className={active?"public-sort-header active":"public-sort-header"} key={header.key} onClick={()=>toggle(header.key)} title={`Ordenar por ${header.label}`}><span>{header.label}</span><i aria-hidden="true">{active?(sort.direction==="asc"?"↑":"↓"):"↕"}</i></button>})}</div>{sorted.length===0?<div className="public-player-empty">Nenhum jogador encontrado nesta lista.</div>:sorted.map(player=>{const career=player.careerStats??{games:0,wins:0,losses:0},overall=score(player,config),tier=playerCardTier(overall,config),tierClass=config.cardTiersEnabled?` tier-row tier-${tier}`:"";return <button className={`public-player-tr ${goalkeeper?"goalkeeper":"line"}${tierClass}`} key={player.id} onClick={()=>onPlayer(player)} aria-label={`Abrir card de ${player.displayName}`}><span className="public-player-identity"><PlayerAvatar player={player}/><b>{player.displayName}<small>{playerTypeLabel(player.type)}</small></b></span>{goalkeeper?<><span>{player.skill.toFixed(1)}</span><span>{(player.goalkeeperPositioning??player.speed).toFixed(1)}</span><span>{(player.goalExit??player.marking??3).toFixed(1)}</span><span>{(player.goalkeeperSafety??3).toFixed(1)}</span><span>{(player.goalkeeperLeadership??3).toFixed(1)}</span></>:<><span>{playerTypeLabel(player.type)}</span><span>{player.primaryPosition}</span><span>{player.speed.toFixed(1)}</span><span>{player.skill.toFixed(1)}</span><span>{(player.marking??3).toFixed(1)}</span><span>{(player.tacticalIntelligence??3).toFixed(1)}</span><span>{(player.competitiveness??3).toFixed(1)}</span></>}<span className={(player.momentum??0)>0?"positive":(player.momentum??0)<0?"negative":""}>{(player.momentum??0)>0?"+":""}{(player.momentum??0).toFixed(1)}</span><span>{career.games} / {career.wins} / {career.losses}</span><strong>{overall.toFixed(1)}</strong></button>})}</div></section>;
}

function comparePublicPlayers(a:Player,b:Player,sort:PublicPlayerSort,config:any,goalkeeper:boolean){
  const value=(player:Player)=>{switch(sort.key){case"name":return player.displayName;case"type":return playerTypeLabel(player.type);case"position":return player.primaryPosition;case"primaryRating":return goalkeeper?(player.goalkeeperPositioning??player.speed):player.speed;case"skill":return player.skill;case"secondaryRating":return goalkeeper?(player.goalExit??player.marking??3):(player.marking??3);case"fourthRating":return goalkeeper?(player.goalkeeperSafety??3):(player.tacticalIntelligence??3);case"fifthRating":return goalkeeper?(player.goalkeeperLeadership??3):(player.competitiveness??3);case"momentum":return player.momentum??0;case"games":return player.careerStats?.games??0;case"overall":return score(player,config)}};
  const aValue=value(a),bValue=value(b);let result=typeof aValue==="number"&&typeof bValue==="number"?aValue-bValue:String(aValue).localeCompare(String(bValue),"pt-BR",{sensitivity:"base",numeric:true});if(result===0)result=a.displayName.localeCompare(b.displayName,"pt-BR",{sensitivity:"base",numeric:true});return sort.direction==="asc"?result:-result;
}

function SeparationMethodChoice({source,playerCount,onBack,onAutomatic,onManual}:any){
  return <section className="content separation-method"><div className="section-head"><div><div className="eyebrow">{playerCount} PRESENTES CONFIRMADOS</div><h2>Como deseja montar os times?</h2><p>{source.title} · escolha um método para distribuir os jogadores desta partida.</p></div></div><div className="separation-method-grid"><button onClick={onAutomatic}><span>⚙️</span><b>Distribuição automática</b><small>O algoritmo avalia os atributos, posições, Momentum e histórico para buscar times equilibrados.</small><em>Gerar proposta</em></button><button onClick={onManual}><span>☝️</span><b>Escolha manual</b><small>Você define o time de cada jogador confirmado e o sistema calcula o equilíbrio ao final.</small><em>Escolher jogadores</em></button></div><div className="result-actions"><button className="ghost" onClick={onBack}>← Voltar à partida</button></div></section>;
}

function ManualTeamSelection({players,source,onBack,onAutomatic,onFinish}:{players:Player[];source:MatchSeparationSource;onBack:()=>void;onAutomatic:()=>void;onFinish:(blue:Player[],yellow:Player[])=>void}){
  const {config:brand}=useInstanceBranding();
  const [assignments,setAssignments]=useState<Record<string,"blue"|"yellow">>({});
  const blue=players.filter(player=>assignments[player.id]==="blue"),yellow=players.filter(player=>assignments[player.id]==="yellow"),assigned=blue.length+yellow.length,remaining=players.length-assigned,complete=remaining===0&&blue.length>0&&yellow.length>0;
  const assign=(id:string,team:"blue"|"yellow")=>setAssignments(current=>({...current,[id]:team}));
  return <section className="content manual-team-selection"><div className="section-head"><div><div className="eyebrow">ESCOLHA MANUAL · {assigned} DE {players.length}</div><h2>Distribua os jogadores</h2><p>{source.title} · escolha um time para cada presença confirmada. Você poderá revisar e ajustar antes de publicar.</p></div><div className="manual-team-counts"><span className="blue"><b>{blue.length}</b>{brand.teamBlueName}</span><span className="unassigned"><b>{remaining}</b>Sem time</span><span className="yellow"><b>{yellow.length}</b>{brand.teamYellowName}</span></div></div><div className="manual-player-list">{players.map(player=><article key={player.id} className={assignments[player.id]?`assigned-${assignments[player.id]}`:""}><div className="manual-player-identity"><PlayerAvatar player={player}/><span><b>{player.displayName}</b><small>{player.primaryPosition}{player.secondaryPosition?` / ${player.secondaryPosition}`:""}</small></span></div><div><button aria-pressed={assignments[player.id]==="blue"} className="manual-blue" onClick={()=>assign(player.id,"blue")}>{brand.teamBlueName}</button><button aria-pressed={assignments[player.id]==="yellow"} className="manual-yellow" onClick={()=>assign(player.id,"yellow")}>{brand.teamYellowName}</button></div></article>)}</div>{remaining===0&&(!blue.length||!yellow.length)&&<div className="alert error">Os dois times precisam ter pelo menos um jogador.</div>}<div className="result-actions"><button className="ghost" onClick={onBack}>← Trocar método</button><button className="ghost" onClick={onAutomatic}>Usar distribuição automática</button><button className="primary" disabled={!complete} onClick={()=>onFinish(blue,yellow)}>Revisar times ({assigned}/{players.length})</button></div></section>;
}

function ResultPresentation({ result, source, manuallyAdjusted, draftMode, loadedDraft, onBack, onPlayer, onMove, onManual, onNew, onCopy, onSaveDraft, onConfirm }: any) {
  const methodLabel=result.selectionMethod==="manual"?"Escolha manual":manuallyAdjusted?"Proposta automática ajustada":"Proposta automática";
  return <section className="content"><div className="section-head"><div><div className="eyebrow">{draftMode?"RASCUNHO · ":""}{source ? `${source.presentCount} PRESENTES · ` : ""}{methodLabel.toUpperCase()}</div><h2>{draftMode?"Planejamento dos times":"Times prontos para o jogo"}</h2><p>{source ? `${source.title} · times montados somente com as presenças confirmadas.${draftMode?" Salve para continuar depois ou publique quando os times estiverem definidos.":""}` : manuallyAdjusted ? "Escalação ajustada manualmente" : "O algoritmo comparou milhares de combinações."}</p>{draftMode&&loadedDraft?.updatedAt&&<small className="draft-updated">Rascunho atualizado em {new Date(loadedDraft.updatedAt).toLocaleString('pt-BR')}. A lista permanece aberta.</small>}</div><BalanceBadge rating={result.rating} /></div><TacticalLineups result={result} onPlayer={onPlayer}/><TeamGrid result={result} onPlayer={onPlayer} onMove={onMove} /><BalanceMetrics delta={result.delta} /><div className="result-actions">{onBack && <button className="ghost" onClick={onBack}>← Voltar às presenças</button>}<button className="ghost" onClick={onManual}>☝ Escolher manualmente</button><button className="ghost" onClick={onNew}>↻ Gerar nova escalação</button><button className="ghost" onClick={onCopy}>Copiar com pontuações</button>{draftMode&&<button className="ghost" onClick={onSaveDraft}>Salvar rascunho</button>}<button className="primary" onClick={onConfirm}>{draftMode?"Fechar lista e publicar":source ? "Fechar lista e confirmar" : "Confirmar escalação"}</button></div></section>;
}

export function SavedSeparation({ item, isAdmin, canCorrectConfirmedTeams = false, canManageResults = isAdmin, section = "all", careerConfig, publicBaseUrl, onConfirmCareer, onEditCareer, onReorderGoals, onApplyAttendanceBonus, onRemoveAttendanceBonus, onSaveArrivalOrder, onSaveTeams, onBack, onShareLink, onPlayer, onCopy }: any) {
  const result = item.snapshot;
  const weights = resultConfig(result);
  const [editingTeams,setEditingTeams]=useState(false),[teamDraft,setTeamDraft]=useState(result),[teamBusy,setTeamBusy]=useState(false),[teamError,setTeamError]=useState('');
  const moveTeamPlayer=(id:string,from:'blue'|'yellow')=>{setTeamDraft((current:any)=>{if((current[from]||[]).length<=1){setTeamError('Os dois times precisam ter pelo menos um jogador.');return current}const moved=current[from].find((player:Player)=>player.id===id);if(!moved)return current;const blue=from==='blue'?current.blue.filter((player:Player)=>player.id!==id):[...current.blue,moved],yellow=from==='yellow'?current.yellow.filter((player:Player)=>player.id!==id):[...current.yellow,moved];setTeamError('');return{...current,blue,yellow,...recalculateTeamBalance(blue,yellow,resultConfig(current))}})};
  const correctingConfirmed=Boolean(item.career&&canCorrectConfirmedTeams),canEditTeams=Boolean((isAdmin&&!item.career)||correctingConfirmed);
  const saveTeams=async()=>{const message=correctingConfirmed?'Confirmar a correção da escalação desta partida? O Momentum do resultado será recalculado. Os votos serão preservados, mas uma troca incompatível com gols ou assistências será bloqueada.':'Salvar esta nova distribuição? A ordem de chegada e um eventual rascunho de súmula serão limpos para evitar inconsistências.';if(!confirm(message))return;setTeamBusy(true);setTeamError('');try{await onSaveTeams(item.id,teamDraft.blue.map((player:Player)=>player.id),teamDraft.yellow.map((player:Player)=>player.id),correctingConfirmed);setEditingTeams(false)}catch(error:any){setTeamError(error.message)}finally{setTeamBusy(false)}};
  const arrivalOrder=item.arrivalOrder&&typeof item.arrivalOrder==='object'?item.arrivalOrder:null,orderPlayers=(players:Player[],ids:string[]|undefined)=>{if(!ids?.length)return players;const index=new Map<string,number>(ids.map((id:string,position:number)=>[id,position] as [string,number]));return [...players].sort((a,b)=>(index.get(a.id)??999)-(index.get(b.id)??999))},orderedBlue=orderPlayers(result.blue||[],arrivalOrder?.blue),orderedYellow=orderPlayers(result.yellow||[],arrivalOrder?.yellow),orderedResult={...result,blue:orderedBlue,yellow:orderedYellow,...recalculateTeamBalance(orderedBlue,orderedYellow,resultConfig(result))};
  const displayedResult=editingTeams?teamDraft:orderedResult;
  if (section === "result") return <>{item.career?.recap&&<RoundRecapCard recap={item.career.recap} onShare={onShareLink}/>}<CareerMatchCard item={item} isAdmin={canManageResults} section="result" enabled={careerConfig?.enabled!==false} trackContributions={careerConfig?.trackContributions!==false} careerConfig={careerConfig} publicBaseUrl={publicBaseUrl} onConfirm={onConfirmCareer} onEdit={onEditCareer} onReorderGoals={onReorderGoals} onApplyAttendanceBonus={onApplyAttendanceBonus} onRemoveAttendanceBonus={onRemoveAttendanceBonus}/></>;
  return <section className="content saved-detail"><div className="section-head"><div><div className="eyebrow">ESCALAÇÃO CONFIRMADA</div><h2>{item.matchTitle}</h2><p>{item.matchDate ? new Date(item.matchDate + "T12:00:00").toLocaleDateString("pt-BR") : "Data não informada"} · confirmada em {new Date(item.confirmedAt).toLocaleString("pt-BR")}{result.selectionMethod==="manual" ? " · escolhida manualmente" : item.manuallyAdjusted ? " · proposta automática ajustada" : ""}</p></div><BalanceBadge rating={result.rating || item.balanceClassification} /></div>{section==="all"&&item.career?.recap&&<RoundRecapCard recap={item.career.recap} onShare={onShareLink}/>} {section==="all"&&(item.career||canManageResults)&&<CareerMatchCard item={item} isAdmin={canManageResults} enabled={careerConfig?.enabled!==false} trackContributions={careerConfig?.trackContributions!==false} careerConfig={careerConfig} publicBaseUrl={publicBaseUrl} onConfirm={onConfirmCareer} onEdit={onEditCareer} onReorderGoals={onReorderGoals}/>} {canEditTeams&&<section className={`saved-team-editor ${editingTeams?'editing':''}`}><div><small>{correctingConfirmed?'CORREÇÃO DA ÚLTIMA PARTIDA':'AJUSTE ANTES DO RESULTADO'}</small><h3>Distribuição dos jogadores</h3><p>{editingTeams?'Use as setas nos jogadores para transferi-los ao outro time.':correctingConfirmed?'Corrija o lado em que cada jogador realmente atuou. Estatísticas e Momentum serão atualizados sem apagar a votação.':'Se alguém atrasar ou um time ficar desfalcado, ajuste os times antes de confirmar o resultado.'}</p></div>{editingTeams?<div className="saved-team-editor-actions"><button className="ghost" disabled={teamBusy} onClick={()=>{setTeamDraft(result);setEditingTeams(false);setTeamError('')}}>Cancelar</button><button className="primary" disabled={teamBusy} onClick={saveTeams}>{teamBusy?'Salvando…':correctingConfirmed?'Confirmar correção':'Salvar novos times'}</button></div>:<button className="ghost" onClick={()=>setEditingTeams(true)}>{correctingConfirmed?'Corrigir escalação':'Editar times'}</button>}{teamError&&<div className="alert error">{teamError}</div>}</section>}<TacticalLineups result={displayedResult} onPlayer={onPlayer}/>{!editingTeams&&<ArrivalOrder item={item} isAdmin={isAdmin} onSave={onSaveArrivalOrder}/>}<TeamGrid result={displayedResult} onPlayer={onPlayer} onMove={editingTeams?moveTeamPlayer:undefined}/><BalanceMetrics delta={displayedResult.delta} /><div className="saved-meta"><span><small>Método de montagem</small><b>{result.selectionMethod==="manual"?"Escolha manual":"Automático"}</b></span><span><small>Proposta utilizada</small><b>{result.proposal || 1}</b></span><span><small>Peso da velocidade</small><b>{Math.round(weights.speedWeight * 100)}%</b></span><span><small>Peso da habilidade</small><b>{Math.round(weights.skillWeight * 100)}%</b></span><span><small>Peso da marcação</small><b>{Math.round(weights.markingWeight * 100)}%</b></span><span><small>Diferença máx. por posição</small><b>{result.maximumPositionDifference??"Não registrado"}</b></span><span><small>Melhores protegidos</small><b>{result.protectedTopPlayersPercentage==null?"Não registrado":`${Math.round(result.protectedTopPlayersPercentage*100)}%`}</b></span><span><small>Tentativas avaliadas</small><b>{result.algorithmAttempts ?? "Não registrado"}</b></span><span><small>Ajuste manual</small><b>{item.manuallyAdjusted ? "Sim" : "Não"}</b></span></div><div className="result-actions"><button className="ghost" onClick={onBack}>← Voltar ao histórico</button><button className="ghost" onClick={onShareLink}>{item.career?.recap?"Compartilhar resenha":"Compartilhar link da escalação"}</button><button className="ghost" onClick={() => onCopy(false)}>Copiar times</button><button className="primary" onClick={() => onCopy(true)}>Copiar com pontuações</button></div></section>;
}

function TacticalLineups({result,onPlayer}:{result:any;onPlayer:(player:Player)=>void}){
  const {config:brand}=useInstanceBranding(),config=resultConfig(result),formations=brand.tacticalFormations,labels=formations.map(tacticalFormationLabel).join(" e "),sizes=[...new Set(formations.map(tacticalFormationSize))];
  return <section className="tactical-preview"><div className="tactical-preview-head"><div><small>VISÃO TÁTICA SUGERIDA</small><h3>Prováveis titulares por posição</h3><p>O campo compara {labels} e prioriza a opção mais próxima da quantidade atual do time, reunindo as melhores notas. Posições secundárias podem completar uma vaga.</p></div><span>{sizes.map(size=>`Fut${size}`).join(" · ")}</span></div><div className="tactical-pitches"><TacticalPitch color="blue" title={`Time ${brand.teamBlueName}`} players={result.blue||[]} config={config} formations={formations} onPlayer={onPlayer}/><TacticalPitch color="yellow" title={`Time ${brand.teamYellowName}`} players={result.yellow||[]} config={config} formations={formations} onPlayer={onPlayer}/></div></section>
}

function TacticalPitch({color,title,players,config,formations,onPlayer}:{color:"blue"|"yellow";title:string;players:Player[];config:any;formations:TacticalFormationOption[];onPlayer:(player:Player)=>void}){
  const lineup=useMemo(()=>buildTacticalLineup(players,player=>score(player,config),formations),[players,config,formations]);
  const rows=[{role:"Ataque",members:lineup.attackers,slots:lineup.slots.attackers},{role:"Meio-campo",members:lineup.midfielders,slots:lineup.slots.midfielders},{role:"Defesa",members:lineup.defenders,slots:lineup.slots.defenders},{role:"Goleiro",members:lineup.goalkeeper?[lineup.goalkeeper]:[],slots:lineup.slots.goalkeepers}];
  return <article className={`tactical-team ${color}`}><header><div><i aria-hidden="true"/><h4>{title}</h4></div><b>{lineup.formation}</b></header><div className="tactical-field"><i className="tactical-halfway" aria-hidden="true"/><i className="tactical-circle" aria-hidden="true"/><i className="tactical-box top" aria-hidden="true"/><i className="tactical-box bottom" aria-hidden="true"/>{rows.map(row=><section className="tactical-row" key={row.role}><small>{row.role}</small><div style={{gridTemplateColumns:`repeat(${Math.max(1,row.slots)},minmax(0,1fr))`}}>{row.members.map((member:TacticalLineupMember<Player>)=><button type="button" key={member.player.id} onClick={()=>onPlayer(member.player)} title={`${member.player.displayName} · ${member.rating.toFixed(1)}${member.usedSecondaryPosition?' · posição secundária':''}`}><PlayerPhoto photoUrl={member.player.photoUrl} name={member.player.displayName}/><span><b>{member.player.displayName}</b><em>{member.rating.toFixed(1)}{member.usedSecondaryPosition?' · 2ª pos.':''}</em></span></button>)}{Array.from({length:Math.max(0,row.slots-row.members.length)},(_,index)=><span className="tactical-vacancy" key={`${row.role}-${index}`}><i>+</i><small>Vaga</small></span>)}</div></section>)}</div><footer><span><b>{lineup.filledSlots}/{lineup.totalSlots}</b> posições preenchidas</span>{lineup.reserves.length?<div><small>OPÇÕES</small>{lineup.reserves.map(player=>{const positions=`Principal: ${player.primaryPosition||"Não informada"}${player.secondaryPosition?` · Secundária: ${player.secondaryPosition}`:""}`;return <button type="button" key={player.id} onClick={()=>onPlayer(player)} title={`${player.displayName} · ${positions}`}><PlayerPhoto photoUrl={player.photoUrl} name={player.displayName}/><span className="tactical-reserve-details"><span>{player.displayName}</span><small>{positions}</small></span><b>{score(player,config).toFixed(1)}</b></button>})}</div>:<small>Sem jogadores fora do time sugerido.</small>}</footer></article>
}

function RoundRecapCard({recap,onShare}:any){
  const newspaperRef=useRef<HTMLDivElement|null>(null),[sharingImage,setSharingImage]=useState(false),[imageError,setImageError]=useState("");
  const stories=(recap.stories?.length?recap.stories:(recap.highlights||[]).map((text:string)=>({kind:'highlight',label:'Destaque da rodada',text,icon:'•'}))).filter((story:any)=>story.kind!=='record'&&story.kind!=='achievement'&&story.kind!=='collective');
  const records=recap.records||[],milestones=recap.milestones||[],collectiveMilestones=recap.collectiveMilestones||[],result=recap.result,date=recap.date?new Date(`${String(recap.date).slice(0,10)}T12:00:00`).toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'}):'Edição especial';
  const share=async()=>{setSharingImage(true);setImageError('');try{if(!newspaperRef.current)throw new Error('Jornal indisponível.');const image=await renderRecapPng(newspaperRef.current,recap.title||'Resenha da pelada');await onShare(image)}catch(error:any){setImageError(error?.message||'Não foi possível gerar a imagem.');await onShare()}finally{setSharingImage(false)}};
  return <section className="round-recap newspaper-recap"><div ref={newspaperRef} className="newspaper-share-area">
    <div className="newspaper-masthead"><div><span>DESDE O PRIMEIRO APITO</span><h2>A Gazeta da Pelada</h2><small>{date} · RESULTADO OFICIAL</small></div><i aria-hidden="true">⚽</i></div>
    <div className="newspaper-front"><div><span className="newspaper-kicker">RESENHA DA RODADA</span><h3>{String(recap.title||'Resenha').replace(/^Resenha da rodada · /,'')}</h3><p>{recap.deck||'Os fatos e destaques registrados oficialmente nesta partida.'}</p></div>{result?<div className="newspaper-score" aria-label={`Placar ${result.blueScore} a ${result.yellowScore}`}><span><small>{result.winnerTeam==='BLUE'?'VENCEDOR':'TIME AZUL'}</small><b>{result.blueScore}</b></span><i>×</i><span><small>{result.winnerTeam==='YELLOW'?'VENCEDOR':'TIME AMARELO'}</small><b>{result.yellowScore}</b></span></div>:<strong className="newspaper-headline">{recap.headline}</strong>}</div>
    <div className="newspaper-rule"><span>{recap.headline}</span></div>
    <div className="newspaper-columns"><section><h4>Destaques do jogo</h4>{stories.length?<div className="newspaper-stories">{stories.map((story:any,index:number)=><article key={`${story.kind}-${index}`}><i aria-hidden="true">{story.icon}</i><div><small>{story.label}</small><p>{story.text}</p></div></article>)}</div>:<p className="newspaper-empty">O placar foi registrado, mas a súmula ainda não possui destaques individuais.</p>}</section><aside><h4>Recordes e marcos</h4>{collectiveMilestones.map((milestone:any)=><p className="newspaper-record newspaper-collective" key={milestone.id}><CollectiveBadge kind={milestone.kind} icon={milestone.icon} title={milestone.title}/><b>{milestone.title}</b>{milestone.description}</p>)}{records.map((record:string,index:number)=><p className="newspaper-record" key={`record-${index}`}><span>📈</span>{record}</p>)}{milestones.slice(0,4).map((milestone:any,index:number)=><p className="newspaper-record" key={`${milestone.id}-${index}`}><AchievementBadge id={milestone.id} icon={milestone.icon} title={milestone.title}/><b>{milestone.playerName?`${milestone.playerName} — `:''}{milestone.title}</b>{milestone.description}</p>)}{!records.length&&!milestones.length&&!collectiveMilestones.length?<p className="newspaper-empty">Nenhum recorde foi quebrado nesta rodada. O livro da pelada continua aberto para a próxima partida.</p>:null}</aside></div>
    </div><div className="newspaper-footer"><p><b>Leve a notícia para o grupo.</b><span>A imagem acompanha o placar, os destaques e o texto com o link desta partida.</span>{imageError&&<em role="status">{imageError} O texto será compartilhado normalmente.</em>}</p><button className="primary whatsapp-button" type="button" disabled={sharingImage} onClick={share}><WhatsAppIcon/>{sharingImage?'Gerando imagem…':'Compartilhar jornal no WhatsApp'}</button></div>
  </section>;
}

function ArrivalOrder({item,isAdmin,onSave}:any){
 const {config:brand}=useInstanceBranding(),blueName=brand.teamBlueName,yellowName=brand.teamYellowName;
  const bluePlayers:Player[]=useMemo(()=>item.snapshot.blue||[],[item.snapshot.blue]),yellowPlayers:Player[]=useMemo(()=>item.snapshot.yellow||[],[item.snapshot.yellow]),saved=item.arrivalOrder&&typeof item.arrivalOrder==='object'&&!Array.isArray(item.arrivalOrder)?item.arrivalOrder:null,initialBlue=saved?.blue||bluePlayers.map(player=>player.id),initialYellow=saved?.yellow||yellowPlayers.map(player=>player.id),[blueOrder,setBlueOrder]=useState<string[]>(initialBlue),[yellowOrder,setYellowOrder]=useState<string[]>(initialYellow),[editing,setEditing]=useState(!saved),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{setBlueOrder(saved?.blue||bluePlayers.map(player=>player.id));setYellowOrder(saved?.yellow||yellowPlayers.map(player=>player.id));setEditing(!saved);setExpanded(false)},[item.id,saved,bluePlayers,yellowPlayers]);
  if(!isAdmin&&!saved)return null;
  const dirty=!saved||blueOrder.join('|')!==(saved.blue||[]).join('|')||yellowOrder.join('|')!==(saved.yellow||[]).join('|');
  const move=(setter:any,index:number,direction:-1|1)=>setter((current:string[])=>{const target=index+direction;if(target<0||target>=current.length)return current;const next=[...current];[next[index],next[target]]=[next[target],next[index]];return next});
  const save=async()=>{setBusy(true);setError('');try{await onSave(item.id,{blue:blueOrder,yellow:yellowOrder});setEditing(false);setExpanded(false)}catch(error:any){setError(error.message)}finally{setBusy(false)}};
  const cancel=()=>{setBlueOrder(saved?.blue||bluePlayers.map(player=>player.id));setYellowOrder(saved?.yellow||yellowPlayers.map(player=>player.id));setError('');setEditing(!saved)};
  const actions=expanded&&isAdmin?(editing?<div className="arrival-order-actions"><button className="ghost" onClick={cancel} disabled={busy}>Cancelar</button><button className="primary" onClick={save} disabled={busy||!dirty}>{busy?'Salvando…':saved?'Salvar novamente':'Confirmar ordens'}</button></div>:<button className="ghost arrival-edit" onClick={()=>setEditing(true)}>Editar ordens</button>):null;
  return <section className={`arrival-order-card ${editing?'editing':'confirmed'} ${expanded?'expanded':'collapsed'}`}><div className="arrival-order-head"><div><small>CHEGADA AO CAMPO · OPCIONAL</small><h3>Ordem de chegada por equipe</h3><p>{saved?'Ordens registradas. Abra somente quando precisar consultar ou corrigir.':'Campo opcional; abra para registrar quem chegou primeiro em cada equipe.'}</p></div><div className="arrival-order-controls"><button type="button" className="ghost arrival-toggle" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'Recolher':saved?'Ver ordem':'Configurar ordem'} <span aria-hidden="true">{expanded?'↑':'↓'}</span></button>{actions}</div></div>{expanded&&<><div className="arrival-team-orders"><ArrivalTeamList color="blue" title={`Time ${blueName}`} order={blueOrder} players={bluePlayers} isAdmin={isAdmin&&editing} onMove={(index:number,direction:-1|1)=>move(setBlueOrder,index,direction)}/><ArrivalTeamList color="yellow" title={`Time ${yellowName}`} order={yellowOrder} players={yellowPlayers} isAdmin={isAdmin&&editing} onMove={(index:number,direction:-1|1)=>move(setYellowOrder,index,direction)}/></div>{error&&<div className="alert error">{error}</div>}</>}</section>
}

function ArrivalTeamList({color,title,order,players,isAdmin,onMove}:any){const byId=Object.fromEntries(players.map((player:Player)=>[player.id,player]));return <section className={`arrival-team-list ${color}`}><h4><i></i>{title}<span>{order.length} jogadores</span></h4><ol>{order.map((id:string,index:number)=>{const player=byId[id];if(!player)return null;return <li key={id}><b>{index+1}</b><PlayerPhoto photoUrl={player.photoUrl} name={player.displayName}/><span><strong>{player.displayName}</strong></span>{isAdmin&&<div><button onClick={()=>onMove(index,-1)} disabled={index===0} aria-label={`Mover ${player.displayName} para cima`}>↑</button><button onClick={()=>onMove(index,1)} disabled={index===order.length-1} aria-label={`Mover ${player.displayName} para baixo`}>↓</button></div>}</li>})}</ol></section>}

function CareerMatchCard({item,isAdmin,section="all",enabled,trackContributions,careerConfig,publicBaseUrl,onConfirm,onEdit,onReorderGoals,onApplyAttendanceBonus,onRemoveAttendanceBonus}:any){
 const {config:brand}=useInstanceBranding(),blueName=brand.teamBlueName,yellowName=brand.teamYellowName;
  const career=item.career;
  const selectionVoting = careerVotingMode(career ? career.config : careerConfig) === "MATCH_SELECTION";
  const [selectionPositions, setSelectionPositions] = useState<Record<string, string>>({});

  const bluePlayers=useMemo(()=>item.snapshot.blue||[],[item.snapshot.blue]),yellowPlayers=useMemo(()=>item.snapshot.yellow||[],[item.snapshot.yellow]);
  const participationBlue=career?.participation?.blue,participationYellow=career?.participation?.yellow;
  const initialBlueIds=useMemo(()=>(participationBlue||bluePlayers).map((player:any)=>String(player.id)),[participationBlue,bluePlayers]),initialYellowIds=useMemo(()=>(participationYellow||yellowPlayers).map((player:any)=>String(player.id)),[participationYellow,yellowPlayers]);
  const [blueScore,setBlueScore]=useState(0),[yellowScore,setYellowScore]=useState(0),[contributions,setContributions]=useState<any[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[qr,setQr]=useState(''),[editingResult,setEditingResult]=useState(false),[savedDraft,setSavedDraft]=useState<any>(null),[draftReady,setDraftReady]=useState(false),[draftStatus,setDraftStatus]=useState(''),[eligiblePlayers,setEligiblePlayers]=useState<Player[]>([...bluePlayers,...yellowPlayers]),[blueParticipantIds,setBlueParticipantIds]=useState<string[]>(initialBlueIds),[yellowParticipantIds,setYellowParticipantIds]=useState<string[]>(initialYellowIds),[applyBonus,setApplyBonus]=useState(false),[bonusReason,setBonusReason]=useState(''),[postBonusReason,setPostBonusReason]=useState('');
  const playersById=Object.fromEntries([...eligiblePlayers,...(participationBlue||[]),...(participationYellow||[])].map((player:any)=>[String(player.id),player])),actualBluePlayers=blueParticipantIds.map(id=>playersById[id]||bluePlayers.find((player:any)=>String(player.id)===id)).filter(Boolean),actualYellowPlayers=yellowParticipantIds.map(id=>playersById[id]||yellowPlayers.find((player:any)=>String(player.id)===id)).filter(Boolean);
  const votingUrl=career&&publicBaseUrl?buildVotingUrl(publicBaseUrl,career.votingToken):'';
  useEffect(()=>{if(votingUrl)QRCode.toDataURL(votingUrl,{width:220,margin:1,color:{dark:'#143f31',light:'#ffffff'}}).then(setQr).catch(()=>setQr(''))},[votingUrl]);
  useEffect(()=>{setBlueParticipantIds(initialBlueIds);setYellowParticipantIds(initialYellowIds)},[item.id,career?.participation?.reviewedAt,initialBlueIds,initialYellowIds]);
  useEffect(()=>{if(!isAdmin||!enabled||career)return;setDraftReady(false);fetch(`/api/career/draft?separationId=${encodeURIComponent(item.id)}`,{cache:'no-store'}).then(async response=>{const payload=await response.json();if(!response.ok)return;const cacheKey=`ppm.match-draft.${item.id}`;let local:any=null;try{local=JSON.parse(localStorage.getItem(cacheKey)||'null')}catch{local=null}const server=payload.draft||{},draft=local&&new Date(local.updatedAt||0).getTime()>new Date(server.updatedAt||0).getTime()?local:server;setSavedDraft(server);setEligiblePlayers(payload.eligiblePlayers||[...bluePlayers,...yellowPlayers]);setBlueScore(Number(draft.blueScore||0));setYellowScore(Number(draft.yellowScore||0));setContributions((draft.contributions||[]).map((goal:any)=>({...goal,assistPlayerId:goal.assistPlayerId||''})));const savedParticipation=draft.participation||payload.participation;if(savedParticipation){setBlueParticipantIds(savedParticipation.blueIds||initialBlueIds);setYellowParticipantIds(savedParticipation.yellowIds||initialYellowIds);setSelectionPositions(savedParticipation.selectionPositions||{})}setDraftReady(true)}).catch(()=>setDraftStatus('Não foi possível carregar o rascunho salvo.'))},[item.id,isAdmin,enabled,career,bluePlayers,yellowPlayers,initialBlueIds,initialYellowIds]);
  useEffect(() => {
    setContributions(current => trackContributions ? resizeGoalList(current, blueScore, yellowScore) : []);
  }, [blueScore, yellowScore, trackContributions]);
  const participation = useMemo(() => ({
    blueIds: blueParticipantIds, yellowIds: yellowParticipantIds,
    ...(selectionVoting ? { selectionPositions: normalizeSelectionPositions(selectionPositions, [...blueParticipantIds, ...yellowParticipantIds]) } : {}),
  }), [blueParticipantIds, yellowParticipantIds, selectionPositions, selectionVoting]);
  useEffect(()=>{if(!draftReady||career||!isAdmin||!enabled)return;const cacheKey=`ppm.match-draft.${item.id}`,snapshot={blueScore,yellowScore,contributions,participation,updatedAt:new Date().toISOString()};try{localStorage.setItem(cacheKey,JSON.stringify(snapshot))}catch{}setDraftStatus('Alterações guardadas neste navegador.');const timer=window.setTimeout(()=>{setDraftStatus('Salvando rascunho…');fetch(`/api/career/draft?separationId=${encodeURIComponent(item.id)}`,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(snapshot)}).then(async response=>{const payload=await response.json();if(!response.ok)throw new Error(payload.error||'Não foi possível salvar o rascunho.');setSavedDraft(payload.draft);try{localStorage.setItem(cacheKey,JSON.stringify(payload.draft))}catch{}setDraftStatus('Rascunho salvo automaticamente no servidor.')}).catch((cause:any)=>setDraftStatus(`Cópia local preservada. ${cause.message}`))},700);return()=>window.clearTimeout(timer)},[draftReady,career,isAdmin,enabled,item.id,blueScore,yellowScore,contributions,participation]);
  const setContribution=(index:number,key:string,value:any)=>setContributions(current=>current.map((goal,goalIndex)=>{if(goalIndex!==index)return goal;if(key==='ownGoal')return {...goal,ownGoal:Boolean(value),scorerPlayerId:'',assistPlayerId:''};return {...goal,[key]:value,...(key==='scorerPlayerId'&&goal.assistPlayerId===value?{assistPlayerId:''}:{})}}));
  function removeContribution(index: number) {
    const goal = contributions[index];
    if (!goal) return;
    setContributions(current => current.filter((_, position) => position !== index));
    if (goal.team === "BLUE") setBlueScore(score => score - 1);
    else setYellowScore(score => score - 1);
  }
  const moveContribution = (index: number, direction: -1 | 1) => {
    setContributions(current => moveGoal(current, index, direction));
  };
  const positionEditor = selectionVoting ? <SelectionPositionEditor players={[...actualBluePlayers, ...actualYellowPlayers]} positions={selectionPositions}
      onChange={(id, position) => setSelectionPositions(current => ({ ...current, [id]: position }))}/> : null;
  const participationChanges=participationChangeSummary(bluePlayers,yellowPlayers,participation);
  async function submit(event:any){event.preventDefault();const detail=participationChanges.noShowNames.length?` ${participationChanges.noShowNames.length} escalado(s) marcado(s) como não participante(s): ${participationChanges.noShowNames.join(', ')}.`:'';if(!confirm(`Confirmar o placar ${blueScore} × ${yellowScore} e a participação efetiva de ${blueParticipantIds.length+yellowParticipantIds.length} jogadores?${detail} O momentum${trackContributions?' e as estatísticas de gols e assistências':''}${applyBonus?`, incluindo +${Number(careerConfig?.attendanceBonusDefaultValue??.1).toFixed(1).replace('.',',')} de bônus especial`:''}, será aplicado imediatamente.`))return;setBusy(true);setError('');try{await onConfirm(item.id,blueScore,yellowScore,contributions,participation,{apply:applyBonus,reason:bonusReason});try{localStorage.removeItem(`ppm.match-draft.${item.id}`)}catch{}}catch(error:any){setError(error.message)}finally{setBusy(false)}}
  async function copy(){await navigator.clipboard.writeText(votingUrl)}
  function whatsapp(){const message=buildWhatsAppVotingMessage({matchTitle:item.matchTitle,votingUrl,closesAt:career.closesAt,siteName:brand.siteName,votingMode:careerVotingMode(career.config)});window.open(buildWhatsAppShareUrl(message),'_blank','noopener,noreferrer')}
  function shareVotingResults(){const players=[...(career.participation?.blue||bluePlayers),...(career.participation?.yellow||yellowPlayers)],names=Object.fromEntries(players.map((player:Player)=>[player.id,player.displayName])),separationUrl=`${String(publicBaseUrl||window.location.origin).replace(/\/$/,"")}/?separation=${encodeURIComponent(item.id)}`,message=buildWhatsAppCareerResultsMessage({matchTitle:item.matchTitle,blueScore:career.blueScore,yellowScore:career.yellowScore,results:career.results,names,separationUrl,siteName:brand.siteName,teamBlueName:blueName,teamYellowName:yellowName});window.open(buildWhatsAppShareUrl(message),'_blank','noopener,noreferrer')}
  function applySavedDraft(){if(!savedDraft)return;setBlueScore(Number(savedDraft.blueScore||0));setYellowScore(Number(savedDraft.yellowScore||0));setContributions((savedDraft.contributions||[]).map((goal:any)=>({...goal,assistPlayerId:goal.assistPlayerId||''})));if(savedDraft.participation){setBlueParticipantIds(savedDraft.participation.blueIds||initialBlueIds);setYellowParticipantIds(savedDraft.participation.yellowIds||initialYellowIds);setSelectionPositions(savedDraft.participation.selectionPositions||{})}setError('')}
  function beginEdit(){
    setBlueScore(Number(career.blueScore));
    setYellowScore(Number(career.yellowScore));
    setContributions((career.contributions||[]).map((goal:any)=>({team:goal.team,scorerPlayerId:goal.scorerPlayerId,assistPlayerId:goal.assistPlayerId||'',ownGoal:Boolean(goal.ownGoal)})));
    setBlueParticipantIds((career.participation?.blue||bluePlayers).map((player:any)=>String(player.id)));
    setYellowParticipantIds((career.participation?.yellow||yellowPlayers).map((player:any)=>String(player.id)));
    setSelectionPositions({});
    setError('');
    setEditingResult(true);
  }
  async function submitEdit(event:any){
    event.preventDefault();
    if(!confirm(`Salvar a correção do placar e da participação efetiva? O momentum e as estatísticas serão recalculados sem duplicar bônus ou ônus. Votos afetados por mudanças de participantes ou de posição serão descartados.`))return;
    setBusy(true);setError('');
    try{await onEdit(career.id,blueScore,yellowScore,contributions,participation);setEditingResult(false)}catch(error:any){setError(error.message)}finally{setBusy(false)}
  }
  if(!career)return <section className={`career-match-card pending ${trackContributions?'with-contributions':''}`}><div><small>MODO CARREIRA</small><h3>Este jogo foi realizado?</h3><p>Confirme o placar e quem realmente participou para aplicar o momentum e abrir a votação dos destaques.{trackContributions?' Informe também o autor de cada gol e, quando houver, da assistência.':''}</p>{isAdmin&&enabled&&trackContributions&&<div className="match-draft-actions"><a className="ghost" href={`/sumula?separationId=${encodeURIComponent(item.id)}`}>Abrir rascunho da súmula ↗</a>{savedDraft?.contributions?.length>0&&<button className="ghost" type="button" onClick={applySavedDraft}>Usar rascunho ({savedDraft.blueScore} × {savedDraft.yellowScore})</button>}{savedDraft?.updatedAt&&<small>Atualizado em {new Date(savedDraft.updatedAt).toLocaleString('pt-BR')}</small>}</div>}</div>{isAdmin?(enabled?<form className="career-confirm-form" onSubmit={submit}><div className="career-score-inputs"><label>{`Time ${blueName}`}<input type="number" min="0" max="99" value={blueScore} onChange={e=>setBlueScore(Number(e.target.value))}/></label><b>×</b><label>{`Time ${yellowName}`}<input type="number" min="0" max="99" value={yellowScore} onChange={e=>setYellowScore(Number(e.target.value))}/></label></div>{trackContributions&&contributions.length>0&&<ContributionEditor contributions={contributions} setContribution={setContribution} onMove={moveContribution} onRemove={removeContribution} bluePlayers={actualBluePlayers} yellowPlayers={actualYellowPlayers} description="Somente participantes efetivos podem receber gols ou assistências."/>}<ParticipationEditor blueLineup={bluePlayers} yellowLineup={yellowPlayers} eligiblePlayers={eligiblePlayers} blueIds={blueParticipantIds} yellowIds={yellowParticipantIds} setBlueIds={setBlueParticipantIds} setYellowIds={setYellowParticipantIds}/>{positionEditor}{careerConfig?.attendanceBonusEnabled&&<label className="match-attendance-bonus"><input type="checkbox" checked={applyBonus} onChange={event=>setApplyBonus(event.target.checked)}/><span><b>Aplicar bônus especial de presença</b><small>+{Number(careerConfig.attendanceBonusDefaultValue??.1).toFixed(1).replace('.',',')} de Momentum para cada participante efetivo, com o peso das votações.</small></span>{applyBonus&&<input type="text" minLength={3} maxLength={160} required value={bonusReason} onChange={event=>setBonusReason(event.target.value)} placeholder="Motivo, por exemplo: partida realizada com chuva e frio"/>}</label>}<span className="draft-autosave-status" role="status">{draftStatus}</span><button className="primary" disabled={busy}>{busy?'Confirmando…':'Confirmar partida'}</button>{error&&<span className="career-error">{error}</span>}</form>:<div className="alert">O Modo Carreira está desativado nas configurações administrativas.</div>):null}</section>;
  if(editingResult)return <CareerResultEditor blueScore={blueScore} yellowScore={yellowScore} setBlueScore={setBlueScore} setYellowScore={setYellowScore} contributions={contributions} setContribution={setContribution} onMove={moveContribution} onRemove={removeContribution} bluePlayers={actualBluePlayers} yellowPlayers={actualYellowPlayers} blueLineup={bluePlayers} yellowLineup={yellowPlayers} eligiblePlayers={eligiblePlayers} blueIds={blueParticipantIds} yellowIds={yellowParticipantIds} setBlueIds={setBlueParticipantIds} setYellowIds={setYellowParticipantIds} trackContributions={trackContributions} positionEditor={positionEditor} busy={busy} error={error} onSubmit={submitEdit} onCancel={()=>{setEditingResult(false);setError('')}}/>;
  const applyPostBonus=async()=>{if(!onApplyAttendanceBonus)return;setBusy(true);setError('');try{await onApplyAttendanceBonus(career.id,postBonusReason);setPostBonusReason('')}catch(error:any){setError(error.message)}finally{setBusy(false)}};
  const removePostBonus=async()=>{if(!onRemoveAttendanceBonus||!confirm('Remover o bônus especial desta partida? O Momentum concedido será estornado de todos os participantes efetivos.'))return;setBusy(true);setError('');try{await onRemoveAttendanceBonus(career.id)}catch(error:any){setError(error.message)}finally{setBusy(false)}};
  const winner=career.winnerTeam==='BLUE'?`Time ${blueName}`:career.winnerTeam==='YELLOW'?`Time ${yellowName}`:'Empate',rules=career.config?{...career.config,__attendanceBonus:career.attendanceBonus,__attendanceBonusEnabled:Boolean(careerConfig?.attendanceBonusEnabled),__attendanceBonusValue:Number(careerConfig?.attendanceBonusDefaultValue??.1),__canApplyAttendanceBonus:Boolean(isAdmin&&item.canCorrectConfirmedTeams&&onApplyAttendanceBonus),__canRemoveAttendanceBonus:Boolean(isAdmin&&item.canCorrectConfirmedTeams&&onRemoveAttendanceBonus),__postBonusReason:postBonusReason,__setPostBonusReason:setPostBonusReason,__applyPostBonus:applyPostBonus,__removePostBonus:removePostBonus,__bonusBusy:busy}:career.config;
  return <section className={`career-match-card confirmed${section === "result" ? " career-match-result" : ""}`}>
    <div className="career-score">
      <div className="career-score-status">
        <small>Placar confirmado</small>
        <strong>{winner}</strong>
      </div>
      <strong className="career-score-board">
        <span className="blue"><span>{blueName}</span><b>{career.blueScore}</b></span>
        <i>×</i>
        <span className="yellow"><span>{yellowName}</span><b>{career.yellowScore}</b></span>
      </strong>
      {isAdmin && <button type="button" className="ghost career-edit-result" onClick={beginEdit}>Editar resultado</button>}
    </div>
    {career.contributions?.length > 0 && <CareerContributions contributions={career.contributions}
      onSave={isAdmin && onReorderGoals ? (previousOrder, goalIds) => onReorderGoals(career.id, previousOrder, goalIds) : undefined}/>}
    <ParticipationSummary blueLineup={bluePlayers} yellowLineup={yellowPlayers} participation={career.participation}/>
    {rules && <CareerRulesSnapshot rules={rules}/>}
    {section !== "result" && <><div className="career-voting-share"><div><small>{career.status==='OPEN'?'VOTAÇÃO ABERTA':'VOTAÇÃO ENCERRADA'}</small><h3>Destaques da partida</h3><p>{career.status==='OPEN'?`Votos aceitos até ${new Date(career.closesAt).toLocaleString('pt-BR')}.`:'Resultado final consolidado; os votos não podem mais ser alterados.'}</p>{career.status==='OPEN'&&<div className="career-link-actions"><button className="ghost" onClick={copy}>Copiar link</button><button className="primary whatsapp-button" onClick={whatsapp}><WhatsAppIcon/>Compartilhar no WhatsApp</button></div>}</div>{career.status==='OPEN'&&qr&&<a href={votingUrl} target="_blank" rel="noreferrer"><img src={qr} alt="QR Code para votação da partida"/><span>Abrir votação</span></a>}</div>{career.status==='CLOSED'&&<CareerPublicResults config={career.config} results={career.results} players={[...(career.participation?.blue||item.snapshot.blue),...(career.participation?.yellow||item.snapshot.yellow)]} onShare={enabled?shareVotingResults:null}/>}</>}
  </section>;
}
function ContributionEditor({contributions,setContribution,onMove,onRemove,bluePlayers,yellowPlayers,description}:any){
  return <div className="contribution-editor"><div className="contribution-head"><b>Gols e assistências</b><small>{description}</small></div>{contributions.map((goal:any,index:number)=>{const teamPlayers=goal.team==='BLUE'?bluePlayers:yellowPlayers,opponentPlayers=goal.team==='BLUE'?yellowPlayers:bluePlayers,scorerPlayers=goal.ownGoal?opponentPlayers:teamPlayers,assistPlayers=teamPlayers.filter((player:Player)=>player.id!==goal.scorerPlayerId),teamNumber=contributions.slice(0,index+1).filter((item:any)=>item.team===goal.team).length;return <div className={`contribution-row ${goal.team.toLowerCase()} ${goal.ownGoal?'own-goal':''}`} key={`${goal.team}-${teamNumber}`}><div className="goal-editor-heading"><strong>{goal.team==='BLUE'?'🔵':'🟡'} Gol {teamNumber}{goal.ownGoal&&<em>GC</em>}</strong><GoalOrderButtons index={index} count={contributions.length}
    onMove={direction => onMove(index, direction)} onRemove={() => onRemove(index)}/></div><label className="own-goal-check"><input type="checkbox" checked={Boolean(goal.ownGoal)} onChange={event=>setContribution(index,'ownGoal',event.target.checked)}/> GC (Gol Contra)</label><div className="contribution-field"><span>{goal.ownGoal?'Jogador que marcou contra':'Autor'}</span><PlayerPhotoSelect label={goal.ownGoal?'Jogador que marcou contra':'Autor do gol'} value={goal.scorerPlayerId} players={scorerPlayers} onChange={value=>setContribution(index,'scorerPlayerId',value)} emptyLabel="Selecionar jogador"/></div><div className="contribution-field"><span>Assistência</span><PlayerPhotoSelect label="Assistência" value={goal.assistPlayerId} players={goal.ownGoal?[]:assistPlayers} onChange={value=>setContribution(index,'assistPlayerId',value)} emptyLabel={goal.ownGoal?'Não se aplica':'Sem assistência'} disabled={goal.ownGoal}/></div></div>})}</div>;
}
function CareerResultEditor({blueScore,yellowScore,setBlueScore,setYellowScore,contributions,setContribution,onMove,onRemove,bluePlayers,yellowPlayers,blueLineup,yellowLineup,eligiblePlayers,blueIds,yellowIds,setBlueIds,setYellowIds,trackContributions,positionEditor,busy,error,onSubmit,onCancel}:any){
  const {config:brand}=useInstanceBranding(),blueName=brand.teamBlueName,yellowName=brand.teamYellowName;
  return <section className="career-match-card career-result-editor">
    <div className="career-result-editor-head">
      <div><small>CORREÇÃO ADMINISTRATIVA</small><h3>Editar resultado da partida</h3><p>Corrija o placar, a participação efetiva e, quando habilitado, os autores dos gols e assistências. Votos que envolvam alguém removido serão descartados.</p></div>
    </div>
    <form className="career-confirm-form" onSubmit={onSubmit}>
      <div className="career-score-inputs"><label>{`Time ${blueName}`}<input type="number" min="0" max="99" value={blueScore} onChange={event=>setBlueScore(Number(event.target.value))}/></label><b>×</b><label>{`Time ${yellowName}`}<input type="number" min="0" max="99" value={yellowScore} onChange={event=>setYellowScore(Number(event.target.value))}/></label></div>
      <ParticipationEditor blueLineup={blueLineup} yellowLineup={yellowLineup} eligiblePlayers={eligiblePlayers} blueIds={blueIds} yellowIds={yellowIds} setBlueIds={setBlueIds} setYellowIds={setYellowIds}/>
      {positionEditor}
      {trackContributions&&contributions.length>0&&<ContributionEditor contributions={contributions} setContribution={setContribution} onMove={onMove} onRemove={onRemove} bluePlayers={bluePlayers} yellowPlayers={yellowPlayers} description="A quantidade de registros acompanha o placar. Assistência é opcional; marque GC para gol contra."/>}
      <div className="career-result-edit-actions"><button className="ghost" type="button" onClick={onCancel} disabled={busy}>Cancelar</button><button className="primary" disabled={busy}>{busy?'Salvando…':'Salvar correções'}</button></div>
      {error&&<span className="career-error">{error}</span>}
    </form>
  </section>
}
function SelectionPositionEditor({ players, positions, onChange }: {
  players: (Player & { selectionPosition?: string })[]; positions: Record<string, string>; onChange: (id: string, position: string) => void;
}) {
  return <details className="match-selection-positions">
    <summary>Revisar posições para a votação</summary>
    <p>Se alguém jogou fora da posição habitual, ajuste a função que exerceu nesta partida.</p>
    {players.map(player => <label key={player.id}><span>{player.displayName}</span>
      <select aria-label={`Posição de ${player.displayName}`} value={positions[player.id] || player.selectionPosition || player.primaryPosition || ""} onChange={event => onChange(player.id, event.target.value)}>
        <option value="" disabled>Escolher posição</option>
        {matchSelectionFormation.map(({ position }) => <option key={position} value={position}>{position}</option>)}
      </select></label>)}
  </details>;
}

function ParticipationEditor({blueLineup,yellowLineup,eligiblePlayers,blueIds,yellowIds,setBlueIds,setYellowIds}:any){
  const {config:brand}=useInstanceBranding(),selected=new Set([...blueIds,...yellowIds]),byId=Object.fromEntries(eligiblePlayers.map((player:any)=>[String(player.id),player])),lineupIds=new Set([...blueLineup,...yellowLineup].map((player:any)=>String(player.id))),available=eligiblePlayers.filter((player:any)=>!selected.has(String(player.id)));
  const toggle=(id:string,team:"BLUE"|"YELLOW",played:boolean)=>{const own=team==="BLUE"?blueIds:yellowIds,other=team==="BLUE"?yellowIds:blueIds,setOwn=team==="BLUE"?setBlueIds:setYellowIds,setOther=team==="BLUE"?setYellowIds:setBlueIds;setOther(other.filter((value:string)=>value!==id));setOwn(played?[...own.filter((value:string)=>value!==id),id]:own.filter((value:string)=>value!==id))};
  const team=(label:string,color:string,lineup:any[],ids:string[],side:"BLUE"|"YELLOW")=>{const manual=ids.filter(id=>!lineupIds.has(id)),options=available.map((player:any)=>({...player,description:`${player.primaryPosition||'Posição não informada'}${player.secondaryPosition?` · ${player.secondaryPosition}`:''}`}));return <section className={`participation-team ${color}`}><h5>Time {label}<span>{ids.length} jogaram</span></h5><div>{lineup.map((player:any)=><label key={player.id} className={ids.includes(String(player.id))?'played':'no-show'}><input type="checkbox" checked={ids.includes(String(player.id))} onChange={event=>toggle(String(player.id),side,event.target.checked)}/><span><b>{player.displayName}</b><small>{ids.includes(String(player.id))?'Jogou':'Não jogou'}</small></span></label>)}{manual.map(id=>{const player=byId[id];return player?<div className="manual-participant" key={id}><span><b>{player.displayName}</b><small>Adicionado à participação</small></span><button type="button" onClick={()=>toggle(id,side,false)} aria-label={`Remover ${player.displayName}`}>×</button></div>:null})}</div><div className="participant-add"><span>Adicionar quem jogou de última hora</span><PlayerPhotoSelect label={`Adicionar participante ao time ${label}`} value="" players={options} onChange={playerId=>{if(playerId)toggle(playerId,side,true)}} emptyLabel="Selecione um jogador"/></div></section>};
  return <fieldset className="participation-editor"><legend>Participação efetiva</legend><p>Confirme quem realmente entrou em campo. Somente esses jogadores recebem resultado, estatísticas e acesso à votação.</p><div>{team(brand.teamBlueName,"blue",blueLineup,blueIds,"BLUE")}{team(brand.teamYellowName,"yellow",yellowLineup,yellowIds,"YELLOW")}</div></fieldset>
}
function participationChangeSummary(blueLineup:any[],yellowLineup:any[],participation:{blueIds:string[];yellowIds:string[]}){const actual=new Set([...participation.blueIds,...participation.yellowIds]),lineup=[...blueLineup,...yellowLineup];return{noShowNames:lineup.filter(player=>!actual.has(String(player.id))).map(player=>player.displayName),addedCount:[...actual].filter(id=>!lineup.some(player=>String(player.id)===id)).length}}
function ParticipationSummary({blueLineup,yellowLineup,participation}:any){if(!participation)return <div className="participation-summary legacy"><b>Participação presumida pela escalação</b><span>Este é um resultado anterior ao registro de participação efetiva.</span></div>;const summary=participationChangeSummary(blueLineup,yellowLineup,{blueIds:(participation.blue||[]).map((player:any)=>String(player.id)),yellowIds:(participation.yellow||[]).map((player:any)=>String(player.id))}),played=(participation.blue||[]).length+(participation.yellow||[]).length;return <div className={`participation-summary ${summary.noShowNames.length?'has-no-shows':''}`}><b>{played} participantes efetivos</b><span>{summary.noShowNames.length?`${summary.noShowNames.join(', ')} não participou${summary.noShowNames.length===1?'':'aram'} e não recebeu resultado ou estatísticas.`:'Todos os jogadores escalados participaram.'}{summary.addedCount?` ${summary.addedCount} jogador${summary.addedCount===1?' foi adicionado':'es foram adicionados'} no fechamento.`:''}</span></div>}
function signed(value:number,digits=1){return `${value>0?'+':''}${Number(value).toLocaleString('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits})}`}
function CareerRulesSnapshot({rules}:any){
 const value=(key:string,fallback:number)=>Number.isFinite(Number(rules?.[key]))?Number(rules[key]):fallback,decimal=(number:number,digits=1)=>number.toLocaleString('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits}),percent=(number:number)=>`${decimal(number*100,number*100%1?1:0)}%`,resultMultiplier=value('resultMomentumMultiplier',1),votingMultiplier=value('momentumMultiplier',1),winnerBonus=value('winnerBonus',.1),motmFirst=value('motmFirst',.3),selectionVoting=careerVotingMode(rules)==='MATCH_SELECTION',selectionBonus=value('matchSelectionBonus',.1),bonus=rules.__attendanceBonus;
 return <section className="career-rules-snapshot"><header><div><small>CONFIGURAÇÃO HISTÓRICA</small><h3>Como o Momentum foi configurado</h3></div><p>Os pontos abaixo formam saldos de Momentum separados. Cada multiplicador atua somente sobre seu saldo; a contribuição calculada é então somada ao OVR-base.</p></header><div className="career-rule-weights"><article><small>MOMENTUM DE RESULTADOS</small><b>{decimal(resultMultiplier)}×</b><span>{percent(resultMultiplier)} do saldo de vitórias e derrotas</span></article><article><small>MOMENTUM DE VOTAÇÕES</small><b>{decimal(votingMultiplier)}×</b><span>{percent(votingMultiplier)} do saldo obtido nas votações e bônus especiais</span></article></div><p className="career-rule-example"><b>Exemplo:</b> vitória {signed(winnerBonus)} × {decimal(resultMultiplier)} = {signed(winnerBonus*resultMultiplier,2)} no OVR; {selectionVoting?'eleito para a Seleção da partida':'1º no Man of the Match'} {signed(selectionVoting?selectionBonus:motmFirst,selectionVoting?2:1)} × {decimal(votingMultiplier)} = {signed((selectionVoting?selectionBonus:motmFirst)*votingMultiplier,2)} no OVR.</p><small className="career-rule-points-label">PONTOS BRUTOS DE MOMENTUM</small><div className="career-rule-points"><article><b>Resultado da partida</b><span>Vitória <strong>{signed(winnerBonus)}</strong></span><span>Empate <strong>0,0</strong></span><span>Derrota <strong>{signed(value('loserPenalty',-.1))}</strong></span></article>{selectionVoting?<article><b>Seleção da partida</b><span>Por jogador eleito <strong>{signed(selectionBonus,2)}</strong></span></article>:<><article><b>Man of the Match</b><span>1º <strong>{signed(motmFirst)}</strong></span><span>2º <strong>{signed(value('motmSecond',.2))}</strong></span><span>3º <strong>{signed(value('motmThird',.1))}</strong></span></article><article><b>Flop of the Match</b><span>1º <strong>{signed(value('dotmFirst',-.3))}</strong></span><span>2º <strong>{signed(value('dotmSecond',-.2))}</strong></span><span>3º <strong>{signed(value('dotmThird',-.1))}</strong></span></article><article><b>Reconhecimentos</b><span>Parceiro <strong>{signed(value('partnerAward',.1))}</strong></span><span>Fair Play <strong>{signed(value('fairPlayAward',.1))}</strong></span><span>Defesa <strong>{signed(value('defenseAward',.1))}</strong></span></article></>}</div>{bonus?<div className="attendance-bonus-summary"><b>✨ Bônus especial aplicado: {signed(Number(bonus.value||0))}</b><span>{bonus.reason} · usa o multiplicador das votações.</span>{rules.__canRemoveAttendanceBonus&&<button type="button" className="ghost" disabled={rules.__bonusBusy} onClick={rules.__removePostBonus}>{rules.__bonusBusy?'Removendo…':'Remover bônus'}</button>}</div>:rules.__attendanceBonusEnabled&&rules.__canApplyAttendanceBonus?<div className="attendance-bonus-actions"><input type="text" minLength={3} maxLength={160} value={rules.__postBonusReason} onChange={(event:any)=>rules.__setPostBonusReason(event.target.value)} placeholder="Motivo do bônus para a última partida"/><button type="button" className="ghost" disabled={rules.__bonusBusy||String(rules.__postBonusReason||'').trim().length<3} onClick={rules.__applyPostBonus}>{rules.__bonusBusy?'Aplicando…':`Aplicar ${signed(rules.__attendanceBonusValue)} aos participantes`}</button></div>:null}</section>
}
type ConfirmedGoal = { id: string; team: "BLUE" | "YELLOW"; ownGoal: boolean; scorerName: string; assistName?: string | null };

function CareerContributions({ contributions, onSave }: {
  contributions: ConfirmedGoal[];
  onSave?: (previousOrder: string[], goalIds: string[]) => Promise<void>;
}) {
  const { config: brand } = useInstanceBranding();
  const [draft, setDraft] = useState<{ previousOrder: string[]; goals: ConfirmedGoal[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const goals = draft?.goals ?? contributions;
  const canReorder = onSave && contributions.length > 1 && contributions.every(goal => goal.id);
  const changed = draft?.goals.some((goal, index) => goal.id !== draft.previousOrder[index]);

  async function save() {
    if (!draft || !onSave || !changed) return;
    setBusy(true);
    setError("");
    try {
      await onSave(draft.previousOrder, draft.goals.map(goal => goal.id));
      setDraft(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a ordem dos gols.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="career-contribution-summary goal-order-summary">
    <div className="goal-order-heading">
      <h4>Gols da partida</h4>
      {canReorder && !draft && <button className="ghost" type="button"
        onClick={() => setDraft({ previousOrder: contributions.map(goal => goal.id), goals: contributions })}>Reordenar gols</button>}
    </div>
    <div>{goals.map((goal, index) => <div className="goal-order-entry" key={goal.id || index}>
      <span className={`goal-${goal.team.toLowerCase()} ${goal.ownGoal ? "own-goal" : ""}`}>
        <i>Time {goal.team === "BLUE" ? brand.teamBlueName : brand.teamYellowName}</i>
        {goal.ownGoal ? <><b>GC</b><strong>{goal.scorerName}</strong></> : <><strong>{goal.scorerName}</strong>
          {goal.assistName ? <small><em>Assistência</em>{goal.assistName}</small> : <small className="no-assist">Sem assistência</small>}</>}
      </span>
      {draft && <GoalOrderButtons index={index} count={goals.length} disabled={busy} onMove={direction => {
        setDraft(current => current && { ...current, goals: moveGoal(current.goals, index, direction) });
      }}/>}
    </div>)}</div>
    {draft && <div className="goal-order-actions">
      <button className="ghost" type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancelar</button>
      <button className="primary" type="button" disabled={busy || !changed} onClick={save}>{busy ? "Salvando…" : "Salvar ordem"}</button>
    </div>}
    {error && <p className="career-error" role="alert">{error}</p>}
  </div>;
}
function CareerPublicResults({config,results,players,onShare}:any){const names=Object.fromEntries(players.map((player:any)=>[player.id,player.displayName])),podium=(title:string,entries:any[])=><div><h4>{title}</h4>{entries.map(entry=><span key={entry.playerId}><b>{entry.place}º</b><em>{names[entry.playerId]||'Jogador'}</em><strong>{entry.momentum>0?'+':''}{Number(entry.momentum).toFixed(1)}</strong></span>)}</div>,recognition=(icon:string,title:string,entries:any[])=>(entries||[])[0]?<article className="career-recognition-result"><i>{icon}</i><span><small>{title}</small><b>{names[entries[0].playerId]||'Jogador'}</b></span><strong>+{Number(entries[0].momentum).toFixed(1)}</strong></article>:null;return <div className={`career-public-results ${!results?.voteCount?'no-votes':''}`}><header className="career-results-share"><div><h4>Resultado final da votação</h4><p>{results?.voteCount?`${results.voteCount} voto${results.voteCount===1?'':'s'} contabilizado${results.voteCount===1?'':'s'}.`:'A votação foi encerrada sem votos válidos.'}</p></div>{onShare&&<button className="primary whatsapp-button" onClick={onShare}><WhatsAppIcon/><span>Compartilhar resultado no WhatsApp</span></button>}</header>{Boolean(results?.voteCount)&&(careerVotingMode(config)==='MATCH_SELECTION'?<MatchSelectionResultField entries={results.matchSelection||[]} players={players} formation={config.matchSelectionFormation}/>:<>{podium('Man of the Match',results.motm||[])}{podium('Flop of the Match',results.dotm||[])}<section className="career-recognition-results">{recognition('🤝','Parceiro da rodada',results.partner)}{recognition('🟢','Fair Play',results.fairPlay)}{recognition('🧤','Defesa da rodada',results.defense)}</section></>)}</div>}

export function resultConfig(result: any) {
  const legacySnapshot = result?.markingWeight == null && result?.speedWeight != null && result?.skillWeight != null;
  const expanded=result?.ratingSystemVersion===2||result?.tacticalIntelligenceWeight!=null;
  if(!expanded)return {speedWeight:result?.speedWeight??.6,skillWeight:result?.skillWeight??.4,markingWeight:result?.markingWeight??(legacySnapshot?0:.2),ratingSystemVersion:1,resultMomentumMultiplier:result?.resultMomentumMultiplier??1,momentumMultiplier:result?.momentumMultiplier??1,maximumPositionDifference:result?.maximumPositionDifference??1,protectedTopPlayersPercentage:result?.protectedTopPlayersPercentage??.25,algorithmAttempts:result?.algorithmAttempts??2500};
  return { ...defaultConfig, ...result, ratingSystemVersion:2 };
}

function TeamGrid({ result, onPlayer, onMove }: any) {
  const { config: brand } = useInstanceBranding(), blueName = brand.teamBlueName, yellowName = brand.teamYellowName;
  const scoringConfig = resultConfig(result);
  return <div className="teams"><Team color="blue" title={`Time ${blueName}`} players={result.blue} metrics={result.blueMetrics} baseMetrics={result.blueBaseMetrics} extraId={result.extraId} scoringConfig={scoringConfig} onPlayer={onPlayer} onMove={onMove ? (id: string) => onMove(id, "blue") : undefined} /><Team color="yellow" title={`Time ${yellowName}`} players={result.yellow} metrics={result.yellowMetrics} baseMetrics={result.yellowBaseMetrics} extraId={result.extraId} scoringConfig={scoringConfig} onPlayer={onPlayer} onMove={onMove ? (id: string) => onMove(id, "yellow") : undefined} /></div>;
}

function BalanceBadge({ rating }: { rating: string }) { return <div className={`balance ${rating?.startsWith("Excelente") ? "great" : ""}`}><span>●</span><div><small>INDICADOR</small><b>{rating}</b></div></div>; }
function BalanceMetrics({ delta, extraId }: any) {
  const {config:brand}=useInstanceBranding(),blueName=brand.teamBlueName,yellowName=brand.teamYellowName,usesBaseTeams=Boolean(extraId||delta?.baseTeams),side=(key:string,value:any)=>Number(value)===0?'EVEN':delta?.advantage?.[key];
  const hasMidfieldProfiles=delta?.defensiveMidfielders!=null||delta?.centralMidfielders!=null||delta?.offensiveMidfielders!=null;
  return <div className="metrics"><h3>Diferenças entre os times</h3>{usesBaseTeams&&<p className="base-team-note">Os atributos e a pontuação comparam times-base do mesmo tamanho. O jogador adicional aparece separado.</p>}<div>
    <Metric label="Jogadores" value={delta?.players ?? 0} side={side('players',delta?.players)} blueName={blueName} yellowName={yellowName}/>
    <Metric label="Defensores" value={delta?.defenders ?? 0} side={side('defenders',delta?.defenders)} blueName={blueName} yellowName={yellowName}/>
    <Metric label="Meio-campistas" value={delta?.midfielders ?? 0} side={side('midfielders',delta?.midfielders)} blueName={blueName} yellowName={yellowName}/>
    <Metric label="Atacantes" value={delta?.attackers ?? 0} side={side('attackers',delta?.attackers)} blueName={blueName} yellowName={yellowName}/>
    {hasMidfieldProfiles&&<><Metric label="Meias defensivos" value={delta?.defensiveMidfielders ?? 0} side={side('defensiveMidfielders',delta?.defensiveMidfielders)} blueName={blueName} yellowName={yellowName} help="Meio-campistas com Defesa como posição secundária. O algoritmo evita concentrar esse perfil em apenas um time."/><Metric label="Meias centrais" value={delta?.centralMidfielders ?? 0} side={side('centralMidfielders',delta?.centralMidfielders)} blueName={blueName} yellowName={yellowName}/><Metric label="Meias ofensivos" value={delta?.offensiveMidfielders ?? 0} side={side('offensiveMidfielders',delta?.offensiveMidfielders)} blueName={blueName} yellowName={yellowName}/></>}
    <Metric label="Físico / Pos." value={(delta?.speed ?? 0).toFixed(1)} side={side('speed',(delta?.speed??0).toFixed(1))} blueName={blueName} yellowName={yellowName}/><Metric label="Técnica / Def." value={(delta?.skill ?? 0).toFixed(1)} side={side('skill',(delta?.skill??0).toFixed(1))} blueName={blueName} yellowName={yellowName}/><Metric label="Marcação / Pés" value={(delta?.marking ?? 0).toFixed(1)} side={side('marking',(delta?.marking??0).toFixed(1))} blueName={blueName} yellowName={yellowName}/><Metric label="Tática / Segurança" value={(delta?.tacticalIntelligence ?? 0).toFixed(1)} side={side('tacticalIntelligence',(delta?.tacticalIntelligence??0).toFixed(1))} blueName={blueName} yellowName={yellowName}/><Metric label="Comp. / Liderança" value={(delta?.competitiveness ?? 0).toFixed(1)} side={side('competitiveness',(delta?.competitiveness??0).toFixed(1))} blueName={blueName} yellowName={yellowName}/><Metric label="Momentum" value={(delta?.momentum ?? 0).toFixed(1)} side={side('momentum',(delta?.momentum??0).toFixed(1))} blueName={blueName} yellowName={yellowName} help="Diferença entre os saldos de momentum de resultados e votações usados no overall dos jogadores."/>{delta?.historicalLearning!=null&&<Metric label="Histórico observado" value={Number(delta.historicalLearning).toFixed(2)} side={side('historicalLearning',Number(delta.historicalLearning).toFixed(2))} blueName={blueName} yellowName={yellowName} help="Diferença do ajuste histórico interno que considera resultados, saldo de gols, gols, assistências, avaliações e desempenho recente. Esse índice não altera o OVR exibido."/>}<Metric label="Pontuação" value={(delta?.score ?? 0).toFixed(2)} side={side('score',(delta?.score??0).toFixed(2))} blueName={blueName} yellowName={yellowName} help={usesBaseTeams?"Diferença entre as somas dos overalls dos dois times-base, sem o jogador adicional.":"Diferença entre as somas dos overalls dos dois times. Quanto mais próximo de zero, mais equilibradas estão as pontuações."}/>
  </div></div>;
}

function Team({ color, title, players, metrics, baseMetrics, extraId, scoringConfig, onPlayer, onMove }: any) { const {config:brand}=useInstanceBranding(),averageMetrics=baseMetrics||metrics,scoreChipStyle={backgroundColor:brand.managementButtonColor,color:contrastTextColor(brand.managementButtonColor)};return <article className={`team ${color}`}><div className="team-head"><div><span className="shirt" aria-hidden="true"></span><h3>{title}</h3></div><b>{players.length} jogadores</b></div><div className="team-summary"><span>DEF <b>{metrics?.positions.Defesa || 0}</b></span><span>MEI <b>{metrics?.positions["Meio-campo"] || 0}</b></span><span>ATA <b>{metrics?.positions.Ataque || 0}</b></span><span>{baseMetrics?'MÉDIA BASE':'MÉDIA'} <b>{averageMetrics?.scoreAvg?.toFixed(2) || "—"}</b></span></div>{players.map((player: Player) => <div className={player.id===extraId?'team-player additional':'team-player'} key={player.id}><button onClick={() => onPlayer(player)}><PlayerAvatar player={player} /><div><b>{player.displayName}</b><small>{player.primaryPosition}{player.secondaryPosition?` / ${player.secondaryPosition}`:""}{player.id === extraId ? " · Jogador adicional" : ""}</small></div></button><span className="team-player-score" style={scoreChipStyle}>{score(player, scoringConfig).toFixed(1)}</span>{onMove && <button className="swap" title="Mover para o outro time" onClick={() => onMove(player.id)}>⇄</button>}</div>)}</article>; }

function PlayerAvatar({ player, name }: { player?: Player; name?: string }) { const label = player?.displayName || name || "Jogador"; return <PlayerPhoto photoUrl={player?.photoUrl} name={label} />; }

function CardDisciplineHelp({id,label,text}:{id:string;label:string;text:string}){
  return <span className="help-tip card-stat-help"><button type="button" aria-label={`Ver explicação de ${label}`} aria-describedby={id}>?</button><span id={id} role="tooltip">{text}</span></span>;
}

export function PlayerDetail({ player, config, onClose }: any) {
  const [showOverallBreakdown,setShowOverallBreakdown]=useState(false);
  const type=playerTypeLabel(player.type);
  const goalkeeper=player.type==="goalkeeper"||player.primaryPosition==="Goleiro";
  const overall=score(player,config),tier=playerCardTier(overall,config ?? false);
  const stats=goalkeeper?[{label:"DEFESAS",value:player.skill,help:"Reflexo, tempo de reação, defesas à queima-roupa e consistência."},{label:"POSICIONAMENTO",value:player.goalkeeperPositioning??player.speed??3,help:"Leitura da jogada, colocação no gol, saída do gol e cobertura de ângulos."},{label:"JOGO COM OS PÉS",value:player.goalExit??player.marking??3,help:"Qualidade na reposição, passes curtos e lançamentos, participação na saída de bola."},{label:"SEGURANÇA",value:player.goalkeeperSafety??3,help:"Firmeza nas defesas, retenção da bola, saídas em cruzamentos e baixo índice de falhas."},{label:"LIDERANÇA",value:player.goalkeeperLeadership??3,help:"Organização da defesa, orientação aos companheiros e comando da linha defensiva."}]:[{label:"FÍSICO",value:player.speed,help:"Fôlego, velocidade e intensidade durante toda a partida."},{label:"TÉCNICA",value:player.skill,help:"Passe, domínio, drible, finalização e qualidade geral com a bola."},{label:"MARCAÇÃO",value:player.marking??3,help:"Desarme, posicionamento defensivo e recomposição."},{label:"INTELIGÊNCIA TÁTICA",value:player.tacticalIntelligence??3,help:"Ocupação de espaços, movimentação, leitura de jogo e tomada de decisão."},{label:"COMPETITIVIDADE",value:player.competitiveness??3,help:"Entrega, raça, disputa de bolas e comprometimento."}];
  const careerStats=player.careerStats??{games:0,wins:0,losses:0,goals:0,assists:0},evolution=Number(player.careerRatingAdjustment??0),momentum=Number(player.momentum??0),momentumClass=momentum>0?"positive":momentum<0?"negative":"neutral";
  return <div className="modal-back" onClick={onClose}><div className={`player-detail-shell${showOverallBreakdown?' breakdown-open':''}`} onClick={event=>event.stopPropagation()}><div className={`player-card-modal tier-${tier}`}><button className="close" onClick={onClose} aria-label="Fechar detalhes">×</button><div className="player-card"><div className="card-top"><div className="card-side-metrics"><div className="overall"><strong>{overall.toFixed(1)}</strong><span className="card-overall-label">OVERALL</span>{config?.cardTiersEnabled&&<em className="player-tier-badge">{playerCardTierLabel(tier)}</em>}</div><div className="card-evolution-highlight"><b>{evolution>0?'+':''}{evolution.toFixed(1)}</b><small className="card-featured-rating-label"><span>EVOLUÇÃO</span><CardDisciplineHelp id={`card-evolution-${player.id}`} label="Evolução" text={PLAYER_RATING_HELP.evolution}/></small></div></div><div className="card-photo"><PlayerPhoto photoUrl={player.photoUrl} name={player.displayName} large /></div></div><div className="card-identity"><h2>{player.displayName}</h2>{player.fullName!==player.displayName&&<p>{player.fullName}</p>}</div><div className={`card-role${player.secondaryPosition?' has-secondary':''}`}><span><small>TIPO</small><b>{type}</b></span><span><small>POSIÇÃO PRINCIPAL</small><b>{player.primaryPosition}</b></span>{player.secondaryPosition&&<span><small>POSIÇÃO SECUNDÁRIA</small><b>{player.secondaryPosition}</b></span>}</div><div className="card-stats">{stats.map((stat,index)=><span key={stat.label}><b>{Number(stat.value).toFixed(1)}</b><small className="card-stat-label"><span>{stat.label}</span><CardDisciplineHelp id={`card-discipline-${player.id}-${index}`} label={stat.label} text={stat.help}/></small></span>)}<span className={`momentum-stat ${momentumClass}`}><b>{momentum>0?'+':''}{momentum.toFixed(1)}</b><small className="card-stat-label"><span>MOMENTUM ACUMULADO</span><CardDisciplineHelp id={`card-momentum-${player.id}`} label="Momentum" text={PLAYER_RATING_HELP.momentum}/></small><MomentumImpactTrigger player={player} config={config} onOpen={()=>setShowOverallBreakdown(true)}/></span></div><div className={`card-career-stats ${config?.showContributions?'with-contributions':''}`} aria-label="Estatísticas de partidas confirmadas"><span><b>{careerStats.games}</b><small>JOGOS</small></span><span className="wins"><b>{careerStats.wins}</b><small>VITÓRIAS</small></span><span className="losses"><b>{careerStats.losses}</b><small>DERROTAS</small></span>{config?.showContributions&&<><span className="goals"><b>{careerStats.goals??0}</b><small>GOLS</small></span><span className="assists"><b>{careerStats.assists??0}</b><small>ASSISTÊNCIAS</small></span></>}</div>{player.notes&&<blockquote>{player.notes}</blockquote>}</div></div>{showOverallBreakdown&&<OverallBreakdown player={player} config={config} onClose={()=>setShowOverallBreakdown(false)} className="public-overall-breakdown"/>}</div></div>;
}

function Metric({label,value,side,blueName,yellowName,help}:{label:string;value:any;side?:string;blueName?:string;yellowName?:string;help?:string}) { const sideLabel=side==='BLUE'?`Time ${blueName}`:side==='YELLOW'?`Time ${yellowName}`:side==='EVEN'?'Sem diferença':'';return <span className="balance-metric"><small>{label}{help&&<MetricHelp text={help}/>}</small><b>{value}</b>{sideLabel&&<em className={side==='BLUE'?'blue':side==='YELLOW'?'yellow':'even'}>{sideLabel}</em>}</span>; }
function MetricHelp({text}:{text:string}) { return <span className="metric-help"><button type="button" aria-label="Ver explicação">?</button><span role="tooltip">{text}</span></span>; }
