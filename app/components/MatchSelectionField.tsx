"use client";

import { useEffect, useRef, useState } from "react";
import { formatSelectionMomentum, matchSelectionFormation, type MatchSelectionFormation, type SelectionPick, type SelectionPlayer, type SelectionResult } from "../../lib/match-selection";
import type { Position } from "../../lib/football";
import { useInstanceBranding } from "../InstanceBranding";
import { PlayerPhoto } from "./PlayerPhoto";
import "./match-selection-field.css";

type FieldPlayer = SelectionPlayer & { displayName: string; photoUrl?: string | null; team?: "BLUE" | "YELLOW" };
type Requirements = { position: Position; slots: number; required: number }[];

function Field({ children }: { children: React.ReactNode }) {
  return <div className="match-selection-field">
    <div className="match-selection-lines" aria-hidden="true"><i/><i/><i/></div>
    {children}
  </div>;
}

export function MatchSelectionBallot({ players, requirements, voterId, busy, disabled, onSubmit }: {
  players: FieldPlayer[]; requirements: Requirements; voterId: string; busy: boolean; disabled: boolean;
  onSubmit: (picks: SelectionPick[]) => void;
}) {
  const { config: brand } = useInstanceBranding();
  const [indications, setIndications] = useState<Record<string, string>>({});
  const [picker, setPicker] = useState<{ position: Position; slot: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const byId = new Map(players.map(player => [player.id, player]));
  const pickAt = (position: Position, slot: string) => {
    const player = byId.get(indications[slot]);
    return player?.id !== voterId && player?.selectionPosition === position ? player : undefined;
  };
  const picks = requirements.flatMap(({ position, required }) => Array.from({ length: required }, (_, index) => {
    const player = pickAt(position, `${position}-${index}`);
    return player ? [{ playerId: player.id, position }] : [];
  }).flat());
  const total = requirements.reduce((sum, row) => sum + row.required, 0);
  const nominal = requirements.reduce((sum, row) => sum + row.slots, 0);

  useEffect(() => {
    if (picker && !dialog.current?.open) dialog.current?.showModal();
    if (!picker && dialog.current?.open) dialog.current.close();
  }, [picker]);

  const options = picker ? players.filter(player => player.id !== voterId && player.selectionPosition === picker.position &&
    (pickAt(picker.position, picker.slot)?.id === player.id || !picks.some(pick => pick.playerId === player.id)))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR")) : [];
  return <section className="match-selection-ballot">
    <div><h2>Seleção da partida</h2><p>Toque numa vaga para escolher quem se destacou naquela posição.</p></div>
    <Field>
      {requirements.filter(row => row.slots > 0).map(({ position, slots, required }) => <section className="match-selection-line" key={position} aria-label={position}>
        <h3>{position}</h3>
        <div className="match-selection-slots">
          {Array.from({ length: slots }, (_, index) => {
            const slot = `${position}-${index}`, player = index < required ? pickAt(position, slot) : undefined;
            return <button key={slot} type="button" className="match-selection-slot" onClick={() => setPicker({ position, slot })}
              disabled={index >= required || disabled || busy} aria-haspopup="dialog"
              aria-label={index >= required ? `${position}, vaga ${index + 1} sem candidato` : `${position}, vaga ${index + 1}: ${player?.displayName || "escolher jogador"}`}>
              {player ? <PlayerPhoto photoUrl={player.photoUrl} name={player.displayName} hoverPreview={false}/> : <i aria-hidden="true">{index >= required ? "–" : "+"}</i>}
              <span>{index >= required ? "Sem candidato" : player?.displayName || "Escolher"}</span>
            </button>;
          })}
        </div>
      </section>)}
    </Field>
    <div className="match-selection-actions">
      <div><strong role="status">{total ? `${picks.length} de ${total} escolhidos` : "Sem candidatos disponíveis para o seu voto"}</strong>{total > 0 && total < nominal && <p>Preencha as vagas com candidatos disponíveis. As demais ficam vazias.</p>}</div>
      <button type="button" className="primary" disabled={disabled || busy || !total || picks.length !== total} onClick={() => onSubmit(picks)}>{busy ? "Enviando…" : "Confirmar voto"}</button>
    </div>
    <dialog ref={dialog} className="match-selection-picker" onClose={() => setPicker(null)} aria-labelledby="match-selection-picker-title">
      {picker && <>
        <header><div><h2 id="match-selection-picker-title">Escolher · {picker.position}</h2><p>Participantes da partida nesta posição</p></div><button className="ghost" type="button" onClick={() => setPicker(null)} aria-label="Fechar lista">✕</button></header>
        {options.length ? <ul>{options.map(player => <li key={player.id}>
          <button type="button" aria-pressed={pickAt(picker.position, picker.slot)?.id === player.id} onClick={() => {
            setIndications(current => ({ ...Object.fromEntries(Object.entries(current).filter(([, id]) => id !== player.id)), [picker.slot]: player.id }));
            setPicker(null);
          }}>
            <PlayerPhoto photoUrl={player.photoUrl} name={player.displayName} hoverPreview={false}/>
            <span><b>{player.displayName}</b><small>{player.team === "BLUE" ? brand.teamBlueName : brand.teamYellowName}</small></span>
            {pickAt(picker.position, picker.slot)?.id === player.id && <strong aria-hidden="true">✓</strong>}
          </button>
        </li>)}</ul> : <p>Sem outros candidatos nesta posição.</p>}
      </>}
    </dialog>
  </section>;
}

export function MatchSelectionResultField({ entries, players, formation = matchSelectionFormation }: {
  entries: SelectionResult[]; players: FieldPlayer[]; formation?: MatchSelectionFormation;
}) {
  const byId = new Map(players.map(player => [player.id, player]));
  return <section className="match-selection-result" aria-label="Seleção da partida">
    <h3>Seleção da partida</h3>
    <Field>
      {formation.filter(row => row.slots > 0).map(({ position, slots }) => {
        const row = entries.filter(entry => entry.position === position);
        return <section className="match-selection-line" key={position} aria-label={position}>
          <h3>{position}</h3>
          <div className="match-selection-slots">{Array.from({ length: slots }, (_, index) => {
            const entry = row[index], player = entry && byId.get(entry.playerId);
            return <article className="match-selection-slot" key={entry?.playerId || index}>
              {entry ? <PlayerPhoto photoUrl={player?.photoUrl} name={player?.displayName || "Jogador"} hoverPreview={false}/> : <i aria-hidden="true">–</i>}
              <span>{entry ? player?.displayName || "Jogador" : "Vaga vazia"}</span>
              {entry && <small>{entry.votes} {entry.votes === 1 ? "voto" : "votos"} · {formatSelectionMomentum(entry.momentum)} momentum</small>}
            </article>;
          })}</div>
        </section>;
      })}
    </Field>
  </section>;
}
