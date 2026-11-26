# Progress

## MISSION 01-B

### Final safety review (commit gate)

**A. visit-awards**  
- Preview env: `LJD_P0_IDENTITY_READ_AUTHORITY_ENABLED=YES` → profile list is identity-scoped; without `lj_session` ownership fails closed → empty profiles → `resolveActiveProfileId` returns `""` → awards no-op.  
- Not relying only on “R1 has no profile”.  
- Residual (P0/P1 mutation OFF paths / birthday email key): deferred to Mission 02/03; not treated as silent CRITICAL for this Preview-gated stack.  
- Mode A (verified-auth OFF) unchanged.

**B. Prefetch / direct URL**  
- SiteHeader `/orders` Link is guest hub entry.  
- `ensureDefaultProfile` Mode B: no INSERT on `verified_session_required`.  
- visit-awards POST-only; GET 405.

**C. Session**  
- Response UID must match Firebase uid; failure → DELETE then `failed`; client gate blocks product nav.  
- Generation serializes parallel sync; superseded gens skip POST.

**D. Skipped tests**  
- 11 skipped = `describe.skipIf(!runLocal)` integration suites needing local DB — not silent skips of unit safety proofs. Unit/i3/i36/i39 behavior tests ran green under 01-A2.

**E. Diff**  
- Auth navigation/session gates + tests + docs/development only. No secrets.

### Disk

Start of 01-B: ~3.52 GiB (<4 GiB). No re-run of vitest this mission; rely on 01-A2 green evidence + read-only review. No cleanup.

### Deploy / live

See FINAL REPORT after push.
