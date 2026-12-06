import type { MatchContributionInput } from "./match-contributions";

export function moveGoal<T>(goals: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= goals.length || target < 0 || target >= goals.length) return goals;
  const next = [...goals];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function resizeGoalList(goals: MatchContributionInput[], blueScore: number, yellowScore: number) {
  const remaining = { BLUE: blueScore, YELLOW: yellowScore };
  const next = goals.filter(goal => {
    if (remaining[goal.team] <= 0) return false;
    remaining[goal.team] -= 1;
    return true;
  });
  for (const team of ["BLUE", "YELLOW"] as const) {
    for (let position = 0; position < remaining[team]; position++) {
      next.push({ team, scorerPlayerId: "", assistPlayerId: "", ownGoal: false });
    }
  }
  return next;
}
