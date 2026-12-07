# ChittorTech QA Manager — Enterprise Mobile UI/UX & Branding Blueprint

**App Display Name:** `ChittorTech QA Manager`  
**Package ID:** `in.chittortech.lims.qamanager`  
**Isolated Directory:** `LIMS-Mobile-App/` (Git-ignored via root `.gitignore`)  
**Scope:** Pre-Implementation PoC (Splash + Keystore-backed Turnstile WebView Auth + Read-Only Session Proof) + Complete UI/UX Blueprint for Production Modules

---

## 1. ChittorTech Branding Asset Inventory (Copied Read-Only from `public/`)

| Source Asset (`public/` — Untouched) | Mobile Destination (`LIMS-Mobile-App/app/src/main/res/`) | Usage |
|---|---|---|
| `public/assets/images/ct-logo.png` (`193,265` B) | `drawable/ct_logo_full.png` | Login header, Session/Profile header, About screen |
| `public/icon-512.png` (`209,041` B) | `drawable/ct_emblem.png` | Splash screen (`ic_splash_emblem.xml`), Adaptive launcher foreground (`ic_launcher_foreground.xml` with `20%`–`22%` safe inset) |
| `public/icon-192.png`, `icon-96.png`, `icon-48.png` | `mipmap-xxxhdpi`, `mipmap-xhdpi`, `mipmap-mdpi` | Legacy launcher icon fallbacks (`ic_launcher.png`, `ic_launcher_round.png`) |

---

## 2. Original Visual Identity & Prohibited Patterns

- **Industrial Identity:** Precision, authority, operational clarity — modeled on SAP Mobile Start, IBM Maximo Mobile, and Microsoft Power BI Mobile (information-dense, crisp `1dp` borders, restrained `4dp`–`10dp` radii, zero purple/pink gradients, zero glassmorphism, zero card-within-card bloat, zero decorative illustrations).
- **Centralized Design System (`ui/theme/`):**
  - **Brand Colors (`Color.kt`):** Navy Deep `#0A1E46`, Industrial Cyan-Blue `#0284C7`, Action Blue `#2563EB`, Teal Accent `#0F9D92`.
  - **Light Industrial Surfaces:** Page `#F5F8FC`, Card `#FFFFFF`, Nav/Highlight `#EAF3FF`, Borders `#CBD5E1` / `#64748B`, Text `#0F172A` / `#334155` / `#64748B`.
  - **Dark Industrial Surfaces:** Page `#0B1220`, Card `#111A2E`, Alt `#17233B`, Borders `#334155`, Accent `#38BDF8`, Text `#F1F5F9` / `#CBD5E1`.
  - **Semantic Status:** Success `#15803D` (`#DCFCE7`), Warning `#B45309` (`#FEF3C7`), Error `#B91C1C` (`#FEE2E2`), Info `#1D4ED8` (`#DBEAFE`).
  - **Typography (`Type.kt`):** Clean Sans-Serif hierarchy (`headlineSmall` 20sp Bold, `titleMedium` 16sp SemiBold, `titleSmall` 13sp SemiBold, `bodyMedium` 14sp, `bodySmall` 12sp) + Monospace `labelSmall` (11sp) for Request IDs, Sample Codes, Revision numbers, and oxide decimals.
  - **Spacing & Touch Targets (`Spacing.kt`):** `4dp`–`32dp` scale; `48dp` minimum touch targets; `4dp`–`10dp` shapes (`Shape.kt`).

---

## 3. Splash & Authentication Design (Implemented in PoC)

- **Native Android 12+ SplashScreen (`themes.xml`):** `#FFFFFF` background, centered `ct_emblem` (`22%` safe inset preventing adaptive cropping), zero artificial delay, immediate transition to `LoginScreen` or `SessionVerifiedScreen`.
- **Login Screen (`LoginScreen.kt`):**
  - Authentic `ct_logo_full` + `QA MANAGER` badge + `"Executive Laboratory Monitoring Companion • Read-Only Access"`.
  - Restricted `WebView` targeting `https://lims.chittortech.in/` so Cloudflare Turnstile + 3-attempt lockout work with **zero website modifications**.
  - Captures `ct_qa_session`, persists into Android Keystore (`EncryptedSharedPreferences` AES256-GCM), verifies `GET /api/auth/session`, enforces `role == "qa_manager"`, and surfaces network/expiry/role errors clearly.
- **Visual Limitation Note (WebView Login):** Because `https://lims.chittortech.in/` renders the desktop login card inside WebView, users may scroll slightly on compact `<360dp` screens until an optional future mobile-attested auth endpoint is approved.

---

## 4. Production Module UI/UX Blueprint (Deferred Until Authorization)

- **Navigation Architecture:** 5-tab Bottom Navigation Bar (`Dashboard`, `Requests`, `Records`, `Analytics`, `More`) on compact phones, automatically adapting to a `NavigationRail` on tablets / landscape (`WindowSizeClass` Medium/Expanded).
- **Executive Dashboard:** Top status strip (`Pending QA`, `Returned Tests`, `Pending Requests`, `Total Records`) + compact Recent Laboratory Entries list + Quality Compliance summary + last-refreshed timestamp + pull-to-refresh (zero hardcoded metrics).
- **Requests Monitor (Read-Only):** Filter chips (`All`, `Pending Review`, `Approved`, `Assigned`, `Returned Tests`, `Completed`), Chemical/Mechanical independent schedules, Tester assignments, sample detail sheet.
- **Records & Revision Comparison (Read-Only):** Paginated `pageSize=20` search/month/category filter, Chemical/Mechanical/Coal measurements, `Rev {n}` badge, Original vs Corrected comparison table (`Changed Only` default), NABL Audit Trail.
- **Analytics (Read-Only):** Bounded recent summary / future `/api/analytics/summary` KPIs, oxide trends, Bogue phase breakdown.
- **More:** Pending QA Approvals monitor (read-only), Laboratory Resources (read-only), Profile & 24h Session status, Light/Dark mode toggle, Secure Sign Out (`DELETE /api/auth/session`). **Zero Create/Edit/Delete/Approve/Reject/Return buttons anywhere in the app.**

---

## 5. Enterprise Design Acceptance Checklist

- [x] Authentic ChittorTech logo & `#0A1E46` / `#0284C7` / `#F5F8FC` palette preserved
- [x] Native `SplashScreen` without artificial delay or oversized graphics
- [x] Zero prohibited generic AI gradients, glassmorphism, or card-within-card clutter
- [x] Android Keystore (`EncryptedSharedPreferences`) for `ct_qa_session` cookie
- [x] Strictly read-only networking (`GET`/`DELETE /api/auth/session` only in PoC)
- [x] `48dp` touch targets, edge-to-edge system bar & IME insets
- [ ] Physical Android device wireless-debugging screenshot review (pending owner test/device)

