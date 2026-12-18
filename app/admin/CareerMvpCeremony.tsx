"use client";

import { useEffect, useRef, useState } from "react";
import type { MvpRevealControl } from "../../lib/career-mvp-reveal";
import { seasonMvpRules, type SeasonMvpPoints } from "../../lib/season-mvp";
import { PlayerPhoto } from "../components/PlayerPhoto";
import "./career-mvp-ceremony.css";

type Props = {
  awards: {
    season: { number: number };
    lastSeasonClosure: { seasonNumber: number } | null;
    mvpReveals: MvpRevealControl[];
  };
  busy: boolean;
  onToggle(seasonNumber: number, enabled: boolean): void;
  onReveal(seasonNumber: number, place: number): Promise<MvpRevealControl>;
};

export function CareerMvpCeremony({ awards, busy, onToggle, onReveal }: Props) {
  const [selectedSeason, setSelectedSeason] = useState<number | "rehearsal" | null>(null);
  const [updatedSeasons, setUpdatedSeasons] = useState<Record<number, MvpRevealControl>>({});
  const reveals = (awards.mvpReveals ?? []).map(item => {
    const updated = updatedSeasons[item.seasonNumber];
    return updated && updated.revealed.length > item.revealed.length ? updated : item;
  });
  const currentSeason = awards.season.number;
  const canEnable = awards.lastSeasonClosure?.seasonNumber !== currentSeason && !reveals.some(item => item.seasonNumber === currentSeason);
  const ceremony = reveals.find(item => item.seasonNumber === selectedSeason);

  return <section className="career-award-closing career-mvp-ceremony">
    <div className="career-award-closing-head">
      <h3>Revelação do MVP</h3>
      <button type="button" className="ghost" onClick={() => setSelectedSeason("rehearsal")}>Ensaiar cerimônia</button>
    </div>
    {canEnable && <div className="career-mvp-ceremony-row">
      <p>Ative antes de gerar a prévia para guardar o pódio da temporada {currentSeason} até a premiação.</p>
      <button type="button" className="ghost" disabled={busy} onClick={() => onToggle(currentSeason, true)}>Ativar revelação manual</button>
    </div>}
    {reveals.map(item => <div className="career-mvp-ceremony-row career-mvp-ceremony-season" key={item.seasonNumber}>
      <div>
        <b>Temporada {item.seasonNumber}{item.year ? ` · ${item.year}` : ""}</b>
        <p>{!item.canReveal ? "Pódio em sigilo. Conclua o fechamento da temporada para abrir a cerimônia." :
          item.nextPlace != null ? `${item.revealed.length} de ${item.places.length} posições reveladas` :
          item.revealed.length ? "Revelação concluída." : "Sem jogadores elegíveis para o pódio."}</p>
      </div>
      {item.canDisable && <button type="button" className="ghost" disabled={busy} onClick={() => onToggle(item.seasonNumber, false)}>
        Desativar revelação manual
      </button>}
      {item.canReveal && item.places.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => setSelectedSeason(item.seasonNumber)}>
        Abrir cerimônia
      </button>}
    </div>)}
    {selectedSeason === "rehearsal" && <MvpRehearsal onClose={() => setSelectedSeason(null)}/>}
    {ceremony && <MvpStage key={ceremony.seasonNumber} ceremony={ceremony} onClose={() => setSelectedSeason(null)} onReveal={async place => {
      const updated = await onReveal(ceremony.seasonNumber, place);
      setUpdatedSeasons(current => ({ ...current, [updated.seasonNumber]: updated }));
      return updated;
    }}/>}
  </section>;
}

const medalNames: Record<number, MvpRevealControl["revealed"][number]["medal"]> = {
  3: "Bola de Bronze", 2: "Bola de Prata", 1: "Bola de Ouro",
};
const mvpScoreFormat = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mvpCriteria = [
  ["selections", "Seleções do Mês"],
  ["playerOfMonthAwards", "Jogador do Mês"],
  ["momentum", "Momentum"],
  ["ipi", "IPI da temporada"],
  ["participation", "Participação"],
] as const;

const rehearsalWinners = [
  { place: 3, name: "Rafael Nogueira", earned: { selections: 19, playerOfMonthAwards: 6, momentum: 24, ipi: 16, participation: 13.25 } },
  { place: 2, name: "Bruno Marins", earned: { selections: 22, playerOfMonthAwards: 8, momentum: 25, ipi: 17.7, participation: 12 } },
  { place: 1, name: "Diego Valença", earned: { selections: 25, playerOfMonthAwards: 10, momentum: 25, ipi: 17.4, participation: 14 } },
].map(({ place, name, earned }: { place: number; name: string; earned: SeasonMvpPoints }) => ({
  place,
  name,
  medal: medalNames[place],
  photoUrl: null,
  score: Object.values(earned).reduce((sum, points) => sum + points, 0),
  breakdown: { earned, maximum: seasonMvpRules.weights },
}));

function MvpRehearsal({ onClose }: { onClose(): void }) {
  const [revealedCount, setRevealedCount] = useState(0);
  function rehearsalState(count: number): MvpRevealControl {
    return {
      seasonNumber: 1,
      year: null,
      canReveal: true,
      canDisable: false,
      places: rehearsalWinners.map(winner => winner.place),
      nextPlace: rehearsalWinners[count]?.place ?? null,
      revealed: rehearsalWinners.slice(0, count),
    };
  }

  const ceremony = rehearsalState(revealedCount);
  return <MvpStage ceremony={ceremony} onClose={onClose} onRestart={() => setRevealedCount(0)} onReveal={place => {
    if (ceremony.nextPlace !== place) throw new Error("Selecione a próxima posição do pódio.");
    const count = revealedCount + 1;
    setRevealedCount(count);
    return rehearsalState(count);
  }}/>;
}

function MvpStage({ ceremony, onClose, onReveal, onRestart }: {
  ceremony: MvpRevealControl;
  onClose(): void;
  onReveal(place: number): MvpRevealControl | Promise<MvpRevealControl>;
  onRestart?(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nextCard = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [confirmPlace, setConfirmPlace] = useState<number | null>(null);
  const [animatedPlace, setAnimatedPlace] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    if (confirmPlace != null) cancelButton.current?.focus();
    else if (animatedPlace != null) (nextCard.current ?? closeButton.current)?.focus();
  }, [confirmPlace, animatedPlace]);

  function cancelReveal() {
    setConfirmPlace(null);
    setError("");
    nextCard.current?.focus();
  }

  async function confirmReveal() {
    if (busy || confirmPlace == null || confirmPlace !== ceremony.nextPlace) return;
    setBusy(true);
    setError("");
    try {
      const updated = await onReveal(confirmPlace);
      const winner = updated.revealed.find(entry => entry.place === confirmPlace);
      setAnimatedPlace(confirmPlace);
      setAnnouncement(winner ? `${winner.medal}: ${winner.name}` : "");
      setConfirmPlace(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível revelar esta posição. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="mvp-stage" aria-labelledby="mvp-stage-title" onClose={onClose}
    onCancel={event => {
      if (busy || confirmPlace != null) event.preventDefault();
      if (!busy && confirmPlace != null) cancelReveal();
    }}>
    <div className="mvp-stage-shell">
      <div className="mvp-stage-heading">
        <div>
          <p>{onRestart ? "Ensaio · Resultados fictícios" : `Temporada ${ceremony.seasonNumber}${ceremony.year ? ` · ${ceremony.year}` : ""}`}</p>
          <h2 id="mvp-stage-title">Pódio do MVP</h2>
        </div>
        <div className="mvp-stage-actions">
          {onRestart && <button type="button" className="mvp-stage-button" disabled={busy} onClick={() => {
            onRestart();
            setConfirmPlace(null);
            setAnimatedPlace(null);
            setError("");
            setAnnouncement("Ensaio reiniciado.");
          }}>Reiniciar ensaio</button>}
          <button ref={closeButton} type="button" className="mvp-stage-button" disabled={busy} onClick={() => dialog.current?.close()}>
            {onRestart ? "Fechar ensaio" : "Fechar cerimônia"}
          </button>
        </div>
      </div>
      <div className="mvp-stage-deck">
        {ceremony.places.map(place => {
          const winner = ceremony.revealed.find(entry => entry.place === place);
          const breakdown = winner?.breakdown;
          const next = place === ceremony.nextPlace;
          const medal = winner?.medal ?? medalNames[place];
          const medalLabel = <span className="mvp-stage-medal">
            <small>Temporada {ceremony.seasonNumber}</small>
            {place}º lugar <span>{medal}</span>
          </span>;
          const className = `mvp-stage-card mvp-stage-place-${place}`;
          if (winner) return <article className={`${className} mvp-stage-winner${animatedPlace === place ? " mvp-stage-revealed" : ""}`} key={place}>
            {medalLabel}
            <PlayerPhoto photoUrl={winner.photoUrl} name={winner.name} large hoverPreview={false} className="mvp-stage-photo"/>
            <div className="mvp-stage-result">
              <strong>{winner.name}</strong>
              {winner.score != null && <span className="mvp-stage-score">{mvpScoreFormat.format(winner.score)} pontos</span>}
            </div>
            {breakdown && <dl className="mvp-stage-breakdown" aria-label="Pontos por critério">
              {mvpCriteria.map(([criterion, label]) => <div key={criterion}>
                <dt>{label}</dt>
                <dd>{mvpScoreFormat.format(breakdown.earned[criterion])} / {breakdown.maximum[criterion]}</dd>
              </div>)}
            </dl>}
          </article>;
          const face = <>{medalLabel}<span className="mvp-stage-mystery" aria-hidden="true">?</span></>;
          return next
            ? <button ref={nextCard} type="button" key={place} className={`${className} mvp-stage-next`} aria-expanded={confirmPlace === place} disabled={busy} onClick={() => { setError(""); setConfirmPlace(place); }}>
                {face}<strong>Revelar {place}º lugar</strong>
              </button>
            : <div key={place} className={`${className} mvp-stage-locked`}>{face}<strong>Em sigilo</strong></div>;
        })}
      </div>
      <div className="mvp-stage-footer">
        {confirmPlace != null ? <div className="mvp-stage-confirm">
          <p>{onRestart ? `Revelar o ${confirmPlace}º lugar no ensaio?` : `Publicar o ${confirmPlace}º lugar agora?`}</p>
          <div className="mvp-stage-actions">
            <button ref={cancelButton} type="button" className="mvp-stage-button" disabled={busy} onClick={cancelReveal}>Cancelar</button>
            <button type="button" className="mvp-stage-button mvp-stage-confirm-button" disabled={busy || confirmPlace !== ceremony.nextPlace} onClick={confirmReveal}>
              {busy ? "Revelando…" : "Confirmar revelação"}
            </button>
          </div>
        </div> : <p>{ceremony.nextPlace != null ? "Clique no cartão da vez para revelar o próximo nome." : "Pódio completo"}</p>}
        {error && <p className="mvp-stage-error" role="alert">{error}</p>}
        <div className="mvp-stage-announcement" role="status">{announcement}</div>
      </div>
    </div>
  </dialog>;
}
