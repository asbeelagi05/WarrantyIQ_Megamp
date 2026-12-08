# WarrantyIQ — Architecture & Data Model

## 1. Single-File Frontend Architecture (`submission/index.html`)
- **Zero-dependency runtime:** Pure HTML5, CSS3, and Vanilla ES6+ JavaScript inside one self-contained `index.html`. Opens directly over `file://` without a local server, build step, or internet access.
- **State & Purity Separation:**
  - `CONFIG`: Immutable constants (schema version, storage key, ageing thresholds, batch alert threshold, allowed transitions, verified Megamp model catalog).
  - `SEED_CLAIMS` & `SEED_METADATA`: 15 intentional fictional claims preserving the 6 mandatory fields, linked by `claimNo` to supplementary metadata (`batchId`, `category`, `warrantyTier`, `inspectionFindings`, `inspectionRemarks`, `decisionReason`, `inspectionStartedAt`, `resolvedAt`, `history[]`).
  - **Pure Business Logic Layer:** `calculateClaimAge`, `calculateSummary`, `validateTransition`, `getFilteredClaims`, `sortClaims`, `getBatchAlerts`, `getRepeatedSerials`, `calculateModelDistribution`, `validateDataset`, `sanitizeCsvCell`, `runDiagnostics`. Zero DOM coupling so logic can be extracted and unit-tested directly in Node.js.
  - **Storage Service (`loadState`, `saveState`, `resetDemo`):** Namespaced key `warrantyIQ.megamp.v1`, schema version check, strict record & metadata validation, graceful fallback to in-memory mode on `SecurityError`, `QuotaExceededError`, or malformed JSON.
  - **Rendering & Event Delegation:** Safe `textContent` / `createElement` DOM construction (no `innerHTML` with user-entered strings). Single delegated click handler on tables/cards prevents duplicate listeners across rerenders.

## 2. Visual Design System
- Industrial MES / SAP Fiori / Linear inspired palette:
  - Primary Navy `#142033`, Secondary Navy `#192638`, Restrained Accent Orange `#EA8A28`
  - Canvas `#F5F7FA`, Surface `#FFFFFF`, Border `#E2E8F0`, Muted Text `#64748B`
  - Accessible semantic status colors paired with distinct icons and labels (never color-only):
    - `New`: Blue (`#1D4ED8` on `#EFF6FF`)
    - `Inspection`: Amber (`#B45309` on `#FFFBEB`)
    - `Approved`: Green (`#15803D` on `#F0FDF4`)
    - `Rejected`: Red (`#B91C1C` on `#FEF2F2`)
- Responsive breakpoints targeting `1440x900`, `1280x720`, `1024x768`, `768px`, and `390px` with contained horizontal scroll on data tables.

## 3. Production Backend Architecture (`submission/proposal.pdf`)
- Browser Dashboard -> HTTPS REST API (Python FastAPI on Azure App Service) -> Azure Database for PostgreSQL Flexible Server.
- Core tables: `products`, `batteries`, `claims`, `users`, `inspections`, `claim_history`.
- Server-enforced state machine, transactional claim+history writes, optimistic locking (`version`), RBAC across Service Staff / Technician / Warranty Manager / Quality Engineer.
