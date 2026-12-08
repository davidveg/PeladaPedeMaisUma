import { db } from "./database";
import { careerConfigFromRow } from "./career";

export async function loadPlayerManagement() {
  const [players, weights, careerRow] = await Promise.all([
    db().prepare(`SELECT p.id,p.full_name fullName,p.display_name displayName,p.nickname,p.aliases,p.type,
      p.primary_position primaryPosition,p.secondary_position secondaryPosition,p.speed,p.skill,p.marking,
      p.tactical_intelligence tacticalIntelligence,p.competitiveness,p.goalkeeper_positioning goalkeeperPositioning,
      p.goal_exit goalExit,p.goalkeeper_safety goalkeeperSafety,p.goalkeeper_leadership goalkeeperLeadership,
      p.momentum,p.result_momentum resultMomentum,p.voting_momentum votingMomentum,p.career_rating_adjustment careerRatingAdjustment,
      p.photo_url photoUrl,p.active,p.notes,p.updated_at updatedAt,
      (EXISTS(SELECT 1 FROM player_account_links l WHERE l.player_id=p.id)
        OR EXISTS(SELECT 1 FROM member_accounts m WHERE m.player_id=p.id)) accountLinked
      FROM players p WHERE p.deleted_at IS NULL ORDER BY p.display_name COLLATE NOCASE`).all(),
    db().prepare(`SELECT speed_weight speedWeight, skill_weight skillWeight, marking_weight markingWeight,
      tactical_intelligence_weight tacticalIntelligenceWeight, competitiveness_weight competitivenessWeight,
      goalkeeper_defenses_weight goalkeeperDefensesWeight, goalkeeper_positioning_weight goalkeeperPositioningWeight,
      goalkeeper_safety_weight goalkeeperSafetyWeight, goalkeeper_footwork_weight goalkeeperFootworkWeight,
      goalkeeper_leadership_weight goalkeeperLeadershipWeight FROM system_configuration WHERE id=1`).first(),
    db().prepare("SELECT * FROM career_configuration WHERE id=1").first(),
  ]);
  const career = careerConfigFromRow(careerRow);
  return {
    players: players.results.map(player => ({
      ...player, aliases: JSON.parse(String(player.aliases || "[]")), active: Boolean(player.active),
      accountLinked: Boolean(player.accountLinked),
    })),
    config: {
      ...weights, ratingSystemVersion: 2,
      resultMomentumMultiplier: career.resultMomentumMultiplier, momentumMultiplier: career.momentumMultiplier,
      showContributions: career.trackContributions, cardTiersEnabled: career.cardTiersEnabled,
      cardBronzeMax: career.cardBronzeMax, cardSilverMax: career.cardSilverMax, cardGoldMax: career.cardGoldMax,
    },
  };
}
