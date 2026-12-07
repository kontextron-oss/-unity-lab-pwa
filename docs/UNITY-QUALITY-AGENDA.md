# UNITY – binding development and quality agenda (2026-12-07)

Purpose: improve decision quality and net risk-adjusted outcomes, not maximize feature count. No claim of superiority until independently measured. Preserve local portfolio, original decisions and user-controlled security slider. Never route real orders.

| ID | Priority / criterion | Acceptance test | State at 0.24 RC1 |
|---|---|---|---|
| 01 | Data quality | Every decision identifies observed quote timestamp, venue, currency, source and age; explicit stale/conflict handling; independent secondary quote where available; no future data | Partial: delayed daily and 12 indicative bar symbols; no independent licensed feed |
| 02 | Selective attention | Event relevance is issuer/sector/currency-specific; separate material facts from noise and expectations from observations | Partial: scoped event filter |
| 03 | Programmed forgetting | Expired transient signals removed from active evaluation, structural unresolved risks retained, immutable evidence preserved; promotion/retirement tested | Partial |
| 04 | Company valuation | Verified filing, period-aligned metrics, debt and cash, forecast evidence, conservative scenario band, explicitly stated uncertainty; no research estimate passed off as approval | Partial: sourced facts and illustrative cashflow screen |
| 05 | Forward event analysis | Official calendar, release actual vs time-stamped expectation, observed pre/post prices and exposure; no causality inferred solely from co-movement | Partial: calendar only |
| 06 | Capital and bottlenecks | Distinct flow, backlog, market and technology evidence; compare against peer and alternatives; no price-only flow assertion | Partial |
| 07 | Calculated decisiveness | One canonical verdict, explicit entry/exit trigger and position cap; positive evidence allows timely entry; no override of material veto | Partial: policy present, evidence coverage incomplete |
| 08 | Slider calibration | Freeze seven levels under identical evidence; compare out-of-sample net return/drawdown and missed entries; no change to user setting | Partial |
| 09 | Historical audit | Review actual dated decisions, 5/20/60/250 sessions; point-in-time filings, delistings, splits, FX and trading costs; no lookahead | Partial: local records and SEC vintage pilot |
| 10 | Controlled learning | Preregister bounded candidates, disjoint training/validation/forward periods, baseline shadow, rollback and expiry; no weakening of hard gates | Partial: early-entry allocation pilot; not activated |
| 11 | Portfolio intelligence | Account for cash, concentration, sector/currency exposure, opportunity cost, benchmark and net return; reject missing historical values | Partial: EUR historical performance model |
| 12 | Discovery | Reproducible universe beyond holdings; evidence-ranked candidates including emerging firms; never remove existing master-list stocks silently | Partial |
| 13 | Automation | Public scheduled jobs with timestamps and failure status; private authenticated runner for personal decisions, no private data on public repo | Partial: public only |
| 14 | Simplicity | One security control; canonical buy/hold/sell/wait plus reason, actionable trigger, permissible amount; diagnostics collapsed | Partial; practical iPhone usability test pending |
| 15 | Superiority | Predefined benchmark, equal cash flows, total returns, costs, max drawdown, risk-adjusted return and untouched forward period; publish failures too | Unproven |

Execution order: 01/04/05 (reliable evidence), 07/11/14 (decision and portfolio integration), 06/12 (opportunities), 08/09/10/15 (measurement and calibrated learning), 13 (private infrastructure; public monitoring in parallel). Continuous maintenance of 02/03 throughout.

Release gate: existing regression suites green, verify live Safari deployment, preserve database and settings, distinguish simulated/provisional from confirmed. No claim that incomplete coverage is a completed feature. Initial 0.24 evidence: issuer calendar 3 confirmed of 9, current fundamentals 12 issuers, guidance registry 3, reviewed valuation assumptions 0. Twelve intraday symbols; historical ECB FX 1,541 reference days at first successful run. Coverage is dated, not a live promise.

Next measurable work: broaden official earnings sources and audited financial evidence, source-specific freshness and independent validation, macro actual/expectation capture, corporate-action/total-return and portfolio concentration audit. User's security setting remains unchanged. Model research, actual recommendation, simulated transaction and real execution are distinct.
