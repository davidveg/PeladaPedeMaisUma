import { getRuntimeBindings } from "./runtime-bindings";
import { defaultSeasonResetAt } from "./career";
import { logEvent } from "./logger";
import { splitLegacyMomentumSources } from "./momentum-sources";
import type { ModeratorPermission } from "./moderator-permissions";

const statements = [
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, full_name TEXT NOT NULL, display_name TEXT NOT NULL, nickname TEXT, aliases TEXT NOT NULL DEFAULT '[]', type TEXT NOT NULL DEFAULT 'monthly', primary_position TEXT NOT NULL, secondary_position TEXT, speed REAL NOT NULL, skill REAL NOT NULL, marking REAL NOT NULL DEFAULT 3, tactical_intelligence REAL NOT NULL DEFAULT 3, competitiveness REAL NOT NULL DEFAULT 3, goalkeeper_positioning REAL NOT NULL DEFAULT 3, goal_exit REAL NOT NULL DEFAULT 3, goalkeeper_safety REAL NOT NULL DEFAULT 3, goalkeeper_leadership REAL NOT NULL DEFAULT 3, momentum REAL NOT NULL DEFAULT 0, result_momentum REAL NOT NULL DEFAULT 0, voting_momentum REAL NOT NULL DEFAULT 0, career_rating_adjustment REAL NOT NULL DEFAULT 0, photo_url TEXT, active INTEGER NOT NULL DEFAULT 1, notes TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS administrators (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 1, promoted_from_member INTEGER NOT NULL DEFAULT 0, last_login_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, administrator_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS member_accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, player_id TEXT UNIQUE, role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','moderator')), active INTEGER NOT NULL DEFAULT 1, last_login_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS member_sessions (id TEXT PRIMARY KEY, member_account_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS member_sessions_account_idx ON member_sessions(member_account_id)`,
  `CREATE TABLE IF NOT EXISTS login_rate_limits (id TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, window_started_at TEXT NOT NULL, blocked_until TEXT, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS login_rate_limits_updated_idx ON login_rate_limits(updated_at)`,
  `CREATE TABLE IF NOT EXISTS upload_objects (object_key TEXT PRIMARY KEY, purpose TEXT NOT NULL CHECK(purpose IN ('players','branding')), owner_account_type TEXT NOT NULL CHECK(owner_account_type IN ('administrator','member')), owner_account_id TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, content_type TEXT, status TEXT NOT NULL CHECK(status IN ('uploading','pending','attached','rejected','deleted')), attached_entity_type TEXT, attached_entity_id TEXT, created_at TEXT NOT NULL, attached_at TEXT, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS upload_objects_owner_idx ON upload_objects(owner_account_type,owner_account_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS upload_objects_status_idx ON upload_objects(status,updated_at)`,
  `CREATE TABLE IF NOT EXISTS moderator_permissions (member_account_id TEXT NOT NULL, permission TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by_administrator_id TEXT NOT NULL, PRIMARY KEY(member_account_id,permission))`,
  `CREATE INDEX IF NOT EXISTS moderator_permissions_account_idx ON moderator_permissions(member_account_id,enabled)`,
  `CREATE TABLE IF NOT EXISTS mobile_sessions (id TEXT PRIMARY KEY, account_type TEXT NOT NULL CHECK(account_type IN ('administrator','member')), account_id TEXT NOT NULL, access_token_hash TEXT NOT NULL UNIQUE, refresh_token_hash TEXT NOT NULL UNIQUE, previous_refresh_token_hash TEXT, previous_refresh_valid_until TEXT, access_expires_at TEXT NOT NULL, refresh_expires_at TEXT NOT NULL, revoked_at TEXT, replaced_by_session_id TEXT, device_name TEXT, last_used_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mobile_sessions_account_idx ON mobile_sessions(account_type,account_id)`,
  `CREATE INDEX IF NOT EXISTS mobile_sessions_refresh_idx ON mobile_sessions(refresh_token_hash)`,
  `CREATE TABLE IF NOT EXISTS mobile_idempotency_keys (id TEXT PRIMARY KEY, administrator_id TEXT NOT NULL, operation TEXT NOT NULL, idempotency_key TEXT NOT NULL, status_code INTEGER NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(administrator_id,operation,idempotency_key))`,
  `CREATE TABLE IF NOT EXISTS mobile_push_tokens (id TEXT PRIMARY KEY, account_type TEXT NOT NULL CHECK(account_type IN ('administrator','member')), account_id TEXT NOT NULL, mobile_session_id TEXT, expo_push_token TEXT NOT NULL UNIQUE, platform TEXT NOT NULL, device_name TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS mobile_push_tokens_account_idx ON mobile_push_tokens(account_type,account_id,active)`,
  `CREATE TABLE IF NOT EXISTS push_notification_deliveries (id TEXT PRIMARY KEY, career_match_id TEXT NOT NULL, push_token_id TEXT NOT NULL, status TEXT NOT NULL, ticket_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(career_match_id,push_token_id))`,
  `CREATE INDEX IF NOT EXISTS push_notification_deliveries_match_idx ON push_notification_deliveries(career_match_id)`,
  `CREATE TABLE IF NOT EXISTS scheduled_matches (id TEXT PRIMARY KEY, title TEXT NOT NULL, match_at TEXT NOT NULL, confirmation_deadline TEXT NOT NULL, location TEXT, weather_snapshot TEXT, weather_updated_at TEXT, max_changes INTEGER NOT NULL DEFAULT 2, status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED','CANCELLED')), created_by_administrator_id TEXT NOT NULL, separation_id TEXT, closed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS scheduled_matches_status_date_idx ON scheduled_matches(status,match_at)`,
  `CREATE TABLE IF NOT EXISTS player_absence_periods (id TEXT PRIMARY KEY, player_id TEXT NOT NULL UNIQUE, start_date TEXT NOT NULL, end_date TEXT NOT NULL, reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS player_absence_periods_dates_idx ON player_absence_periods(start_date,end_date)`,
  `CREATE TABLE IF NOT EXISTS match_attendance (id TEXT PRIMARY KEY, match_id TEXT NOT NULL, player_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PRESENT','ABSENT')), change_count INTEGER NOT NULL DEFAULT 0, responded_by_account_type TEXT, responded_by_account_id TEXT, updated_by_administrator_id TEXT, absence_period_id TEXT, absence_previous_status TEXT, absence_previous_change_count INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(match_id,player_id))`,
  `CREATE INDEX IF NOT EXISTS match_attendance_match_idx ON match_attendance(match_id,status)`,
  `CREATE TABLE IF NOT EXISTS match_guest_preconfirmations (id TEXT PRIMARY KEY, match_id TEXT NOT NULL, player_id TEXT NOT NULL, created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(match_id,player_id))`,
  `CREATE INDEX IF NOT EXISTS match_guest_preconfirmations_match_idx ON match_guest_preconfirmations(match_id)`,
  `CREATE TABLE IF NOT EXISTS match_separation_drafts (id TEXT PRIMARY KEY, match_id TEXT NOT NULL UNIQUE, snapshot TEXT NOT NULL, manually_adjusted INTEGER NOT NULL DEFAULT 0, present_player_ids TEXT NOT NULL, proposal_number INTEGER NOT NULL DEFAULT 1, created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS match_separation_drafts_match_idx ON match_separation_drafts(match_id)`,
  `CREATE TABLE IF NOT EXISTS account_notifications (id TEXT PRIMARY KEY, account_type TEXT NOT NULL CHECK(account_type IN ('administrator','member')), account_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, match_id TEXT, action_url TEXT, read_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS account_notifications_account_idx ON account_notifications(account_type,account_id,created_at)`,
  `CREATE TABLE IF NOT EXISTS account_notification_preferences (id TEXT PRIMARY KEY, account_type TEXT NOT NULL CHECK(account_type IN ('administrator','member')), account_id TEXT NOT NULL, attendance_in_app INTEGER NOT NULL DEFAULT 1, attendance_push INTEGER NOT NULL DEFAULT 1, matches_in_app INTEGER NOT NULL DEFAULT 1, matches_push INTEGER NOT NULL DEFAULT 1, separations_in_app INTEGER NOT NULL DEFAULT 1, separations_push INTEGER NOT NULL DEFAULT 1, app_updates_in_app INTEGER NOT NULL DEFAULT 1, app_updates_push INTEGER NOT NULL DEFAULT 1, career_votes_push INTEGER NOT NULL DEFAULT 1, page_size INTEGER NOT NULL DEFAULT 10, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(account_type,account_id))`,
  `CREATE INDEX IF NOT EXISTS account_notification_preferences_account_idx ON account_notification_preferences(account_type,account_id)`,
  `CREATE TABLE IF NOT EXISTS mobile_release_configuration (id INTEGER PRIMARY KEY, latest_version TEXT NOT NULL DEFAULT '1.0.0', android_build INTEGER NOT NULL DEFAULT 1, ios_build INTEGER NOT NULL DEFAULT 1, minimum_android_build INTEGER NOT NULL DEFAULT 1, minimum_ios_build INTEGER NOT NULL DEFAULT 1, android_enabled INTEGER NOT NULL DEFAULT 0, ios_enabled INTEGER NOT NULL DEFAULT 0, android_url TEXT, ios_url TEXT, release_notes TEXT NOT NULL DEFAULT '', published_at TEXT, published_by_administrator_id TEXT, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS notification_push_deliveries (id TEXT PRIMARY KEY, notification_id TEXT NOT NULL, push_token_id TEXT NOT NULL, status TEXT NOT NULL, ticket_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(notification_id,push_token_id))`,
  `CREATE INDEX IF NOT EXISTS notification_push_notification_idx ON notification_push_deliveries(notification_id)`,
  `CREATE TABLE IF NOT EXISTS player_account_links (player_id TEXT PRIMARY KEY, account_type TEXT NOT NULL, account_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (id TEXT PRIMARY KEY, administrator_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS member_password_reset_tokens (id TEXT PRIMARY KEY, member_account_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS member_password_reset_account_idx ON member_password_reset_tokens(member_account_id,created_at)`,
  `CREATE TABLE IF NOT EXISTS team_separations (id TEXT PRIMARY KEY, match_title TEXT NOT NULL, match_date TEXT, location TEXT, original_text TEXT NOT NULL, snapshot TEXT NOT NULL, manually_adjusted INTEGER NOT NULL DEFAULT 0, arrival_order TEXT, match_draft TEXT, balance_score REAL NOT NULL, balance_classification TEXT NOT NULL, confirmed_at TEXT NOT NULL, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS team_separations_statistics_date_idx ON team_separations(match_date,deleted_at)`,
  `CREATE TRIGGER IF NOT EXISTS scheduled_matches_delete_cascade BEFORE DELETE ON scheduled_matches BEGIN DELETE FROM match_attendance WHERE match_id=OLD.id; DELETE FROM match_guest_preconfirmations WHERE match_id=OLD.id; DELETE FROM match_separation_drafts WHERE match_id=OLD.id; DELETE FROM account_notifications WHERE match_id=OLD.id; UPDATE team_separations SET deleted_at=COALESCE(deleted_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=OLD.separation_id; END`,
  `CREATE TABLE IF NOT EXISTS system_configuration (id INTEGER PRIMARY KEY, default_player_count INTEGER NOT NULL, minimum_recommended_players INTEGER NOT NULL, maximum_recommended_players INTEGER NOT NULL, speed_weight REAL NOT NULL, skill_weight REAL NOT NULL, marking_weight REAL NOT NULL, tactical_intelligence_weight REAL NOT NULL DEFAULT 0.20, competitiveness_weight REAL NOT NULL DEFAULT 0.05, goalkeeper_defenses_weight REAL NOT NULL DEFAULT 0.40, goalkeeper_positioning_weight REAL NOT NULL DEFAULT 0.25, goalkeeper_safety_weight REAL NOT NULL DEFAULT 0.20, goalkeeper_footwork_weight REAL NOT NULL DEFAULT 0.10, goalkeeper_leadership_weight REAL NOT NULL DEFAULT 0.05, maximum_position_difference INTEGER NOT NULL, protected_top_players_percentage REAL NOT NULL, default_reserve_count INTEGER NOT NULL, algorithm_attempts INTEGER NOT NULL, historical_learning_enabled INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS instance_configuration (id INTEGER PRIMARY KEY, site_name TEXT NOT NULL DEFAULT 'Pelada Pede Mais Uma', site_short_name TEXT NOT NULL DEFAULT 'Pelada', site_tagline TEXT NOT NULL DEFAULT 'Times equilibrados. Resenha garantida.', footer_text TEXT NOT NULL DEFAULT 'Times equilibrados. Resenha garantida.', logo_url TEXT, favicon_url TEXT, share_image_url TEXT, public_logo_size INTEGER NOT NULL DEFAULT 44, admin_logo_size INTEGER NOT NULL DEFAULT 54, show_public_brand_text INTEGER NOT NULL DEFAULT 1, show_admin_brand_text INTEGER NOT NULL DEFAULT 1, primary_color TEXT NOT NULL DEFAULT '#174D3B', admin_sidebar_color TEXT NOT NULL DEFAULT '#133F31', public_sidebar_color TEXT, public_topbar_color TEXT, secondary_color TEXT NOT NULL DEFAULT '#D9F36B', background_color TEXT NOT NULL DEFAULT '#F5F7F3', surface_color TEXT NOT NULL DEFAULT '#FFFFFF', text_color TEXT NOT NULL DEFAULT '#15241F', muted_color TEXT NOT NULL DEFAULT '#68756F', management_background_color TEXT NOT NULL DEFAULT '#0F1612', management_surface_color TEXT NOT NULL DEFAULT '#18211D', management_text_color TEXT NOT NULL DEFAULT '#F2F5F3', management_muted_color TEXT NOT NULL DEFAULT '#98A69F', management_button_color TEXT NOT NULL DEFAULT '#D3EB7A', management_button_text_color TEXT NOT NULL DEFAULT '#172018', control_surface_color TEXT NOT NULL DEFAULT '#202B26', control_text_color TEXT NOT NULL DEFAULT '#F2F5F3', team_blue_color TEXT NOT NULL DEFAULT '#1768E5', team_yellow_color TEXT NOT NULL DEFAULT '#F4BF20', team_blue_name TEXT NOT NULL DEFAULT 'Azul', team_yellow_name TEXT NOT NULL DEFAULT 'Amarelo', tactical_formations TEXT NOT NULL DEFAULT '[{"defenders":2,"midfielders":3,"attackers":1},{"defenders":2,"midfielders":2,"attackers":2}]', app_name TEXT NOT NULL DEFAULT 'Pelada Pede Mais Uma', app_tagline TEXT NOT NULL DEFAULT 'Entre para a partida', app_primary_color TEXT NOT NULL DEFAULT '#0B3D2E', app_secondary_color TEXT NOT NULL DEFAULT '#D9F36B', app_background_color TEXT NOT NULL DEFAULT '#F6F4EC', app_text_color TEXT NOT NULL DEFAULT '#17221D', default_match_title TEXT NOT NULL DEFAULT 'Pelada', default_match_weekday INTEGER NOT NULL DEFAULT 0, default_match_time TEXT NOT NULL DEFAULT '09:00', default_match_location TEXT NOT NULL DEFAULT 'Rio de Janeiro, Brasil', confirmation_lead_minutes INTEGER NOT NULL DEFAULT 60, manual_separation_enabled INTEGER NOT NULL DEFAULT 0, separation_drafts_enabled INTEGER NOT NULL DEFAULT 0, guest_preconfirmation_enabled INTEGER NOT NULL DEFAULT 0, guest_confirmation_threshold INTEGER NOT NULL DEFAULT 16, guest_self_confirmation_enabled INTEGER NOT NULL DEFAULT 0, guest_self_confirmation_lead_hours INTEGER NOT NULL DEFAULT 48, finance_enabled INTEGER NOT NULL DEFAULT 1, automatic_guest_charge_enabled INTEGER NOT NULL DEFAULT 0, automatic_guest_charge_amount_cents INTEGER NOT NULL DEFAULT 0, delinquency_attendance_block_enabled INTEGER NOT NULL DEFAULT 0, allow_insecure_local_network_auth INTEGER NOT NULL DEFAULT 0, timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo', updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, administrator_id TEXT, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, previous_data TEXT, new_data TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS career_configuration (id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, track_contributions INTEGER NOT NULL DEFAULT 1, card_tiers_enabled INTEGER NOT NULL DEFAULT 0, card_bronze_max REAL NOT NULL DEFAULT 2.4, card_silver_max REAL NOT NULL DEFAULT 3.9, card_gold_max REAL NOT NULL DEFAULT 4.5, season_duration_months INTEGER NOT NULL DEFAULT 12, season_started_at TEXT, next_season_reset_at TEXT, season_number INTEGER NOT NULL DEFAULT 1, monthly_team_goalkeepers INTEGER NOT NULL DEFAULT 1, monthly_team_defenders INTEGER NOT NULL DEFAULT 2, monthly_team_midfielders INTEGER NOT NULL DEFAULT 2, monthly_team_attackers INTEGER NOT NULL DEFAULT 2, monthly_selection_minimum_matches INTEGER NOT NULL DEFAULT 2, result_momentum_multiplier REAL NOT NULL DEFAULT 1, momentum_multiplier REAL NOT NULL DEFAULT 1, attendance_bonus_enabled INTEGER NOT NULL DEFAULT 0, attendance_bonus_default_value REAL NOT NULL DEFAULT 0.1, winner_bonus REAL NOT NULL DEFAULT 0.1, loser_penalty REAL NOT NULL DEFAULT -0.1, motm_third REAL NOT NULL DEFAULT 0.1, motm_second REAL NOT NULL DEFAULT 0.2, motm_first REAL NOT NULL DEFAULT 0.3, dotm_third REAL NOT NULL DEFAULT -0.1, dotm_second REAL NOT NULL DEFAULT -0.2, dotm_first REAL NOT NULL DEFAULT -0.3, partner_award REAL NOT NULL DEFAULT 0.1, fair_play_award REAL NOT NULL DEFAULT 0.1, defense_award REAL NOT NULL DEFAULT 0.1, voting_days INTEGER NOT NULL DEFAULT 5, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS career_matches (id TEXT PRIMARY KEY, separation_id TEXT NOT NULL UNIQUE, blue_score INTEGER NOT NULL, yellow_score INTEGER NOT NULL, winner_team TEXT NOT NULL, voting_token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'OPEN', closes_at TEXT NOT NULL, closed_at TEXT, created_by_administrator_id TEXT NOT NULL, config_snapshot TEXT NOT NULL, results_snapshot TEXT, participation_snapshot TEXT, attendance_bonus_value REAL, attendance_bonus_reason TEXT, attendance_bonus_applied_at TEXT, attendance_bonus_applied_by_administrator_id TEXT, team_momentum_applied INTEGER NOT NULL DEFAULT 0, votes_momentum_applied INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS career_matches_statistics_status_idx ON career_matches(status,closed_at)`,
  `CREATE TABLE IF NOT EXISTS career_votes (id TEXT PRIMARY KEY, career_match_id TEXT NOT NULL, voter_player_id TEXT NOT NULL, motm_third_id TEXT NOT NULL, motm_second_id TEXT NOT NULL, motm_first_id TEXT NOT NULL, dotm_third_id TEXT NOT NULL, dotm_second_id TEXT NOT NULL, dotm_first_id TEXT NOT NULL, partner_id TEXT, fair_play_id TEXT, defense_id TEXT, created_at TEXT NOT NULL, voter_account_type TEXT, voter_account_id TEXT, UNIQUE(career_match_id,voter_player_id))`,
  `CREATE INDEX IF NOT EXISTS career_votes_match_idx ON career_votes(career_match_id)`,
  `CREATE TABLE IF NOT EXISTS career_match_contributions (id TEXT PRIMARY KEY, career_match_id TEXT NOT NULL, scorer_player_id TEXT NOT NULL, assist_player_id TEXT, team TEXT NOT NULL, is_own_goal INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, goal_position INTEGER)`,
  `CREATE INDEX IF NOT EXISTS career_match_contributions_match_idx ON career_match_contributions(career_match_id)`,
  `CREATE INDEX IF NOT EXISTS career_match_contributions_scorer_idx ON career_match_contributions(scorer_player_id)`,
  `CREATE INDEX IF NOT EXISTS career_match_contributions_assist_idx ON career_match_contributions(assist_player_id)`,
  `CREATE TABLE IF NOT EXISTS monthly_career_awards (month TEXT PRIMARY KEY, year INTEGER NOT NULL, snapshot TEXT NOT NULL, finalized_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS monthly_career_awards_year_idx ON monthly_career_awards(year,month)`,
  `CREATE TABLE IF NOT EXISTS career_season_awards (season_number INTEGER PRIMARY KEY, year INTEGER NOT NULL, started_at TEXT, ended_at TEXT NOT NULL, snapshot TEXT NOT NULL, finalized_by_administrator_id TEXT NOT NULL, finalized_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS career_season_awards_year_idx ON career_season_awards(year,season_number)`,
  `CREATE TABLE IF NOT EXISTS career_mvp_reveals (season_number INTEGER PRIMARY KEY, revealed_from_place INTEGER NOT NULL DEFAULT 4 CHECK (revealed_from_place BETWEEN 1 AND 4))`,
  `CREATE TABLE IF NOT EXISTS hall_of_fame_honors (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, title TEXT NOT NULL, reason TEXT NOT NULL, season_number INTEGER NOT NULL, created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS hall_of_fame_honors_player_idx ON hall_of_fame_honors(player_id,season_number)`,
  `CREATE TABLE IF NOT EXISTS career_season_rating_reviews (season_number INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'PROPOSED' CHECK(status IN ('PROPOSED','APPLIED')), formula_version INTEGER NOT NULL, snapshot TEXT NOT NULL, created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL, applied_by_administrator_id TEXT, applied_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS player_season_rating_adjustments (id TEXT PRIMARY KEY, season_number INTEGER NOT NULL, player_id TEXT NOT NULL, previous_adjustment REAL NOT NULL, proposed_delta REAL NOT NULL, applied_delta REAL NOT NULL, new_adjustment REAL NOT NULL, metrics_snapshot TEXT NOT NULL, formula_version INTEGER NOT NULL, applied_by_administrator_id TEXT NOT NULL, applied_at TEXT NOT NULL, UNIQUE(season_number,player_id))`,
  `CREATE INDEX IF NOT EXISTS player_season_rating_adjustment_player_idx ON player_season_rating_adjustments(player_id,season_number)`,
  `CREATE TABLE IF NOT EXISTS financial_settings (scope_id TEXT PRIMARY KEY DEFAULT 'instance:1', default_monthly_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(default_monthly_fee_cents >= 0), default_due_day INTEGER NOT NULL DEFAULT 10 CHECK(default_due_day BETWEEN 1 AND 31), opening_balance_cents INTEGER NOT NULL DEFAULT 0, initial_competence TEXT, pix_key TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS financial_player_settings (scope_id TEXT NOT NULL DEFAULT 'instance:1', player_id TEXT NOT NULL, monthly_enabled INTEGER NOT NULL DEFAULT 1, custom_monthly_fee_cents INTEGER CHECK(custom_monthly_fee_cents IS NULL OR custom_monthly_fee_cents >= 0), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(scope_id,player_id))`,
  `CREATE TABLE IF NOT EXISTS financial_charges (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', player_id TEXT, match_id TEXT, type TEXT NOT NULL CHECK(type IN ('MONTHLY_FEE','SINGLE_MATCH','EXTRA','OTHER')), origin TEXT NOT NULL DEFAULT 'MANUAL', description TEXT NOT NULL, category TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), competence TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PAID','EXEMPT','CANCELLED')), created_by_administrator_id TEXT NOT NULL, cancelled_at TEXT, cancelled_by_administrator_id TEXT, cancellation_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS financial_charge_monthly_unique ON financial_charges(scope_id,player_id,type,competence) WHERE type='MONTHLY_FEE'`,
  `CREATE INDEX IF NOT EXISTS financial_charge_scope_competence_idx ON financial_charges(scope_id,competence)`,
  `CREATE INDEX IF NOT EXISTS financial_charge_player_idx ON financial_charges(player_id,competence)`,
  `CREATE TABLE IF NOT EXISTS financial_payments (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', charge_id TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), paid_at TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN ('PIX','CASH','TRANSFER','CARD','OTHER')), notes TEXT, status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('COMPLETED','REVERSED')), created_by_administrator_id TEXT NOT NULL, idempotency_key TEXT NOT NULL, reversed_at TEXT, reversed_by_administrator_id TEXT, reversal_reason TEXT, created_at TEXT NOT NULL, UNIQUE(scope_id,idempotency_key))`,
  `CREATE INDEX IF NOT EXISTS financial_payment_charge_idx ON financial_payments(charge_id,status)`,
  `CREATE TABLE IF NOT EXISTS financial_recurring_expenses (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', description TEXT NOT NULL, category TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), recurrence TEXT NOT NULL DEFAULT 'MONTHLY' CHECK(recurrence='MONTHLY'), due_day INTEGER NOT NULL CHECK(due_day BETWEEN 1 AND 31), supplier TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1, created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS financial_recurring_expense_scope_idx ON financial_recurring_expenses(scope_id,active)`,
  `CREATE TABLE IF NOT EXISTS financial_expenses (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', recurring_expense_id TEXT, type TEXT NOT NULL DEFAULT 'STANDARD', player_id TEXT, match_id TEXT, description TEXT NOT NULL, category TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), competence TEXT NOT NULL, due_date TEXT NOT NULL, paid_at TEXT, method TEXT, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PAID','CANCELLED')), supplier TEXT, notes TEXT, created_by_administrator_id TEXT NOT NULL, paid_by_administrator_id TEXT, payment_idempotency_key TEXT, cancelled_at TEXT, cancelled_by_administrator_id TEXT, cancellation_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS financial_expense_recurring_competence_unique ON financial_expenses(scope_id,recurring_expense_id,competence) WHERE recurring_expense_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS financial_expense_payment_idempotency_unique ON financial_expenses(scope_id,payment_idempotency_key) WHERE payment_idempotency_key IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS financial_expense_scope_competence_idx ON financial_expenses(scope_id,competence)`,
  `CREATE TABLE IF NOT EXISTS financial_movements (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')), category TEXT NOT NULL, description TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), occurred_at TEXT NOT NULL, method TEXT, player_id TEXT, charge_id TEXT, payment_id TEXT, expense_id TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVERSED')), created_by_administrator_id TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS financial_movement_payment_unique ON financial_movements(payment_id) WHERE payment_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS financial_movement_expense_unique ON financial_movements(expense_id) WHERE expense_id IS NOT NULL AND status='ACTIVE'`,
  `CREATE INDEX IF NOT EXISTS financial_movement_scope_date_idx ON financial_movements(scope_id,occurred_at)`,
  `CREATE TABLE IF NOT EXISTS financial_monthly_closures (id TEXT PRIMARY KEY, scope_id TEXT NOT NULL DEFAULT 'instance:1', competence TEXT NOT NULL, snapshot TEXT NOT NULL, closed_by_administrator_id TEXT NOT NULL, closed_at TEXT NOT NULL, UNIQUE(scope_id,competence))`,
  `CREATE TABLE IF NOT EXISTS financial_write_checks (violation INTEGER NOT NULL CONSTRAINT financial_write_conflict CHECK (violation = 0))`,
];
let ready: Promise<void> | undefined;
let readyDatabase: unknown;
export function db() { return getRuntimeBindings().DB; }
export async function ensureDb() {
  const currentDatabase = db();
  if (readyDatabase !== currentDatabase) {
    readyDatabase = currentDatabase;
    ready = undefined;
  }
  if (!ready) ready=(async()=>{
    const d=currentDatabase;
    for(const sql of statements) await d.prepare(sql).run();
    const administratorColumns=await d.prepare(`PRAGMA table_info(administrators)`).all();
    const migratedPromotedFromMember=!administratorColumns.results.some((column:any)=>column.name==="promoted_from_member");
    if(migratedPromotedFromMember) await d.prepare(`ALTER TABLE administrators ADD COLUMN promoted_from_member INTEGER NOT NULL DEFAULT 0`).run();
    await d.prepare(`UPDATE administrators SET promoted_from_member=1 WHERE promoted_from_member=0 AND id IN (SELECT entity_id FROM audit_logs WHERE action='MEMBER_PROMOTED_TO_ADMIN' AND entity_id IS NOT NULL)`).run();
    const memberAccountColumns=await d.prepare(`PRAGMA table_info(member_accounts)`).all();
    const migratedMemberRole=!memberAccountColumns.results.some((column:any)=>column.name==="role");
    if(migratedMemberRole) await d.prepare(`ALTER TABLE member_accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','moderator'))`).run();
    const mobileSessionColumns=await d.prepare(`PRAGMA table_info(mobile_sessions)`).all();
    const migratedMobileRefreshGrace=!mobileSessionColumns.results.some((column:any)=>column.name==="previous_refresh_token_hash");
    if(migratedMobileRefreshGrace) await d.prepare(`ALTER TABLE mobile_sessions ADD COLUMN previous_refresh_token_hash TEXT`).run();
    if(!mobileSessionColumns.results.some((column:any)=>column.name==="previous_refresh_valid_until")) await d.prepare(`ALTER TABLE mobile_sessions ADD COLUMN previous_refresh_valid_until TEXT`).run();
    await d.prepare(`CREATE INDEX IF NOT EXISTS mobile_sessions_previous_refresh_idx ON mobile_sessions(previous_refresh_token_hash,previous_refresh_valid_until)`).run();
    const playerColumns=await d.prepare(`PRAGMA table_info(players)`).all();
    const migratedPlayerMarking=!playerColumns.results.some((column:any)=>column.name==="marking");
    if(migratedPlayerMarking) await d.prepare(`ALTER TABLE players ADD COLUMN marking REAL NOT NULL DEFAULT 3`).run();
    const migratedPlayerMomentum=!playerColumns.results.some((column:any)=>column.name==="momentum");
    if(migratedPlayerMomentum) await d.prepare(`ALTER TABLE players ADD COLUMN momentum REAL NOT NULL DEFAULT 0`).run();
    const migratedSecondaryPosition=!playerColumns.results.some((column:any)=>column.name==="secondary_position");
    if(migratedSecondaryPosition) await d.prepare(`ALTER TABLE players ADD COLUMN secondary_position TEXT`).run();
    const migratedResultMomentum=!playerColumns.results.some((column:any)=>column.name==="result_momentum");
    if(migratedResultMomentum) await d.prepare(`ALTER TABLE players ADD COLUMN result_momentum REAL NOT NULL DEFAULT 0`).run();
    const migratedVotingMomentum=!playerColumns.results.some((column:any)=>column.name==="voting_momentum");
    if(migratedVotingMomentum) await d.prepare(`ALTER TABLE players ADD COLUMN voting_momentum REAL NOT NULL DEFAULT 0`).run();
    const migratedCareerRatingAdjustment=!playerColumns.results.some((column:any)=>column.name==="career_rating_adjustment");
    if(migratedCareerRatingAdjustment) await d.prepare(`ALTER TABLE players ADD COLUMN career_rating_adjustment REAL NOT NULL DEFAULT 0`).run();
    const momentumSourcesBackfilled=await d.prepare(`SELECT name FROM app_migrations WHERE name='split_momentum_sources_v1'`).first();
    if(!momentumSourcesBackfilled){
      await backfillMomentumSources(d);
      await d.prepare(`INSERT INTO app_migrations (name,applied_at) VALUES ('split_momentum_sources_v1',?)`).bind(new Date().toISOString()).run();
    }
    const migratedGoalkeeperPositioning=!playerColumns.results.some((column:any)=>column.name==="goalkeeper_positioning");
    if(migratedGoalkeeperPositioning) {
      await d.prepare(`ALTER TABLE players ADD COLUMN goalkeeper_positioning REAL NOT NULL DEFAULT 3`).run();
      await d.prepare(`UPDATE players SET goalkeeper_positioning=speed WHERE primary_position='Goleiro' OR type='goalkeeper'`).run();
    }
    const migratedGoalExit=!playerColumns.results.some((column:any)=>column.name==="goal_exit");
    if(migratedGoalExit) {
      await d.prepare(`ALTER TABLE players ADD COLUMN goal_exit REAL NOT NULL DEFAULT 3`).run();
      await d.prepare(`UPDATE players SET goal_exit=marking WHERE primary_position='Goleiro' OR type='goalkeeper'`).run();
    }
    for (const [column] of [["tactical_intelligence"],["competitiveness"],["goalkeeper_safety"],["goalkeeper_leadership"]] as const) {
      if (!playerColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE players ADD COLUMN ${column} REAL NOT NULL DEFAULT 3`).run();
    }
    const configurationColumns=await d.prepare(`PRAGMA table_info(system_configuration)`).all();
    const migratedMarkingWeight=!configurationColumns.results.some((column:any)=>column.name==="marking_weight");
    if(migratedMarkingWeight) {
      await d.prepare(`ALTER TABLE system_configuration ADD COLUMN marking_weight REAL NOT NULL DEFAULT 0.2`).run();
      await d.prepare(`UPDATE system_configuration SET speed_weight=speed_weight*0.8, skill_weight=skill_weight*0.8`).run();
    }
    const additions=[["tactical_intelligence_weight",.2],["competitiveness_weight",.05],["goalkeeper_defenses_weight",.4],["goalkeeper_positioning_weight",.25],["goalkeeper_safety_weight",.2],["goalkeeper_footwork_weight",.1],["goalkeeper_leadership_weight",.05]] as const;
    const expandedWeights=additions.some(([column])=>!configurationColumns.results.some((item:any)=>item.name===column));
    if(expandedWeights){
      for(const [column,value] of additions) if(!configurationColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE system_configuration ADD COLUMN ${column} REAL NOT NULL DEFAULT ${value}`).run();
      await d.prepare(`UPDATE system_configuration SET speed_weight=.35,skill_weight=.25,marking_weight=.15,tactical_intelligence_weight=.2,competitiveness_weight=.05,goalkeeper_defenses_weight=.4,goalkeeper_positioning_weight=.25,goalkeeper_safety_weight=.2,goalkeeper_footwork_weight=.1,goalkeeper_leadership_weight=.05`).run();
    }
    const migratedHistoricalLearning=!configurationColumns.results.some((column:any)=>column.name==="historical_learning_enabled");
    if(migratedHistoricalLearning) await d.prepare(`ALTER TABLE system_configuration ADD COLUMN historical_learning_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const instanceColumns=await d.prepare(`PRAGMA table_info(instance_configuration)`).all();
    const migratedTeamBlueName=!instanceColumns.results.some((column:any)=>column.name==="team_blue_name");
    if(migratedTeamBlueName) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN team_blue_name TEXT NOT NULL DEFAULT 'Azul'`).run();
    const migratedTeamYellowName=!instanceColumns.results.some((column:any)=>column.name==="team_yellow_name");
    if(migratedTeamYellowName) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN team_yellow_name TEXT NOT NULL DEFAULT 'Amarelo'`).run();
    const migratedTacticalFormations=!instanceColumns.results.some((column:any)=>column.name==="tactical_formations");
    if(migratedTacticalFormations) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN tactical_formations TEXT NOT NULL DEFAULT '[{"defenders":2,"midfielders":3,"attackers":1},{"defenders":2,"midfielders":2,"attackers":2}]'`).run();
    const migratedManualSeparationEnabled=!instanceColumns.results.some((column:any)=>column.name==="manual_separation_enabled");
    if(migratedManualSeparationEnabled) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN manual_separation_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedSeparationDraftsEnabled=!instanceColumns.results.some((column:any)=>column.name==="separation_drafts_enabled");
    if(migratedSeparationDraftsEnabled) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN separation_drafts_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedGuestPreconfirmationEnabled=!instanceColumns.results.some((column:any)=>column.name==="guest_preconfirmation_enabled");
    if(migratedGuestPreconfirmationEnabled) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN guest_preconfirmation_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedGuestConfirmationThreshold=!instanceColumns.results.some((column:any)=>column.name==="guest_confirmation_threshold");
    if(migratedGuestConfirmationThreshold) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN guest_confirmation_threshold INTEGER NOT NULL DEFAULT 16`).run();
    const migratedGuestSelfConfirmation=!instanceColumns.results.some((column:any)=>column.name==="guest_self_confirmation_enabled");
    if(migratedGuestSelfConfirmation) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN guest_self_confirmation_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedGuestSelfConfirmationLeadHours=!instanceColumns.results.some((column:any)=>column.name==="guest_self_confirmation_lead_hours");
    if(migratedGuestSelfConfirmationLeadHours) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN guest_self_confirmation_lead_hours INTEGER NOT NULL DEFAULT 48`).run();
    const migratedFinanceEnabled=!instanceColumns.results.some((column:any)=>column.name==="finance_enabled");
    if(migratedFinanceEnabled) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN finance_enabled INTEGER NOT NULL DEFAULT 1`).run();
    const migratedAutomaticGuestChargeEnabled=!instanceColumns.results.some((column:any)=>column.name==="automatic_guest_charge_enabled");
    if(migratedAutomaticGuestChargeEnabled) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN automatic_guest_charge_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedAutomaticGuestChargeAmount=!instanceColumns.results.some((column:any)=>column.name==="automatic_guest_charge_amount_cents");
    if(migratedAutomaticGuestChargeAmount) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN automatic_guest_charge_amount_cents INTEGER NOT NULL DEFAULT 0`).run();
    const migratedDelinquencyAttendanceBlock=!instanceColumns.results.some((column:any)=>column.name==="delinquency_attendance_block_enabled");
    if(migratedDelinquencyAttendanceBlock) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN delinquency_attendance_block_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedLocalNetworkAuth=!instanceColumns.results.some((column:any)=>column.name==="allow_insecure_local_network_auth");
    if(migratedLocalNetworkAuth) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN allow_insecure_local_network_auth INTEGER NOT NULL DEFAULT 0`).run();
    const migratedShareImageUrl=!instanceColumns.results.some((column:any)=>column.name==="share_image_url");
    if(migratedShareImageUrl) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN share_image_url TEXT`).run();
    const migratedFaviconUrl=!instanceColumns.results.some((column:any)=>column.name==="favicon_url");
    if(migratedFaviconUrl) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN favicon_url TEXT`).run();
    const migratedDefaultMatchLocation=!instanceColumns.results.some((column:any)=>column.name==="default_match_location");
    if(migratedDefaultMatchLocation) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN default_match_location TEXT NOT NULL DEFAULT 'Rio de Janeiro, Brasil'`).run();
    const migratedAdminSidebarColor=!instanceColumns.results.some((column:any)=>column.name==="admin_sidebar_color");
    if(migratedAdminSidebarColor) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN admin_sidebar_color TEXT NOT NULL DEFAULT '#133F31'`).run();
    if(!instanceColumns.results.some((column:any)=>column.name==="public_sidebar_color")) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN public_sidebar_color TEXT`).run();
    if(!instanceColumns.results.some((column:any)=>column.name==="public_topbar_color")) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN public_topbar_color TEXT`).run();
    const managementPaletteColumns=[["management_background_color","#0F1612"],["management_surface_color","#18211D"],["management_text_color","#F2F5F3"],["management_muted_color","#98A69F"],["management_button_color","#D3EB7A"],["management_button_text_color","#172018"]] as const;
    const migratedManagementPalette=managementPaletteColumns.some(([column])=>!instanceColumns.results.some((item:any)=>item.name===column));
    for(const [column,value] of managementPaletteColumns) if(!instanceColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN ${column} TEXT NOT NULL DEFAULT '${value}'`).run();
    const migratedSecondaryButtonColor=!instanceColumns.results.some((column:any)=>column.name==="secondary_button_color");
    if(migratedSecondaryButtonColor){await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN secondary_button_color TEXT NOT NULL DEFAULT '#D3EB7A'`).run();await d.prepare(`UPDATE instance_configuration SET secondary_button_color=management_button_color`).run()}
    const controlPaletteColumns=[["control_surface_color","#202B26"],["control_text_color","#F2F5F3"]] as const;
    for(const [column,value] of controlPaletteColumns) if(!instanceColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN ${column} TEXT NOT NULL DEFAULT '${value}'`).run();
    const migratedPublicLogoSize=!instanceColumns.results.some((column:any)=>column.name==="public_logo_size");
    if(migratedPublicLogoSize) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN public_logo_size INTEGER NOT NULL DEFAULT 44`).run();
    const migratedAdminLogoSize=!instanceColumns.results.some((column:any)=>column.name==="admin_logo_size");
    if(migratedAdminLogoSize) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN admin_logo_size INTEGER NOT NULL DEFAULT 54`).run();
    const migratedShowPublicBrandText=!instanceColumns.results.some((column:any)=>column.name==="show_public_brand_text");
    if(migratedShowPublicBrandText) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN show_public_brand_text INTEGER NOT NULL DEFAULT 1`).run();
    const migratedShowAdminBrandText=!instanceColumns.results.some((column:any)=>column.name==="show_admin_brand_text");
    if(migratedShowAdminBrandText) await d.prepare(`ALTER TABLE instance_configuration ADD COLUMN show_admin_brand_text INTEGER NOT NULL DEFAULT 1`).run();
    const matchColumns=await d.prepare(`PRAGMA table_info(scheduled_matches)`).all();
    const migratedGuestConfirmationOpensAt=!matchColumns.results.some((column:any)=>column.name==="guest_confirmation_opens_at");
    if(migratedGuestConfirmationOpensAt) await d.prepare(`ALTER TABLE scheduled_matches ADD COLUMN guest_confirmation_opens_at TEXT`).run();
    if(!matchColumns.results.some((column:any)=>column.name==="weather_snapshot")) await d.prepare(`ALTER TABLE scheduled_matches ADD COLUMN weather_snapshot TEXT`).run();
    if(!matchColumns.results.some((column:any)=>column.name==="weather_updated_at")) await d.prepare(`ALTER TABLE scheduled_matches ADD COLUMN weather_updated_at TEXT`).run();
    const attendanceColumns=await d.prepare(`PRAGMA table_info(match_attendance)`).all();
    if(!attendanceColumns.results.some((column:any)=>column.name==="absence_period_id")) await d.prepare(`ALTER TABLE match_attendance ADD COLUMN absence_period_id TEXT`).run();
    if(!attendanceColumns.results.some((column:any)=>column.name==="absence_previous_status")) await d.prepare(`ALTER TABLE match_attendance ADD COLUMN absence_previous_status TEXT`).run();
    if(!attendanceColumns.results.some((column:any)=>column.name==="absence_previous_change_count")) await d.prepare(`ALTER TABLE match_attendance ADD COLUMN absence_previous_change_count INTEGER`).run();
    const careerColumns=await d.prepare(`PRAGMA table_info(career_configuration)`).all();
    if (!careerColumns.results.some((column: any) => column.name === "voting_mode")) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN voting_mode TEXT NOT NULL DEFAULT 'CLASSIC'`).run();
    if (!careerColumns.results.some((column: any) => column.name === "match_selection_bonus")) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN match_selection_bonus REAL NOT NULL DEFAULT 0.1`).run();
    const migratedMomentumMultiplier=!careerColumns.results.some((column:any)=>column.name==="momentum_multiplier");
    if(migratedMomentumMultiplier) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN momentum_multiplier REAL NOT NULL DEFAULT 1`).run();
    const migratedResultMomentumMultiplier=!careerColumns.results.some((column:any)=>column.name==="result_momentum_multiplier");
    if(migratedResultMomentumMultiplier) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN result_momentum_multiplier REAL NOT NULL DEFAULT 1`).run();
    if(!careerColumns.results.some((column:any)=>column.name==="attendance_bonus_enabled")) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN attendance_bonus_enabled INTEGER NOT NULL DEFAULT 0`).run();
    if(!careerColumns.results.some((column:any)=>column.name==="attendance_bonus_default_value")) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN attendance_bonus_default_value REAL NOT NULL DEFAULT 0.1`).run();
    const migratedSeasonDuration=!careerColumns.results.some((column:any)=>column.name==="season_duration_months");
    if(migratedSeasonDuration) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN season_duration_months INTEGER NOT NULL DEFAULT 12`).run();
    const migratedSeasonStartedAt=!careerColumns.results.some((column:any)=>column.name==="season_started_at");
    if(migratedSeasonStartedAt) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN season_started_at TEXT`).run();
    const migratedNextSeasonResetAt=!careerColumns.results.some((column:any)=>column.name==="next_season_reset_at");
    if(migratedNextSeasonResetAt) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN next_season_reset_at TEXT`).run();
    const migratedSeasonNumber=!careerColumns.results.some((column:any)=>column.name==="season_number");
    if(migratedSeasonNumber) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN season_number INTEGER NOT NULL DEFAULT 1`).run();
    const migratedTrackContributions=!careerColumns.results.some((column:any)=>column.name==="track_contributions");
    if(migratedTrackContributions) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN track_contributions INTEGER NOT NULL DEFAULT 1`).run();
    const migratedCardTiers=!careerColumns.results.some((column:any)=>column.name==="card_tiers_enabled");
    if(migratedCardTiers) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN card_tiers_enabled INTEGER NOT NULL DEFAULT 0`).run();
    const migratedCardBronzeMax=!careerColumns.results.some((column:any)=>column.name==="card_bronze_max");
    if(migratedCardBronzeMax) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN card_bronze_max REAL NOT NULL DEFAULT 2.4`).run();
    const migratedCardSilverMax=!careerColumns.results.some((column:any)=>column.name==="card_silver_max");
    if(migratedCardSilverMax) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN card_silver_max REAL NOT NULL DEFAULT 3.9`).run();
    const migratedCardGoldMax=!careerColumns.results.some((column:any)=>column.name==="card_gold_max");
    if(migratedCardGoldMax) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN card_gold_max REAL NOT NULL DEFAULT 4.5`).run();
    const monthlyTeamColumns=[["monthly_team_goalkeepers",1],["monthly_team_defenders",2],["monthly_team_midfielders",2],["monthly_team_attackers",2]] as const;
    const migratedMonthlyTeamFormation=monthlyTeamColumns.some(([column])=>!careerColumns.results.some((item:any)=>item.name===column));
    for(const [column,value] of monthlyTeamColumns) if(!careerColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN ${column} INTEGER NOT NULL DEFAULT ${value}`).run();
    const migratedMonthlySelectionMinimumMatches=!careerColumns.results.some((item:any)=>item.name==="monthly_selection_minimum_matches");
    if(migratedMonthlySelectionMinimumMatches) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN monthly_selection_minimum_matches INTEGER NOT NULL DEFAULT 2`).run();
    const socialAwardColumns=[["partner_award",.1],["fair_play_award",.1],["defense_award",.1]] as const;
    const migratedSocialAwards=socialAwardColumns.some(([column])=>!careerColumns.results.some((item:any)=>item.name===column));
    for(const [column,value] of socialAwardColumns) if(!careerColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE career_configuration ADD COLUMN ${column} REAL NOT NULL DEFAULT ${value}`).run();
    const contributionColumns=await d.prepare(`PRAGMA table_info(career_match_contributions)`).all();
    const careerMatchColumns=await d.prepare(`PRAGMA table_info(career_matches)`).all();
    const migratedParticipationSnapshot=!careerMatchColumns.results.some((column:any)=>column.name==="participation_snapshot");
    if(migratedParticipationSnapshot) await d.prepare(`ALTER TABLE career_matches ADD COLUMN participation_snapshot TEXT`).run();
    const attendanceBonusColumns=[["attendance_bonus_value","REAL"],["attendance_bonus_reason","TEXT"],["attendance_bonus_applied_at","TEXT"],["attendance_bonus_applied_by_administrator_id","TEXT"]] as const;
    for(const [column,type] of attendanceBonusColumns) if(!careerMatchColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE career_matches ADD COLUMN ${column} ${type}`).run();
    const migratedOwnGoal=!contributionColumns.results.some((column:any)=>column.name==="is_own_goal");
    if(migratedOwnGoal) await d.prepare(`ALTER TABLE career_match_contributions ADD COLUMN is_own_goal INTEGER NOT NULL DEFAULT 0`).run();
    if(!contributionColumns.results.some((column:any)=>column.name==="goal_position")) {
      await d.prepare(`ALTER TABLE career_match_contributions ADD COLUMN goal_position INTEGER`).run();
    }
    const separationColumns=await d.prepare(`PRAGMA table_info(team_separations)`).all();
    const migratedArrivalOrder=!separationColumns.results.some((column:any)=>column.name==="arrival_order");
    if(migratedArrivalOrder) await d.prepare(`ALTER TABLE team_separations ADD COLUMN arrival_order TEXT`).run();
    const migratedMatchDraft=!separationColumns.results.some((column:any)=>column.name==="match_draft");
    if(migratedMatchDraft) await d.prepare(`ALTER TABLE team_separations ADD COLUMN match_draft TEXT`).run();
    const voteColumns=await d.prepare(`PRAGMA table_info(career_votes)`).all();
    const migratedVoteAccountType=!voteColumns.results.some((column:any)=>column.name==="voter_account_type");
    if(migratedVoteAccountType) await d.prepare(`ALTER TABLE career_votes ADD COLUMN voter_account_type TEXT`).run();
    const migratedVoteAccountId=!voteColumns.results.some((column:any)=>column.name==="voter_account_id");
    if(migratedVoteAccountId) await d.prepare(`ALTER TABLE career_votes ADD COLUMN voter_account_id TEXT`).run();
    const socialVoteColumns=["partner_id","fair_play_id","defense_id"] as const;
    const migratedSocialVotes=socialVoteColumns.some(column=>!voteColumns.results.some((item:any)=>item.name===column));
    for(const column of socialVoteColumns) if(!voteColumns.results.some((item:any)=>item.name===column)) await d.prepare(`ALTER TABLE career_votes ADD COLUMN ${column} TEXT`).run();
    await d.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS career_votes_account_unique_idx ON career_votes(career_match_id,voter_account_type,voter_account_id) WHERE voter_account_type IS NOT NULL AND voter_account_id IS NOT NULL`).run();
    await d.prepare(`CREATE TABLE IF NOT EXISTS career_selection_votes (
  id TEXT PRIMARY KEY,
  career_match_id TEXT NOT NULL,
  voter_player_id TEXT NOT NULL,
  voter_account_type TEXT NOT NULL,
  voter_account_id TEXT NOT NULL,
  selection_picks TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(career_match_id, voter_player_id),
  UNIQUE(career_match_id, voter_account_type, voter_account_id)
)`).run();
    await d.prepare(`CREATE INDEX IF NOT EXISTS career_selection_votes_player_idx ON career_selection_votes(voter_player_id)`).run();
    await d.prepare(`CREATE VIEW IF NOT EXISTS career_ballots AS
SELECT id, career_match_id, voter_player_id, voter_account_type, voter_account_id,
       motm_third_id, motm_second_id, motm_first_id, dotm_third_id, dotm_second_id, dotm_first_id,
       partner_id, fair_play_id, defense_id, NULL AS selection_picks, created_at
FROM career_votes
UNION ALL
SELECT id, career_match_id, voter_player_id, voter_account_type, voter_account_id,
       NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, selection_picks, created_at
FROM career_selection_votes`).run();
    const notificationColumns=await d.prepare(`PRAGMA table_info(account_notifications)`).all();
    const migratedNotificationActionUrl=!notificationColumns.results.some((column:any)=>column.name==="action_url");
    if(migratedNotificationActionUrl) await d.prepare(`ALTER TABLE account_notifications ADD COLUMN action_url TEXT`).run();
    const preferenceColumns=await d.prepare(`PRAGMA table_info(account_notification_preferences)`).all();
    const migratedAppUpdatesInApp=!preferenceColumns.results.some((column:any)=>column.name==="app_updates_in_app");
    if(migratedAppUpdatesInApp) await d.prepare(`ALTER TABLE account_notification_preferences ADD COLUMN app_updates_in_app INTEGER NOT NULL DEFAULT 1`).run();
    const migratedAppUpdatesPush=!preferenceColumns.results.some((column:any)=>column.name==="app_updates_push");
    if(migratedAppUpdatesPush) await d.prepare(`ALTER TABLE account_notification_preferences ADD COLUMN app_updates_push INTEGER NOT NULL DEFAULT 1`).run();
    const now=new Date().toISOString();
    await d.prepare(`INSERT OR IGNORE INTO player_account_links (player_id,account_type,account_id,created_at) SELECT player_id,'member',id,? FROM member_accounts WHERE player_id IS NOT NULL`).bind(now).run();
    await d.prepare(`UPDATE member_accounts SET player_id=NULL WHERE player_id IS NOT NULL`).run();
    await d.prepare(`INSERT OR IGNORE INTO system_configuration (id,default_player_count,minimum_recommended_players,maximum_recommended_players,speed_weight,skill_weight,marking_weight,tactical_intelligence_weight,competitiveness_weight,goalkeeper_defenses_weight,goalkeeper_positioning_weight,goalkeeper_safety_weight,goalkeeper_footwork_weight,goalkeeper_leadership_weight,maximum_position_difference,protected_top_players_percentage,default_reserve_count,algorithm_attempts,updated_at) VALUES (1,22,14,30,.35,.25,.15,.2,.05,.4,.25,.2,.1,.05,1,.25,0,2500,?)`).bind(now).run();
    await d.prepare(`INSERT OR IGNORE INTO instance_configuration (id,updated_at) VALUES (1,?)`).bind(now).run();
    await d.prepare(`INSERT OR IGNORE INTO career_configuration (id,enabled,winner_bonus,loser_penalty,motm_third,motm_second,motm_first,dotm_third,dotm_second,dotm_first,voting_days,updated_at) VALUES (1,1,.1,-.1,.1,.2,.3,-.1,-.2,-.3,5,?)`).bind(now).run();
    const season:any=await d.prepare(`SELECT season_started_at,next_season_reset_at FROM career_configuration WHERE id=1`).first();
    if(!season?.season_started_at||!season?.next_season_reset_at){const instance:any=await d.prepare(`SELECT timezone FROM instance_configuration WHERE id=1`).first();const nextReset=defaultSeasonResetAt(new Date(now),String(instance?.timezone||"America/Sao_Paulo")).toISOString();await d.prepare(`UPDATE career_configuration SET season_started_at=COALESCE(season_started_at,?),next_season_reset_at=COALESCE(next_season_reset_at,?) WHERE id=1`).bind(now,nextReset).run();}
    await d.prepare(`INSERT OR IGNORE INTO mobile_release_configuration (id,latest_version,android_build,ios_build,minimum_android_build,minimum_ios_build,android_enabled,ios_enabled,android_url,release_notes,updated_at) VALUES (1,'1.0.0',1,1,1,1,0,0,'https://web.vegaalameda.com/download/pedemaisuma/android/PeladaPedeMaisUma.apk','',?)`).bind(now).run();
    await d.prepare(`INSERT OR IGNORE INTO financial_settings (scope_id,created_at,updated_at) VALUES ('instance:1',?,?)`).bind(now,now).run();
    const financialSettingsColumns=await d.prepare(`PRAGMA table_info(financial_settings)`).all();
    if(!financialSettingsColumns.results.some((column:any)=>column.name==="pix_key")) await d.prepare(`ALTER TABLE financial_settings ADD COLUMN pix_key TEXT`).run();
    const financialChargeColumns=await d.prepare(`PRAGMA table_info(financial_charges)`).all();
    if(!financialChargeColumns.results.some((column:any)=>column.name==="origin")) await d.prepare(`ALTER TABLE financial_charges ADD COLUMN origin TEXT NOT NULL DEFAULT 'MANUAL'`).run();
    await d.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS financial_charge_auto_guest_unique ON financial_charges(scope_id,match_id,player_id) WHERE type='SINGLE_MATCH' AND origin='AUTO_GUEST_ATTENDANCE'`).run();
    const financialExpenseColumns=await d.prepare(`PRAGMA table_info(financial_expenses)`).all();
    if(!financialExpenseColumns.results.some((column:any)=>column.name==="type")) await d.prepare(`ALTER TABLE financial_expenses ADD COLUMN type TEXT NOT NULL DEFAULT 'STANDARD'`).run();
    if(!financialExpenseColumns.results.some((column:any)=>column.name==="player_id")) await d.prepare(`ALTER TABLE financial_expenses ADD COLUMN player_id TEXT`).run();
    if(!financialExpenseColumns.results.some((column:any)=>column.name==="match_id")) await d.prepare(`ALTER TABLE financial_expenses ADD COLUMN match_id TEXT`).run();
    await d.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS financial_expense_goalkeeper_match_unique ON financial_expenses(scope_id,match_id,player_id) WHERE type='GOALKEEPER_SINGLE_MATCH'`).run();
    const financialMovementColumns = await d.prepare(`PRAGMA table_info(financial_movements)`).all();
    if (!financialMovementColumns.results.some((column: any) => column.name === "payment_idempotency_key")) {
      await d.batch([
        d.prepare(`ALTER TABLE financial_movements ADD COLUMN payment_idempotency_key TEXT`),
        d.prepare(`UPDATE financial_movements AS target
          SET payment_idempotency_key = expense.payment_idempotency_key
          FROM financial_expenses AS expense
          WHERE expense.payment_idempotency_key IS NOT NULL
            AND target.id = (SELECT m.id FROM financial_movements m
              WHERE m.scope_id=expense.scope_id AND m.expense_id=expense.id ORDER BY m.rowid DESC LIMIT 1)`),
      ]);
    }
    await d.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS financial_movement_expense_operation_unique ON financial_movements(scope_id,payment_idempotency_key) WHERE payment_idempotency_key IS NOT NULL`).run();
    await seed(d,now);
    logEvent("info","database_ready",{migratedPromotedFromMember,migratedMemberRole,migratedMobileRefreshGrace,migratedPlayerMarking,migratedPlayerMomentum,migratedSecondaryPosition,migratedResultMomentum,migratedVotingMomentum,migratedCareerRatingAdjustment,migratedGoalkeeperPositioning,migratedGoalExit,migratedMarkingWeight,migratedHistoricalLearning,migratedTeamBlueName,migratedTeamYellowName,migratedTacticalFormations,migratedManualSeparationEnabled,migratedSeparationDraftsEnabled,migratedGuestPreconfirmationEnabled,migratedGuestConfirmationThreshold,migratedGuestSelfConfirmation,migratedGuestSelfConfirmationLeadHours,migratedGuestConfirmationOpensAt,migratedFinanceEnabled,migratedDelinquencyAttendanceBlock,migratedLocalNetworkAuth,migratedShareImageUrl,migratedFaviconUrl,migratedAdminSidebarColor,migratedManagementPalette,migratedSecondaryButtonColor,migratedPublicLogoSize,migratedAdminLogoSize,migratedShowPublicBrandText,migratedShowAdminBrandText,migratedMomentumMultiplier,migratedResultMomentumMultiplier,migratedSeasonDuration,migratedSeasonStartedAt,migratedNextSeasonResetAt,migratedSeasonNumber,migratedTrackContributions,migratedCardTiers,migratedCardBronzeMax,migratedCardSilverMax,migratedCardGoldMax,migratedMonthlyTeamFormation,migratedMonthlySelectionMinimumMatches,migratedSocialAwards,migratedOwnGoal,migratedArrivalOrder,migratedMatchDraft,migratedParticipationSnapshot,migratedVoteAccountType,migratedVoteAccountId,migratedSocialVotes,migratedNotificationActionUrl,migratedAppUpdatesInApp,migratedAppUpdatesPush});
  })();
  return ready;
}
async function backfillMomentumSources(d:D1Database){
  const matches=await d.prepare(`SELECT results_snapshot FROM career_matches WHERE votes_momentum_applied=1 AND results_snapshot IS NOT NULL`).all();
  const players=await d.prepare(`SELECT id,momentum FROM players`).all();
  const separated=splitLegacyMomentumSources(players.results as any[],(matches.results as any[]).map(row=>row.results_snapshot));
  const statements=separated.map(row=>d.prepare(`UPDATE players SET result_momentum=?,voting_momentum=? WHERE id=?`).bind(row.resultMomentum,row.votingMomentum,row.id));
  for(let index=0;index<statements.length;index+=50)await d.batch(statements.slice(index,index+50));
  logEvent("info","momentum_sources_backfilled",{players:statements.length,matches:matches.results.length});
}
async function seed(d:D1Database, now:string){
  const admin=await d.prepare(`SELECT id FROM administrators LIMIT 1`).first();
  if(!admin){ const hash=await hashPassword("admin"); await d.prepare(`INSERT INTO administrators (id,email,password_hash,active,must_change_password,created_at,updated_at) VALUES (?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),"admin",hash,1,1,now,now).run(); }
  const count=await d.prepare(`SELECT COUNT(*) total FROM players`).first<{total:number}>(); if((count?.total||0)>0)return;
  const samples=[
    ["William","Defesa",4.2,3.8],["Cussa","Ataque",4.4,4.2],["Guillaume","Meio-campo",3.8,4.5],["Roberto","Defesa",3.5,4.0],["Marcio","Meio-campo",4.1,3.7],["Thiago C","Ataque",4.6,4.1],["Gaspar","Defesa",3.9,3.8],["Mateus","Meio-campo",4.3,4.4],["Pedro Henrique","Ataque",3.7,4.6],["Antonio","Goleiro",3.5,3.8],["Felipe G","Defesa",4.0,3.6],["David","Meio-campo",3.9,4.1]
  ];
  for(const [name,pos,speed,skill] of samples) await d.prepare(`INSERT INTO players (id,full_name,display_name,nickname,aliases,type,primary_position,speed,skill,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),name,name,name,"[]",pos==="Goleiro"?"goalkeeper":"monthly",pos,speed,skill,1,now,now).run();
}
export async function hashPassword(password:string){const salt=crypto.getRandomValues(new Uint8Array(16));const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},key,256);return `${toHex(salt)}:${toHex(new Uint8Array(bits))}`}
export async function verifyPassword(password:string,stored:string){const [saltHex,want]=stored.split(":");const salt=Uint8Array.from(saltHex.match(/.{2}/g)||[],x=>parseInt(x,16));const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},key,256);return toHex(new Uint8Array(bits))===want}
const toHex=(b:Uint8Array)=>[...b].map(x=>x.toString(16).padStart(2,"0")).join("");
export async function currentAdmin(request:Request){await ensureDb();const token=(request.headers.get("cookie")||"").match(/ppm_session=([^;]+)/)?.[1];if(token){const storedToken=await migrateWebSessionToken("sessions",token);return db().prepare(`SELECT a.id,a.email,a.active,a.must_change_password mustChangePassword,a.created_at createdAt,l.player_id playerId,'administrator' accountType,'administrator' role FROM sessions s JOIN administrators a ON a.id=s.administrator_id LEFT JOIN player_account_links l ON l.account_type='administrator' AND l.account_id=a.id WHERE s.id=? AND s.expires_at>? AND a.active=1`).bind(storedToken,new Date().toISOString()).first()}const mobile=await currentMobileAccount(request);return mobile?.accountType==="administrator"?mobile:null;}
export async function adminRequired(request:Request){const administrator:any=await currentAdmin(request);return administrator&&!administrator.mustChangePassword?administrator:null}
export async function currentMember(request:Request){await ensureDb();const token=(request.headers.get("cookie")||"").match(/ppm_member_session=([^;]+)/)?.[1];if(token){const storedToken=await migrateWebSessionToken("member_sessions",token);const member=await db().prepare(`SELECT a.id,a.email,a.role,l.player_id playerId,a.created_at createdAt,'member' accountType FROM member_sessions s JOIN member_accounts a ON a.id=s.member_account_id LEFT JOIN player_account_links l ON l.account_type='member' AND l.account_id=a.id WHERE s.id=? AND s.expires_at>? AND a.active=1`).bind(storedToken,new Date().toISOString()).first();return withModeratorPermissions(member)}const mobile=await currentMobileAccount(request);return mobile?.accountType==="member"?withModeratorPermissions(mobile):null;}
export function memberRequired(request:Request){return currentMember(request)}
export async function currentPlayerAccount(request:Request){return await currentAdmin(request) || await currentMember(request)}
export function playerAccountRequired(request:Request){return currentPlayerAccount(request)}
export async function currentStaff(request:Request){const administrator=await currentAdmin(request);if(administrator)return administrator;const member:any=await currentMember(request);return member?.role==="moderator"?member:null}
export async function staffRequired(request:Request,permission:ModeratorPermission){const account:any=await currentStaff(request);if(!account||account.accountType==="administrator"&&account.mustChangePassword)return null;if(account.accountType==="administrator")return account;return Array.isArray(account.permissions)&&account.permissions.includes(permission)?account:null}
export async function staffRequiredAny(request:Request,permissions:ModeratorPermission[]){const account:any=await currentStaff(request);if(!account||account.accountType==="administrator"&&account.mustChangePassword)return null;if(account.accountType==="administrator")return account;return Array.isArray(account.permissions)&&permissions.some(permission=>account.permissions.includes(permission))?account:null}
export async function audit(adminId:string|null,action:string,entityType:string,entityId?:string,newData?:unknown,previousData?:unknown){await db().prepare(`INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),adminId,action,entityType,entityId||null,previousData?JSON.stringify(previousData):null,newData?JSON.stringify(newData):null,new Date().toISOString()).run()}

async function withModeratorPermissions(account:any){if(!account||account.role!=="moderator")return account;const rows=await db().prepare(`SELECT permission FROM moderator_permissions WHERE member_account_id=? AND enabled=1 ORDER BY permission`).bind(account.id).all();return {...account,permissions:rows.results.map((row:any)=>String(row.permission))}}

async function currentMobileAccount(request:Request){
  const authorization=request.headers.get("authorization")||"",accessToken=authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if(!accessToken)return null;
  const hash=await hashOpaqueToken(accessToken),now=new Date().toISOString();
  const session:any=await db().prepare(`SELECT id,account_type,account_id FROM mobile_sessions WHERE access_token_hash=? AND access_expires_at>? AND refresh_expires_at>? AND revoked_at IS NULL`).bind(hash,now,now).first();
  if(!session)return null;
  await db().prepare(`UPDATE mobile_sessions SET last_used_at=? WHERE id=?`).bind(now,session.id).run();
  if(session.account_type==="administrator")return db().prepare(`SELECT a.id,a.email,a.active,a.must_change_password mustChangePassword,a.created_at createdAt,l.player_id playerId,'administrator' accountType,'administrator' role,? mobileSessionId FROM administrators a LEFT JOIN player_account_links l ON l.account_type='administrator' AND l.account_id=a.id WHERE a.id=? AND a.active=1`).bind(session.id,session.account_id).first();
  return db().prepare(`SELECT a.id,a.email,a.role,l.player_id playerId,a.created_at createdAt,'member' accountType,? mobileSessionId FROM member_accounts a LEFT JOIN player_account_links l ON l.account_type='member' AND l.account_id=a.id WHERE a.id=? AND a.active=1`).bind(session.id,session.account_id).first();
}

export async function hashOpaqueToken(token:string){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));return toHex(new Uint8Array(digest));}
async function migrateWebSessionToken(table:"sessions"|"member_sessions",token:string){const hash=await hashOpaqueToken(token),now=new Date().toISOString();const legacy=await db().prepare(`SELECT id FROM ${table} WHERE id IN (?,?) AND expires_at>? LIMIT 1`).bind(hash,token,now).first<{id:string}>();if(legacy?.id===token)await db().prepare(`UPDATE ${table} SET id=? WHERE id=?`).bind(hash,token).run();return hash}
