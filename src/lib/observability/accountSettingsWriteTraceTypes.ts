/**
 * Shared types for AccountSettings write observability.
 * Safe for any runtime — no Node built-ins, no Prisma, no ALS.
 */

export type AccountSettingsWriteOp =
  | "create"
  | "update"
  | "upsert"
  | "updateMany"
  | "delete"
  | "deleteMany"
  | "raw_insert"
  | "raw_update";

export type AccountSettingsSelectorType =
  | "id"
  | "email"
  | "identityId"
  | "stripeCustomerId"
  | "memberNumber_null_scan"
  | "normalized_email_dup"
  | "compound"
  | "unknown";

export type AccountSettingsActorType =
  | "lj_user_email"
  | "verified_uid"
  | "admin_operator"
  | "stripe_webhook"
  | "system"
  | "unknown";

export type AccountSettingsWriteTraceContext = {
  actorType?: AccountSettingsActorType;
  actorValue?: string | null;
  sourceHint?: string | null;
  route?: string | null;
  correlationId?: string | null;
  reason?: string | null;
};
