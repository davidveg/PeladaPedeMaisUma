import { currentPlayerAccount, db, ensureDb } from "../../../lib/database";
import { buildMonthlyCareerHighlights, buildPublicStatistics, type MonthlyCareerAward, type StatisticsMatch } from "../../../lib/public-statistics";
import { loadSeasonMvp, tryFinalizeCurrentMonthFromHistory } from "../../../lib/career-awards";
import { finalizeIfExpired } from "../../../lib/career-service";
import { seasonMvpRules } from "../../../lib/season-mvp";
import { publishedMvpEntries, seasonMvpRevealPending } from "../../../lib/career-mvp-reveal";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  await ensureDb();
  const account = await currentPlayerAccount(request);
  if (!account) return Response.json({ error: "Entre na sua conta para consultar as estatísticas." }, { status: 401, headers: { "cache-control": "private, no-store", vary: "Cookie, Authorization" } });
  const expiredVoting = await db().prepare(`SELECT * FROM career_matches WHERE status='OPEN' AND closes_at<=?`).bind(new Date().toISOString()).all();
  for (const match of expiredVoting.results) await finalizeIfExpired(match);
  const params = new URL(request.url).searchParams;
  const now = new Date();
  const defaultFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const defaultTo = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const from = isoDate.test(params.get("from") || "") ? params.get("from")! : defaultFrom;
  const to = isoDate.test(params.get("to") || "") ? params.get("to")! : defaultTo;
  if (from > to) return Response.json({ error: "A data inicial deve ser anterior à data final." }, { status: 400 });

  const selectedYear = Number(to.slice(0, 4));
  const yearFrom = `${selectedYear}-01-01`, yearTo = `${selectedYear}-12-31`;
  const [playerRows, matchRows, contributionRows, yearMatchRows, careerRow] = await Promise.all([
    // Inativação afeta apenas a elegibilidade futura. Enquanto o cadastro não for
    // excluído, o jogador continua fazendo parte de rankings e retratos históricos.
    db().prepare(`SELECT id,display_name,photo_url,type,primary_position FROM players WHERE deleted_at IS NULL ORDER BY display_name`).all(),
    db().prepare(`SELECT c.id,c.separation_id,c.blue_score,c.yellow_score,c.winner_team,c.config_snapshot,c.results_snapshot,c.participation_snapshot,c.attendance_bonus_value,s.match_title,s.match_date,s.snapshot,substr(c.created_at,1,10) created_date
      FROM career_matches c JOIN team_separations s ON s.id=c.separation_id
      WHERE s.deleted_at IS NULL AND COALESCE(s.match_date,substr(c.created_at,1,10)) BETWEEN ? AND ?
      ORDER BY COALESCE(s.match_date,substr(c.created_at,1,10)) DESC,c.created_at DESC`).bind(from, to).all(),
    db().prepare(`SELECT g.career_match_id,g.scorer_player_id,g.assist_player_id,g.is_own_goal
      FROM career_match_contributions g JOIN career_matches c ON c.id=g.career_match_id
      JOIN team_separations s ON s.id=c.separation_id
      WHERE s.deleted_at IS NULL AND COALESCE(s.match_date,substr(c.created_at,1,10)) BETWEEN ? AND ?`).bind(from, to).all(),
    db().prepare(`SELECT c.id,c.separation_id,c.blue_score,c.yellow_score,c.winner_team,c.config_snapshot,c.results_snapshot,c.participation_snapshot,c.attendance_bonus_value,s.match_title,s.match_date,s.snapshot,substr(c.created_at,1,10) created_date
      FROM career_matches c JOIN team_separations s ON s.id=c.separation_id
      WHERE s.deleted_at IS NULL AND COALESCE(s.match_date,substr(c.created_at,1,10)) BETWEEN ? AND ?
      ORDER BY COALESCE(s.match_date,substr(c.created_at,1,10)),c.created_at`).bind(yearFrom, yearTo).all(),
    db().prepare(`SELECT season_number,season_started_at,next_season_reset_at,monthly_team_goalkeepers,monthly_team_defenders,monthly_team_midfielders,monthly_team_attackers,monthly_selection_minimum_matches FROM career_configuration WHERE id=1`).first(),
  ]);

  const players = (playerRows.results as Record<string, unknown>[]).map(row => ({
    id: String(row.id),
    displayName: String(row.display_name),
    photoUrl: row.photo_url ? String(row.photo_url) : null,
    type: row.type ? String(row.type) : null,
    primaryPosition: row.primary_position ? String(row.primary_position) : null,
  }));
  const mapMatch = (row: Record<string, unknown>): StatisticsMatch => {
    const snapshot = parseJson(row.participation_snapshot ?? row.snapshot, {});
    return {
      id: String(row.id), separationId: String(row.separation_id), title: String(row.match_title), date: String(row.match_date || row.created_date),
      blueScore: Number(row.blue_score), yellowScore: Number(row.yellow_score),
      winnerTeam: row.winner_team === "BLUE" || row.winner_team === "YELLOW" ? row.winner_team : "DRAW",
      blueIds: (snapshot.blue || []).map((player: { id: unknown }) => String(player.id)),
      yellowIds: (snapshot.yellow || []).map((player: { id: unknown }) => String(player.id)),
      config: parseJson(row.config_snapshot, null),
      results: parseJson(row.results_snapshot, null),
      attendanceBonusValue: row.attendance_bonus_value == null ? null : Number(row.attendance_bonus_value),
    };
  };
  const matches = (matchRows.results as Record<string, unknown>[]).map(mapMatch);
  const yearMatches = (yearMatchRows.results as Record<string, unknown>[]).map(mapMatch);
  const contributions = (contributionRows.results as Record<string, unknown>[]).map(row => ({
    matchId: String(row.career_match_id), scorerPlayerId: String(row.scorer_player_id),
    assistPlayerId: row.assist_player_id ? String(row.assist_player_id) : null, ownGoal: Boolean(row.is_own_goal),
  }));
  const statistics = buildPublicStatistics(players, matches, contributions, params.get("playerA") || undefined, params.get("playerB") || undefined);
  const today = new Date().toISOString().slice(0, 10), currentMonth = today.slice(0, 7), requestedMonth = to.slice(0, 7);
  await tryFinalizeCurrentMonthFromHistory(today).catch(() => null);
  const focusMonth = selectedYear === Number(today.slice(0, 4)) && requestedMonth > currentMonth ? currentMonth : requestedMonth;
  const annualAwardsAvailableAt = annualAwardsDate(selectedYear, careerRow?.next_season_reset_at);
  const monthlyFormation = { goalkeepers: Number(careerRow?.monthly_team_goalkeepers ?? 1), defenders: Number(careerRow?.monthly_team_defenders ?? 2), midfielders: Number(careerRow?.monthly_team_midfielders ?? 2), attackers: Number(careerRow?.monthly_team_attackers ?? 2) };
  const monthlySelectionMinimumMatches = Number(careerRow?.monthly_selection_minimum_matches ?? 2);
  const calculatedHighlights = buildMonthlyCareerHighlights(players, yearMatches, selectedYear, today, focusMonth, annualAwardsAvailableAt, [], monthlyFormation, monthlySelectionMinimumMatches);
  const finalizedAt = new Date().toISOString();
  for (const award of calculatedHighlights.history) {
    await db().prepare(`INSERT OR IGNORE INTO monthly_career_awards (month,year,snapshot,finalized_at) VALUES (?,?,?,?)`)
      .bind(award.month, selectedYear, JSON.stringify(award), finalizedAt).run();
  }
  const [finalizedRows, seasonAwardRow, manualSeasons] = await Promise.all([
    db().prepare(`SELECT snapshot FROM monthly_career_awards WHERE year=? ORDER BY month DESC`).bind(selectedYear).all(),
    db().prepare(`SELECT a.season_number,a.snapshot,a.ended_at,a.finalized_at,r.revealed_from_place
      FROM career_season_awards a LEFT JOIN career_mvp_reveals r ON r.season_number=a.season_number
      WHERE a.year=? ORDER BY a.season_number DESC LIMIT 1`).bind(selectedYear).first<any>(),
    db().prepare(`SELECT season_number FROM career_mvp_reveals`).all<{ season_number: number }>(),
  ]);
  const visiblePlayerIds = new Set(players.map(player => player.id));
  const finalizedAwards = (finalizedRows.results as Record<string, unknown>[]).flatMap(row => {
    const award = parseJson(row.snapshot, null) as MonthlyCareerAward | null;
    return award?.month ? [visibleMonthlyAward(award, visiblePlayerIds)] : [];
  });
  const monthlyHighlights = buildMonthlyCareerHighlights(players, yearMatches, selectedYear, today, focusMonth, annualAwardsAvailableAt, finalizedAwards, monthlyFormation, monthlySelectionMinimumMatches);
  const seasonSnapshot = parseJson(seasonAwardRow?.snapshot, null);
  const careerHighlights = { ...monthlyHighlights, annualMvpAwaitingReveal: false, mvpRules: seasonMvpRules as typeof seasonMvpRules | null };
  const manualSeasonNumbers = new Set(manualSeasons.results.map(row => row.season_number));
  const manualSeasonWithoutSnapshot = yearMatches.some(match => {
    const seasonNumber = Number(match.config?.seasonNumber ?? 1);
    return seasonNumber > (seasonAwardRow?.season_number ?? 0) && manualSeasonNumbers.has(seasonNumber);
  });
  if (manualSeasonWithoutSnapshot) {
    careerHighlights.annualMvp = [];
    careerHighlights.annualMvpAvailable = false;
    careerHighlights.annualMvpAwaitingReveal = true;
  } else if (Array.isArray(seasonSnapshot?.annualMvp)) {
    const { revealed_from_place: revealedFromPlace } = seasonAwardRow;
    const published = publishedMvpEntries<typeof careerHighlights.annualMvp[number]>(seasonSnapshot.annualMvp, revealedFromPlace);
    careerHighlights.annualMvp = published.filter(entry => visiblePlayerIds.has(String(entry?.player?.id || "")));
    careerHighlights.annualMvpAwaitingReveal = seasonMvpRevealPending(seasonSnapshot.annualMvp, revealedFromPlace);
    careerHighlights.annualMvpAvailable = !careerHighlights.annualMvpAwaitingReveal || careerHighlights.annualMvp.length > 0;
    careerHighlights.annualMvpAvailableAt = String(seasonAwardRow?.ended_at || seasonAwardRow?.finalized_at || annualAwardsAvailableAt).slice(0, 10);
    careerHighlights.mvpRules = seasonSnapshot.mvpRules ?? null;
  } else if (careerHighlights.annualMvpAvailable) {
    const seasonStartedAt = String(careerRow?.season_started_at || "").slice(0, 10);
    const activeSeasonYear = selectedYear === Number(today.slice(0, 4)) && (!seasonStartedAt || seasonStartedAt <= today);
    const mvp = await loadSeasonMvp({
      seasonNumber: activeSeasonYear ? Number(careerRow?.season_number || 1) : undefined,
      startedAt: activeSeasonYear ? seasonStartedAt || null : yearFrom,
      endedAt: activeSeasonYear ? today : yearTo,
    });
    careerHighlights.annualMvp = mvp.months.length ? mvp.podium : [];
  }
  // Rankings remain public; the match-by-match history follows the Partidas access policy.
  const versus = { ...statistics.versus, totalMatches: statistics.versus.matches.length,
    matchDetailsRestricted: !account, matches: account ? statistics.versus.matches : [] };
  return Response.json({ from, to, players, ...statistics, versus, careerHighlights }, { headers: { "cache-control": "private, no-store", vary: "Cookie, Authorization" } });
}

function parseJson(value: unknown, fallback: any) { try { return value ? JSON.parse(String(value)) : fallback; } catch { return fallback; } }
function visibleMonthlyAward(award: MonthlyCareerAward, visiblePlayerIds: Set<string>): MonthlyCareerAward {
  return {
    ...award,
    playerOfMonth: award.playerOfMonth && visiblePlayerIds.has(award.playerOfMonth.player.id) ? award.playerOfMonth : null,
    selection: award.selection.filter(entry => visiblePlayerIds.has(entry.player.id)),
  };
}
function annualAwardsDate(year: number, nextSeasonResetAt: unknown) {
  const fallback = `${year}-12-31`, reset = new Date(String(nextSeasonResetAt || ""));
  if (!Number.isFinite(reset.getTime())) return fallback;
  const lastSeasonDay = new Date(reset.getTime() - 86400000).toISOString().slice(0, 10);
  return lastSeasonDay.startsWith(`${year}-12-`) ? lastSeasonDay : fallback;
}
