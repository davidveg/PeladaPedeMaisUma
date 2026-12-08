import { hasAnyPermission, hasPermission, MODERATOR_PERMISSIONS as permissions } from "./moderator-permissions";
import type { Account } from "./types";
import type { Href } from "expo-router";

// The project's local Expo route declaration can predate these OTA routes.
export const managementHref = "/management" as Href;
export const managementPlayersHref = (create = false): Href =>
  (create ? `/management/players?create=${Date.now()}` : "/management/players") as Href;

export const canOpenManagement = (account: Account | null | undefined) =>
  hasAnyPermission(account, Object.values(permissions));

export const canLoadManagementMatches = (account: Account | null | undefined) => hasAnyPermission(account, [
  permissions.MATCHES_MANAGE, permissions.MATCH_ATTENDANCE_MANAGE, permissions.MATCHES_CANCEL,
  permissions.SEPARATIONS_MANAGE,
]);

export const canOpenMatchOperations = (account: Account | null | undefined) =>
  canLoadManagementMatches(account) || hasPermission(account, permissions.MATCH_RESULTS_MANAGE) ||
  hasPermission(account, permissions.CAREER_VOTES_MANAGE);
