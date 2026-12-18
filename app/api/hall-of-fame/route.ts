import { loadHallOfFame } from "../../../lib/player-engagement-store";

export async function GET() {
  const hall = await loadHallOfFame();
  return Response.json(hall, { headers: { "cache-control": "no-store" } });
}
