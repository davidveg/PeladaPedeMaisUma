import type { MonthlyTeamFormation } from "./career";
import type { Position } from "./football";

export type CareerVotingMode = "CLASSIC" | "MATCH_SELECTION";
export type SelectionPlayer = { id: string; selectionPosition?: Position | null };
export type SelectionPick = { playerId: string; position: Position };
export type SelectionResult = SelectionPick & { votes: number; momentum: number };

export const matchSelectionFormation = [
  { position: "Ataque", slots: 2 },
  { position: "Meio-campo", slots: 2 },
  { position: "Defesa", slots: 2 },
  { position: "Goleiro", slots: 1 },
] as const;

export function careerVotingMode(config?: { votingMode?: unknown } | null): CareerVotingMode {
  return config?.votingMode === "MATCH_SELECTION" ? "MATCH_SELECTION" : "CLASSIC";
}

export type MatchSelectionFormation = readonly { position: Position; slots: number }[];

export function matchSelectionFormationFromMonthly(formation: MonthlyTeamFormation): MatchSelectionFormation {
  return [
    { position: "Ataque", slots: formation.attackers },
    { position: "Meio-campo", slots: formation.midfielders },
    { position: "Defesa", slots: formation.defenders },
    { position: "Goleiro", slots: formation.goalkeepers },
  ];
}

export function isSelectionPosition(value: unknown): value is Position {
  return matchSelectionFormation.some(row => row.position === value);
}

export function normalizeSelectionPositions(value: unknown, playerIds: string[]) {
  const positions = new Map<string, Position>();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [id, position] of Object.entries(value)) {
      if (playerIds.includes(id) && isSelectionPosition(position)) positions.set(id, position);
    }
  }
  return Object.fromEntries(positions);
}

export function selectionRequirements(players: SelectionPlayer[], voterId: string, formation: MatchSelectionFormation = matchSelectionFormation) {
  return formation.map(row => ({
    ...row,
    required: Math.min(row.slots, players.filter(player => player.id !== voterId && player.selectionPosition === row.position).length),
  }));
}

export function validateSelectionPicks(value: unknown, players: SelectionPlayer[], voterId: string, requireComplete = true, formation: MatchSelectionFormation = matchSelectionFormation): value is SelectionPick[] {
  if (!Array.isArray(value) || !players.some(player => player.id === voterId)) return false;
  const seen = new Set<string>();
  for (const pick of value) {
    if (!pick || typeof pick.playerId !== "string" || pick.playerId === voterId || seen.has(pick.playerId) ||
        !formation.some(row => row.position === pick.position && row.slots > 0) || !players.some(player => player.id === pick.playerId && player.selectionPosition === pick.position)) return false;
    seen.add(pick.playerId);
  }
  if (!seen.size) return false;
  return selectionRequirements(players, voterId, formation).every(row => {
    const count = value.filter(pick => pick.position === row.position).length;
    return requireComplete ? count === row.required : count <= row.slots;
  });
}

export function parseSelectionPicks(value: string | null): SelectionPick[] {
  try {
    const picks = JSON.parse(value ?? "[]");
    return Array.isArray(picks) ? picks : [];
  } catch {
    return [];
  }
}

export async function rankMatchSelection(ballots: SelectionPick[][], matchId: string, momentum: number, formation: MatchSelectionFormation = matchSelectionFormation): Promise<SelectionResult[]> {
  const results: SelectionResult[] = [];
  for (const { position, slots } of formation) {
    if (slots === 0) continue;
    const totals = new Map<string, number>();
    for (const ballot of ballots) {
      for (const pick of ballot) if (pick.position === position) totals.set(pick.playerId, (totals.get(pick.playerId) ?? 0) + 1);
    }
    const ranked = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const cutoff = ranked[slots - 1]?.[1];
    const tied = ranked.filter(([, votes]) => votes === cutoff);
    const vacancies = slots - ranked.filter(([, votes]) => votes > cutoff).length;
    if (tied.length > vacancies) {
      const hashes = await Promise.all(tied.map(async ([id, votes]) => {
        const data = new TextEncoder().encode(JSON.stringify([matchId, position, id]));
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
        return { id, votes, key: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") };
      }));
      ranked.splice(slots - vacancies, tied.length, ...hashes.sort((a, b) => a.key.localeCompare(b.key) || a.id.localeCompare(b.id)).map(({ id, votes }): [string, number] => [id, votes]));
    }
    results.push(...ranked.slice(0, slots).map(([playerId, votes]) => ({ position, playerId, votes, momentum })));
  }
  return results;
}

export function formatSelectionMomentum(value: number) {
  return (value > 0 ? "+" : "") + value.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}
