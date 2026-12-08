import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const INDEX_URL = "file:///D:/WarrantyIQ_Megamp/submission/index.html";
const PROPOSAL_URL = "file:///D:/WarrantyIQ_Megamp/submission/proposal.pdf";
const SCREENSHOT_DIR = "D:\\WarrantyIQ_Megamp\\development\\screenshots";

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
for (const existingPng of fs.readdirSync(SCREENSHOT_DIR)) {
  if (existingPng.endsWith(".png")) {
    try { fs.unlinkSync(path.join(SCREENSHOT_DIR, existingPng)); } catch {}
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: `(function(){ return (${expr}); })()`,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      throw new Error("JS Eval Exception: " + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  async screenshot(filename) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, filename), Buffer.from(res.data, "base64"));
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForPort(port, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Timed out waiting for Edge CDP port");
}

async function authenticateInPermModal(client, empId) {
  await client.evalJs(`(() => {
    const sel = document.getElementById('modal-auth-switch-id');
    sel.value = '${empId}';
    document.querySelector('[data-fill-demo-auth-switch="true"]').click();
    document.querySelector('#modal-form button[type="submit"]').click();
  })()`);
  await new Promise((r) => setTimeout(r, 120));
}

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wiq-edge-"));
  const port = 9333;
  const edge = spawn(
    EDGE_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      INDEX_URL
    ],
    { stdio: "ignore" }
  );

  let client;
  try {
    const targets = await waitForPort(port);
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    assert.ok(pageTarget && pageTarget.webSocketDebuggerUrl, "Page target required");

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send("Page.enable");
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    });

    // Ensure clean start -> lands on Login Screen (#auth-screen)
    await client.evalJs(`(localStorage.clear(), location.reload(), true)`);
    await new Promise((r) => setTimeout(r, 600));

    // E2E-00: Login Screen, zero public signup, System Admin (ADM-001) Employee Access, Provisioning + Forced Temp PW Rotation + Workspace Lock/Unlock
    const loginUi = await client.evalJs(`({
      authOpen: document.getElementById('auth-screen').classList.contains('is-open'),
      text: document.getElementById('auth-screen').textContent
    })`);
    assert.equal(loginUi.authOpen, true, "Login screen must block unauthenticated access initially");
    assert.equal(loginUi.text.toLowerCase().includes("sign up"), false);
    assert.equal(loginUi.text.toLowerCase().includes("create account"), false);
    assert.ok(loginUi.text.includes("Forgot your password? Contact your authorized system administrator."));

    await client.evalJs(`document.querySelector('[data-demo-quickfill-id="ADM-001"]').click()`);
    await client.screenshot("00-login-screen-1440x900.png");
    await client.evalJs(`document.getElementById('login-submit-btn').click()`);
    await new Promise((r) => setTimeout(r, 150));

    // ADM-001 enters Employee Access workspace; create EMP-008 -> capture temp password -> screenshot Employee Access
    const adminWsActive = await client.evalJs(`document.getElementById('workspace-employees').classList.contains('is-active')`);
    assert.equal(adminWsActive, true, "System Administrator should land in Employee Access workspace");
    await client.evalJs(`document.getElementById('employees-create-btn').click()`);
    await client.evalJs(`(() => {
      document.getElementById('modal-ce-name').value = 'E2E Test Engineer';
      document.getElementById('modal-ce-role').value = 'Testing Engineer';
      document.getElementById('modal-ce-role').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('modal-ce-dept').value = 'E2E Lab';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const tempPw = await client.evalJs(`document.getElementById('modal-issued-temp-pw').textContent`);
    assert.ok(tempPw && tempPw.length >= 12, "Issued one-time temporary password expected");
    await client.evalJs(`document.getElementById('modal-cancel-btn').click()`);
    await new Promise((r) => setTimeout(r, 120));
    await client.screenshot("12-employee-management-1440x900.png");

    // Sign out -> Sign in as EMP-008 using tempPw -> forced password update overlay appears -> update to strong pw -> sign out cleanly
    await client.evalJs(`document.getElementById('header-logout-btn').click()`);
    await new Promise((r) => setTimeout(r, 100));
    await client.evalJs(`(() => {
      document.getElementById('login-emp-id').value = 'EMP-008';
      document.getElementById('login-password').value = ${JSON.stringify("")} + ${JSON.stringify("__TEMP__")};
    })()`);
    await client.evalJs(`(() => {
      document.getElementById('login-emp-id').value = 'EMP-008';
      document.getElementById('login-password').value = ${JSON.stringify(tempPw)};
      document.getElementById('login-submit-btn').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const forcePwOpen = await client.evalJs(`document.getElementById('pwchange-screen').classList.contains('is-open')`);
    assert.equal(forcePwOpen, true, "First login with temporary password must open forced password update screen");
    await client.evalJs(`(() => {
      document.getElementById('force-pw-current').value = ${JSON.stringify(tempPw)};
      document.getElementById('force-pw-new').value = 'TempUpdated#2026';
      document.getElementById('force-pw-confirm').value = 'TempUpdated#2026';
      document.querySelector('#force-pw-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const forcePwClosed = await client.evalJs(`!document.getElementById('pwchange-screen').classList.contains('is-open')`);
    assert.equal(forcePwClosed, true, "Password change completes and unlocks portal");

    // Reset back to clean 8-account seed & sign in as EMP-003 for core operational workflows + test Lock/Unlock
    await client.evalJs(`(localStorage.clear(), location.reload(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    await client.evalJs(`(() => {
      document.querySelector('[data-demo-quickfill-id="EMP-003"]').click();
      document.getElementById('login-submit-btn').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    await client.evalJs(`document.getElementById('header-lock-btn').click()`);
    assert.equal(await client.evalJs(`document.getElementById('lock-screen').classList.contains('is-open')`), true, "Lock button must lock workspace");
    await client.evalJs(`(() => {
      document.getElementById('unlock-password').value = 'Megamp@2026!';
      document.querySelector('#unlock-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await client.evalJs(`!document.getElementById('lock-screen').classList.contains('is-open')`), true, "Valid password unlocks workspace");
    console.log("PASS: E2E-00 Internal Auth Screen, ADM-001 Provisioning, Forced First-Login Password Change, Employee Access Audit & Lock/Unlock");

    // 1. Check initial DOM, 5 cards, 15 rows, zero overflow, Advanced Filters collapsed, and >=5 rows visible at 1440x900
    const init = await client.evalJs(`({
      cards: Array.from(document.querySelectorAll('#summary-cards-grid .kpi-card')).map(el => ({
        label: el.querySelector('.kpi-label').textContent,
        val: el.querySelector('.kpi-value').textContent
      })),
      rows: document.querySelectorAll('#overview-claims-mount tbody tr').length,
      advHidden: document.querySelector('#overview-claims-mount .advanced-filters').hidden,
      visibleRows: Array.from(document.querySelectorAll('#overview-claims-mount tbody tr')).filter(tr => {
        const r = tr.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      }).length,
      visibleActionBtns: Array.from(document.querySelectorAll('#overview-claims-mount tbody tr [data-row-action]')).filter(btn => {
        const r = btn.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      }).length,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    })`);
    assert.equal(init.cards.length, 5);
    assert.deepEqual(init.cards.map((c) => c.val), ["15", "4", "5", "4", "2"]);
    assert.equal(init.rows, 15);
    assert.equal(init.advHidden, true, "Advanced Filters should be collapsed by default on Overview");
    assert.ok(init.visibleRows >= 5, `Expected >= 5 claim rows above 900px fold, got ${init.visibleRows}`);
    assert.ok(init.visibleActionBtns >= 5, `Expected contextual action buttons above 900px fold, got ${init.visibleActionBtns}`);
    assert.ok(init.scrollW <= init.innerW, `Desktop overflow: ${init.scrollW} > ${init.innerW}`);
    await client.screenshot("01-overview-1440x900.png");
    console.log(`PASS: E2E-01 Initial Overview 1440x900 (5 cards, 15 rows, ${init.visibleRows} rows & ${init.visibleActionBtns} action buttons above fold, no overflow)`);

    // 1b. Check 1366x768 laptop viewport visibility (actual claim rows & action buttons visible without scrolling)
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 150));
    const laptop = await client.evalJs(`({
      visibleRows: Array.from(document.querySelectorAll('#overview-claims-mount tbody tr')).filter(tr => {
        const r = tr.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      }).length,
      visibleActionBtns: Array.from(document.querySelectorAll('#overview-claims-mount tbody tr [data-row-action]')).filter(btn => {
        const r = btn.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      }).length,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    })`);
    assert.ok(laptop.visibleRows >= 3, `Expected >= 3 claim rows above 768px fold at 1366x768, got ${laptop.visibleRows}`);
    assert.ok(laptop.visibleActionBtns >= 3, `Expected contextual action buttons at 1366x768, got ${laptop.visibleActionBtns}`);
    assert.ok(laptop.scrollW <= laptop.innerW, `1366x768 overflow: ${laptop.scrollW} > ${laptop.innerW}`);
    console.log(`PASS: E2E-01b Laptop 1366x768 (${laptop.visibleRows} rows & ${laptop.visibleActionBtns} action buttons above fold, no overflow)`);

    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 150));

    // 2. Search + Status Card Filtering (cards stay at 15 while table filters)
    await client.evalJs(`(() => {
      const inp = document.querySelector('#overview-claims-mount-search');
      inp.value = '  wc-1001 ';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const searchRes = await client.evalJs(`({
      rows: document.querySelectorAll('#overview-claims-mount tbody tr').length,
      firstClaim: document.querySelector('#overview-claims-mount tbody tr td button').textContent,
      totalCard: document.querySelector('#summary-cards-grid .kpi-card[data-status="All"] .kpi-value').textContent
    })`);
    assert.equal(searchRes.rows, 1);
    assert.equal(searchRes.firstClaim, "WC-1001");
    assert.equal(searchRes.totalCard, "15");

    // Toggle Advanced Filters on Overview, clear filters & filter by New card
    await client.evalJs(`document.querySelector('[data-action="toggle-advanced"]').click()`);
    const advShown = await client.evalJs(`!document.querySelector('#overview-claims-mount .advanced-filters').hidden`);
    assert.equal(advShown, true, "Advanced Filters should expand when toggled");
    await client.evalJs(`document.querySelector('[data-action="clear-filters"]').click()`);
    await client.evalJs(`document.querySelector('#summary-cards-grid .kpi-card[data-status="New"]').click()`);
    const newCountRows = await client.evalJs(`document.querySelectorAll('#overview-claims-mount tbody tr').length`);
    assert.equal(newCountRows, 4);
    await client.evalJs(`document.querySelector('#summary-cards-grid .kpi-card[data-status="All"]').click()`);
    console.log("PASS: E2E-02 Search, Advanced Filters toggle & summary card filtering");

    // 2b. New Claim Registration Modal + Repeated Serial Warning + Live Eligibility Preview
    await client.evalJs(`document.getElementById('overview-new-claim-btn').click()`);
    // Signed-in session is EMP-003 -> triggers permission guidance -> authenticate as EMP-001 cleanly
    await authenticateInPermModal(client, "EMP-001");
    await client.evalJs(`(() => {
      const s = document.getElementById('modal-nc-serial');
      s.value = 'MG12-260318-0104';
      s.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('modal-nc-model').value = 'MV12150TT';
      document.getElementById('modal-nc-model').dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('modal-nc-city').value = 'Pune';
      document.getElementById('modal-nc-cust-name').value = 'Kiran Kulkarni';
      document.getElementById('modal-nc-dealer-name').value = 'Deccan Energy Systems';
      const p = document.getElementById('modal-nc-purchase-date');
      p.value = '2025-06-10';
      p.dispatchEvent(new Event('change', { bubbles: true }));
      const inv = document.getElementById('modal-nc-invoice-ref');
      inv.value = 'INV-2025-9911';
      inv.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('modal-nc-assign-tech').value = 'EMP-003';
      document.getElementById('modal-nc-complaint-symptom').value = 'Backup collapses under inverter load within 20 minutes';
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    const ncPreview = await client.evalJs(`({
      warnShown: !document.getElementById('modal-nc-serial-warn').hidden,
      eligText: document.getElementById('modal-nc-elig-preview').textContent
    })`);
    assert.equal(ncPreview.warnShown, true, "Repeated serial warning should appear in New Claim modal");
    assert.ok(ncPreview.eligText.includes("Within Warranty"), "Live eligibility preview should compute Within Warranty");
    await client.screenshot("02-new-claim-modal-1440x900.png");

    // Submit New Claim -> auto generates WC-1016 in New status & Reset Demo restores 15 later
    await client.evalJs(`document.querySelector('#modal-form button[type="submit"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    const createdState = await client.evalJs(`({
      title: document.getElementById('passport-title').textContent,
      totalCard: document.querySelector('#summary-cards-grid .kpi-card[data-status="All"] .kpi-value').textContent
    })`);
    assert.ok(createdState.title.includes("WC-1016"), "Newly registered claim should be WC-1016");
    assert.equal(createdState.totalCard, "16");
    await client.evalJs(`document.getElementById('passport-close-btn').click()`);
    await client.evalJs(`(localStorage.clear(), location.reload(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    await client.evalJs(`(() => {
      document.querySelector('[data-demo-quickfill-id="EMP-003"]').click();
      document.getElementById('login-submit-btn').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    console.log("PASS: E2E-02b New Claim Registration UI modal, repeated serial check, live eligibility & WC-1016 creation");

    // 3. Status update via UI Modal (WC-1012 New -> Inspection) + localStorage persistence across reload
    await client.evalJs(`document.querySelector('[data-row-action="start-inspection"][data-claim-no="WC-1012"]').click()`);
    await client.evalJs(`(() => {
      document.querySelector('#modal-remarks-input').value = 'Bench hydrometer check queued';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    const afterStart = await client.evalJs(`Array.from(document.querySelectorAll('#summary-cards-grid .kpi-card .kpi-value')).map(n => n.textContent)`);
    assert.deepEqual(afterStart, ["15", "3", "6", "4", "2"]);

    // Reload page and confirm persistence
    await client.evalJs(`(location.reload(), true)`);
    await new Promise((r) => setTimeout(r, 600));
    const afterReload = await client.evalJs(`Array.from(document.querySelectorAll('#summary-cards-grid .kpi-card .kpi-value')).map(n => n.textContent)`);
    assert.deepEqual(afterReload, ["15", "3", "6", "4", "2"]);
    console.log("PASS: E2E-03 Workflow transition New->Inspection & localStorage persistence across reload");

    // 4. Role permission guidance + Reject/Approve justification + XSS safety
    // Active session is EMP-003 (Inspection Technician), so clicking Reject opens role auth guidance -> authenticate EMP-007
    await client.evalJs(`document.querySelector('[data-row-action="reject"][data-claim-no="WC-1007"]').click()`);
    const permPromptShown = await client.evalJs(`Boolean(document.querySelector('.permission-notice'))`);
    assert.equal(permPromptShown, true, "Permission guidance modal expected for Inspection Technician attempting Reject");
    await authenticateInPermModal(client, "EMP-007");

    // Try empty reason first
    await client.evalJs(`document.querySelector('#modal-form button[type="submit"]').click()`);
    const errText = await client.evalJs(`document.querySelector('#modal-error-msg').textContent`);
    assert.ok(errText.length > 5, "Rejection reason validation message expected");

    // Enter XSS payload in remarks + valid reason
    await client.evalJs(`(() => {
      document.querySelector('#modal-remarks-input').value = '<img src=x onerror="window.__xssTriggered=true">';
      document.querySelector('#modal-reason-input').value = 'Verified physical terminal misuse';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    const xssCheck = await client.evalJs(`({ xss: window.__xssTriggered === true, statusText: document.querySelector('#summary-cards-grid .kpi-card[data-status="Rejected"] .kpi-value').textContent })`);
    assert.equal(xssCheck.xss, false);
    assert.equal(xssCheck.statusText, "3");

    // Verify Approval also requires >=5 char justification
    await client.evalJs(`document.querySelector('[data-row-action="approve"][data-claim-no="WC-1011"]').click()`);
    await client.evalJs(`(() => {
      document.querySelector('#modal-reason-input').value = 'ok';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    const appErrText = await client.evalJs(`document.querySelector('#modal-error-msg').textContent`);
    assert.ok(appErrText.length > 5, "Approval justification validation message expected");
    await client.evalJs(`document.querySelector('#modal-cancel-btn').click()`);
    console.log("PASS: E2E-04 Role permission guidance, Reject/Approve justification validation & XSS-safe rendering");

    // 5. Open Battery Service Passport Drawer + 4 Tabs (Overview, Technical Tests + Live Timer, Process Timeline, Activity History)
    await client.evalJs(`document.querySelector('[data-row-action="details"][data-claim-no="WC-1008"]').click()`);
    await new Promise((r) => setTimeout(r, 150));

    // Switch to Technical Tests tab -> Start Live Test as EMP-007 -> permission guidance -> authenticate EMP-005
    await client.evalJs(`document.querySelector('[data-passport-tab="tests"]').click()`);
    await client.evalJs(`document.querySelector('[data-start-test="WC-1008"]').click()`);
    const testPermModal = await client.evalJs(`Boolean(document.getElementById('modal-auth-switch-id'))`);
    assert.equal(testPermModal, true, "Testing Engineer permission guidance expected when Warranty Manager clicks Start Live Test");
    await authenticateInPermModal(client, "EMP-005");
    await client.evalJs(`(() => {
      document.querySelector('#modal-start-test-name').value = 'Controlled Recharge Test';
      document.querySelector('#modal-start-test-remarks').value = 'Live bench timer test';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 250));
    const timerRunningBeforeReload = await client.evalJs(`document.querySelectorAll('[data-live-timer-test]').length >= 1`);
    assert.equal(timerRunningBeforeReload, true, "Live In-Progress test timer badge should render");

    // Reload browser and confirm In-Progress timer survives reload!
    await client.evalJs(`(location.reload(), true)`);
    await new Promise((r) => setTimeout(r, 600));
    await client.evalJs(`document.querySelector('[data-row-action="details"][data-claim-no="WC-1008"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    await client.evalJs(`document.querySelector('[data-passport-tab="tests"]').click()`);
    await new Promise((r) => setTimeout(r, 250));
    const liveBadgeText = await client.evalJs(`document.querySelector('[data-live-timer-test="TST-1008-02"]').textContent`);
    assert.ok(liveBadgeText.includes("Running"), "Live In-Progress timer should persist across reload");

    // Complete the live test
    await client.evalJs(`document.querySelector('[data-complete-test="TST-1008-02"][data-claim-no="WC-1008"]').click()`);
    await client.evalJs(`(() => {
      document.querySelector('#modal-comp-test-result').value = 'Fail';
      document.querySelector('#modal-comp-test-obs').value = '11.2';
      document.querySelector('#modal-comp-test-remarks').value = 'Failed recharge retention check';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));

    // Quality verification (EMP-005 is active -> triggers guidance -> authenticate EMP-006)
    await client.evalJs(`document.querySelector('[data-review-quality="WC-1008"]').click()`);
    await authenticateInPermModal(client, "EMP-006");
    await client.evalJs(`(() => {
      document.querySelector('#modal-qa-remarks').value = 'Verified recharge test failure';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    await client.screenshot("04-passport-tests-1440x900.png");

    // Switch to Quality & Root Cause tab (Tab 3) and record Root Cause
    await client.evalJs(`document.querySelector('[data-passport-tab="quality"]').click()`);
    await new Promise((r) => setTimeout(r, 120));
    await client.evalJs(`document.querySelector('[data-edit-root-cause="WC-1008"]').click()`);
    await authenticateInPermModal(client, "EMP-003");
    await client.evalJs(`(() => {
      document.getElementById('modal-rc-recorded').value = 'Internal electrical fault';
      document.getElementById('modal-rc-suspected').value = 'Capacity degradation';
      document.getElementById('modal-rc-summary').value = 'Dead cell confirmed under bench load and recharge checks';
      document.getElementById('modal-rc-notes').value = 'Escalated to Quality Engineer for verification';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    // Re-verify Quality on Tab 3 as EMP-006 (so Quality & Root Cause tab shows Current QA + Root Cause)
    await client.evalJs(`document.querySelector('[data-review-quality="WC-1008"]').click()`);
    await authenticateInPermModal(client, "EMP-006");
    await client.evalJs(`(() => {
      document.querySelector('#modal-qa-remarks').value = 'Verified electrical fault root cause and test logs';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    const rcTabState = await client.evalJs(`document.getElementById('passport-body').textContent`);
    assert.ok(rcTabState.includes("Internal electrical fault"), "Quality & Root Cause tab should render recorded root cause");
    await client.screenshot("05-passport-quality-root-cause-1440x900.png");

    // Modify the test as EMP-005 (from EMP-006 triggers guidance) to verify Quality Verification flips to OUTDATED
    await client.evalJs(`document.querySelector('[data-passport-tab="tests"]').click()`);
    await client.evalJs(`document.querySelector('[data-edit-test="TST-1008-01"][data-claim-no="WC-1008"]').click()`);
    await authenticateInPermModal(client, "EMP-005");
    await client.evalJs(`(() => {
      document.querySelector('#modal-test-obs').value = '11.4';
      document.querySelector('#modal-test-result').value = 'Fail';
      document.querySelector('#modal-form button[type="submit"]').click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    const outdatedShown = await client.evalJs(`document.getElementById('passport-body').textContent.includes('OUTDATED')`);
    assert.equal(outdatedShown, true, "Quality Verification should show OUTDATED after test modification");

    // Switch to Process Timeline tab and inspect stage timings + individual test durations
    await client.evalJs(`document.querySelector('[data-passport-tab="timeline"]').click()`);
    await new Promise((r) => setTimeout(r, 120));
    const timelineChecks = await client.evalJs(`({
      txt: document.getElementById('passport-body').textContent,
      stageCount: document.querySelectorAll('.timeline-stage-card').length
    })`);
    assert.ok(timelineChecks.txt.includes("Intake Queue Wait"));
    assert.ok(timelineChecks.txt.includes("Individual Technical Test Timings"));
    assert.ok(timelineChecks.stageCount >= 5);
    await client.screenshot("06-passport-timeline-1440x900.png");

    // Switch to Overview tab and verify toast notification NEVER overlaps Passport footer buttons!
    await client.evalJs(`document.querySelector('[data-passport-tab="overview"]').click()`);
    await new Promise((r) => setTimeout(r, 100));
    const overlapCheck = await client.evalJs(`(() => {
      const toasts = Array.from(document.querySelectorAll('#toast-region .toast')).map(n => n.getBoundingClientRect());
      const btns = Array.from(document.querySelectorAll('#passport-footer button')).map(b => b.getBoundingClientRect());
      for (const t of toasts) {
        for (const b of btns) {
          const hit = !(t.right <= b.left || t.left >= b.right || t.bottom <= b.top || t.top >= b.bottom);
          if (hit) return { overlapped: true, t, b };
        }
      }
      return { overlapped: false, toastCount: toasts.length };
    })()`);
    assert.equal(overlapCheck.overlapped, false, "Toast notifications must not obstruct Passport footer actions: " + JSON.stringify(overlapCheck));

    // Switch to Activity History tab and inspect accountability entries + eventId
    await client.evalJs(`document.querySelector('[data-passport-tab="history"]').click()`);
    const histChecks = await client.evalJs(`document.getElementById('passport-body').textContent`);
    assert.ok(histChecks.includes("EMP-006"), "Activity history should display actor employee IDs");
    assert.ok(histChecks.includes("EVT-"), "Activity history should display eventId");

    await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });

    // Open resolved claim WC-1001 -> verify Final Authorization Banner, Eligibility, Customer/Dealer & Post-Decision Service Fulfilment
    await client.evalJs(`document.querySelector('[data-row-action="details"][data-claim-no="WC-1001"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    const wc1001OverviewText = await client.evalJs(`document.getElementById('passport-body').textContent`);
    assert.ok(wc1001OverviewText.includes("Final Authorization: Approved"), "Resolved claim should show Final Authorization summary banner");
    assert.ok(wc1001OverviewText.includes("Within Warranty"), "Resolved claim Overview should show Eligibility pill");
    assert.ok(wc1001OverviewText.includes("Post-Decision Fulfilment"), "Resolved claim Overview should show Service Fulfilment");
    await client.screenshot("03-passport-overview-1440x900.png");

    // Prepare Print Inspection Report and capture @media print preview cleanly via CDP Emulation
    await client.evalJs(`(() => { window.print = () => { window.__printCalled = true; }; document.getElementById('passport-print-btn').click(); return window.__printCalled === true; })()`);
    await new Promise((r) => setTimeout(r, 150));
    const printContent = await client.evalJs(`document.getElementById('print-report-sheet').textContent`);
    assert.ok(printContent.includes("WarrantyIQ — Battery Warranty Inspection Report"), "Print report sheet must populate");
    assert.ok(printContent.includes("WC-1001"));
    await client.send("Emulation.setEmulatedMedia", { media: "print" });
    await new Promise((r) => setTimeout(r, 150));
    await client.screenshot("07-passport-print-report-preview.png");
    await client.send("Emulation.setEmulatedMedia", { media: "screen" });
    await client.evalJs(`document.querySelector('#passport-close-btn').click()`);

    await client.evalJs(`document.querySelector('[data-row-action="details"][data-claim-no="WC-1007"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    await client.evalJs(`document.querySelector('[data-passport-tab="quality"]').click()`);
    await new Promise((r) => setTimeout(r, 100));
    const passportState = await client.evalJs(`({
      open: document.getElementById('passport-backdrop').classList.contains('is-open'),
      text: document.getElementById('passport-body').textContent
    })`);
    assert.equal(passportState.open, true);
    assert.ok(passportState.text.includes('<img src=x onerror="window.__xssTriggered=true">'));

    // Dispatch Escape key
    await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const closedAfterEsc = await client.evalJs(`!document.getElementById('passport-backdrop').classList.contains('is-open')`);
    assert.equal(closedAfterEsc, true);
    console.log("PASS: E2E-05 5-Tab Passport Drawer, Root Cause, Service Fulfilment, Printable Report & Escape close");

    // 6. Navigate to Quality Intelligence, verify Process Efficiency, Root Cause Intelligence & Technician Workload
    await client.evalJs(`document.querySelector('[data-nav="intelligence"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    const intelText = await client.evalJs(`document.getElementById('intelligence-mount').textContent`);
    assert.ok(intelText.includes("Process Efficiency & Turnaround Analytics"));
    assert.ok(intelText.includes("Root Cause & Eligibility Intelligence"));
    assert.ok(intelText.includes("Technician Assignment & Workload Overview"));
    await client.evalJs(`document.getElementById('intelligence-mount').lastElementChild.scrollIntoView({ block: 'end' })`);
    await new Promise((r) => setTimeout(r, 120));
    await client.screenshot("08-intelligence-root-cause-workload-1440x900.png");
    await client.evalJs(`document.querySelector('[data-filter-batch="SYN-BATCH-26Q3-A"]').click()`);
    const batchRows = await client.evalJs(`document.querySelectorAll('#claims-workspace-mount tbody tr').length`);
    assert.equal(batchRows, 4);
    await client.screenshot("09-claims-workspace-1440x900.png");
    console.log("PASS: E2E-06 Quality Intelligence (Process Efficiency, Root Cause, Technician Workload & Batch drill-down)");

    // 7. Navigate to System Information & verify Diagnostics
    await client.evalJs(`document.querySelector('[data-nav="system"]').click()`);
    await new Promise((r) => setTimeout(r, 150));
    const diagFailed = await client.evalJs(`Array.from(document.querySelectorAll('.diag-pill')).filter(p => p.textContent === 'Failed').length`);
    assert.equal(diagFailed, 0);
    console.log("PASS: E2E-07 System Diagnostics workspace (0 failed)");

    // 8. Reset Demo via System Information (confirming Reset Demo is removed from primary header)
    const headerHasReset = await client.evalJs(`Boolean(document.getElementById('header-reset-btn'))`);
    assert.equal(headerHasReset, false, "Reset Demo must not be in primary header");
    await client.evalJs(`document.getElementById('system-reset-btn').click()`);
    await client.evalJs(`document.querySelector('#modal-form button[type="submit"]').click()`);
    await client.evalJs(`document.querySelector('[data-nav="overview"]').click()`);
    const afterReset = await client.evalJs(`Array.from(document.querySelectorAll('#summary-cards-grid .kpi-card .kpi-value')).map(n => n.textContent)`);
    assert.deepEqual(afterReset, ["15", "4", "5", "4", "2"]);
    console.log("PASS: E2E-08 Reset Demo in System Information restores 15 claims & 4/5/4/2 distribution");

    // 9. Responsive viewport checks (1280x720, 1024x768, 768x900, 390x844 mobile nav + cards)
    for (const [w, h, shot] of [
      [1280, 720, null],
      [1024, 768, null],
      [768, 900, null],
      [390, 844, "10-mobile-390x844.png"]
    ]) {
      await client.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
      await new Promise((r) => setTimeout(r, 150));
      const ov = await client.evalJs(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      assert.ok(ov.sw <= ov.iw, `Horizontal overflow at ${w}x${h}: scrollWidth=${ov.sw} > innerWidth=${ov.iw}`);
      if (w === 390) {
        const mobChecks = await client.evalJs(`({
          navHiddenInitially: getComputedStyle(document.querySelector('.sidebar nav')).display === 'none',
          kpiCols: getComputedStyle(document.querySelector('.summary-grid')).gridTemplateColumns.split(' ').length,
          firstActionVisible: document.querySelector('#overview-claims-mount tbody tr [data-row-action]').getBoundingClientRect().right <= 390
        })`);
        assert.equal(mobChecks.navHiddenInitially, true, "Mobile nav should collapse by default on 390px");
        assert.equal(mobChecks.kpiCols, 2, "Mobile KPI summary should use 2-column grid");
        assert.equal(mobChecks.firstActionVisible, true, "Mobile claim card primary action button must be visible inside 390px viewport");
        await client.evalJs(`document.getElementById('mobile-nav-toggle').click()`);
        const navOpened = await client.evalJs(`getComputedStyle(document.querySelector('.sidebar nav')).display === 'block'`);
        assert.equal(navOpened, true, "Tapping Workspaces toggle should open mobile nav");
        await client.evalJs(`document.getElementById('mobile-nav-toggle').click()`);
      }
      if (shot) await client.screenshot(shot);
    }
    console.log("PASS: E2E-09 Responsive layout check across 1280, 1024, 768, 390px (collapsible nav, 2-col KPI, visible actions, zero overflow)");

    // 10. Check zero console/exception errors & zero external network requests
    const badNet = client.events.filter(
      (ev) => ev.method === "Network.requestWillBeSent" &&
        !ev.params.request.url.startsWith("file://") &&
        !ev.params.request.url.startsWith("data:") &&
        !ev.params.request.url.startsWith("blob:")
    );
    const consoleErrors = client.events.filter(
      (ev) => ev.method === "Runtime.exceptionThrown" ||
        (ev.method === "Runtime.consoleAPICalled" && ev.params.type === "error")
    );
    assert.equal(badNet.length, 0, "Unexpected external network requests: " + JSON.stringify(badNet));
    assert.equal(consoleErrors.length, 0, "Console/runtime errors detected: " + JSON.stringify(consoleErrors));
    console.log("PASS: E2E-10 Zero console errors and zero external network requests");

    // 11. Render proposal.pdf at A4-like viewport for visual inspection
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1414, deviceScaleFactor: 1, mobile: false });
    await client.send("Page.navigate", { url: PROPOSAL_URL });
    await new Promise((r) => setTimeout(r, 1000));
    await client.screenshot("11-proposal-pdf.png");
    console.log("PASS: Captured proposal.pdf visual preview");
  } finally {
    if (client) client.close();
    edge.kill("SIGTERM");
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("E2E FAILURE:", err);
  process.exit(1);
});
