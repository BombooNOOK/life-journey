import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAccountSettingsWriteTraceContext,
  runWithAccountSettingsWriteTraceContext,
  runWithAccountSettingsWriteTraceContextAsync,
} from "@/lib/observability/accountSettingsWriteContext";
import {
  emitAccountSettingsWriteTrace,
  registerAccountSettingsWriteTraceContextReader,
  resetAccountSettingsWriteTraceContextReaderForTests,
  resetAccountSettingsWriteTraceWarningForTests,
} from "@/lib/observability/accountSettingsWriteTrace";

describe("accountSettingsWriteContext (01-B2 / 01-B3-FIX)", () => {
  beforeEach(() => {
    resetAccountSettingsWriteTraceWarningForTests();
    registerAccountSettingsWriteTraceContextReader(getAccountSettingsWriteTraceContext);
  });

  afterEach(() => {
    resetAccountSettingsWriteTraceContextReaderForTests();
  });

  it("isolates concurrent AsyncLocalStorage contexts", async () => {
    const log = vi.fn();
    const env = {
      LJD_ACCOUNTSETTINGS_WRITE_TRACE: "YES",
      LJD_ACCOUNTSETTINGS_WRITE_TRACE_SALT: "test-salt",
    };
    await Promise.all([
      runWithAccountSettingsWriteTraceContextAsync(
        { actorType: "lj_user_email", route: "/a", sourceHint: "a" },
        async () => {
          await new Promise((r) => setTimeout(r, 15));
          emitAccountSettingsWriteTrace(
            {
              operation: "create",
              callsite: "a",
              selectorType: "email",
            },
            { log, env },
          );
        },
      ),
      runWithAccountSettingsWriteTraceContextAsync(
        { actorType: "verified_uid", route: "/b", sourceHint: "b" },
        async () => {
          await new Promise((r) => setTimeout(r, 5));
          emitAccountSettingsWriteTrace(
            {
              operation: "update",
              callsite: "b",
              selectorType: "id",
            },
            { log, env },
          );
        },
      ),
    ]);
    expect(log).toHaveBeenCalledTimes(2);
    const events = log.mock.calls.map((c) => c[0]);
    const a = events.find((e) => e.callsite === "a");
    const b = events.find((e) => e.callsite === "b");
    expect(a).toMatchObject({ actorType: "lj_user_email", route: "/a" });
    expect(b).toMatchObject({ actorType: "verified_uid", route: "/b" });
  });

  it("fills actorType / route / sourceHint when emit omits them", () => {
    const log = vi.fn();
    runWithAccountSettingsWriteTraceContext(
      {
        actorType: "lj_user_email",
        sourceHint: "api.viewer.forest-resident-card.POST",
        route: "/api/viewer/forest-resident-card",
        correlationId: "corr12345678",
        reason: "explicit_provision",
      },
      () => {
        emitAccountSettingsWriteTrace(
          {
            operation: "create",
            callsite: "prisma.accountSettings.create",
            selectorType: "email",
            selectorValue: "r1@ljd.invalid",
          },
          {
            log,
            env: {
              LJD_ACCOUNTSETTINGS_WRITE_TRACE: "YES",
              LJD_ACCOUNTSETTINGS_WRITE_TRACE_SALT: "test-salt",
            },
          },
        );
      },
    );

    expect(log).toHaveBeenCalledTimes(1);
    const event = log.mock.calls[0]![0];
    expect(event.actorType).toBe("lj_user_email");
    expect(event.sourceHint).toBe("api.viewer.forest-resident-card.POST");
    expect(event.route).toBe("/api/viewer/forest-resident-card");
    expect(event.correlationId).toBe("corr12345678");
    expect(event.reason).toBe("explicit_provision");
    expect(JSON.stringify(event)).not.toContain("r1@ljd.invalid");
  });
});
