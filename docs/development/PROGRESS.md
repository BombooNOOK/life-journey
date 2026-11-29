# Progress

## MISSION 01-B3 (2026-11-29)

### Final safety review

**A. Session evidence**  
- Server: token verify / create / clear / GET authenticated (distinct events)  
- Client: uidMatch from actual compare via `/outcome` (`CLIENT_REPORTED`)  
- Spoofed `verified` without lj_session → 409 + `CLIENT_OUTCOME_NO_SESSION`  
- Sync requires follow-up GET `authenticated=true` before client "verified"  
- correlationId ≠ credential

**B. Resident-card**  
- Mode B GET/RSC: allowProvision=false  
- Mount POST = actual navigation (not separate register click); idempotent FRN/welcome_gift  
- Prefetch disabled + server read-only

**C. Other Profile bootstrap**  
- `/orders` etc. still may email-bootstrap Profile on Mode B `identity_not_bound`  
- Self-email only; not cross-account CRITICAL for this Preview stack → Mission 02/03  
- Not claimed fixed by resident-card change alone

**D. AS trace ALS**  
- Parallel contexts isolated (test)  
- Trace failures do not weaken writes  
- Production AS mystery remains open (02)

**E. Regression**  
- Auth-critical suites: **85 passed**  
- Full vitest: **1549 passed / 4 failed / 150 skipped** then auth 2 fixed → remaining unrelated 2 failures (companionWriting copy; daily-number compositeImages) outside auth scope  
- Skips = local-DB `skipIf(!runLocal)` integration  
- Lint: warnings only (pre-existing unused vars)  
- tsc: pre-existing ProcessEnv strictness in some tests; no auth source blockers

### Preview DB baseline (read-only, 2026-11-29)

Matches 01-B LIVE POST: AI=1 / AIE=2 / LC=0 / Profile=2 / AS=2 / FRN=2 / Donguri=4 SUM=53 / Order=0 / Journal=0  
R1 UNBOUND (identityId null); C1 BOUND unchanged.

### Disk

Start 11.40 → min ~10.84 → end see FINAL REPORT
