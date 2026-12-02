import { formatSelectionMomentum, type CareerVotingMode, type SelectionResult } from "./match-selection.ts";

export function buildVotingUrl(baseUrl: string, token: string): string {
  const base = baseUrl.replace(/\/$/, "");
  return `${base}/votacao?token=${encodeURIComponent(token)}`;
}

export function buildWhatsAppVotingMessage({
  matchTitle,
  votingUrl,
  closesAt,
  siteName = "Pelada Pede Mais Uma",
  votingMode = "CLASSIC",
}: {
  matchTitle: string;
  votingUrl: string;
  closesAt?: string;
  siteName?: string;
  votingMode?: CareerVotingMode;
}): string {
  // Construímos os símbolos por code point para que nenhuma etapa de build,
  // container ou proxy possa reinterpretar os bytes UTF-8 do arquivo-fonte.
  const ball = String.fromCodePoint(0x26bd, 0xfe0f);
  const trophy = String.fromCodePoint(0x1f3c6);
  const pointing = String.fromCodePoint(0x1f449);
  const hourglass = String.fromCodePoint(0x23f3);
  const title = matchTitle.replace(/\*/g, "").trim();
  const deadline = closesAt
    ? `\n\n${hourglass} Votação disponível até ${new Date(closesAt).toLocaleString("pt-BR")}.`
    : "";

  const selectionVoting = votingMode === "MATCH_SELECTION";
  const heading = selectionVoting ? "Seleção da partida" : "Votação dos destaques";
  const instructions = selectionVoting ? "Escolha os destaques da partida por posição." : "Escolha os pódios da partida e vote também em Parceiro, Fair Play e Defesa da Rodada.";
  return `${ball} *${siteName.toLocaleUpperCase("pt-BR")}*\n\n${trophy} *${heading}*\n${title}\n\n${instructions}\n\n${pointing} *Acesse e vote:*\n${votingUrl}${deadline}`;
}

export function buildWhatsAppShareUrl(message: string): string {
  const url = new URL("https://api.whatsapp.com/send");
  url.searchParams.set("text", message);
  return url.toString();
}

export function buildWhatsAppRoundRecapMessage(shareText: string, separationUrl: string): string {
  return [shareText.trim(), separationUrl.trim()].filter(Boolean).join("\n\n");
}

export function buildWhatsAppCareerResultsMessage({matchTitle,blueScore,yellowScore,results,names,separationUrl,siteName="Pelada Pede Mais Uma",teamBlueName="Azul",teamYellowName="Amarelo"}:{matchTitle:string;blueScore:number;yellowScore:number;results:any;names:Record<string,string>;separationUrl?:string;siteName?:string;teamBlueName?:string;teamYellowName?:string}) {
  const ball=String.fromCodePoint(0x26bd,0xfe0f),trophy=String.fromCodePoint(0x1f3c6),chart=String.fromCodePoint(0x1f4ca),warning=String.fromCodePoint(0x26a0,0xfe0f),medals=[0x1f947,0x1f948,0x1f949].map(code=>String.fromCodePoint(code));
  const title=matchTitle.replace(/\*/g,"").trim(),signed=(value:number)=>`${value>0?"+":""}${Number(value).toFixed(1)}`;
  const podium=(entries:any[])=>(entries||[]).map((entry:any,index:number)=>`${medals[index]||`${entry.place}º`} ${names[entry.playerId]||"Jogador"} (${signed(entry.momentum)})`).join("\n");
  const recognition=(icon:string,label:string,entries:any[])=>entries?.[0]?`\n\n${icon} *${label}*\n${names[entries[0].playerId]||"Jogador"} (${signed(entries[0].momentum)})`:"";
  const voteCount=Number(results?.voteCount||0),details=voteCount?Array.isArray(results.matchSelection)?`${trophy} *Seleção da partida*\n${results.matchSelection.map((entry:SelectionResult)=>`${entry.position}: ${names[entry.playerId]||"Jogador"} (${formatSelectionMomentum(entry.momentum)})`).join("\n")}`:`${trophy} *Man of the Match*\n${podium(results.motm)}\n\n${warning} *Flop of the Match*\n${podium(results.dotm)}${recognition("🤝","Parceiro da rodada",results.partner)}${recognition("🟢","Fair Play",results.fairPlay)}${recognition("🧤","Defesa da rodada",results.defense)}`:"Votação encerrada sem votos válidos.";
  const link=separationUrl?`\n\n${chart} *Veja os detalhes da partida:*\n${separationUrl}`:"";
  return `${ball} *${siteName.toLocaleUpperCase("pt-BR")}*\n\n${trophy} *Resultado da votação*\n${title}\n\n*Placar:* ${teamBlueName} ${blueScore} × ${yellowScore} ${teamYellowName}\n*Votos registrados:* ${voteCount}\n\n${details}${link}`;
}
