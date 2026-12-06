import { audit, db, ensureDb, staffRequired } from "../../../../../lib/database";

type OrderInput = { matchId?: unknown; previousOrder?: unknown; goalIds?: unknown };

const sameOrder = (first: string[], second: string[]) => first.every((id, index) => id === second[index]);

function readIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 198 ||
      !value.every(id => typeof id === "string" && id.length > 0) || new Set(value).size !== value.length) return null;
  return value;
}

export async function PUT(request: Request) {
  const admin = await staffRequired(request, "MATCH_RESULTS_MANAGE");
  if (!admin) return Response.json({ error: "Não autorizado." }, { status: 401 });

  const payload: OrderInput | null = await request.json().catch(() => null);
  const matchId = payload?.matchId;
  const previousOrder = readIds(payload?.previousOrder);
  const goalIds = readIds(payload?.goalIds);
  if (typeof matchId !== "string" || !matchId || !previousOrder || !goalIds ||
      previousOrder.length !== goalIds.length || !goalIds.every(id => previousOrder.includes(id))) {
    return Response.json({ error: "Envie a ordem completa dos lances da partida, sem repetições." }, { status: 400 });
  }

  await ensureDb();
  const database = db();
  const match = await database.prepare(`
    SELECT c.updated_at FROM career_matches c
    JOIN team_separations s ON s.id=c.separation_id
    WHERE c.id=? AND s.deleted_at IS NULL
  `).bind(matchId).first<{ updated_at: string }>();
  if (!match) return Response.json({ error: "Partida não encontrada." }, { status: 404 });

  const saved = await database.prepare(`
    SELECT id FROM career_match_contributions
    WHERE career_match_id=? ORDER BY goal_position, created_at, rowid
  `).bind(matchId).all<{ id: string }>();
  const currentOrder = saved.results.map(goal => goal.id);
  const conflict = () => Response.json({
    error: "Os lances mudaram durante a edição. Atualize a partida e tente novamente.",
  }, { status: 409 });
  const success = () => Response.json({ ok: true, message: "Ordem dos gols salva." });
  if (currentOrder.length !== goalIds.length) return conflict();
  if (sameOrder(currentOrder, goalIds)) return success();
  if (!sameOrder(currentOrder, previousOrder)) return conflict();

  const now = new Date(Math.max(Date.now(), Date.parse(match.updated_at) + 1 || 0)).toISOString();
  try {
    const [revision] = await database.batch([
      // A failed revision check rolls back the batch via the existing NOT NULL constraint.
      database.prepare(`
        UPDATE career_matches SET updated_at=CASE WHEN updated_at=? AND EXISTS (
          SELECT 1 FROM team_separations WHERE id=career_matches.separation_id AND deleted_at IS NULL
        ) THEN ? ELSE NULL END WHERE id=?
      `).bind(match.updated_at, now, matchId),
      database.prepare(`
        UPDATE career_match_contributions AS goal
        SET goal_position=ordered.key
        FROM json_each(?) AS ordered
        WHERE goal.career_match_id=? AND goal.id=ordered.value
          AND EXISTS (SELECT 1 FROM career_matches WHERE id=goal.career_match_id AND updated_at=?)
      `).bind(JSON.stringify(goalIds), matchId, now),
    ]);
    if (revision.meta.changes !== 1) return conflict();
  } catch (error) {
    if (String(error).includes("career_matches.updated_at")) return conflict();
    throw error;
  }
  await audit(admin.id, "CAREER_GOAL_ORDER_UPDATED", "career_match", matchId, { goalIds }, { goalIds: previousOrder });
  return success();
}
