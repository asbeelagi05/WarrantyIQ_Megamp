"""Generate a crisp, one-page A4 backend architecture proposal for WarrantyIQ."""

from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas


NAVY = colors.HexColor("#142033")
ACCENT = colors.HexColor("#EA8A28")
SLATE = colors.HexColor("#334155")
MUTED = colors.HexColor("#64748B")
BORDER = colors.HexColor("#CBD5E1")
SURFACE_SUBTLE = colors.HexColor("#F8FAFC")
WHITE = colors.white

OUTPUT_PATH = Path(r"D:\WarrantyIQ_Megamp\submission\proposal.pdf")


def draw_wrapped_text(c, text, x, y, max_width, font_name, font_size, leading, color=NAVY):
    """Draw wrapped text cleanly and return the updated baseline Y coordinate."""
    c.setFont(font_name, font_size)
    c.setFillColor(color)
    words = text.split()
    lines = []
    current = ""
    for w in words:
        candidate = (current + " " + w).strip()
        if c.stringWidth(candidate, font_name, font_size) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = w
    if current:
        lines.append(current)

    for line in lines:
        c.drawString(x, y, line)
        y -= leading
    return y


def draw_section_header(c, title, x, y, width):
    """Draw a clean industrial section bar with subtle orange marker."""
    c.setFillColor(ACCENT)
    c.rect(x, y - 1.5 * mm, 2.5 * mm, 4.4 * mm, stroke=0, fill=1)
    c.setFont("Helvetica-Bold", 9.6)
    c.setFillColor(NAVY)
    c.drawString(x + 4.6 * mm, y - 0.4 * mm, title.upper())
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.6)
    c.line(x, y - 2.6 * mm, x + width, y - 2.6 * mm)
    return y - 6.2 * mm


def draw_architecture_diagram(c, x, y_top, width, height):
    """Draw a clean compact system architecture flow diagram."""
    c.setFillColor(SURFACE_SUBTLE)
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.6)
    c.roundRect(x, y_top - height, width, height, 2.2 * mm, stroke=1, fill=1)

    boxes = [
        ("WarrantyIQ Client", "Browser SPA (HTML5 / JS)", "OIDC JWT + HTTPS"),
        ("Azure App Service", "Python FastAPI REST API", "RBAC, Eligibility & Timers"),
        ("Azure PostgreSQL", "Flexible Server (ACID)", "11-Table Relational Store"),
    ]
    box_w = (width - 28 * mm) / 3.0
    box_h = height - 5 * mm
    by = y_top - height + 2.5 * mm

    for idx, (t1, t2, t3) in enumerate(boxes):
        bx = x + 4 * mm + idx * (box_w + 10 * mm)
        c.setFillColor(NAVY if idx == 1 else WHITE)
        c.setStrokeColor(ACCENT if idx == 1 else NAVY)
        c.setLineWidth(0.9 if idx == 1 else 0.7)
        c.roundRect(bx, by, box_w, box_h, 1.8 * mm, stroke=1, fill=1)

        c.setFont("Helvetica-Bold", 8.4)
        c.setFillColor(WHITE if idx == 1 else NAVY)
        c.drawCentredString(bx + box_w / 2.0, by + box_h - 4.6 * mm, t1)

        c.setFont("Helvetica", 7.2)
        c.setFillColor(colors.HexColor("#E2E8F0") if idx == 1 else SLATE)
        c.drawCentredString(bx + box_w / 2.0, by + box_h - 9.0 * mm, t2)

        c.setFont("Helvetica-Bold", 6.8)
        c.setFillColor(ACCENT if idx == 1 else MUTED)
        c.drawCentredString(bx + box_w / 2.0, by + 2.2 * mm, t3)

        if idx < 2:
            ax1 = bx + box_w + 1.5 * mm
            ax2 = bx + box_w + 8.5 * mm
            ay = by + box_h / 2.0
            c.setStrokeColor(ACCENT)
            c.setLineWidth(1.2)
            c.line(ax1, ay, ax2, ay)
            c.line(ax2 - 1.8 * mm, ay + 1.3 * mm, ax2, ay)
            c.line(ax2 - 1.8 * mm, ay - 1.3 * mm, ax2, ay)


def draw_table(c, x, y_top, col_widths, rows, row_height=4.85 * mm, font_size=6.8):
    """Draw a crisp bordered table and return the bottom Y coordinate."""
    total_w = sum(col_widths)
    y = y_top
    for r_idx, row in enumerate(rows):
        is_header = r_idx == 0
        rh = row_height + (0.6 * mm if is_header else 0)
        c.setFillColor(NAVY if is_header else (SURFACE_SUBTLE if r_idx % 2 == 0 else WHITE))
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.45)
        c.rect(x, y - rh, total_w, rh, stroke=1, fill=1)

        cx = x
        for col_idx, cell in enumerate(row):
            c.setFont("Helvetica-Bold" if is_header or col_idx == 0 else "Helvetica", font_size)
            c.setFillColor(WHITE if is_header else NAVY)
            c.drawString(cx + 1.8 * mm, y - rh + 1.55 * mm, cell)
            if col_idx > 0:
                c.setStrokeColor(BORDER)
                c.line(cx, y, cx, y - rh)
            cx += col_widths[col_idx]
        y -= rh
    return y


def build_proposal():
    page_w, page_h = A4
    margin_x = 13.5 * mm
    content_w = page_w - 2 * margin_x

    c = canvas.Canvas(str(OUTPUT_PATH), pagesize=A4)
    c.setTitle("WarrantyIQ Backend Architecture Proposal - Megamp Assessment")
    c.setAuthor("Megamp Software Intern Candidate")

    # Top Banner
    banner_h = 23 * mm
    c.setFillColor(NAVY)
    c.rect(0, page_h - banner_h, page_w, banner_h, stroke=0, fill=1)
    c.setFillColor(ACCENT)
    c.rect(0, page_h - banner_h, page_w, 1.4 * mm, stroke=0, fill=1)

    c.setFont("Helvetica-Bold", 13.2)
    c.setFillColor(WHITE)
    c.drawString(margin_x, page_h - 9.4 * mm, "WarrantyIQ — Proposed Production Backend Architecture")
    c.setFont("Helvetica", 8.5)
    c.setFillColor(colors.HexColor("#CBD5E1"))
    c.drawString(margin_x, page_h - 15.0 * mm, "Admin Governance, Auth/Sessions & End-to-End Warranty Lifecycle  |  Megamp Assessment")
    c.setFont("Helvetica-Bold", 7.8)
    c.setFillColor(ACCENT)
    c.drawRightString(page_w - margin_x, page_h - 9.4 * mm, "PROPOSED ARCHITECTURE")
    c.setFont("Helvetica", 7.6)
    c.setFillColor(colors.HexColor("#94A3B8"))
    c.drawRightString(page_w - margin_x, page_h - 15.0 * mm, "One-Page Technical Specification")

    y = page_h - banner_h - 5.8 * mm

    # Section 1: Architecture Diagram + Stack Justification
    y = draw_section_header(c, "1. Database & Managed Hosting Selection (Proposed Production Stack)", margin_x, y, content_w)
    draw_architecture_diagram(c, margin_x, y, content_w, 20.5 * mm)
    y -= 23.8 * mm

    col_gap = 5.5 * mm
    half_w = (content_w - col_gap) / 2.0

    box_h = 28.5 * mm
    for idx, (heading, body) in enumerate([
        ("Database: Azure Database for PostgreSQL Flexible Server",
         "Stores Employees, Roles, Permissions, EmployeeRoleAssignments, CredentialHashes, ServerSessions, EmployeeAuditEvents, plus Batteries, Policies, Claims, Inspections, Tests, RootCause, Fulfilment, and ClaimHistory with strict ACID FK constraints and composite indexes."),
        ("API & Hosting: Python FastAPI on Azure App Service",
         "Enforces server-side employee provisioning, Argon2id credential verification, server-managed session revocation, 6-role RBAC separation, warranty eligibility, and monotonic timers. Client auth never prevents local DevTools/storage manipulation.")
    ]):
        bx = margin_x + idx * (half_w + col_gap)
        c.setFillColor(SURFACE_SUBTLE)
        c.setStrokeColor(BORDER)
        c.setLineWidth(0.5)
        c.roundRect(bx, y - box_h, half_w, box_h, 1.5 * mm, stroke=1, fill=1)
        c.setFont("Helvetica-Bold", 8.1)
        c.setFillColor(NAVY)
        c.drawString(bx + 3.0 * mm, y - 4.9 * mm, heading)
        draw_wrapped_text(c, body, bx + 3.0 * mm, y - 9.2 * mm, half_w - 6.0 * mm, "Helvetica", 7.35, 3.55 * mm, SLATE)

    y -= (box_h + 5.2 * mm)

    # Section 2: Relational Data Model (Access Governance + Warranty Operations)
    y = draw_section_header(c, "2. Relational Data Model (12-Table PostgreSQL Schema)", margin_x, y, content_w)
    schema_rows = [
        ["Table", "Primary / Foreign Keys", "Core Fields, Security & Integrity Constraints"],
        ["Employees", "PK: employee_id (IMMUTABLE)", "name, department, work_email, account_status (CHECK), created_by, last_login_at"],
        ["Roles & Permissions", "PK: role_id | perm_id", "role_name (6 roles), tier, permission_key, role_permission_map (UNIQUE)"],
        ["EmployeeRoleAssign", "PK: era_id | FK: emp_id, role_id", "assigned_by, assigned_at, superseded_at, reason (preserves role history)"],
        ["CredentialHashes", "PK/FK: employee_id", "argon2id_hash, must_change_pw, failed_attempts, locked_until, updated_at"],
        ["ServerSessions", "PK: session_id | FK: employee_id", "token_hash, session_epoch, issued_at, idle_expires_at, revoked_at, revoked_by"],
        ["EmployeeAuditEvents", "PK: event_id | FK: emp_ids", "acting_emp, target_emp, op, prev/next_val, reason, outcome (INSERT-only)"],
        ["Batteries & Policies", "PK: serial_no | policy_id", "model_code, batch_id (INDEXED), mfg/purchase_date, coverage_months, dealer"],
        ["WarrantyClaims", "PK: claim_no | FK: serial, pol", "city, status (CHECK), elig_outcome, override_reason, assigned_tech, version"],
        ["Inspections & Tests", "PK: insp_id / test_id | FK: claim", "started/completed_by, result (CHECK), obs, started/completed/cancelled_at"],
        ["QualityRootCause", "PK: qrc_id | FK: claim_no, emp", "recorded_cause, suspected_cause, qa_outcome, qa_status (Current/Outdated)"],
        ["ServiceFulfilment", "PK: ful_id | FK: claim_no, emp", "resolution_type, replacement_serial, service_ref, dispatch/handover_date"],
        ["ClaimHistory", "PK: event_id | FK: claim_no, emp", "role_snapshot, action, from/to_status, occurred_at (UTC), note (INSERT-only)"]
    ]
    y = draw_table(c, margin_x, y, [30.5 * mm, 47 * mm, content_w - 77.5 * mm], schema_rows, row_height=4.7 * mm, font_size=6.4)
    y -= 5.2 * mm

    # Section 3: 6-Role Server RBAC & REST API
    y = draw_section_header(c, "3. Role-Based Access Control (6 Roles) & REST Endpoints", margin_x, y, content_w)

    rbac_w = 78 * mm
    api_w = content_w - rbac_w - 4 * mm

    rbac_rows = [
        ["Proposed Role", "Authorized Backend Scope (Server RBAC)"],
        ["System Administrator", "Provision accts, reset PW, NO claim approval"],
        ["Warranty Manager", "Approve/reject + subordinates (no Admin/Mgr)"],
        ["Service Executive", "Register claims, intake, assign tech, fulfilment"],
        ["Inspection Technician", "Inspect, tests, complete/reopen, root cause"],
        ["Testing & Quality Eng", "Run/cancel bench tests & QA verify / reopen"]
    ]
    y_rbac_end = draw_table(c, margin_x, y, [30.5 * mm, rbac_w - 30.5 * mm], rbac_rows, row_height=5.05 * mm, font_size=6.15)

    api_rows = [
        ["REST Endpoint", "Server Accountability, Policy & Session Guards"],
        ["POST /auth/login & /password", "Argon2id verify, lockout, forced 1st PW change"],
        ["POST /admin/employees & /role", "Role-tier guards; immutable IDs; epoch++"],
        ["POST /admin/emp/{id}/reset|state", "Revoke ServerSessions; block last active admin"],
        ["POST /claims & /claims/{no}/assign", "Validate active session & status; UTC stamp"],
        ["POST /claims/{no}/tests & /decide", "Block open tests on close; >=5 char reason"]
    ]
    y_api_end = draw_table(c, margin_x + rbac_w + 4 * mm, y, [51 * mm, api_w - 51 * mm], api_rows, row_height=5.05 * mm, font_size=6.15)

    y = min(y_rbac_end, y_api_end) - 5.2 * mm

    # Section 4: Proposed Security and Reliability Controls
    y = draw_section_header(c, "4. Proposed Security and Reliability Controls", margin_x, y, content_w)

    reliability_items = [
        ("Server-Enforced Provisioning & Admin Separation", "Public self-signup and public password recovery are disabled. Only System Administrators (no warranty approval powers) and delegated Managers (strictly subordinate-scoped via tier checks) provision accounts; disabling the last active System Administrator is blocked."),
        ("Password Hashing, CSPRNG & Session Revocation", "Backend stores salted Argon2id hashes (zero plaintext/hashes in logs), forces temporary password rotation on first sign-in, enforces idle timeout + re-authentication, and immediately revokes ServerSessions across tabs/devices via epoch checks."),
        ("Protected Audit Logs & Historical Integrity", "Deleted employees remain Prohibited; accounts move cleanly to Disabled while preserving ClaimHistory, tests, and Warranty Manager decisions. ClaimHistory and EmployeeAuditEvents are INSERT-only inside PostgreSQL ACID transactions."),
        ("Optimistic Concurrency & Indexed Queries", "WarrantyClaims.version blocks concurrent overwrites (HTTP 409); composite indexes support selective filtering without client trust (query performance subject to production EXPLAIN ANALYZE benchmarking; browser storage controls are demo-only)."),
        ("Transport, Secrets & Export Neutralization", "TLS 1.3 in transit, Azure Key Vault secrets, 7-day PITR backups, RFC-4180 CSV structural quoting, and leading spreadsheet formula-injection neutralization (=, +, -, @, tab, CR).")
    ]
    for label, text in reliability_items:
        c.setFillColor(ACCENT)
        c.circle(margin_x + 1.5 * mm, y + 1.1 * mm, 0.9 * mm, stroke=0, fill=1)
        c.setFont("Helvetica-Bold", 7.5)
        c.setFillColor(NAVY)
        c.drawString(margin_x + 4.3 * mm, y, label + ":")
        y = draw_wrapped_text(c, text, margin_x + 4.3 * mm, y - 3.65 * mm, content_w - 4.3 * mm, "Helvetica", 7.25, 3.4 * mm, SLATE)
        y -= 1.8 * mm

    print(f"Remaining Y before footer: {y / mm:.2f} mm")

    # Bottom disclaimer footer
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.5)
    c.line(margin_x, 12.5 * mm, page_w - margin_x, 12.5 * mm)
    c.setFont("Helvetica-Oblique", 6.9)
    c.setFillColor(MUTED)
    c.drawString(margin_x, 8.6 * mm, "Note: Proposed production architecture for Megamp assessment; does not represent confirmed Megamp infrastructure or official policies.")
    c.drawRightString(page_w - margin_x, 8.6 * mm, "Page 1 of 1")

    c.showPage()
    c.save()
    print(f"Generated: {OUTPUT_PATH}")


if __name__ == "__main__":
    build_proposal()
