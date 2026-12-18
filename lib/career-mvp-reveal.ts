import { audit, db } from "./database";
import { calculateSeasonMvpPoints, roundSeasonMvpPoints, type buildSeasonMvp, type SeasonMvpPoints } from "./season-mvp";

type RankedEntry = ReturnType<typeof buildSeasonMvp>["podium"][number];
type Podium = (Omit<RankedEntry, "criterionPoints"> & { criterionPoints?: SeasonMvpPoints })[];
type AwardSnapshot = {
  annualMvp?: Podium;
  mvpRules?: ReturnType<typeof buildSeasonMvp>["rules"];
  mvpReferences?: SeasonMvpPoints;
};
type RevealRow = {
  season_number: number;
  current_season_number: number;
  revealed_from_place: number;
  year: number | null;
  snapshot: string | null;
};

export function publishedMvpEntries<T extends { place: number }>(podium: T[], revealedFromPlace: number | null | undefined) {
  return revealedFromPlace == null ? podium : podium.filter(entry => entry.place >= revealedFromPlace);
}

function nextMvpPlace(podium: { place: number }[], revealedFromPlace: number) {
  return Math.max(0, ...podium.map(entry => entry.place).filter(place => place < revealedFromPlace)) || null;
}

export function seasonMvpRevealPending(podium: { place: number }[], revealedFromPlace: number | null | undefined) {
  return revealedFromPlace != null && nextMvpPlace(podium, revealedFromPlace) != null;
}

export async function getMvpRevealControl(seasonNumber?: number) {
  const { results } = await db().prepare(`
    SELECT r.season_number,r.revealed_from_place,a.year,a.snapshot,c.season_number current_season_number
    FROM career_mvp_reveals r LEFT JOIN career_season_awards a ON a.season_number=r.season_number
    JOIN career_configuration c ON c.id=1
    WHERE (? IS NULL OR r.season_number=?)
    ORDER BY r.season_number DESC`).bind(seasonNumber ?? null, seasonNumber ?? null).all<RevealRow>();
  return results.map(row => {
    const snapshot: AwardSnapshot = row.snapshot ? JSON.parse(row.snapshot) : {};
    const podium = Array.isArray(snapshot.annualMvp) ? snapshot.annualMvp : [];
    return {
      seasonNumber: row.season_number,
      year: row.year,
      nextPlace: nextMvpPlace(podium, row.revealed_from_place),
      canReveal: row.snapshot != null && row.season_number < row.current_season_number,
      canDisable: row.snapshot == null && row.season_number === row.current_season_number,
      places: podium.map(entry => entry.place).sort((a, b) => b - a),
      revealed: publishedMvpEntries(podium, row.revealed_from_place)
        .sort((a, b) => b.place - a.place)
        .map(entry => {
          const { place, medal, player, score } = entry;
          const weights = snapshot.mvpRules?.weights;
          const points = entry.criterionPoints ?? (snapshot.mvpRules?.version === 2 && snapshot.mvpReferences && weights
            ? calculateSeasonMvpPoints(entry, snapshot.mvpReferences, weights) : null);
          const earned = points && roundSeasonMvpPoints(points, score);
          return {
            place, medal, name: player.displayName, photoUrl: player.photoUrl ?? null, score: score ?? null,
            breakdown: earned && weights ? { earned, maximum: weights } : null,
          };
        }),
    };
  });
}

export type MvpRevealControl = Awaited<ReturnType<typeof getMvpRevealControl>>[number];

export async function enableManualMvpReveal(seasonNumber: number, administratorId: string) {
  const result = await db().prepare(`
    INSERT OR IGNORE INTO career_mvp_reveals (season_number)
    SELECT season_number FROM career_configuration
    WHERE id=1 AND season_number=?
      AND NOT EXISTS (SELECT 1 FROM career_season_awards WHERE season_number=?)`)
    .bind(seasonNumber, seasonNumber).run();
  if (result.meta?.changes) {
    await audit(administratorId, "CAREER_MVP_REVEAL_ENABLED", "career_season_award", String(seasonNumber), { seasonNumber });
  } else if (!await db().prepare(`SELECT 1 enabled FROM career_mvp_reveals WHERE season_number=?`).bind(seasonNumber).first("enabled")) {
    throw conflict("Ative a revelação manual antes de consolidar a premiação da temporada atual.");
  }
}

export async function disableManualMvpReveal(seasonNumber: number, administratorId: string) {
  const result = await db().prepare(`
    DELETE FROM career_mvp_reveals WHERE season_number=?
      AND EXISTS (SELECT 1 FROM career_configuration WHERE id=1 AND season_number=?)
      AND NOT EXISTS (SELECT 1 FROM career_season_awards WHERE season_number=?)`)
    .bind(seasonNumber, seasonNumber, seasonNumber).run();
  if (result.meta?.changes) {
    await audit(administratorId, "CAREER_MVP_REVEAL_DISABLED", "career_season_award", String(seasonNumber), { seasonNumber });
    return;
  }
  const canDisable = await db().prepare(`
    SELECT 1 allowed FROM career_configuration WHERE id=1 AND season_number=?
      AND NOT EXISTS (SELECT 1 FROM career_season_awards WHERE season_number=?)`)
    .bind(seasonNumber, seasonNumber).first("allowed");
  if (!canDisable) throw conflict("A revelação manual só pode ser desativada antes de consolidar a premiação da temporada atual.");
}

export async function revealSeasonMvpPlace(seasonNumber: number, place: number, administratorId: string) {
  const row = await db().prepare(`
    SELECT r.revealed_from_place,a.snapshot
    FROM career_mvp_reveals r JOIN career_season_awards a ON a.season_number=r.season_number
    JOIN career_configuration c ON c.id=1 AND c.season_number>r.season_number
    WHERE r.season_number=?`).bind(seasonNumber).first<Pick<RevealRow, "revealed_from_place" | "snapshot">>();
  if (!row) throw conflict("A revelação manual fica disponível após concluir o fechamento da temporada.");

  const snapshot: AwardSnapshot = row.snapshot ? JSON.parse(row.snapshot) : {};
  const podium = Array.isArray(snapshot.annualMvp) ? snapshot.annualMvp : [];
  const entry = podium.find(item => item.place === place);
  if (entry && place >= row.revealed_from_place) return entry;
  if (!entry || place !== nextMvpPlace(podium, row.revealed_from_place)) {
    throw conflict("Revele as posições na ordem do 3º ao 1º lugar.");
  }

  const result = await db().prepare(`
    UPDATE career_mvp_reveals SET revealed_from_place=? WHERE season_number=? AND revealed_from_place=?`)
    .bind(place, seasonNumber, row.revealed_from_place).run();
  if (result.meta?.changes) {
    await audit(administratorId, "CAREER_MVP_PLACE_REVEALED", "career_season_award", String(seasonNumber), { seasonNumber, place });
  }
  return entry;
}

function conflict(message: string) { return Object.assign(new Error(message), { status: 409 }); }
