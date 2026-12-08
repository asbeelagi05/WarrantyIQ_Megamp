# WarrantyIQ — Requirement Traceability Matrix (RTM)

> **Source Baseline Note:** The original `Megamp_Software_Task.pdf` file was not present in the project directory during implementation. Per user authorization, this RTM maps every mandatory and differentiating requirement from the 32-section Master Development Specification to its implementation module and acceptance test. Final compliance verification against the original PDF is required prior to external submission.

| Req ID | Section | Requirement | Implementation Target | Acceptance Test ID |
|---|---|---|---|---|
| REQ-01 | §7, §12 | Exactly 15 initial fictional claims (New: 4, Inspection: 5, Approved: 4, Rejected: 2) | `SEED_CLAIMS` in `index.html` | AT-01, AT-02 |
| REQ-02 | §7 | Preserve 6 required claim fields (`claimNo`, `serial`, `model`, `city`, `date`, `status`) | `SEED_CLAIMS`, `validateDataset()` | AT-03 |
| REQ-03 | §7, §15 | Exact status values (`New`, `Inspection`, `Approved`, `Rejected`) | `CONFIG.STATUSES`, `ALLOWED_TRANSITIONS` | AT-04 |
| REQ-04 | §7, §13 | Five mandatory summary cards (`Total Claims`, `New`, `Inspection`, `Approved`, `Rejected`) | `calculateSummary()`, `renderSummaryCards()` | AT-05, AT-06 |
| REQ-05 | §13 | Summary cards reflect full dataset regardless of table search/filters; clicking filters table | `calculateSummary()`, card click handlers | AT-07 |
| REQ-06 | §13 | Additional metrics (`Pending`, `Resolved`, `Resolution rate`, `Approval rate`, `Overdue`) with zero-safe division | `calculateSummary()` | AT-08 |
| REQ-07 | §7, §14 | Claims table with search by claim number & serial (case-insensitive, partial, trimmed) | `getFilteredClaims()`, `renderClaimsTable()` | AT-09, AT-10 |
| REQ-08 | §14 | Filters (status, action-centre preset, synthetic batch, model/city) & sorting (date, claimNo, pending age) | `getFilteredClaims()`, `sortClaims()` | AT-11, AT-12 |
| REQ-09 | §14 | Empty state with Clear Filters recovery; no unnecessary pagination for 15 records | `renderClaimsTable()` | AT-13 |
| REQ-10 | §15 | Centralized transition map (`New -> Inspection -> Approved/Rejected`, terminal states locked) | `validateTransition()`, `updateClaimStatus()` | AT-14, AT-15 |
| REQ-11 | §15 | Contextual workflow actions, confirmation dialogs, required rejection reason, optional remarks, double-click guard | `openDecisionModal()`, `updateClaimStatus()` | AT-16, AT-17 |
| REQ-12 | §16 | Operational Action Centre: New awaiting, Under inspection, Overdue pending, Quality signals | `renderActionCentre()` | AT-18 |
| REQ-13 | §16 | Calendar-day ageing (`0-3` Normal, `4-7` Attention required, `8+` Overdue); terminal excluded; future/invalid safe | `calculateClaimAge()` | AT-19, AT-20 |
| REQ-14 | §17 | Warranty Intelligence Engine: Batch pattern detection (>=3 claims), distinct serial counts, explainable wording | `getBatchAlerts()` | AT-21, AT-22 |
| REQ-15 | §17 | Repeated serial detection (flagged as review signal, not fraud proof) & model distribution (counts, not failure rates) | `getRepeatedSerials()`, `calculateModelDistribution()` | AT-23, AT-24 |
| REQ-16 | §18 | Battery Service Passport drawer: identity, operational context, inspection info, workflow stage bar, activity timeline | `renderClaimDetails()` | AT-25, AT-26 |
| REQ-17 | §19 | Versioned `localStorage` persistence (`warrantyIQ.megamp.v1`) with validation, fallback to memory, and Reset Demo | `loadState()`, `saveState()`, `resetDemo()` | AT-27, AT-28, AT-29 |
| REQ-18 | §20 | CSV export of currently filtered records with RFC-4180 escaping & spreadsheet formula injection protection | `exportCSV()`, `sanitizeCsvCell()` | AT-30, AT-31 |
| REQ-19 | §21 | Real lightweight System Diagnostics (Pass / Fail / Warning / Not tested) in System Information workspace | `runDiagnostics()`, `renderDiagnostics()` | AT-32 |
| REQ-20 | §8, §10, §11 | Standalone `index.html` (`file://` compatible, 0 external deps), 4 workspaces (`Overview`, `Claims`, `Intelligence`, `System`) | Single-file HTML/CSS/JS SPA | AT-33, AT-34 |
| REQ-21 | §22, §23 | Accessibility (landmarks, focus trap/restore, Escape close, live announcements, non-color status badges) & XSS-safe DOM rendering | `textContent` DOM helpers, ARIA, CSS focus | AT-35, AT-36 |
| REQ-22 | §25 | One-page A4 `proposal.pdf` covering DB/hosting, tables/fields, RBAC, reliability, architecture diagram | `submission/proposal.pdf` | AT-37 |
| REQ-23 | §26 | Concise `notes.txt` covering overview, enhancements, assumptions, limitations, future work, honest AI disclosure | `submission/notes.txt` | AT-38 |
