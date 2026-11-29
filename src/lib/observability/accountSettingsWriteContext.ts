/**
 * MISSION 01-B2 / 01-B3-FIX — Request-scoped ALS attribution for AS write trace.
 *
 * Server-only: imports Node `async_hooks`. Must never be imported from a module
 * that client components pull into the browser bundle.
 *
 * Wired into Prisma via registerAccountSettingsWriteTraceContextReader in db.ts.
 * Never stores raw email / UID / tokens.
 */

import { AsyncLocalStorage } from "async_hooks";

import type { AccountSettingsWriteTraceContext } from "@/lib/observability/accountSettingsWriteTraceTypes";

export type { AccountSettingsWriteTraceContext };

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
