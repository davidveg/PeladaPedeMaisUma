import { careerVotingMode, selectionRequirements, validateSelectionPicks } from "../../../../lib/match-selection";
import { careerVoteForAuthenticatedPlayer, validateCareerVote } from "../../../../lib/career";
import { careerMatchFromRow, finalizeIfExpired, getCareerConfig } from "../../../../lib/career-service";
import { audit, currentPlayerAccount, db, ensureDb } from "../../../../lib/database";

async function context(token: string) {
  await ensureDb();
  let row: any = await db().prepare(
    `SELECT c.*,s.match_title,s.match_date,s.snapshot
     FROM career_matches c
     JOIN team_separations s ON s.id=c.separation_id
     WHERE c.voting_token=? AND s.deleted_at IS NULL`,
  ).bind(token).first();
  if (!row) return null;

  await finalizeIfExpired(row);
  row = await db().prepare(
    `SELECT c.*,s.match_title,s.match_date,s.snapshot
     FROM career_matches c
     JOIN team_separations s ON s.id=c.separation_id
     WHERE c.id=? AND s.deleted_at IS NULL`,
  ).bind(row.id).first();

  if (!row) return null;
  const snapshot = JSON.parse(row.snapshot);
  const participation = row.participation_snapshot ? JSON.parse(row.participation_snapshot) : snapshot;
  const players = [
    ...(participation.blue || []).map((player: any) => ({ ...player, team: "BLUE" })),
    ...(participation.yellow || []).map((player: any) => ({ ...player, team: "YELLOW" })),
  ];
  const config = JSON.parse(row.config_snapshot || "{}");
  return { row, players, selectionVoting: careerVotingMode(config) === "MATCH_SELECTION", formation: config.matchSelectionFormation };
}

export async function GET(request: Request) {
  const headers = { "cache-control": "private, no-store", vary: "Cookie, Authorization, X-Career-Selection" };
  const account: any = await currentPlayerAccount(request);
  if (!account) return Response.json({ error: "Entre na sua conta para consultar a votação." }, { status: 401, headers });
  const token = new URL(request.url).searchParams.get("token") || "";
  const data = await context(token);
  if (!data) return Response.json({ error: "Link de votação inválido." }, { status: 404, headers });

  if (data.selectionVoting && request.headers.has("Authorization") && request.headers.get("X-Career-Selection") !== "1") {
    return Response.json({ error: "Atualize o aplicativo para votar na Seleção da Partida ou abra o link da votação pelo site." }, { status: 426, headers });
  }

  const [config, currentPlayerRows] = await Promise.all([
    getCareerConfig(),
    db().prepare(`SELECT id,photo_url FROM players WHERE deleted_at IS NULL`).all(),
  ]) as [any, { results: any[] }];
  const match = careerMatchFromRow(data.row);
  const names = Object.fromEntries(data.players.map((player: any) => [player.id, player.displayName]));
  const currentPhotos = new Map(currentPlayerRows.results.map(player => [String(player.id), player.photo_url ? String(player.photo_url) : null]));
  const photoFor = (player: any) => currentPhotos.has(String(player.id)) ? currentPhotos.get(String(player.id)) : player.photoUrl || null;
  const voterPlayerId = String(account?.playerId || "");
  const voterPlayer = data.players.find((player: any) => player.id === voterPlayerId);
  const accountType = account?.accountType === "administrator" ? "administrator" : "member";
  const existingVote = account && voterPlayerId
    ? await db().prepare(
      `SELECT id FROM career_ballots
       WHERE career_match_id=?
         AND (voter_player_id=? OR (voter_account_type=? AND voter_account_id=?))`,
    ).bind(data.row.id, voterPlayerId, accountType, account.id).first()
    : null;
  const expired = new Date(data.row.closes_at).getTime() <= Date.now();

  let contributions: any[] = [];
  if (config.trackContributions) {
    const rows = (await db().prepare(
      `SELECT scorer_player_id,assist_player_id,team,is_own_goal
       FROM career_match_contributions
       WHERE career_match_id=?
       ORDER BY goal_position, created_at, rowid`,
    ).bind(data.row.id).all()).results as any[];
    contributions = rows.map(goal => ({
      team: goal.team,
      scorerName: names[goal.scorer_player_id] || "Jogador",
      assistName: goal.assist_player_id ? names[goal.assist_player_id] || "Jogador" : null,
      ownGoal: Boolean(goal.is_own_goal),
    }));
  }

  return Response.json({
    enabled: config.enabled,
    showContributions: config.trackContributions,
    match: { ...match, matchTitle: data.row.match_title, matchDate: data.row.match_date, contributions },
    ...(data.selectionVoting ? { selectionRequirements: selectionRequirements(data.players, voterPlayerId, data.formation) } : {}),
    players: data.players.map((player: any) => ({
      id: player.id,
      displayName: player.displayName,
      primaryPosition: player.primaryPosition,
      ...(data.selectionVoting ? { selectionPosition: player.selectionPosition } : {}),
      photoUrl: photoFor(player),
      team: player.team,
    })),
    viewer: {
      authenticated: Boolean(account),
      accountType: account?.accountType || null,
      hasPlayerAssociation: Boolean(voterPlayerId),
      player: voterPlayer ? { id: voterPlayer.id, displayName: voterPlayer.displayName, photoUrl: photoFor(voterPlayer), team: voterPlayer.team } : null,
      isParticipant: Boolean(voterPlayer),
      hasVoted: Boolean(existingVote),
      canVote: Boolean(account && voterPlayer && !existingVote && config.enabled && data.row.status === "OPEN" && !expired),
    },
  }, { headers });
}

export async function POST(request: Request) {
  const account: any = await currentPlayerAccount(request);
  if (!account) return Response.json({ error: "Faça login com sua conta de jogador para votar." }, { status: 401 });
  if (!account.playerId) return Response.json({ error: "Associe sua conta a um jogador antes de votar." }, { status: 403 });

  const payload = await request.json().catch(() => ({})) as Record<string, unknown>;
  const token = String(payload.token || "");
  const data = await context(token);
  if (!data) return Response.json({ error: "Link de votação inválido." }, { status: 404 });

  const config = await getCareerConfig();
  if (!config.enabled) return Response.json({ error: "O Modo Carreira está temporariamente desativado." }, { status: 403 });
  if (data.row.status !== "OPEN") return Response.json({ error: "Esta votação já foi encerrada e os resultados são finais." }, { status: 409 });
  if (new Date(data.row.closes_at).getTime() <= Date.now()) return Response.json({ error: "O prazo desta votação terminou." }, { status: 409 });

  const voterPlayerId = String(account.playerId);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const accountType = account.accountType === "administrator" ? "administrator" : "member";
  // Match eligibility is checked again in the same statement that records the ballot.
  const guard = `FROM career_matches c JOIN team_separations s ON s.id=c.separation_id
    WHERE c.id=? AND c.status='OPEN' AND c.closes_at>? AND s.deleted_at IS NULL
      AND c.participation_snapshot IS ? AND s.snapshot=?`;
  const guardValues = [data.row.id, now, data.row.participation_snapshot, data.row.snapshot];
  try {
    let result;
    if (data.selectionVoting) {
      const picks = payload.selectionPicks;
      if (!validateSelectionPicks(picks, data.players, voterPlayerId, true, data.formation)) {
        return Response.json({ error: "Revise a seleção: preencha as vagas disponíveis com participantes da posição, sem repetir jogadores ou votar em si." }, { status: 400 });
      }
      result = await db().prepare(
        `INSERT INTO career_selection_votes
         (id,career_match_id,voter_player_id,voter_account_type,voter_account_id,selection_picks,created_at)
         SELECT ?,c.id,?,?,?,?,? ${guard}`,
      ).bind(id, voterPlayerId, accountType, account.id, JSON.stringify(picks.map(({ playerId, position }) => ({ playerId, position }))), now, ...guardValues).run();
    } else {
      const vote = careerVoteForAuthenticatedPlayer(payload, String(account.playerId));
      const validation = validateCareerVote(vote, data.players.map((player: any) => player.id));
      if (validation) return Response.json({ error: validation }, { status: 400 });
      result = await db().prepare(
        `INSERT INTO career_votes
         (id,career_match_id,voter_player_id,motm_third_id,motm_second_id,motm_first_id,dotm_third_id,dotm_second_id,dotm_first_id,partner_id,fair_play_id,defense_id,created_at,voter_account_type,voter_account_id)
         SELECT ?,c.id,?,?,?,?,?,?,?,?,?,?,?,?,? ${guard}`,
      ).bind(id, vote.voterPlayerId, vote.motmThirdId, vote.motmSecondId, vote.motmFirstId,
        vote.dotmThirdId, vote.dotmSecondId, vote.dotmFirstId, vote.partnerId || null, vote.fairPlayId || null, vote.defenseId || null,
        now, accountType, account.id, ...guardValues).run();
    }
    if (Number(result.meta?.changes ?? 0) !== 1) {
      return Response.json({ error: "A votação ou a lista de participantes mudou. Atualize a página e tente novamente." }, { status: 409 });
    }
  } catch (error: any) {
    if (String(error?.message || error).toLowerCase().includes("unique")) {
      return Response.json({ error: "Você já registrou um voto nesta partida pelo site ou aplicativo." }, { status: 409 });
    }
    throw error;
  }

  await audit(accountType === "administrator" ? account.id : null, "CAREER_VOTE", "career_vote", id, {
    careerMatchId: data.row.id,
    voterPlayerId,
    voterAccountId: account.id,
    voterAccountType: accountType,
  });
  return Response.json({ ok: true, message: "Voto registrado. Obrigado por participar!" }, { status: 201 });
}
