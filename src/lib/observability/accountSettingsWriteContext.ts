/**
 * MISSION 01-B2 — Request-scoped attribution for AccountSettings write trace.
 *
 * Callers set actorType / route / correlationId / sourceHint while handling a
 * request so prisma extension traces are not always actorType=unknown.
 *
 * Never stores raw email / UID / tokens.
 */

import { AsyncLocalStorage } from "async_hooks";

import type {
  AccountSettingsActorType,
} from "@/lib/observability/accountSettingsWriteTrace";

export type AccountSettingsWriteTraceContext = {
  actorType?: AccountSettingsActorType;
  /** Hashed later by emit — pass opaque actor key only when needed. */
  actorValue?: string | null;
  sourceHint?: string | null;
  route?: string | null;
  correlationId?: string | null;
  reason?: string | null;
};

const storage = new AsyncLocalStorage<AccountSettingsWriteTraceContext>();

export function getAccountSettingsWriteTraceContext(): AccountSettingsWriteTraceContext | undefined {
  return storage.getStore();
}

export function runWithAccountSettingsWriteTraceContext<T>(
  context: AccountSettingsWriteTraceContext,
  fn: () => T,
): T {
  const parent = storage.getStore() ?? {};
  return storage.run({ ...parent, ...context }, fn);
}

export async function runWithAccountSettingsWriteTraceContextAsync<T>(
  context: AccountSettingsWriteTraceContext,
  fn: () => Promise<T>,
): Promise<T> {
  const parent = storage.getStore() ?? {};
  return storage.run({ ...parent, ...context }, fn);
}
