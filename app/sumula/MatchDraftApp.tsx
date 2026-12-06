"use client";

import { useEffect, useMemo, useState } from "react";
import { PlayerPhotoSelect } from "../components/PlayerPhotoSelect";
import { moveGoal } from "../../lib/goal-order";
import { GoalOrderButtons } from "../components/GoalOrderButtons";
import { BrandedLoading } from "../components/BrandedLoading";
import { useInstanceBranding } from "../InstanceBranding";

type Team = "BLUE" | "YELLOW";
type Goal = { team: Team; scorerPlayerId: string; assistPlayerId: string; ownGoal: boolean };

export default function MatchDraftApp() {
  const { config: brand } = useInstanceBranding();
  const separationId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("separationId") || "" : "";
  const [data,setData]=useState<any>(null),[goals,setGoals]=useState<Goal[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[dirty,setDirty]=useState(false),[ready,setReady]=useState(false),[autoStatus,setAutoStatus]=useState("");
  const scores=useMemo(()=>({blue:goals.filter(goal=>goal.team==="BLUE").length,yellow:goals.filter(goal=>goal.team==="YELLOW").length}),[goals]);
  useEffect(()=>{const load=async()=>{const response=await fetch(`/api/career/draft?separationId=${encodeURIComponent(separationId)}`,{cache:"no-store"}),payload=await response.json();if(!response.ok)throw new Error(payload.error||"Não foi possível carregar o rascunho.");let local:any=null;try{local=JSON.parse(localStorage.getItem(`ppm.match-draft.${separationId}`)||"null")}catch{local=null}const server=payload.draft||{},draft=local&&new Date(local.updatedAt||0).getTime()>new Date(server.updatedAt||0).getTime()?local:server;setData({...payload,draft});setGoals((draft.contributions||[]).map((goal:any)=>({...goal,assistPlayerId:goal.assistPlayerId||""})));setDirty(false);setReady(true)};load().catch(error=>setError(error.message))},[separationId]);
  const players=(team:Team)=>team==="BLUE"?data.players.blue:data.players.yellow;
  const addGoal=(team:Team)=>{setGoals(current=>[...current,{team,scorerPlayerId:"",assistPlayerId:"",ownGoal:false}]);setDirty(true);setMessage("")};
  const updateGoal=(index:number,key:keyof Goal,value:any)=>{setGoals(current=>current.map((goal,goalIndex)=>{if(goalIndex!==index)return goal;if(key==="ownGoal")return{...goal,ownGoal:Boolean(value),scorerPlayerId:"",assistPlayerId:""};const next={...goal,[key]:value};if(key==="scorerPlayerId"&&next.assistPlayerId===value)next.assistPlayerId="";return next}));setDirty(true);setMessage("")};
  function reorderGoal(index: number, direction: -1 | 1) {
    setGoals(current => moveGoal(current, index, direction));
    setDirty(true);
    setMessage("");
  }
  const removeGoal=(index:number)=>{setGoals(current=>current.filter((_,goalIndex)=>goalIndex!==index));setDirty(true);setMessage("")};
  const snapshot=useMemo(()=>({contributions:goals,blueScore:scores.blue,yellowScore:scores.yellow,participation:{blueIds:data?.participation?.blueIds||[],yellowIds:data?.participation?.yellowIds||[]}}),[goals,scores.blue,scores.yellow,data?.participation?.blueIds,data?.participation?.yellowIds]);
  useEffect(()=>{if(!ready||!data?.enabled||!data?.trackContributions||data?.officialResultConfirmed)return;const local={...snapshot,updatedAt:new Date().toISOString()};try{localStorage.setItem(`ppm.match-draft.${separationId}`,JSON.stringify(local))}catch{}setAutoStatus("Alterações guardadas neste navegador.");const timer=window.setTimeout(async()=>{setAutoStatus("Salvando rascunho…");try{const response=await fetch(`/api/career/draft?separationId=${encodeURIComponent(separationId)}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(snapshot)}),payload=await response.json();if(!response.ok)throw new Error(payload.error||"Não foi possível salvar o rascunho.");setData((current:any)=>({...current,draft:payload.draft}));try{localStorage.setItem(`ppm.match-draft.${separationId}`,JSON.stringify(payload.draft))}catch{}setDirty(false);setAutoStatus("Rascunho salvo automaticamente no servidor.")}catch(cause:any){setAutoStatus(`Cópia local preservada. ${cause.message}`)}},700);return()=>window.clearTimeout(timer)},[ready,data?.enabled,data?.trackContributions,data?.officialResultConfirmed,separationId,snapshot]);
  async function save(){setBusy(true);setError("");setMessage("");try{const response=await fetch(`/api/career/draft?separationId=${encodeURIComponent(separationId)}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(snapshot)}),payload=await response.json();if(!response.ok)throw new Error(payload.error||"Não foi possível salvar o rascunho.");setGoals((payload.draft.contributions||[]).map((goal:any)=>({...goal,assistPlayerId:goal.assistPlayerId||""})));setData((current:any)=>({...current,draft:payload.draft}));try{localStorage.setItem(`ppm.match-draft.${separationId}`,JSON.stringify(payload.draft))}catch{}setDirty(false);setAutoStatus("Rascunho salvo no servidor.");setMessage(payload.message)}catch(error:any){setError(error.message)}finally{setBusy(false)}}
  if(!data)return <main className="match-draft-page">{error?<div className="match-draft-loading"><b>{error}</b><a href="/">Voltar ao site</a></div>:<BrandedLoading variant="page" message="Carregando rascunho da partida…"/>}</main>;
  const backUrl=`/?view=history&separation=${encodeURIComponent(separationId)}`;
  return <main className="match-draft-page">
    <header className="match-draft-top"><a href={backUrl}>← Voltar para a escalação</a><span>⚽ {brand.siteName}</span></header>
    <section className="match-draft-hero"><div><small>RASCUNHO DA SÚMULA</small><h1>{data.matchTitle}</h1><p>{data.matchDate?new Date(data.matchDate+"T12:00:00").toLocaleDateString("pt-BR"):"Data não informada"}</p></div><div className="match-draft-score"><span className="blue">{brand.teamBlueName} <b>{scores.blue}</b></span><i>×</i><span className="yellow"><b>{scores.yellow}</b> {brand.teamYellowName}</span></div></section>
    {data.officialResultConfirmed&&<div className="match-draft-notice">O resultado desta partida já foi confirmado. O rascunho não pode mais ser alterado.</div>}
    {(!data.enabled||!data.trackContributions)&&<div className="match-draft-notice">O registro de gols e assistências está desativado no Modo Carreira.</div>}
    {!data.officialResultConfirmed&&data.enabled&&data.trackContributions&&<>
      <section className="match-draft-add"><button className="draft-blue" onClick={()=>addGoal("BLUE")}>{`+ Gol do Time ${brand.teamBlueName}`}</button><button className="draft-yellow" onClick={()=>addGoal("YELLOW")}>{`+ Gol do Time ${brand.teamYellowName}`}</button></section>
      <section className="match-draft-goals"><div className="match-draft-section-title"><div><small>LANCES REGISTRADOS</small><h2>Gols e assistências</h2></div><b>{goals.length} {goals.length===1?"gol":"gols"}</b></div>
        {goals.length===0?<div className="match-draft-empty">Nenhum gol registrado. Use os botões acima conforme o placar evoluir.</div>:goals.map((goal,index)=>{const teamPlayers=players(goal.team),opponentPlayers=players(goal.team==="BLUE"?"YELLOW":"BLUE"),scorerPlayers=goal.ownGoal?opponentPlayers:teamPlayers,assistPlayers=goal.ownGoal?[]:teamPlayers.filter((player:any)=>player.id!==goal.scorerPlayerId),number=goals.slice(0,index+1).filter(item=>item.team===goal.team).length;return <article className={`match-draft-goal ${goal.team.toLowerCase()} ${goal.ownGoal?"own-goal":""}`} key={`${goal.team}-${index}`}><header><b>{goal.team==="BLUE"?`Time ${brand.teamBlueName}`:`Time ${brand.teamYellowName}`} · Gol {number}</b><GoalOrderButtons index={index} count={goals.length} disabled={busy}
          onMove={direction => reorderGoal(index, direction)} onRemove={() => removeGoal(index)}/></header><label className="match-draft-own-goal"><input type="checkbox" checked={goal.ownGoal} onChange={event=>updateGoal(index,"ownGoal",event.target.checked)}/> Gol contra (GC)</label><div className="match-draft-player-field"><span>{goal.ownGoal?"Jogador adversário que marcou contra":"Autor do gol"}</span><PlayerPhotoSelect label={goal.ownGoal?"Jogador adversário que marcou contra":"Autor do gol"} value={goal.scorerPlayerId} players={scorerPlayers.map((player:any)=>({...player,description:player.primaryPosition}))} onChange={value=>updateGoal(index,"scorerPlayerId",value)} emptyLabel="Selecionar jogador"/></div><div className="match-draft-player-field"><span>Assistência</span><PlayerPhotoSelect label="Assistência" value={goal.assistPlayerId} players={assistPlayers.map((player:any)=>({...player,description:player.primaryPosition}))} onChange={value=>updateGoal(index,"assistPlayerId",value)} emptyLabel={goal.ownGoal?"Não se aplica":"Sem assistência"} disabled={goal.ownGoal}/></div></article>})}
      </section>
      <section className="match-draft-save"><div><b>{autoStatus||(!dirty&&data.draft?.updatedAt?`Salvo em ${new Date(data.draft.updatedAt).toLocaleString("pt-BR")}.`:"O rascunho será salvo automaticamente.")}</b><span>O resultado oficial só será aplicado depois da revisão e confirmação na escalação.</span></div><button className="primary" onClick={save} disabled={busy||!dirty}>{busy?"Salvando…":"Salvar agora"}</button></section>
    </>}
    {error&&<div className="alert error match-draft-feedback">{error}</div>}{message&&<div className="admin-notice match-draft-feedback"><span>✓</span><b>{message}</b></div>}
  </main>;
}
