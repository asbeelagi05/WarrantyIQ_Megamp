import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../../submission/index.html", import.meta.url), "utf8");
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, "Inline <script> block must exist in index.html");

function createStubNode(tag = "div") {
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(),
    id: "",
    className: "",
    _text: "",
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((ch) => (ch && typeof ch.textContent === "string" ? ch.textContent : "")).join(" ");
    },
    set textContent(v) {
      this._text = String(v == null ? "" : v);
      this.children = [];
    },
    value: "",
    type: "",
    download: "",
    href: "",
    selected: false,
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
        } else if (force) this._set.add(c);
        else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); }
    },
    setAttribute(k, v) { this[k] = String(v); },
    removeAttribute(k) { delete this[k]; },
    appendChild(child) {
      if (child) {
        child.parentNode = this;
        this.children.push(child);
      }
      return child;
    },
    append(...items) {
      for (const item of items) {
        if (item && typeof item === "object") this.appendChild(item);
      }
    },
    replaceChildren(...items) {
      this.children = [];
      this.append(...items);
    },
    remove() { this.parentNode = null; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    click() {}
  };
  return node;
}

function loadAppInSandbox(mockStorage) {
  const nodesById = {};
  const getOrCreate = (id) => (nodesById[id] ||= createStubNode("div"));
  const doc = {
    activeElement: null,
    body: createStubNode("body"),
    documentElement: createStubNode("html"),
    createElement: (tag) => createStubNode(tag),
    createElementNS: (_ns, tag) => createStubNode(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
    getElementById: (id) => getOrCreate(id),
    querySelectorAll: () => [],
    addEventListener: () => {},
    contains: () => true
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Blob: class {},
    URL: { createObjectURL: () => "blob:mock", revokeObjectURL: () => {} },
    Node: function () {},
    document: doc,
    window: {
      localStorage: mockStorage,
      setTimeout: () => 1,
      addEventListener: () => {}
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(scriptMatch[1], sandbox);
  sandbox.window.WarrantyIQ.getPrintSheet = () => nodesById["print-report-sheet"] || null;
  return sandbox.window.WarrantyIQ;
}

function makeMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    _raw: store
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("PASS:", name);
}

const DEMO_PASSWORDS = { "ADM-001": "Admin@2026!" };
function loginAs(api, empId, pw) {
  return api.loginEmployee(empId, pw || DEMO_PASSWORDS[empId] || "Megamp@2026!");
}

// 1. Mandatory initial dataset & counts
test("AT-01..05: 15 initial claims, 4/5/4/2 split, 6 required fields, summary metrics", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const st = api.getState();
  assert.equal(st.claims.length, 15);
  const summary = api.calculateSummary(st.claims, new Date(2026, 11, 8));
  assert.equal(summary.total, 15);
  assert.equal(summary.New, 4);
  assert.equal(summary.Inspection, 5);
  assert.equal(summary.Approved, 4);
  assert.equal(summary.Rejected, 2);
  assert.equal(summary.pending, 9);
  assert.equal(summary.resolved, 6);
  assert.equal(summary.resolutionRate, 40);
  assert.ok(Math.abs(summary.approvalRate - (4 / 6) * 100) < 0.001);
  assert.equal(summary.overdue, 4);

  const reqFields = ["claimNo", "serial", "model", "city", "date", "status"];
  for (const c of st.claims) {
    for (const f of reqFields) {
      assert.ok(typeof c[f] === "string" && c[f].length > 0, `Missing ${f} on ${c.claimNo}`);
    }
  }
});

// 2. Zero denominator handling
test("AT-08: calculateSummary handles zero claims safely", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const s = api.calculateSummary([], new Date(2026, 11, 8));
  assert.equal(s.total, 0);
  assert.equal(s.resolutionRate, 0);
  assert.equal(s.approvalRate, 0);
});

// 3. Search, filtering, sorting
test("AT-09..13: Search (trimmed, partial, case-insensitive) and filters combine", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const st = api.getState();

  let res = api.getFilteredClaims(st.claims, st.metadata, { search: "  wc-1001 ", status: "All", actionPreset: "All", batch: "All", model: "All", city: "All" });
  assert.equal(res.length, 1);
  assert.equal(res[0].claimNo, "WC-1001");

  res = api.getFilteredClaims(st.claims, st.metadata, { search: " 0104 ", status: "All", actionPreset: "All", batch: "All", model: "All", city: "All" });
  assert.equal(res.length, 2);

  res = api.getFilteredClaims(st.claims, st.metadata, { search: "0104", status: "Inspection", actionPreset: "All", batch: "All", model: "All", city: "All" });
  assert.equal(res.length, 1);
  assert.equal(res[0].claimNo, "WC-1010");

  const sortedAge = api.sortClaims(st.claims, "age-desc", new Date(2026, 11, 8));
  assert.equal(sortedAge[0].claimNo, "WC-1010"); // oldest pending (2026-11-25)
});

// 4. Workflow transitions, RBAC simulation, & terminal lock
test("AT-14..17: Workflow transitions, role permission enforcement, and rejection reason validation", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(api.validateTransition("New", "Inspection").valid, true);
  assert.equal(api.validateTransition("New", "Approved").valid, false);
  assert.equal(api.validateTransition("Approved", "Inspection").valid, false);
  assert.equal(api.validateTransition("Rejected", "Approved").valid, false);

  // Unauthenticated caller must fail cleanly; login as EMP-003 (Inspection Technician)
  assert.equal(api.getActiveEmployee(), null);
  assert.equal(api.updateClaimStatus("WC-1012", "Inspection", {}).unauthenticated, true);
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.getActiveEmployee().employeeId, "EMP-003");
  const r1 = api.updateClaimStatus("WC-1012", "Approved", {});
  assert.equal(r1.ok, false);

  const r2 = api.updateClaimStatus("WC-1012", "Inspection", { remarks: "Intake verified" });
  assert.equal(r2.ok, true);
  assert.equal(r2.claim.status, "Inspection");
  assert.equal(api.getState().metadata["WC-1012"].inspectionStartedBy, "EMP-003");

  // Inspection Technician cannot approve/reject (must be Warranty Manager)
  const rBlockedRole = api.updateClaimStatus("WC-1012", "Rejected", { reason: "Physical damage" });
  assert.equal(rBlockedRole.ok, false);
  assert.equal(rBlockedRole.permissionDenied, true);

  // Switch to EMP-007 (Warranty Manager) via real authentication
  assert.equal(loginAs(api, "EMP-007").ok, true);
  const r3 = api.updateClaimStatus("WC-1012", "Rejected", { reason: "no" });
  assert.equal(r3.ok, false);

  const r4 = api.updateClaimStatus("WC-1012", "Rejected", { reason: "External terminal fracture observed" });
  assert.equal(r4.ok, true);
  assert.equal(r4.claim.status, "Rejected");
  assert.equal(api.getState().metadata["WC-1012"].resolvedBy, "EMP-007");
  const lastEv = api.getState().metadata["WC-1012"].history.slice(-1)[0];
  assert.equal(lastEv.employeeId, "EMP-007");
  assert.equal(lastEv.employeeRole, "Warranty Manager");

  const r5 = api.updateClaimStatus("WC-1012", "Approved", { reason: "Attempt reopen" });
  assert.equal(r5.ok, false);
});

test("AT-17b: Employee directory, technical tests, VRLA applicability, and quality verification outdated rule", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(api.SEED_EMPLOYEES.length, 8);

  // Testing Engineer (EMP-005) can record test, cannot start inspection
  assert.equal(loginAs(api, "EMP-005").ok, true);
  assert.equal(api.validatePermission(api.getActiveEmployee(), "startInspection").allowed, false);
  assert.equal(api.validatePermission(api.getActiveEmployee(), "recordTests").allowed, true);

  const addRes = api.upsertTechnicalTest("WC-1007", {
    testName: "Load Test",
    observation: "11.2V @ 15A",
    unit: "V @ load",
    result: "Pass",
    remarks: "Fictional bench check"
  });
  assert.equal(addRes.ok, true);
  assert.equal(addRes.test.performedBy, "EMP-005");

  // Quality Engineer (EMP-006) verifies WC-1007 without auto-approving it
  assert.equal(loginAs(api, "EMP-006").ok, true);
  const qaRes = api.recordQualityVerification("WC-1007", "Verified — Adequate Technical Evidence", "Reviewed tests");
  assert.equal(qaRes.ok, true);
  assert.equal(qaRes.claim.status, "Inspection");
  assert.equal(api.getState().metadata["WC-1007"].qualityVerification.status, "Current");

  // Modifying a technical test after review marks Quality Verification Outdated
  assert.equal(loginAs(api, "EMP-005").ok, true);
  const updRes = api.upsertTechnicalTest("WC-1007", {
    testId: addRes.test.testId,
    testName: "Load Test",
    observation: "10.1V @ 15A",
    unit: "V @ load",
    result: "Fail",
    remarks: "Updated observation"
  });
  assert.equal(updRes.ok, true);
  assert.equal(api.getState().metadata["WC-1007"].qualityVerification.status, "Outdated");

  // Electrolyte check on sealed VRLA (WC-1015 after moving to Inspection) rejects Pass/Fail
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.updateClaimStatus("WC-1015", "Inspection", {}).ok, true);
  const vrlaBad = api.upsertTechnicalTest("WC-1015", {
    testName: "Electrolyte Specific Gravity",
    observation: "1.250",
    unit: "g/cm³",
    result: "Pass"
  });
  assert.equal(vrlaBad.ok, false);
  const vrlaOk = api.upsertTechnicalTest("WC-1015", {
    testName: "Electrolyte Specific Gravity",
    observation: "Sealed VRLA",
    unit: "g/cm³",
    result: "Not Applicable"
  });
  assert.equal(vrlaOk.ok, true);
});

// 5. Ageing boundary conditions
test("AT-19..20: Calendar ageing boundaries, terminal exclusion, future & invalid dates", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const ref = new Date(2026, 11, 8);
  assert.equal(api.calculateClaimAge({ date: "2026-12-08", status: "New" }, ref).band, "Normal");
  assert.equal(api.calculateClaimAge({ date: "2026-12-05", status: "New" }, ref).band, "Normal"); // 3d
  assert.equal(api.calculateClaimAge({ date: "2026-12-04", status: "New" }, ref).band, "Attention required"); // 4d
  assert.equal(api.calculateClaimAge({ date: "2026-12-01", status: "Inspection" }, ref).band, "Attention required"); // 7d
  assert.equal(api.calculateClaimAge({ date: "2026-11-30", status: "Inspection" }, ref).band, "Overdue"); // 8d
  assert.equal(api.calculateClaimAge({ date: "2026-11-01", status: "Approved" }, ref).isOverdue, false);
  assert.equal(api.calculateClaimAge({ date: "2026-11-01", status: "Rejected" }, ref).isOverdue, false);
  assert.equal(api.calculateClaimAge({ date: "2026-12-20", status: "New" }, ref).band, "Future-dated");
  assert.equal(api.calculateClaimAge({ date: "2026-02-30", status: "New" }, ref).valid, false);
});

// 6. Intelligence engine
test("AT-21..24: Batch alerts, distinct serials, repeated serials, model distribution", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const st = api.getState();
  const batches = api.getBatchAlerts(st.claims, st.metadata);
  const triggered = batches.filter((b) => b.triggered);
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].batchId, "SYN-BATCH-26Q3-A");
  assert.equal(triggered[0].totalClaims, 4);
  assert.equal(triggered[0].distinctSerials, 3);

  const repeated = api.getRepeatedSerials(st.claims);
  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].serial, "MG12-260318-0104");
  assert.deepEqual(Array.from(repeated[0].claimNos), ["WC-1001", "WC-1010"]);

  const models = api.calculateModelDistribution(st.claims);
  const sumCounts = models.reduce((acc, m) => acc + m.count, 0);
  assert.equal(sumCounts, 15);
});

// 7. Storage recovery & fallback
test("AT-27..29: Malformed JSON, unsupported schema, invalid records, QuotaExceeded, Reset", () => {
  const storeMalformed = makeMemoryStorage({ "warrantyIQ.megamp.v1": "{bad-json", "unrelated.key": "keep-me" });
  const apiMalformed = loadAppInSandbox(storeMalformed);
  assert.equal(apiMalformed.getState().storageStatus, "recovered");
  assert.equal(apiMalformed.getState().claims.length, 15);
  assert.equal(storeMalformed.getItem("unrelated.key"), "keep-me");

  const storeOldSchema = makeMemoryStorage({ "warrantyIQ.megamp.v1": JSON.stringify({ schemaVersion: 99, claims: [], metadata: {} }) });
  assert.equal(loadAppInSandbox(storeOldSchema).getState().storageStatus, "recovered");

  const storeEmptyClaims = makeMemoryStorage({ "warrantyIQ.megamp.v1": JSON.stringify({ schemaVersion: 2, claims: [], metadata: {} }) });
  assert.equal(loadAppInSandbox(storeEmptyClaims).getState().storageStatus, "recovered");
  assert.equal(loadAppInSandbox(storeEmptyClaims).getState().claims.length, 15);

  const apiHistCheck = loadAppInSandbox(makeMemoryStorage());
  const badClaims = [{ claimNo: "WC-9001", serial: "S-1", model: "MV12150TT", city: "Mysuru", date: "2026-12-01", status: "New" }];
  assert.equal(apiHistCheck.validateDataset(badClaims, { "WC-9001": { history: [] } }).valid, false);
  assert.equal(apiHistCheck.validateDataset(badClaims, { "WC-9001": { history: [{ toStatus: "Inspection" }] } }).valid, false);

  // Inspection notes update works only in Inspection for Inspection Technician (when signed in)
  assert.equal(loginAs(apiHistCheck, "EMP-003").ok, true);
  assert.equal(apiHistCheck.updateInspectionNotes("WC-1007", "Gravity low in cell 2", "Recheck").ok, true);
  assert.equal(apiHistCheck.updateInspectionNotes("WC-1001", "Locked", "Locked").ok, false);

  const storeNoStorage = loadAppInSandbox(null);
  assert.equal(storeNoStorage.getState().storageStatus, "memory");
  assert.equal(loginAs(storeNoStorage, "EMP-003").ok, true);
  assert.equal(storeNoStorage.updateClaimStatus("WC-1012", "Inspection", {}).ok, true);

  const quotaStore = {
    getItem: () => null,
    setItem: () => { const e = new Error("Quota exceeded"); e.name = "QuotaExceededError"; throw e; },
    removeItem: () => {}
  };
  const apiQuota = loadAppInSandbox(quotaStore);
  const resQuota = apiQuota.saveState(apiQuota.getState(), quotaStore);
  assert.equal(resQuota.ok, false);
  assert.equal(resQuota.fallbackMemory, true);

  // Reset preserves unrelated keys
  const storeReset = makeMemoryStorage({ "other.app": "intact" });
  const apiReset = loadAppInSandbox(storeReset);
  assert.equal(loginAs(apiReset, "EMP-003").ok, true);
  apiReset.updateClaimStatus("WC-1012", "Inspection", {});
  assert.equal(apiReset.calculateSummary(apiReset.getState().claims).New, 3);
  apiReset.resetDemo();
  assert.equal(apiReset.calculateSummary(apiReset.getState().claims).New, 4);
  assert.equal(storeReset.getItem("other.app"), "intact");
});

// 8. CSV escaping & formula injection protection
test("AT-30..31: CSV quoting and formula injection sanitization", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(api.sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(api.sanitizeCsvCell("+123"), "'+123");
  assert.equal(api.sanitizeCsvCell("-10"), "'-10");
  assert.equal(api.sanitizeCsvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(api.sanitizeCsvCell("  =1+1"), "'  =1+1");
  assert.equal(api.sanitizeCsvCell('Hello, "World"\nNext'), '"Hello, ""World""\nNext"');
});

// 9. Diagnostics
test("AT-32: runDiagnostics returns real checks with zero failures", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const diags = api.runDiagnostics(api.getState());
  assert.ok(diags.length >= 7);
  assert.equal(diags.some((d) => d.status === "Failed"), false);
  assert.equal(diags.some((d) => d.status === "Not tested"), true);
});

// 10. Process Timings & Efficiency Analytics
test("AT-33: Timestamp parsing, negative duration guard, overlapping test isolation & process efficiency", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(api.parseIsoTimestamp("bad-date"), null);
  assert.ok(api.parseIsoTimestamp("2026-11-15T10:00:00Z") instanceof Date);

  // Missing or end < start must return null (never negative)
  assert.equal(api.computeElapsedMs("2026-11-15T12:00:00Z", "2026-11-15T10:00:00Z"), null);
  assert.equal(api.computeElapsedMs(null, "2026-11-15T10:00:00Z"), null);
  assert.equal(api.computeElapsedMs("2026-11-15T10:00:00Z", "2026-11-15T10:05:30Z"), 330000);
  assert.equal(api.formatDuration(0), "0s");
  assert.equal(api.formatDuration(330000), "5m 30s");
  assert.equal(api.formatDuration(-5), "—");
  assert.ok(api.formatLocalDateTime("2026-11-15T10:00:00Z").length > 10);

  // Overlapping tests inside Inspection stage must NEVER be summed into stage duration
  const st = api.getState();
  const wc1003 = st.claims.find((c) => c.claimNo === "WC-1003");
  const t1003 = api.calculateClaimTimings(wc1003, st.metadata["WC-1003"]);
  const inspStage = t1003.stages.find((s) => s.key === "technicalInspection");
  // WC-1003 inspectionStartedAt 09:30Z to inspectionCompletedAt 12:00Z = 2h 30m (9,000,000 ms), NOT summed with tests
  assert.equal(inspStage.elapsedMs, 9000000);

  const eff = api.calculateProcessEfficiency(st.claims, st.metadata);
  assert.equal(eff.resolvedCount, 6);
  assert.equal(eff.stageMetrics.endToEnd.count, 6);
  assert.equal(eff.stageMetrics.intakeQueue.count, 11); // 6 resolved + 5 in inspection
  assert.ok(eff.bottleneck && eff.bottleneck.avgMs > 0);
  assert.ok(eff.nonSlaNote.toLowerCase().includes("no hypothetical megamp sla"));
});

// 11. v2 -> v3 Migration, Live Test Timers, Duplicate Guards & Inspection Completion
test("AT-34: Schema v2 migration, live In-Progress test timers, duplicate guards & completeInspection", () => {
  // Simulate saved v2 payload from prior release
  const apiSeed = loadAppInSandbox(makeMemoryStorage());
  const v2Claims = JSON.parse(JSON.stringify(apiSeed.SEED_CLAIMS));
  const v2Meta = {
    "WC-1001": {
      batchId: "SYN-BATCH-26Q3-A",
      registeredBy: "EMP-001",
      inspectionStartedBy: "EMP-003",
      assignedTechnician: "EMP-003",
      reviewedBy: "EMP-006",
      resolvedBy: "EMP-007",
      lastUpdatedBy: "EMP-007",
      inspectionStartedAt: "2026-11-15T10:15:00Z",
      resolvedAt: "2026-11-17T15:40:00Z",
      tests: [{ testId: "TST-1001-01", testName: "Visual Inspection", observation: "OK", unit: "", result: "Pass", performedBy: "EMP-003", performedAt: "2026-11-15T10:40:00Z", remarks: "" }],
      history: [
        { employeeId: "EMP-001", employeeName: "Aarav Kulkarni", employeeRole: "Service Executive", action: "Claim Registered", fromStatus: null, toStatus: "New", timestamp: "2026-11-14T09:10:00Z", note: "Seed" },
        { employeeId: "EMP-007", employeeName: "Ananya Rao", employeeRole: "Warranty Manager", action: "Claim Approved", fromStatus: "Inspection", toStatus: "Approved", timestamp: "2026-11-17T15:40:00Z", note: "Approved" }
      ]
    }
  };
  for (const c of v2Claims.slice(1)) {
    v2Meta[c.claimNo] = JSON.parse(JSON.stringify(apiSeed.SEED_METADATA[c.claimNo]));
  }
  const migStore = makeMemoryStorage({
    "warrantyIQ.megamp.v1": JSON.stringify({
      schemaVersion: 2,
      activeEmployeeId: "EMP-005",
      claims: v2Claims,
      metadata: v2Meta,
      lastUpdatedAt: "2026-11-17T15:40:00Z"
    })
  });

  const apiMig = loadAppInSandbox(migStore);
  assert.equal(apiMig.getState().storageStatus, "restored");
  assert.equal(apiMig.getActiveEmployee(), null);
  assert.equal(apiMig.getState().metadata["WC-1001"].registeredAt, "2026-11-14T09:10:00Z");
  assert.ok(apiMig.getState().metadata["WC-1001"].history[0].eventId.startsWith("EVT-MIG-"));

  // Authenticate explicitly after v2 -> v5 migration cleanly
  assert.equal(loginAs(apiMig, "EMP-005").ok, true);
  // Start a live technical test on WC-1009 as Testing Engineer (EMP-005)
  const startRes = apiMig.startTechnicalTest("WC-1009", { testName: "Controlled Recharge Test", unit: "V", remarks: "Overnight cycle" });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.test.result, "In Progress");
  assert.equal(startRes.test.completedAt, null);
  assert.ok(apiMig.parseIsoTimestamp(startRes.test.startedAt));

  // Duplicate start of same test type while In Progress must fail cleanly
  const dupStart = apiMig.startTechnicalTest("WC-1009", { testName: "Controlled Recharge Test" });
  assert.equal(dupStart.ok, false);

  // Start Pending seeded test TST-1008-01 then block second start
  const startPending = apiMig.startTechnicalTest("WC-1008", { testId: "TST-1008-01" });
  assert.equal(startPending.ok, true);
  assert.equal(startPending.test.result, "In Progress");
  assert.equal(apiMig.startTechnicalTest("WC-1008", { testId: "TST-1008-01" }).ok, false);

  // Complete live test TST-1009-03 and block duplicate completion
  const compRes = apiMig.completeTechnicalTest("WC-1009", startRes.test.testId, {
    result: "Pass",
    observation: "12.6",
    unit: "V",
    remarks: "Recovered capacity"
  });
  assert.equal(compRes.ok, true);
  assert.equal(compRes.test.result, "Pass");
  assert.equal(compRes.test.completedBy, "EMP-005");
  assert.ok(apiMig.parseIsoTimestamp(compRes.test.completedAt));
  assert.equal(apiMig.completeTechnicalTest("WC-1009", startRes.test.testId, { result: "Pass", observation: "12.6" }).ok, false);

  // Complete inspection as EMP-003 (EMP-005 blocked by RBAC)
  assert.equal(apiMig.completeInspection("WC-1009", "Notes").permissionDenied, true);
  assert.equal(loginAs(apiMig, "EMP-003").ok, true);
  assert.equal(apiMig.completeInspection("WC-1009", "Bench report ready").ok, true);
  assert.equal(apiMig.completeInspection("WC-1009", "Duplicate").ok, false);

  const diagRes = apiMig.runDiagnostics(apiMig.getState());
  assert.equal(diagRes.some((d) => d.status === "Failed"), false);
});

// 12. P0 Audit Regressions: Finalized/New claim protection across EVERY mutation path
test("AT-35: P0 Finalized (Approved/Rejected) and New claim mutation protection across all mutations", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Quality Verification must reject New (WC-1012), Approved (WC-1001), and Rejected (WC-1006)
  assert.equal(loginAs(api, "EMP-006").ok, true);
  assert.equal(api.startQualityReview("WC-1012", "Should fail").ok, false);
  assert.equal(api.recordQualityVerification("WC-1012", "Verified — Adequate Technical Evidence", "New").ok, false);
  assert.equal(api.startQualityReview("WC-1001", "Should fail").ok, false);
  assert.equal(api.recordQualityVerification("WC-1001", "Verified — Adequate Technical Evidence", "Approved").ok, false);
  assert.equal(api.recordQualityVerification("WC-1006", "Verified — Adequate Technical Evidence", "Rejected").ok, false);

  // Every other mutation on finalized WC-1001 (Approved) and WC-1006 (Rejected) must reject cleanly
  for (const finalizedId of ["WC-1001", "WC-1006"]) {
    assert.equal(loginAs(api, "EMP-007").ok, true);
    assert.equal(api.updateClaimStatus(finalizedId, "Inspection", {}).ok, false);
    assert.equal(api.updateClaimStatus(finalizedId, "Approved", { reason: "Re-approve" }).ok, false);
    assert.equal(api.reopenInspection(finalizedId, "Attempt reopen on terminal").ok, false);

    assert.equal(loginAs(api, "EMP-003").ok, true);
    assert.equal(api.updateInspectionNotes(finalizedId, "Edit findings", "Edit").ok, false);
    assert.equal(api.completeInspection(finalizedId, "Complete finalized").ok, false);
    assert.equal(api.startTechnicalTest(finalizedId, { testName: "Load Test" }).ok, false);
    assert.equal(api.upsertTechnicalTest(finalizedId, { testName: "Load Test", observation: "11V", result: "Fail" }).ok, false);
    assert.equal(api.completeTechnicalTest(finalizedId, "TST-1001-01", { result: "Pass", observation: "OK" }).ok, false);
    assert.equal(api.cancelTechnicalTest(finalizedId, "TST-1001-01", "Cancel finalized").ok, false);
  }
});

// 13. P0 Audit Regressions: Running test blocks final auth & completion; cancel & reopen rules
test("AT-36: Running test blocks Approval/Rejection/Completion; Cancel Test & Reopen Inspection", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Start Controlled Recharge Test on WC-1009 as EMP-005
  assert.equal(loginAs(api, "EMP-005").ok, true);
  const startRes = api.startTechnicalTest("WC-1009", { testName: "Controlled Recharge Test", unit: "V", remarks: "Running" });
  assert.equal(startRes.ok, true);

  // Inspection Technician cannot complete inspection while test is In Progress
  assert.equal(loginAs(api, "EMP-003").ok, true);
  const compBlocked = api.completeInspection("WC-1009", "Attempt early finish");
  assert.equal(compBlocked.ok, false);
  assert.ok(compBlocked.runningTests && compBlocked.runningTests.length === 1);

  // Warranty Manager cannot Approve or Reject while test is In Progress
  assert.equal(loginAs(api, "EMP-007").ok, true);
  const appBlocked = api.updateClaimStatus("WC-1009", "Approved", { reason: "Attempting approval with running test" });
  assert.equal(appBlocked.ok, false);
  assert.ok(appBlocked.runningTests && appBlocked.runningTests.length === 1);
  const rejBlocked = api.updateClaimStatus("WC-1009", "Rejected", { reason: "Attempting reject with running test" });
  assert.equal(rejBlocked.ok, false);

  // Explicitly cancel running test as EMP-005 (short reason rejected first)
  assert.equal(loginAs(api, "EMP-005").ok, true);
  assert.equal(api.cancelTechnicalTest("WC-1009", startRes.test.testId, "no").ok, false);
  const cancelRes = api.cancelTechnicalTest("WC-1009", startRes.test.testId, "Charge bench power interruption");
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.test.result, "Cancelled");
  assert.equal(cancelRes.test.completedAt, null);
  assert.equal(cancelRes.test.cancelledBy, "EMP-005");
  assert.ok(api.parseIsoTimestamp(cancelRes.test.cancelledAt));

  // Complete inspection as EMP-003 -> starting/editing tests afterward MUST fail until reopened
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.completeInspection("WC-1009", "Ready for review").ok, true);
  assert.equal(api.startTechnicalTest("WC-1009", { testName: "Final Verification Test" }).ok, false);
  assert.equal(api.upsertTechnicalTest("WC-1009", { testName: "Load Test", observation: "11.0V", result: "Fail" }).ok, false);

  // Record QA review on completed WC-1009, then reopen inspection -> preserves history & marks QA Outdated
  assert.equal(loginAs(api, "EMP-006").ok, true);
  assert.equal(api.recordQualityVerification("WC-1009", "Verified — Adequate Technical Evidence", "OK").ok, true);
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.reopenInspection("WC-1009", "bad").ok, false);
  const reopenRes = api.reopenInspection("WC-1009", "Additional recharge check requested by QA");
  assert.equal(reopenRes.ok, true);
  assert.equal(api.getState().metadata["WC-1009"].qualityVerification.status, "Outdated");
  assert.ok(api.getState().metadata["WC-1009"].history.some((ev) => ev.action === "Inspection Completed"));
  assert.ok(api.getState().metadata["WC-1009"].history.some((ev) => ev.action === "Inspection Reopened"));

  // Now starting a new test succeeds cleanly
  assert.equal(api.startTechnicalTest("WC-1009", { testName: "Final Verification Test" }).ok, true);
});

// 14. P1 Audit Regressions: Attribution, Duration Preservation, QA Review Sessions, Approval Justification & Timings
test("AT-37: Attribution, historical test preservation, QA sessions, approval justification & pending/negative safety", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // 1. Approval requires >=5 char justification & automatic closure attributes acting Warranty Manager (not assigned tech)
  assert.equal(loginAs(api, "EMP-007").ok, true);
  assert.equal(api.updateClaimStatus("WC-1007", "Approved", { reason: "" }).ok, false);
  assert.equal(api.updateClaimStatus("WC-1007", "Approved", { reason: "ok" }).ok, false);
  const appOk = api.updateClaimStatus("WC-1007", "Approved", { reason: "Verified uneven cell gravity across bench tests" });
  assert.equal(appOk.ok, true);
  const wc1007Meta = api.getState().metadata["WC-1007"];
  assert.equal(wc1007Meta.inspectionCompletionType, "Closed During Final Authorization");
  assert.equal(wc1007Meta.inspectionCompletedBy, "EMP-007");

  // 2. Editing a completed test preserves historical startedAt / completedAt / performedBy / completedBy
  assert.equal(loginAs(api, "EMP-005").ok, true);
  const wc1009Tests = api.getState().metadata["WC-1009"].tests;
  const origTest = Object.assign({}, wc1009Tests[0]); // TST-1009-01 (Pass, startedAt 11:20, completedAt 11:45, EMP-004)
  const updRes = api.upsertTechnicalTest("WC-1009", {
    testId: origTest.testId,
    testName: origTest.testName,
    observation: "Minor oxidation cleaned & neutralized",
    unit: "",
    result: "Pass",
    remarks: "Clarified terminal log"
  });
  assert.equal(updRes.ok, true);
  assert.equal(updRes.test.startedAt, origTest.startedAt);
  assert.equal(updRes.test.completedAt, origTest.completedAt);
  assert.equal(updRes.test.performedBy, "EMP-004");
  assert.equal(updRes.test.completedBy, "EMP-004");
  assert.equal(updRes.test.updatedBy, "EMP-005");
  assert.ok(api.getState().metadata["WC-1009"].history.slice(-1)[0].note.includes("Previous:"));

  // 3. Retrospective log without startedAt shows Duration not recorded (not 0s), and Pending shows Pending
  const retroRes = api.upsertTechnicalTest("WC-1008", {
    testName: "Visual Inspection",
    observation: "Case clean",
    unit: "",
    result: "Pass",
    remarks: "Logged after bench check"
  });
  assert.equal(retroRes.ok, true);
  assert.equal(retroRes.test.startedAt, null);

  const timings1008 = api.calculateClaimTimings(
    api.getState().claims.find((c) => c.claimNo === "WC-1008"),
    api.getState().metadata["WC-1008"]
  );
  const pendingDur = timings1008.testDurations.find((t) => t.testId === "TST-1008-01");
  const retroDur = timings1008.testDurations.find((t) => t.testId === retroRes.test.testId);
  assert.equal(pendingDur.durationStatus, "Pending");
  assert.equal(pendingDur.elapsedMs, null);
  assert.equal(retroDur.durationStatus, "Duration not recorded");
  assert.equal(retroDur.elapsedMs, null);

  // 4. QA Review: retrospective leaves duration unknown & excluded from efficiency; multiple explicit sessions kept independently
  assert.equal(loginAs(api, "EMP-006").ok, true);
  assert.equal(api.recordQualityVerification("WC-1008", "Needs Additional Testing", "Retrospective").ok, true);
  const t1008AfterRetroQa = api.calculateClaimTimings(
    api.getState().claims.find((c) => c.claimNo === "WC-1008"),
    api.getState().metadata["WC-1008"]
  );
  assert.equal(t1008AfterRetroQa.stages.find((s) => s.key === "qualityReview").status, "Duration not recorded");

  assert.equal(api.startQualityReview("WC-1008", "Second QA check").ok, true);
  assert.equal(api.startQualityReview("WC-1008", "Duplicate").ok, false);
  assert.equal(api.recordQualityVerification("WC-1008", "Verified — Adequate Technical Evidence", "Second session").ok, true);
  assert.equal(api.getState().metadata["WC-1008"].qualityReviews.length, 2);
  assert.equal(api.getState().metadata["WC-1008"].qualityReviews[0].startedAt, null);
  assert.ok(api.getState().metadata["WC-1008"].qualityReviews[1].startedAt);

  // 5. Invalid chronological sequences excluded cleanly & return Invalid
  const badTiming = api.calculateClaimTimings(
    { claimNo: "WC-BAD", date: "2026-12-01", status: "Approved" },
    {
      registeredAt: "2026-12-05T10:00:00Z",
      inspectionStartedAt: "2026-12-04T10:00:00Z",
      inspectionCompletedAt: "2026-12-03T10:00:00Z",
      resolvedAt: "2026-12-02T10:00:00Z",
      tests: [{ testId: "T-BAD", testName: "Load Test", result: "Pass", startedAt: "2026-12-04T12:00:00Z", completedAt: "2026-12-04T10:00:00Z" }]
    }
  );
  assert.equal(badTiming.stages[0].status, "Invalid");
  assert.equal(badTiming.stages[1].status, "Invalid");
  assert.equal(badTiming.endToEnd.status, "Invalid");
  assert.equal(badTiming.testDurations[0].durationStatus, "Invalid timestamp order");
});

// 15. End-to-End Enhancements (P1-P3): Claim Registration, Eligibility, Assignment, Root Cause, Fulfilment, Print & v4 Migration
test("AT-38: New Claim Registration validation, auto claimNo, repeated serial detection & New initial status", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Testing Engineer cannot register new claim
  assert.equal(loginAs(api, "EMP-005").ok, true);
  const denied = api.registerNewClaim({
    serial: "MG12-9001", model: "MV12150TT", city: "Pune", date: "2026-12-08",
    customerName: "Test Customer", dealerName: "Test Dealer", reportedProblem: "Low backup after overnight charge"
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.permissionDenied, true);

  // Service Executive registers valid claim with an existing serial -> flags repeatedSerialWarning
  assert.equal(loginAs(api, "EMP-001").ok, true);
  assert.equal(api.generateNextClaimNumber(api.getState().claims), "WC-1016");

  // Missing required fields rejected
  assert.equal(api.registerNewClaim({ serial: "MG12-9001", model: "MV12150TT", city: "Pune", date: "2026-12-08", customerName: "A", dealerName: "B", reportedProblem: "abc" }).ok, false);

  const reg = api.registerNewClaim({
    serial: "MG12-260318-0104",
    model: "MV12150TT",
    city: "Pune",
    date: "2026-12-08",
    customerName: "Kiran Kulkarni",
    dealerName: "Deccan Energy Systems",
    purchaseDate: "2025-06-10",
    invoiceRef: "INV-2025-9911",
    complaintCategory: "Backup Drop / Low Capacity",
    reportedProblem: "Voltage collapses under 600W inverter load within 20 minutes",
    assignedTechnician: "EMP-003"
  });
  assert.equal(reg.ok, true);
  assert.equal(reg.claim.claimNo, "WC-1016");
  assert.equal(reg.claim.status, "New");
  assert.ok(Array.from(reg.repeatedSerialWarning).length >= 1);
  assert.equal(reg.eligibility.outcome, "Within Warranty");
  assert.equal(api.getState().claims.length, 16);
  assert.equal(api.calculateSummary(api.getState().claims).New, 5);
});

test("AT-39: Warranty Eligibility Engine (leap-year, month-end, boundaries, missing/future/pre-purchase) & Manager Override", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Leap year and month-end UTC math
  assert.equal(api.addMonthsUtc("2024-02-29", 12), "2025-02-28");
  assert.equal(api.addMonthsUtc("2024-02-29", 48), "2028-02-29");
  assert.equal(api.addMonthsUtc("2025-01-31", 1), "2025-02-28");
  assert.equal(api.addMonthsUtc("2025-01-31", 13), "2026-02-28");

  // Boundary exact expiry date = Within Warranty (0 days remaining)
  const exactBoundary = api.calculateWarrantyEligibility({
    model: "MV12150TT",
    purchaseDate: "2023-12-01",
    claimDate: "2026-12-01",
    warrantyMonths: 36,
    invoiceRef: "INV-1",
    hasPurchaseEvidence: true
  });
  assert.equal(exactBoundary.outcome, "Within Warranty");
  assert.equal(exactBoundary.remainingDays, 0);

  // 1 day past expiry = Warranty Expired (-1 days remaining)
  const expiredBoundary = api.calculateWarrantyEligibility({
    model: "MV12150TT",
    purchaseDate: "2023-11-30",
    claimDate: "2026-12-01",
    warrantyMonths: 36,
    invoiceRef: "INV-2",
    hasPurchaseEvidence: true
  });
  assert.equal(expiredBoundary.outcome, "Warranty Expired");
  assert.equal(expiredBoundary.remainingDays, -1);

  // Missing purchaseDate -> Insufficient Information; missing proof with valid purchaseDate -> Verification Required
  const missingDate = api.calculateWarrantyEligibility({
    model: "MV12100TT", purchaseDate: "", claimDate: "2026-12-01", warrantyMonths: 24, invoiceRef: "", hasPurchaseEvidence: false
  });
  assert.equal(missingDate.outcome, "Insufficient Information");

  const missingProof = api.calculateWarrantyEligibility({
    model: "MV12100TT", purchaseDate: "2025-01-10", claimDate: "2026-12-01", warrantyMonths: 24, invoiceRef: "", hasPurchaseEvidence: false
  });
  assert.equal(missingProof.outcome, "Verification Required");

  // Future or post-claim purchase date -> Verification Required
  const postClaimPurchase = api.calculateWarrantyEligibility({
    model: "MV12100TT", purchaseDate: "2026-12-10", claimDate: "2026-12-01", warrantyMonths: 36, invoiceRef: "INV-3", hasPurchaseEvidence: true
  });
  assert.equal(postClaimPurchase.outcome, "Verification Required");

  // Role-gated Eligibility Override (WC-1007 is Inspection & calculated Warranty Expired)
  assert.equal(loginAs(api, "EMP-001").ok, true);
  assert.equal(api.overrideClaimEligibility("WC-1007", "Within Warranty", "Goodwill review").permissionDenied, true);

  assert.equal(loginAs(api, "EMP-007").ok, true);
  assert.equal(api.overrideClaimEligibility("WC-1007", "Within Warranty", "ok").ok, false); // reason < 5 chars
  const ov = api.overrideClaimEligibility("WC-1007", "Within Warranty", "Approved extended OEM goodwill coverage letter verified");
  assert.equal(ov.ok, true);
  assert.equal(ov.override.outcome, "Within Warranty");
  // Claim status stays Inspection (no auto-approve/reject)
  assert.equal(api.getState().claims.find((c) => c.claimNo === "WC-1007").status, "Inspection");

  // Finalized claim blocks eligibility override
  assert.equal(api.overrideClaimEligibility("WC-1001", "Warranty Expired", "Attempt on finalized claim").ok, false);
});

test("AT-40: Technician Assignment history, non-tech guard & non-ranking Workload Overview", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Non-technician target (EMP-001 Service Exec) must be rejected
  assert.equal(loginAs(api, "EMP-001").ok, true);
  assert.equal(api.assignTechnician("WC-1012", "EMP-001", "Invalid target role").ok, false);

  // Valid assignment on WC-1012 -> reassign to EMP-004
  const a1 = api.assignTechnician("WC-1012", "EMP-003", "Assign initial bench inspection queue");
  assert.equal(a1.ok, true);
  const a2 = api.assignTechnician("WC-1012", "EMP-004", "Reassign to EMP-004 due to Pune load bench availability");
  assert.equal(a2.ok, true);
  assert.equal(a2.assignment.fromTechnician, "EMP-003");
  assert.equal(a2.assignment.toTechnician, "EMP-004");
  assert.equal(api.getState().metadata["WC-1012"].assignedTechnician, "EMP-004");
  assert.equal(api.getState().metadata["WC-1012"].assignmentHistory.length, 2);

  // Finalized claim blocks reassignment
  assert.equal(api.assignTechnician("WC-1001", "EMP-004", "Blocked after approval").ok, false);

  const wl = api.calculateTechnicianWorkload(api.getState().claims, api.getState().metadata);
  assert.ok(wl.technicians.length >= 2);
  assert.ok(wl.disclaimer.includes("not employee performance rankings"));
  const emp004 = wl.technicians.find((t) => t.employeeId === "EMP-004");
  assert.ok(emp004 && emp004.assignedPendingCount >= 1);
});

test("AT-41: Structured Root Cause, QA verification sync/invalidation & Intelligence filtering", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // Establish QA review on WC-1008 first
  assert.equal(loginAs(api, "EMP-006").ok, true);
  assert.equal(api.recordQualityVerification("WC-1008", "Verified — Adequate Technical Evidence", "Initial check").ok, true);
  assert.equal(api.getState().metadata["WC-1008"].qualityVerification.status, "Current");

  // Technician updates structured root cause -> must invalidate previous QA review
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.updateRootCause("WC-1008", { recordedCause: "Invalid Cause", suspectedCause: "" }).ok, false);
  const rcRes = api.updateRootCause("WC-1008", {
    recordedCause: "Internal electrical fault",
    suspectedCause: "Capacity degradation",
    verifiedFindingsSummary: "Dead cell #3 confirmed under discharge test",
    supportingNotes: "Bench curve attached"
  });
  assert.equal(rcRes.ok, true);
  assert.equal(api.getState().metadata["WC-1008"].qualityVerification.status, "Outdated");
  assert.equal(rcRes.rootCause.verifiedBy, null);

  // QA re-verifies -> sets rootCause.verifiedBy & verifiedAt
  assert.equal(loginAs(api, "EMP-006").ok, true);
  assert.equal(api.recordQualityVerification("WC-1008", "Verified — Adequate Technical Evidence", "Root cause confirmed").ok, true);
  assert.equal(api.getState().metadata["WC-1008"].rootCause.verifiedBy, "EMP-006");

  // Finalized claim blocks root cause edit
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.updateRootCause("WC-1001", { recordedCause: "Deep discharge", verifiedFindingsSummary: "Blocked check" }).ok, false);

  // Intelligence & filtering
  const intel = api.calculateRootCauseIntelligence(api.getState().claims, api.getState().metadata);
  assert.ok(intel.recordedTotal >= 1);
  assert.ok(intel.nonRateNote.includes("failure rates"));
  const filteredRc = api.getFilteredClaims(api.getState().claims, api.getState().metadata, {
    search: "", status: "All", actionPreset: "All", batch: "All", model: "All", city: "All",
    rootCause: "Internal electrical fault", technician: "All"
  });
  assert.ok(filteredRc.some((c) => c.claimNo === "WC-1008"));
});

test("AT-42: Printable A4 Inspection Report renders safe DOM content without HTML execution", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(loginAs(api, "EMP-003").ok, true);
  assert.equal(api.updateInspectionNotes("WC-1007", '<img src=x onerror="window.__xssTriggered=true">', "Verify safe text rendering").ok, true);
  const built = api.buildPrintableReportDom("WC-1007");
  assert.equal(built, true);
  const sheet = api.getPrintSheet();
  assert.ok(sheet);
  const text = sheet.textContent;
  assert.ok(text.includes("WarrantyIQ — Battery Warranty Inspection Report"));
  assert.ok(text.includes("WC-1007"));
  assert.ok(text.includes('<img src=x onerror="window.__xssTriggered=true">'));
});

test("AT-43: Post-Decision Service Fulfilment requires finalized status and preserves Approved/Rejected lock", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(loginAs(api, "EMP-007").ok, true);

  // Blocked on New or Inspection claims
  assert.equal(api.recordServiceFulfilment("WC-1012", { resolutionType: "Battery replacement", replacementSerial: "MG12-R-1", serviceReference: "SRV-1" }).ok, false);
  assert.equal(api.recordServiceFulfilment("WC-1007", { resolutionType: "Battery replacement", replacementSerial: "MG12-R-2", serviceReference: "SRV-2" }).ok, false);

  // Missing replacementSerial for Battery replacement blocked
  assert.equal(api.recordServiceFulfilment("WC-1001", { resolutionType: "Battery replacement", serviceReference: "SRV-1001" }).ok, false);

  // Valid update on Approved claim keeps claim.status === 'Approved'
  const okFul = api.recordServiceFulfilment("WC-1001", {
    resolutionType: "Battery replacement",
    replacementSerial: "MG12-REPL-1001",
    serviceReference: "SRV-DISPATCH-1001",
    dispatchDate: "2026-12-08",
    handoverDate: "2026-12-09",
    remarks: "Handed over replacement battery"
  });
  assert.equal(okFul.ok, true);
  assert.equal(okFul.claim.status, "Approved");
  assert.equal(api.getState().metadata["WC-1001"].serviceFulfilment.replacementSerial, "MG12-REPL-1001");
});

test("AT-44: Schema v3 -> v4 Migration preserves legacy data cleanly & Reset Demo restores 15 claims", () => {
  const storage = makeMemoryStorage();
  storage.setItem(
    "warrantyIQ.megamp.v1",
    JSON.stringify({
      schemaVersion: 3,
      activeEmployeeId: "EMP-006",
      claims: [
        { claimNo: "WC-1001", serial: "MG12-260318-0104", model: "MV12150TT", city: "Mysuru", date: "2026-11-14", status: "Approved" },
        { claimNo: "WC-9001", serial: "MG12-9001", model: "MV12100TT", city: "Jaipur", date: "2026-11-29", status: "New" }
      ],
      metadata: {
        "WC-1001": {
          batchId: "SYN-BATCH-26Q3-A",
          registeredBy: "EMP-001",
          tests: [],
          history: [{ eventId: "EVT-1001", action: "Claim Approved", toStatus: "Approved", timestamp: "2026-11-17T15:40:00Z", employeeId: "EMP-007", employeeName: "Ananya Rao", employeeRole: "Warranty Manager" }]
        },
        "WC-9001": {
          batchId: "SYN-CUSTOM-01",
          registeredBy: "EMP-001",
          tests: [],
          history: [{ eventId: "EVT-9001", action: "Claim Registered", toStatus: "New", timestamp: "2026-11-29T10:00:00Z", employeeId: "EMP-001", employeeName: "Aarav Kulkarni", employeeRole: "Service Executive" }]
        }
      }
    })
  );

  const api = loadAppInSandbox(storage);
  const state = api.getState();
  assert.equal(state.claims.length, 2);
  assert.equal(state.employees.length, 8);
  assert.ok(state.employees.some((e) => e.employeeId === "ADM-001" && e.role === "System Administrator"));
  const customMeta = state.metadata["WC-9001"];
  assert.ok(customMeta.customerDealer);
  assert.ok(customMeta.purchaseWarranty);
  assert.equal(customMeta.purchaseWarranty.purchaseDate, "");
  // Unknown legacy root cause should NOT be fabricated
  assert.equal(customMeta.rootCause, null);
  assert.equal(customMeta.serviceFulfilment, null);
  assert.ok(state.metadata["WC-1001"].customerDealer && state.metadata["WC-1001"].customerDealer.customerName);

  // Reset Demo restores exact 15 initial claims (4/5/4/2)
  api.resetDemo();
  const afterReset = api.getState().claims;
  assert.equal(afterReset.length, 15);
  const s = api.calculateSummary(afterReset);
  assert.deepEqual([s.New, s.Inspection, s.Approved, s.Rejected], [4, 5, 4, 2]);
});

// 16. Administrator-Controlled Employee Governance, Auth, Password & Session Security Suites
test("AT-45: No public registration / password recovery UI & unauthenticated mutation enforcement", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // No unauthenticated demo switcher backdoor exposed
  assert.equal(typeof api.setActiveEmployee, "undefined");
  assert.equal(api.getActiveEmployee(), null);

  // Public registration / self-signup must not exist on login markup
  const lowerHtml = html.toLowerCase();
  assert.equal(lowerHtml.includes("sign up"), false);
  assert.equal(lowerHtml.includes("create account"), false);
  assert.ok(html.includes("Forgot your password? Contact your authorized system administrator."));

  // Unauthenticated calls across both operational and admin APIs must be denied cleanly
  assert.equal(api.registerNewClaim({ serial: "MG12-9001", model: "MV12150TT", city: "Pune", date: "2026-12-08", customerName: "Test", dealerName: "Dealer", reportedProblem: "Low backup issue" }).unauthenticated, true);
  assert.equal(api.updateClaimStatus("WC-1012", "Inspection", {}).unauthenticated, true);
  assert.equal(api.createEmployeeAccount({ employeeName: "Rogue User", role: "System Administrator", department: "IT" }).unauthenticated, true);
  assert.equal(api.assignEmployeeRole("EMP-003", "Warranty Manager", "Attempt").unauthenticated, true);
});

test("AT-46: System Administrator separation of duties (provision/audit allowed, warranty approvals & ops denied)", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  const admLogin = loginAs(api, "ADM-001", "Admin@2026!");
  assert.equal(admLogin.ok, true);
  assert.equal(api.getActiveEmployee().role, "System Administrator");

  // ADM-001 must NOT be allowed to approve/reject claims, register claims, run tests, QA review, or override warranty
  assert.equal(api.updateClaimStatus("WC-1007", "Approved", { reason: "Admin trying approval" }).permissionDenied, true);
  assert.equal(api.updateClaimStatus("WC-1012", "Inspection", {}).permissionDenied, true);
  assert.equal(api.overrideClaimEligibility("WC-1007", "Within Warranty", "Admin override attempt").permissionDenied, true);
  assert.equal(api.registerNewClaim({ serial: "MG12-9002", model: "MV12150TT", city: "Pune", date: "2026-12-08", customerName: "Test", dealerName: "Dealer", reportedProblem: "Low backup" }).permissionDenied, true);

  // ADM-001 CAN provision both operational employees and secondary administrators
  const addAdmin = api.createEmployeeAccount({ employeeName: "Kavita Desai", role: "System Administrator", department: "Security Ops" });
  assert.equal(addAdmin.ok, true);
  assert.equal(addAdmin.employee.employeeId, "ADM-002");
  assert.ok(addAdmin.temporaryPassword && addAdmin.temporaryPassword.length >= 12);
});

test("AT-47: Unauthorized roles & Delegated Manager tier restrictions + unauthorized audit logging", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // 1. Operational subordinate roles (EMP-003, EMP-005) cannot manage accounts & attempts are logged
  assert.equal(loginAs(api, "EMP-003").ok, true);
  const subTry = api.createEmployeeAccount({ employeeName: "Unauthorized User", role: "Inspection Technician", department: "Bench" });
  assert.equal(subTry.ok, false);
  assert.equal(subTry.permissionDenied, true);
  assert.ok(api.getState().employeeAuditLog.some((ev) => ev.operation === "Unauthorized Account Management Attempt" && ev.actingEmployeeId === "EMP-003"));

  // 2. Delegated Warranty Manager (EMP-007) can create/manage operational subordinates ONLY
  assert.equal(loginAs(api, "EMP-007").ok, true);
  const okSub = api.createEmployeeAccount({ employeeName: "Nikhil Verma", role: "Testing Engineer", department: "Load Testing" });
  assert.equal(okSub.ok, true);
  assert.equal(okSub.employee.employeeId, "EMP-008");
  assert.equal(okSub.employee.createdBy, "EMP-007");

  // Manager CANNOT create admin or peer manager, self-promote, assign >= Manager, or reset/disable admin/peer manager
  assert.equal(api.createEmployeeAccount({ employeeName: "Evil Admin", role: "System Administrator", department: "IT" }).permissionDenied, true);
  assert.equal(api.createEmployeeAccount({ employeeName: "Peer Mgr", role: "Warranty Manager", department: "Governance" }).permissionDenied, true);
  assert.equal(api.assignEmployeeRole("EMP-008", "Warranty Manager", "Elevate peer").permissionDenied, true);
  assert.equal(api.assignEmployeeRole("EMP-007", "System Administrator", "Self promote").permissionDenied, true);
  assert.equal(api.disableEmployeeAccount("ADM-001", "Disable admin").permissionDenied, true);
  assert.equal(api.adminResetEmployeePassword("ADM-001", "Reset admin PW").permissionDenied, true);
  assert.ok(api.getState().employeeAuditLog.filter((ev) => ev.operation === "Unauthorized Account Management Attempt" && ev.actingEmployeeId === "EMP-007").length >= 5);
});

test("AT-48: Unique non-reused IDs, zero plaintext storage, temp PW issuance & forced first-login PW change", () => {
  const storage = makeMemoryStorage();
  const api = loadAppInSandbox(storage);
  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);

  const created = api.createEmployeeAccount({
    employeeName: "Pranav Joshi",
    role: "Inspection Technician",
    department: "Field Diagnostics",
    workEmail: "pranav.joshi@warranty-demo.local"
  });
  assert.equal(created.ok, true);
  assert.equal(created.employee.employeeId, "EMP-008");
  assert.equal(created.employee.mustChangePassword, true);

  // Verify zero plaintext password stored anywhere in localStorage or audit log
  const persistedStr = storage.getItem("warrantyIQ.megamp.v1");
  assert.equal(persistedStr.includes(created.temporaryPassword), false);
  assert.equal(persistedStr.includes("Admin@2026!"), false);
  assert.equal(persistedStr.includes("Megamp@2026!"), false);
  assert.equal(JSON.stringify(api.getState().employeeAuditLog).includes(created.temporaryPassword), false);

  // Duplicate / previously issued ID rejection even if EMP-008 is disabled
  assert.equal(api.disableEmployeeAccount("EMP-008", "Leaving department early").ok, true);
  const dupAttempt = api.createEmployeeAccount({ employeeId: "EMP-008", employeeName: "Reuse Check", role: "Testing Engineer", department: "Lab" });
  assert.equal(dupAttempt.ok, false);
  const nextAuto = api.createEmployeeAccount({ employeeName: "Sneha Bhat", role: "Testing Engineer", department: "Lab" });
  assert.equal(nextAuto.ok, true);
  assert.equal(nextAuto.employee.employeeId, "EMP-009");

  // Sign in as EMP-009 using temporary password -> operations blocked until password updated!
  api.logoutEmployee("Switch user");
  const firstLogin = api.loginEmployee("EMP-009", nextAuto.temporaryPassword);
  assert.equal(firstLogin.ok, true);
  assert.equal(firstLogin.mustChangePassword, true);
  const blockedWhileTemp = api.startTechnicalTest("WC-1008", { testName: "Load Test" });
  assert.equal(blockedWhileTemp.ok, false);
  assert.equal(blockedWhileTemp.mustChangePassword, true);

  // Reusing same temp password or weak password rejected; strong distinct password unlocks workspace!
  assert.equal(api.changeOwnPassword(nextAuto.temporaryPassword, nextAuto.temporaryPassword).ok, false);
  assert.equal(api.changeOwnPassword(nextAuto.temporaryPassword, "weak").ok, false);
  assert.equal(api.changeOwnPassword(nextAuto.temporaryPassword, "StrongLab#2026").ok, true);
  assert.equal(api.getActiveEmployee().mustChangePassword, false);
  assert.equal(api.startTechnicalTest("WC-1008", { testName: "Load Test" }).ok, true);
});

test("AT-49: Disabled login rejection, historical attribution preservation, pending reassignment warning, lockout, session invalidation & last admin guard", () => {
  const api = loadAppInSandbox(makeMemoryStorage());

  // 1. Lockout after 5 failed password attempts & admin unlock
  for (let i = 0; i < 5; i++) {
    assert.equal(api.loginEmployee("EMP-004", "WrongPassword!" + i).ok, false);
  }
  assert.equal(api.loginEmployee("EMP-004", "Megamp@2026!").accountLocked, true);

  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);
  assert.equal(api.unlockEmployeeAccount("EMP-004", "Verified identity via helpdesk").ok, true);
  assert.equal(loginAs(api, "EMP-004").ok, true);

  // 2. Last active System Administrator cannot be disabled or demoted
  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);
  assert.equal(api.disableEmployeeAccount("ADM-001", "Self disable last admin").ok, false);
  assert.equal(api.assignEmployeeRole("ADM-001", "Warranty Manager", "Self demote last admin").ok, false);

  // 3. Disabling EMP-003 (assigned to pending Inspection claims WC-1007, WC-1008, WC-1010) warns pendingReassignments
  //    AND preserves all historical tests/claims while blocking login & active sessions
  const disRes = api.disableEmployeeAccount("EMP-003", "Employee exited organization");
  assert.equal(disRes.ok, true);
  assert.ok(Array.from(disRes.pendingReassignments).includes("WC-1008"));
  assert.ok(api.getState().metadata["WC-1001"].history.some((ev) => ev.employeeId === "EMP-003"));
  assert.equal(api.loginEmployee("EMP-003", "Megamp@2026!").accountDisabled, true);

  // Reactivation restores login cleanly
  assert.equal(api.reactivateEmployeeAccount("EMP-003", "Contractor contract renewed").ok, true);
  assert.equal(loginAs(api, "EMP-003").ok, true);

  // 4. Stale session invalidation check (epoch increment when ADM-001 resets PW or revokes session)
  const staleSessionSnapshot = Object.assign({}, api.getState().session);
  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);
  const resetRes = api.adminResetEmployeePassword("EMP-003", "Security key rotation");
  assert.equal(resetRes.ok, true);
  assert.equal(api.getState().employees.find((e) => e.employeeId === "EMP-003").mustChangePassword, true);

  // Re-injecting old EMP-003 session token must be rejected immediately due to sessionEpoch mismatch!
  api.getState().session = staleSessionSnapshot;
  const staleAction = api.updateInspectionNotes("WC-1008", "Should fail stale epoch", "");
  assert.equal(staleAction.ok, false);
  assert.equal(staleAction.unauthenticated, true);
  assert.equal(staleAction.sessionRevoked, true);
});

test("AT-50: Schema v5 diagnostics & Reset Demo restores original 8 employees, 15 claims and initial demo passwords", () => {
  const api = loadAppInSandbox(makeMemoryStorage());
  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);
  assert.equal(api.createEmployeeAccount({ employeeName: "Temp Worker", role: "Service Executive", department: "Desk" }).ok, true);
  assert.equal(api.getAllEmployees().length, 9);

  // Reset Demo restores exact 8 initial employees (ADM-001 + EMP-001..EMP-007) & 15 claims
  api.resetDemo();
  assert.equal(api.getAllEmployees().length, 8);
  assert.equal(api.getState().claims.length, 15);
  assert.equal(loginAs(api, "ADM-001", "Admin@2026!").ok, true);
  assert.equal(loginAs(api, "EMP-003", "Megamp@2026!").ok, true);

  const diags = api.runDiagnostics(api.getState());
  assert.equal(diags.some((d) => d.status === "Failed"), false);
});

console.log(`\nALL ${passed} UNIT TEST SUITES PASSED.`);
