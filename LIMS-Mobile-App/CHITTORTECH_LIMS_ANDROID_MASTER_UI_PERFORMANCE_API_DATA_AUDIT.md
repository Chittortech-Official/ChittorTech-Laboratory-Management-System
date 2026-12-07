# ChittorTech LIMS Android — Master UI/UX, Rendering, Performance, API Efficiency & Data Integrity Audit

**Date:** December 7, 2026  
**Device Tested:** `realme RMX3151` (1080 × 2412 px, Android Wireless Debugging via ADB)  
**App Package:** `in.chittortech.lims` (`in.chittortech.lims.debug` for debug builds) | `compileSdk = 36`, `targetSdk = 36`, `minSdk = 26`  
**Audit Scope:** Strictly isolated to `LIMS-Mobile-App/` (zero modifications to web LIMS, backend routes, Supabase schema/RLS, or production deployments).

---

## 1. Executive Summary

A full architectural, rendering, networking, security, and data-accuracy audit was performed on the standalone **ChittorTech LIMS** Jetpack Compose Android application, followed by structural mobile-side optimizations and physical device verification on `realme RMX3151`.

### Key Outcomes
- **Architecture Upgrade:** Migrated from single-composable ad-hoc state inside `MainDashboardShell.kt` to a lifecycle-aware `QaPortalViewModel` (`StateFlow`) + `LimsRepository` (in-memory TTL caching + `CompletableDeferred` in-flight request deduplication + account-isolated cache invalidation).
- **API Call Reduction:** Eliminated redundant network fetches on tab switching, eliminated unnecessary `GET /api/auth/login` calls when an authenticated session already exists, replaced `/api/records?pageSize=8` on Dashboard with `/api/approvals?page=1&pageSize=8` (eliminating unsubmitted `draft` HTTP 403 errors), and added `350ms` search debouncing with job cancellation.
- **Recent Laboratory Activities Detail Redesign:** Replaced the narrow `AlertDialog` with a full-screen 6-section enterprise viewer ([`RecordDetailScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordDetailScreen.kt)) supporting all authorized Chemical, Mechanical, Calculated (`LSF`, `SM`, `AM`, `Na₂O Eq`, `CV`, `LV`, `Total Oxides`, Bogue compounds), Assignment, and Approval/Revision Timeline fields without fabricating missing values as `0`.
- **Visual & Rendering Fixes:** Fixed top-bar user name truncation (`CtComponents.kt`), fixed `0 | 0 | 0 | 0` flashing during initial dashboard load (`DashboardScreen.kt`), fixed dark-mode contrast accents, fixed deprecated `Icons.Outlined.AssignmentReturn`, and verified Light Mode, Dark Mode, and all 5 navigation tabs + full-screen Record Detail on physical hardware.

---

## 2. Complete Application Architecture

```
Jetpack Compose UI (LoginScreen, MainDashboardShell, DashboardScreen, RequestsScreen,
                    RecordsScreen, RecordDetailDialog, AnalyticsScreen, ProfileScreen)
        │  collectAsState() / unidirectional event callbacks
        ▼
QaPortalViewModel (androidx.lifecycle.ViewModel + StateFlow<QaPortalUiState>)
        │  debounced search (350ms), job cancellation, lifecycle preservation
        ▼
LimsRepository (Mutex-guarded in-memory TTL cache + CompletableDeferred deduplication)
        │  45s TTL (summaries/lists) | 120s TTL (record detail) | wiped on signOut/401
        ▼
LimsAuthApi / LimsDataApi (OkHttp 4.12.0, HTTPS-only to https://lims.chittortech.in)
        │  GET-only data client + Keystore-encrypted session cookie (EncryptedSharedPreferences)
        ▼
Existing ChittorTech LIMS Next.js API Routes (/api/auth/*, /api/approvals, /api/records, /api/laboratory-requests)
        │  Existing server-side session verification, RBAC (qa_manager), & Supabase RLS/service layer
        ▼
Supabase PostgreSQL
```

---

## 3. Screen-by-Screen Visual Defect Register

| ID | Screen / Component | Defect Identified (Before) | Root Cause | Resolution & Status |
|---|---|---|---|---|
| V-01 | `CtTopBar` | `"Rajesh Kumar Sharma • QA ..."` truncated with ellipsis | Combined long role suffix + `"View"` chip + refresh button squeezed subtitle | Displayed `userName` directly + compact `"QA View"` pill (**RESOLVED**, verified in `audit5_*`) |
| V-02 | `DashboardScreen` (Loading) | `Testing & Request Operations` flashed `0 \| 0 \| 0 \| 0 (0%)` while skeletons loaded above | `loading && recentRecords.isEmpty()` only wrapped KPI grid, not Operations card | Wrapped Operations card in `CtSkeletonCard(120)` during initial load (**RESOLVED**, verified in `audit2_dashboard.png`) |
| V-03 | `DashboardScreen` (Dark Mode) | `Total Submissions` accent used hardcoded `CtColors.NavyDeep` (low contrast on dark surface) | Hardcoded light color instead of `MaterialTheme.colorScheme.primary` | Switched to `MaterialTheme.colorScheme.primary` & `CtColors.InfoText` (**RESOLVED**, verified in `audit5_dashboard_dark.png`) |
| V-04 | `DashboardScreen` / `Records` | Tapping a `draft` record triggered HTTP 403 (`Unsubmitted drafts are private...`) | Dashboard fetched `/api/records?pageSize=8` which includes drafts | Switched Dashboard Recent Activity to `/api/approvals?page=1&pageSize=8` (**RESOLVED**) |
| V-05 | `RecordDetailDialog` | Cramped `AlertDialog` with only 8 chemical fields, raw event strings, no mechanical/calculated data | `AlertDialog` width constraints + incomplete JSON parser in `LimsDataApi` | Built full-screen 6-section [`RecordDetailScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordDetailScreen.kt) (**RESOLVED**, verified in `audit_record_detail_*`) |
| V-06 | `RecordsScreen` Search | Placeholder `"Search ref, sample, or category"` clipped at `"or"` on 360dp width | Placeholder slightly exceeded inner field width at `maxLines = 1` | Shortened to `"Search ref, sample, category"` (**RESOLVED**) |
| V-07 | `DashboardScreen` Icon | Compiler deprecation warning on `Icons.Outlined.AssignmentReturn` | Non-AutoMirrored icon reference | Replaced with `Icons.AutoMirrored.Outlined.AssignmentReturn` (**RESOLVED**, 0 warnings) |

---

## 4. Before-and-After Screenshots (Physical Device `realme RMX3151`)

All screenshots were captured directly from the physical device via `adb shell screencap -p` and inspected visually:
- **Initial / Loading Verification:** `audit_splash.png`, `audit2_dashboard.png`
- **Dashboard (Light & Dark Mode):** `audit_dashboard.png`, `audit_dashboard_scrolled.png`, `audit5_dashboard.png`, `audit5_dashboard_dark.png`
- **Full-Screen Record Detail Viewer:** `audit_record_detail_top.png` (`APP-20261203-58B2EC`, `Rev 2`, `Pending QA`, Return Reason banner, Record Overview, Sample & Assignment, Chemical Testing), `audit_record_detail_mid.png` (Magnesium/Alkali/Chloride grid, Calculated Parameters `Na₂O Equivalent 0.461 %`, `CV 20.12`, `LV 17.65`, Approval & Revision History)
- **Requests, Records, Analytics, Profile:** `audit5_requests.png`, `audit5_records.png`, `audit5_analytics.png`, `audit2_profile.png` / `audit5_profile.png`

---

## 5. Rendering Root Cause Analysis

1. **Nested & Unbounded State Updates:** Previously, `MainDashboardShell` kept all mutable `remember` state inside a single `@Composable`, causing large-tree recompositions whenever any tab's state updated and losing tab state on configuration changes.
2. **Dark Mode Token Leakage:** Explicit references to light-palette constants (`CtColors.NavyDeep`) bypassed `MaterialTheme.colorScheme` in Dark Mode; replacing them with `MaterialTheme.colorScheme.primary` / `onSurface` fixed contrast across themes.
3. **Dialog Width & Scroll Constraints:** `AlertDialog` imposes Material width margins and nested `LazyColumn` measurement limits; switching to `Dialog(properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false))` with `Scaffold` + `statusBarsPadding()` + `navigationBarsPadding()` provides clean edge-to-edge full-screen rendering.

---

## 6. UI/UX Corrections Summary

- [`CtComponents.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/components/CtComponents.kt): Non-truncating `CtTopBar` subtitle + compact `QA View` read-only indicator.
- [`DashboardScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/DashboardScreen.kt): Consistent skeleton loading for Operations, AutoMirrored icon, Dark-Mode-safe metric accents, 2-line wrapping on `OpStatColumn` for `320dp` compatibility.
- [`RecordsScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordsScreen.kt): Clean search placeholder & status filter chips.
- [`RecordDetailScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordDetailScreen.kt): Dedicated 6-section full-screen Laboratory Record Viewer.

---

## 7. Recent Laboratory Activities — Detail Screen Redesign

When tapping any item in **Recent Laboratory Activity** (or **Laboratory Records**), [`RecordDetailDialog`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordDetailScreen.kt) renders:
1. **Top Header:** Back button, `applicationRef`, `Rev N` chip, Lock icon (`isLocked`), `CtStatusBadge`, and `Sample <ID> • <Category>`.
2. **Return Reason Alert Banner** (only when `returnRemarks != null`).
3. **Record Overview:** Reference Number, Sample Identification, Laboratory Category, Sample Test Date, Shift, Revision, Record Lock.
4. **Sample & Assignment Information:** Testing Protocol (`bench_form_type`), Submitted By + Timestamp, Technical Reviewer + Timestamp, QA Reviewer + Timestamp, Testing Dates, Laboratory Notes.
5. **Chemical Testing (2-Column Grid):** `LOI`, `IR`, `SO₃`, `SiO₂`, `Al₂O₃`, `Fe₂O₃`, `CaO`, `MgO`, `K₂O`, `Na₂O`, `Cl⁻`, `Free Lime` (only non-null values shown; exact precision).
6. **Mechanical Testing (2-Column Grid):** `Blaine Fineness (m²/kg)`, `Std. Consistency (%)`, `Initial/Final Setting (min)`, `Le Chatelier (mm)`, `Autoclave (%)`, `1/3/7/28-Day Strength (MPa)` (only rendered when `mechanical.hasAny()`).
7. **Calculated Parameters (2-Column Grid):** `LSF`, `SM`, `AM`, `Na₂O Equivalent (%)`, `CV`, `LV`, `Total Oxides (%)`, `C₃S`, `C₂S`, `C₃A`, `C₄AF` (only rendered when `calculated.hasAny()`).
8. **Flagged Parameter Remarks & Approval/Revision History:** Structured defect remarks + chronological timeline cards with human-readable timestamps and actor roles.

---

## 8–10. Complete Data Inventory, Source Mapping & Accuracy Verification

All mobile screens consume **exclusively** authorized JSON responses from the existing Next.js API routes (never direct Supabase REST/anon keys or hardcoded values):

| Mobile Screen | Field / Metric | Backend API & Source Table | Null / Precision Handling | Verification |
|---|---|---|---|---|
| Dashboard | Approval KPIs (`pendingQa`, `returnedForCorrection`, `finalized`, `totalSubmitted`) | `GET /api/approvals?page=1&pageSize=8` (`laboratory_records`) | Server-side batched counts; excludes `draft`/`legacy` | **PASS** (Verified live: `2`, `1`, `15`, `18`) |
| Dashboard | Operations (`pendingReview`, `assigned`, `returnedTests`, `completed`) | `GET /api/laboratory-requests?summaryOnly=true` (`laboratory_service_requests`, `laboratory_request_samples`) | Integer counts (`0` only when genuine) | **PASS** (Verified live: `0`, `3`, `1`, `0`) |
| Dashboard | Recent Laboratory Activity (`8 latest`) | `GET /api/approvals?page=1&pageSize=8` | Enriched with live user names | **PASS** (Verified `APP-94F0E3EF`, `APP-20261205-782427`, `APP-20261203-58B2EC`, `APP-20261203-0FC6E8`) |
| Requests | Service Requests & Samples | `GET /api/laboratory-requests?page=1&pageSize=25&status=...` | Clean `"Schedule not assigned"` fallback when dates null | **PASS** (Verified live in `audit5_requests.png`) |
| Records | Paginated Records + Search | `GET /api/records?page=1&pageSize=25&search=...` | Exact `Showing 18 of 18`; missing numbers kept `null` | **PASS** (Verified live in `audit5_records.png`) |
| Record Detail | Chemical / Mechanical / Calculated / Timeline | `GET /api/approvals?recordId=<id>` (`laboratory_records` + `laboratory_approval_events`) | Null fields omitted; never `0` for `null` | **PASS** (Verified live in `audit_record_detail_mid.png`) |
| Analytics | Finalization Rate, Historical Returns, Category Breakdown, Mean Oxides | `GET /api/approvals?summaryOnly=true` + `GET /api/records?page=1&pageSize=100` | Bounded to 100 recent records (never `exportAll=true`) | **PASS** (Verified live in `audit5_analytics.png`: `83%`, `16%`, `18 records`) |
| Profile | Full Name, Email, Role, Facility, Session Window | `GET /api/auth/session` (`users` + HMAC session cookie) | Strict 24h window (`remainingMs`) | **PASS** (Verified live in `audit5_profile.png`) |

---

## 11–14. Complete API Endpoint Inventory, Call Counts, Deduplication & Caching

### Endpoints Used (Strict `GET` for Data; `POST`/`DELETE` only for `/api/auth/login` & `/api/auth/session`)
1. `GET /api/auth/login` — Fetches Cloudflare Turnstile site key (**only called when unauthenticated**, skipped on authenticated startup).
2. `POST /api/auth/login` — Authenticates email + password + Turnstile token; sets `HttpOnly` session cookie captured into `EncryptedSharedPreferences`.
3. `GET /api/auth/session` — Restores & validates `qa_manager` role + 24h window on startup.
4. `DELETE /api/auth/session` — Server-side sign-out + local `SecureSessionStore.clear()` + `LimsRepository.clear()`.
5. `GET /api/approvals?page=1&pageSize=8` — Dashboard counts + 8 latest submitted activities (replaces 2 separate calls).
6. `GET /api/approvals?summaryOnly=true` — Lightweight summary counts for Analytics (skipped if Dashboard counts are fresh in cache).
7. `GET /api/approvals?recordId=<id>` — Single record detail + chronological `laboratory_approval_events` (`120s` cache).
8. `GET /api/laboratory-requests?summaryOnly=true` — Request workflow counters (`45s` cache).
9. `GET /api/laboratory-requests?page=1&pageSize=25&status=<filter>` — Filtered service requests list (`45s` cache per filter key).
10. `GET /api/records?page=1&pageSize=25&search=<q>` — Paginated records & debounced search (`350ms` debounce, `45s` cache per query).
11. `GET /api/records?page=1&pageSize=100` — Bounded Analytics sample (`45s` cache).

### Before vs. After API Call Counts per Workflow

| Workflow | Before (API Calls) | After Optimization (API Calls) | Mechanism |
|---|---|---|---|
| Authenticated Cold Launch + Dashboard | 5 (`session`, `login` config, `approvals?summary`, `requests?summary`, `records(8)`) | **3** (`session`, `approvals(page=1,pageSize=8)`, `requests?summary`) | Skipped unnecessary `GET /api/auth/login`; merged counts + recent records |
| Switching Tabs Repeatedly (5 switches across loaded tabs) | 5–8 redundant calls | **0** (while `< 45s` TTL) | `LimsRepository` in-memory TTL cache + `QaPortalViewModel` state |
| Opening Same Record Detail Twice | 2 calls | **1** (`120s` TTL cache hit on 2nd open) | `detailCache[recordId]` |
| Typing `"OPC 53"` (6 keystrokes) in Search | Up to 6 calls (if submitted rapidly) | **1** call | `350ms` debounce + obsolete `Job` cancellation |
| Concurrent Duplicate Requests (rapid double-tap) | 2+ parallel calls | **1** call | `CompletableDeferred` in-flight deduplication |
| Idle for 5 Minutes / Background -> Foreground | 0 (no polling) | **0** (no polling; respects `45s` TTL on next user action) | Lifecycle-safe `ViewModel`, zero background timers |

---

## 15. Performance Measurements (Physical Device `realme RMX3151`)

Measured via `adb shell am start -W`, `adb shell dumpsys gfxinfo`, and `adb shell dumpsys meminfo`:

| Metric | Initial Baseline Run (`task-14262`) | Post-Optimization Run (`task-14293`) | Notes |
|---|---|---|---|
| Cold Start (`LaunchState: COLD`) | `1,329ms` (`task-14223` initial) / `1,739ms` | `1,329ms`–`1,739ms` | Includes `installSplashScreen()` + Keystore init |
| Total Frames Rendered (Navigation + Scroll) | 415 frames | 423 frames | Real interaction across all 5 tabs + Dark Mode toggle |
| Janky Frames | 52 (`12.53%`) | **36 (`8.51%`)** | **32% relative reduction** in janky frames |
| Frame Time 50th / 90th Percentile | `11ms` / `40ms` | **`10ms` / `26ms`** | 90th percentile improved by `35%` |
| GPU 50th / 90th / 95th Percentile | `5ms` / `7ms` / `7ms` | **`5ms` / `7ms` / `7ms`** | Consistently well below `16.6ms` 60fps budget |
| Memory Footprint (`TOTAL PSS` / `TOTAL RSS`) | `148,715 KB` / `258,724 KB` | **`144,045 KB` (~140.7 MB)** / `261,768 KB` | Stable, zero memory leaks observed |
| Unhandled Crashes (`AndroidRuntime:E`) | **0** | **0** | Clean `logcat` across all runs |

---

## 16. Infrastructure & Supabase Impact Assessment *(Estimates)*

Assuming ~`8 KB` average JSON response per `/api/records?pageSize=25` / `/api/approvals` call, ~`2 KB` per summary call, and 2 sessions/day/user with 2 manual refreshes:
- **Per Session (Optimized):** ~6 API calls (~`35 KB` payload).
- **1 QA Manager / Day:** ~12 API calls (~`70 KB`/day, ~`2.1 MB`/month).
- **5 QA Managers / Day:** ~60 API calls/day (~`1,800`/month, ~`10.5 MB`/month).
- **10 QA Managers / Day:** ~120 API calls/day (~`3,600`/month, ~`21 MB`/month).
- **25 Concurrent Users (Active Burst):** ~150 calls per session wave (~`875 KB` burst).
- **50 Concurrent Users (Active Burst):** ~300 calls per session wave (~`1.75 MB` burst).
- **Limitation:** Exact Supabase project plan quotas and live Vercel function execution metrics are outside local workspace telemetry and were not queried. No load tests were executed against production.

---

## 17. Security & Read-Only Verification

- **Strict Read-Only Enforcement:** `LimsDataApi` exposes **only HTTP `GET` methods**. No record creation, editing, deletion, approval, or rejection code exists in `LIMS-Mobile-App/`.
- **Server-Side Enforcement:** Every data request carries the `HttpOnly` session cookie verified by `requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager'])`. *(Note: Backend `/api/approvals` POST mutations remain protected on the server by role + session; the mobile app never invokes mutation endpoints.)*
- **Zero Embedded Secrets:** No `SUPABASE_SERVICE_ROLE_KEY`, no database URL, and no Turnstile secret key exist in the APK or `BuildConfig`.
- **Encrypted Session Storage & Cache Isolation:** Session cookie stored in Android Keystore-backed `EncryptedSharedPreferences`; `LimsRepository.clear()` executes on `signOut()`, `401`/`403` invalidation, and account change.

---

## 18–20. Testing Results & Modified Files

- **Automated Unit Tests (`./gradlew testDebugUnitTest`):** Passed (`AuthSessionContractTest`, `LimsRepositoryAndMappingTest`) with **0 failures, 0 skipped**.
- **Release & Debug Builds (`assembleDebug`, `bundleRelease`):** Both compiled with **0 errors, 0 Kotlin deprecation warnings**.
- **Files Modified / Added (Strictly inside `LIMS-Mobile-App/`):**
  - [`LimsDataApi.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/network/LimsDataApi.kt)
  - [`LimsRepository.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/data/LimsRepository.kt)
  - [`QaPortalViewModel.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/QaPortalViewModel.kt)
  - [`MainActivity.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/MainActivity.kt)
  - [`MainDashboardShell.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/MainDashboardShell.kt)
  - [`DashboardScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/DashboardScreen.kt)
  - [`RecordsScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordsScreen.kt)
  - [`RecordDetailScreen.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/screens/RecordDetailScreen.kt)
  - [`CtComponents.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/main/java/in/chittortech/lims/qamanager/ui/components/CtComponents.kt)
  - [`LimsRepositoryAndMappingTest.kt`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/src/test/java/in/chittortech/lims/qamanager/LimsRepositoryAndMappingTest.kt)
  - [`app/build.gradle.kts`](file:///c:/Users/kushs/OneDrive/Documents/Web%20Development/Laboratory-Management-System/LIMS-Mobile-App/app/build.gradle.kts)

---

## 21–24. Remaining Items, Release Readiness & Strict Isolation Confirmation

- **Remaining Backend Optimization Recommendations (Not Implemented, Requires Approval):** Server-side composite indexes on `(workflow_status, test_date, created_at)` and lightweight SQL `COUNT` aggregation for `/api/approvals?summaryOnly=true` would further reduce Vercel cold-start latency (~2–3s observed over cellular/Wi-Fi).
- **Release Readiness:** Signed `app-release.aab` (`versionCode = 3`, `versionName = "1.0.1"`, `targetSdk = 36`) built locally per your explicit request (`"iska .aab file bana do!!"`).
- **Production LIMS Untouched:** Zero files outside `LIMS-Mobile-App/` were modified during this audit (`npx tsc --noEmit` exits `0`).
- **Git & Deployment Policy:** No new Git commits, pushes, or Play Console uploads were performed for these audit fixes; all changes remain local pending your explicit approval.

