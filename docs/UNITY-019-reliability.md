# UNITY 0.19 – reliability / single decision (development branch, not a release)

- Public branch snapshots are fetched directly via the PWA worker; Pages and the most recent validated offline snapshot remain fallbacks. An older response must not replace a newer snapshot.
- Last observed position price and FX are retained locally and explicitly provisional. No acquisition-cost placeholder is presented as a market valuation.
- One canonical strict decision on the home/detail view; a technical-only paper opportunity does not become an investment BUY. Detailed evidence remains accessible.
- Existing shared security setting (70–100) applies to both valuation-led and technically confirmed fully sourced entries. 70/80/90/95/100 map to 10/15/20/25/30% minimum discount. 100 additionally requires confirmed timing. All are model parameters, not probabilities.
- Changing the setting triggers the decision cycle. No broker or personal background runner is enabled.

Remaining release blockers: CI and Safari acceptance, explicit source timestamps/health monitoring, reliable scheduled data acquisition and all-holdings intraday coverage, validated automatic valuation inputs (no invented fundamentals, RR or targets), portfolio benchmark/return attribution, private stateful runner. Existing paper ledger and IndexedDB schema remain unchanged. No release label or production publication is claimed.

Second repair: issuer calendar evidence now reaches the central decision module instead of being overwritten, verified published guidance/earnings enter the existing calculation without manual re-entry, date comparison uses one clock, a stale sell trigger must still be confirmed before execution, and strictly governed orders cannot use technical-only test signals. Model inputs are not fabricated; current valuation-assumptions registry contains no approved scenarios.
