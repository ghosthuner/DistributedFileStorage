# Project Progress: Distributed Academic File Sharing System

## Current Stage: Stage 1 — Java DFS HTTP Integration (Completed)

### Completed Tasks
- Inspected `CoordinatorServer.java` and `StorageNodeServer.java` and extracted reusable, thread-safe methods for HTTP integration while preserving port `6000` TCP compatibility (`FileClient`).
- Added `ExecutorService` thread pools to both `CoordinatorServer` (TCP port `6000`) and `StorageNodeServer` (ports `6001`–`6004`) so concurrent requests do not block each other.
- Added thread-safe synchronization around round-robin node selection (`NODE_SELECTION_LOCK`) and pending backup queue operations (`BACKUP_LOCK`).
- Implemented UUID-based collision-resistant storage keys (`<uuid>__<sanitizedOriginalFilename>`) so identical original filenames never overwrite each other.
- Created `CoordinatorHttpApi.java` using `com.sun.net.httpserver.HttpServer` on port `6080` with streaming file upload/download and zero external dependencies:
  - `POST /api/upload` (supports `multipart/form-data` and raw `X-Filename` / `?filename=` streaming)
  - `GET /api/download/{storageKey}` (automatic fallback to Node 4 when primary is offline; returns `X-Original-Node`, `X-Served-From`, `X-Served-Node`, `X-Storage-Key`, `X-Original-Filename` headers)
  - `GET /api/nodes/status` (live `PING`/`PONG` health checks for Nodes 1–4)
  - `GET /api/nodes/files` (structured JSON inventory distinguishing `original` and `backup` copies plus pending backup count)
  - `POST /api/backups/retry` (triggers pending backup processing and returns attempted/completed/remaining counts)
- Updated `start-servers.bat` to verify `CoordinatorHttpApi.class` and report HTTP API port `6080` on startup.

### Modified Files
- `src/main/java/com/dfs/server/CoordinatorServer.java`
- `src/main/java/com/dfs/storage/StorageNodeServer.java`
- `start-servers.bat`

### New Files
- `src/main/java/com/dfs/server/CoordinatorHttpApi.java`
- `PROJECT_PROGRESS.md`

### Build Results
- Compiled all Java sources with `C:\Program Files\Apache NetBeans\jdk\bin\javac.exe --release 27 -encoding UTF-8 -d target\classes`: **Exit code 0** (no errors or warnings).
- Note: `mvn.cmd` from NetBeans hung in the sandbox environment; compilation was verified directly with `javac` targeting `target/classes`.

### Runtime Test Results
Executed live multi-process integration tests (`Node1Server`, `Node2Server`, `Node3Server`, `Node4Server`, `CoordinatorServer`) via Node.js test harness:
1. **Node Status (`GET /api/nodes/status`)**: Verified all 4 nodes report `online: true` via `PING`/`PONG`.
2. **Round-Robin & Unique Keys (`POST /api/upload`)**: Uploaded 4 files with identical name `lecture1.txt`; verified round-robin assignment (`1 -> 2 -> 3 -> 1`), unique UUID storage keys, and Node 4 backup replication.
3. **Structured Inventory (`GET /api/nodes/files`)**: Verified 4 `original` files across Nodes 1–3, 4 `backup` copies on Node 4, and `pendingBackups: 0`.
4. **Original Download & Non-Overwrite (`GET /api/download/{storageKey}`)**: Verified exact content integrity for both `lecture1.txt` files on Node 1, with `X-Served-From: original` and `X-Served-Node: 1`.
5. **Offline Detection & Automatic Backup Fallback**: Stopped `Node1Server`; verified `GET /api/nodes/status` reported Node 1 `online: false`, and `GET /api/download/{storageKey}` automatically recovered from Node 4 with `X-Original-Node: 1`, `X-Served-From: backup`, `X-Served-Node: 4`.
6. **Pending Backup Queue & Retry (`POST /api/backups/retry`)**: Stopped `Node4Server`, uploaded `pending_doc.txt` (`backupStatus: "pending"`), verified `POST /api/backups/retry` returned HTTP `503` while Node 4 was down, restarted `Node4Server`, and verified `POST /api/backups/retry` returned HTTP `200` with `attempted: 1, completed: 1, remaining: 0`.
7. **Legacy TCP Protocol Compatibility (Port 6000)**: Restarted `Node1Server` and sent TCP `LIST` command to `localhost:6000`; verified response returned `10` total stored copies and formatted listing.

### Known Issues
- `FileClient.java` (Swing GUI) was not launched interactively in this headless session, though its underlying port `6000` TCP protocol was verified.
- `StorageNodeServer` does not yet have a `DELETE` command (planned if needed for Teacher file deletion in Stage 2/3, or deletion can be tracked in PostgreSQL).

### Remaining Tasks
- **Stage 2**: PostgreSQL schema & Node.js + Express backend (Auth, Sharing Codes, Upload/Download proxy, Admin APIs). *(Awaiting user approval)*
- **Stage 3**: React + Tailwind CSS frontend (Teacher, Student, Admin portals).
- **Stage 4**: End-to-end full-stack integration and fault-tolerance testing.

---

## Current Stage: Stage 2 — PostgreSQL Database + Node.js/Express Backend (Completed)

### Files Created
- `.gitignore` (excludes `.env`, `backend/.env`, `node_modules/`, `backend/uploads-tmp/`)
- `backend/package.json`
- `backend/.env.example` (placeholder values only)
- `backend/.env` (local configuration; excluded from git, credentials not recorded here)
- `backend/src/config/env.js`
- `backend/src/config/db.js`
- `backend/src/db/migrations/001_init.sql`
- `backend/src/db/migrate.js`
- `backend/src/db/seedAdmin.js`
- `backend/src/utils/sharingCode.js`
- `backend/src/utils/validation.js`
- `backend/src/middleware/auth.js`
- `backend/src/middleware/upload.js`
- `backend/src/middleware/errorHandler.js`
- `backend/src/services/dfsClient.js`
- `backend/src/models/userModel.js`
- `backend/src/models/fileModel.js`
- `backend/src/models/downloadLogModel.js`
- `backend/src/models/statsModel.js`
- `backend/src/controllers/authController.js`
- `backend/src/controllers/teacherController.js`
- `backend/src/controllers/studentController.js`
- `backend/src/controllers/adminController.js`
- `backend/src/routes/auth.js`
- `backend/src/routes/teacher.js`
- `backend/src/routes/student.js`
- `backend/src/routes/admin.js`
- `backend/src/app.js`
- `backend/src/server.js`

### Database Schema (Neon PostgreSQL)
- `schema_migrations`: tracks applied SQL migration files (`filename`, `applied_at`).
- `users`: `id`, `full_name`, `email` (unique), `password_hash`, `role` (`teacher` | `student` | `admin`), `created_at`, `updated_at`.
- `files`: `id`, `teacher_id` (FK -> `users.id`), `storage_key` (unique, from Java DFS), `original_filename`, `file_size`, `mime_type`, `sharing_code` (unique, `DFS-XXXX-XXXX`), `primary_node` (`1..3`), `backup_status`, `created_at`.
- `download_logs`: `id`, `file_id` (FK -> `files.id`), `student_id` (FK -> `users.id`), `served_from` (`original` | `backup`), `served_node` (`1..4`), `downloaded_at`.

### API Endpoints Implemented
- **Health**: `GET /api/health`
- **Auth**: `POST /api/auth/register` (teacher/student only; rejects admin), `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Teacher** (`teacher` role): `GET /api/teacher/files`, `POST /api/teacher/files`
- **Student** (`student` role): `POST /api/student/files/lookup`, `GET /api/student/files/:sharingCode/download`, `GET /api/student/download-history`
- **Admin** (`admin` role): `GET /api/admin/nodes/status`, `GET /api/admin/nodes/files`, `POST /api/admin/backups/retry`, `GET /api/admin/statistics`

### Commands Executed & Build Results
- `mvn clean compile -B` (with NetBeans JDK 27): `BUILD SUCCESS` (10 Java source files compiled).
- `npm --prefix backend install`: installed 171 packages (`express`, `pg`, `bcrypt`, `jsonwebtoken`, `dotenv`, `multer`, `cors`).
- `npm --prefix backend run migrate`: applied `001_init.sql` to Neon PostgreSQL.
- `npm --prefix backend run seed:admin`: seeded initial administrator account (`admin@academicdfs.local`).

### Runtime Test Results (All 12 End-to-End Suites Passed)
1. Java DFS (`6080`), Express (`5001`), and Neon DB `/api/health` verified.
2. Public `admin` registration blocked (`403`).
3. Teacher and Student registrations (`201`) and `bcrypt` password hashing verified.
4. Login validation (`401` invalid password, `200` valid user and seeded admin) verified.
5. Unauthenticated (`401`) and RBAC cross-role (`403`) access restrictions verified.
6. Teacher uploads with identical filenames (`syllabus.pdf` from 2 teachers) stored on Nodes 1 & 2 with distinct sharing codes; invalid `.exe` upload rejected (`400`).
7. Teacher file listing isolation verified.
8. Student sharing-code lookup (`404` invalid, `200` valid) verified.
9. Student downloads streamed from Java DFS with exact byte-for-byte content match and `X-Served-From: original` / `X-Served-Node` headers.
10. Student download history privacy isolation verified.
11. Stopped `Node1Server`: Admin `/api/admin/nodes/status` detected Node 1 offline; Student 2 download automatically fell back to Node 4 (`X-Served-From: backup`, `X-Served-Node: 4`) and logged it in `download_logs`.
12. Stopped `Node4Server`, uploaded file (`backupStatus: "pending"`), verified `POST /api/admin/backups/retry` returned `503` while Node 4 was down, restarted `Node4Server`, verified `200` (`completed: 1, remaining: 0`), and verified `/api/admin/statistics`.

### Known Issues & Limitations
- `DELETE /api/teacher/files/:id` is intentionally omitted in Stage 2 because `StorageNodeServer` does not yet implement a `DELETE` command for safely removing original and Node 4 backup files.
- `multer` 1.x emitted a deprecation notice during `npm install`; upgrading to `multer` 2.x can be done before production deployment.
- `pg` emitted a standard SSL mode deprecation warning regarding `sslmode=require` alias semantics.

### Startup Instructions
1. **PostgreSQL (Neon)**: Configured in `backend/.env` (cloud-hosted, always available).
2. **Java DFS**: Run `start-servers.bat` (launches Nodes 1–4 on `6001`–`6004` and Coordinator on TCP `6000` / HTTP `6080`).
3. **Node.js Backend**: Run `npm --prefix backend start` (starts Express API on port `5001`).

### Remaining Tasks
- **Stage 3**: React + Tailwind CSS frontend (Teacher, Student, Admin portals). *(Awaiting user approval)*
- **Stage 4**: Full-stack end-to-end verification.

---

## Stage 2 Security & Code Audit (Read-Only)

### Audit Summary & Findings

1. **`backend/src/middleware/upload.js` — `fileFilter`** | **Severity: Medium** | **Fix before Stage 3: Recommended**
   - `fileFilter` validates uploaded files solely by `path.extname(file.originalname)` against `ALLOWED_EXTENSIONS`. It does not inspect magic bytes / file signatures, so a renamed executable (e.g., `payload.exe` renamed to `notes.pdf`) would pass validation.

2. **`backend/src/app.js` — `cors()` configuration** | **Severity: Medium** | **Fix before Stage 3: Yes**
   - `app.use(cors())` uses default CORS settings without `exposedHeaders`. When the React frontend fetches `GET /api/student/files/:sharingCode/download`, browser JavaScript cannot read `X-Served-From`, `X-Served-Node`, `X-Original-Node`, or `Content-Disposition` unless they are listed in `exposedHeaders`.

3. **`backend/src/services/dfsClient.js` — `fetchDfs`** | **Severity: Medium** | **Fix before Stage 3: Recommended**
   - `fetch()` calls to `http://localhost:6080` do not configure an `AbortSignal.timeout(...)`. If the Java HTTP server stalls, Node.js requests could hang indefinitely.

4. **`backend/src/controllers/teacherController.js` — `uploadFile`** | **Severity: Medium** | **Fix before Stage 3: No (requires Stage 1 `DELETE` support)**
   - If `dfsClient.uploadFile` succeeds on the Java DFS but `fileModel.createFile` fails in PostgreSQL, the stored file remains orphaned on the DFS nodes because `StorageNodeServer` has no `DELETE` command for rollback.

5. **`backend/src/controllers/authController.js` — `logout` & `backend/src/middleware/auth.js` — `authenticate`** | **Severity: Low** | **Fix before Stage 3: No**
   - `POST /api/auth/logout` is stateless (returns 200 without server-side token revocation), and `authenticate` trusts JWT claims until the 8-hour `expiresIn` window ends without re-querying `users`. Acceptable for stateless JWT, provided the React client discards the token on logout.

6. **`backend/src/models/fileModel.js` — `findByTeacherId`** | **Severity: Low** | **Fix before Stage 3: Optional**
   - Returns internal `storage_key` in `GET /api/teacher/files` JSON. Exposing internal DFS keys to the frontend is unnecessary (though not a secret).

### Verified Controls (No Issues Found)
- **Password Hashing**: `bcrypt` with cost factor `12` in `authController.register` and `seedAdmin.js`.
- **Secrets & Git Hygiene**: `JWT_SECRET`, `DATABASE_URL`, and `ADMIN_PASSWORD` loaded from `backend/.env` via `env.js`; `.gitignore` excludes `.env` and `backend/.env`.
- **Admin Protection**: `authController.register` explicitly rejects `role === 'admin'` with `403`; all `/api/admin/*` routes enforce `authenticate` + `authorize('admin')`.
- **SQL Injection & Migrations**: All SQL queries use `$1, $2, ...` parameterized bindings; `001_init.sql` uses proper FKs, `UNIQUE` constraints, `CHECK` constraints, and `migrate.js` tracks applied migrations transactionally in `schema_migrations`.
- **Streaming & Download Logging**: `studentController.downloadFile` streams via `stream/promises.pipeline`, reads `X-Served-From` / `X-Served-Node` directly from Java DFS headers, and writes `download_logs` only after streaming completes. Student history is strictly scoped to `req.user.id`.

### Missing / Recommended Endpoints for Stage 3
- `DELETE /api/teacher/files/:id` (requires adding `DELETE` to `StorageNodeServer` & `CoordinatorServer` if teacher file deletion is required in Stage 3).
- `GET /api/admin/downloads` (optional paginated download audit log; currently `GET /api/admin/statistics` returns only the 20 most recent downloads).

---

## Stage 2.1: Final Backend Improvements (Completed)

### Changes Made
- **CORS Exposed Headers** (`backend/src/app.js`, `backend/src/config/env.js`): Configured `cors()` with `exposedHeaders: ['X-Served-From', 'X-Served-Node', 'X-Original-Node', 'Content-Disposition']` and configurable `CORS_ORIGIN`.
- **Magic-Byte File Signature Validation** (`backend/src/middleware/upload.js`): Added `validateFileSignature` checking actual file header bytes (`%PDF-`, ZIP `PK\x03\x04` for `.docx`/`.pptx`/`.xlsx`/`.zip`, OLE2 `D0 CF 11 E0` for `.doc`/`.ppt`/`.xls`, PNG/JPEG magic, and rejecting executables `MZ`/`ELF`/`Mach-O` or NUL bytes in text files). Temp files failing validation are deleted immediately with HTTP `400`.
- **Java DFS Request Timeouts** (`backend/src/services/dfsClient.js`, `backend/src/config/env.js`): Added `AbortController` timeouts (`DFS_TIMEOUT_MS=15000`, `DFS_TRANSFER_TIMEOUT_MS=60000`), returning `503` on timeout separately from HTTP errors, and cleaning up download streams on abort/timeout.
- **Hidden Internal Storage Keys** (`backend/src/models/fileModel.js`, `backend/src/controllers/teacherController.js`): Removed `storage_key` from `GET /api/teacher/files` and `POST /api/teacher/files` responses while retaining it internally in PostgreSQL for DFS downloads.
- **Unit Tests** (`backend/test/unit.test.js`, `backend/package.json`): Added `npm --prefix backend test` covering signature validation and DFS timeout `503` handling.

### Test Results
- `mvn clean compile -B`: **BUILD SUCCESS** (10 Java source files).
- `npm --prefix backend test`: **3/3 passed** (valid PDF/DOCX signatures, mismatched/executable rejection, `503` DFS timeout against a hanging mock server).
- End-to-End Integration (`test_stage2_1.mjs` against Neon + Java DFS): **8/8 passed**:
  1. Valid PDF upload (`201`) with `storage_key` omitted.
  2. Valid DOCX upload (`201`).
  3. Mismatched `.exe` renamed to `.pdf` rejected (`400`).
  4. File >50 MB rejected (`413`).
  5. Teacher file listing omits `storage_key`.
  6. CORS `Access-Control-Expose-Headers` verified alongside original-node download (`X-Served-From: original`, `X-Served-Node: 1`).
  7. Node 1 stopped → automatic Node 4 backup fallback (`X-Served-From: backup`, `X-Served-Node: 4`).
  8. Coordinator stopped → `503` returned when DFS unreachable.

### Remaining Known Limitations
- `DELETE /api/teacher/files/:id` remains omitted until `StorageNodeServer` supports `DELETE`.
- `POST /api/auth/logout` is stateless JWT (no server-side token revocation list).
- If Java DFS upload succeeds and the subsequent PostgreSQL `INSERT` fails, the DFS file is not automatically rolled back.

---

## Current Stage: Stage 3 — React + Tailwind CSS Frontend (Completed)

### Files Created & Modified
- `.gitignore` (added `frontend/node_modules/`, `frontend/dist/`, `frontend/.env`)
- `frontend/package.json`, `frontend/.env.example`, `frontend/vite.config.js`, `frontend/tailwind.config.js`, `frontend/postcss.config.js`, `frontend/index.html`
- `frontend/src/index.css`, `frontend/src/main.jsx`, `frontend/src/App.jsx`
- `frontend/src/api/client.js` (centralized Axios client, JWT interceptor, 401 session-expired handler, blob download & CORS-exposed header extraction)
- `frontend/src/utils/format.js` (`formatBytes`, `formatDate`)
- `frontend/src/context/AuthContext.jsx` (persistent auth via `localStorage` + `/api/auth/me` verification on refresh)
- `frontend/src/components/ProtectedRoute.jsx` (role-based route protection)
- `frontend/src/components/Layout.jsx` (shared navigation header, role badge, logout confirmation)
- `frontend/src/pages/LoginPage.jsx`
- `frontend/src/pages/RegisterPage.jsx` (teacher & student roles only; no admin option)
- `frontend/src/pages/TeacherDashboard.jsx` (upload form with extension/50 MB validation, progress bar, sharing code display + copy, uploaded files table without `storage_key`)
- `frontend/src/pages/StudentDashboard.jsx` (sharing code lookup, real file download preserving original filename & reporting `X-Served-From`/`X-Served-Node`, personal download history)
- `frontend/src/pages/AdminDashboard.jsx` (live Nodes 1–4 `PING`/`PONG` status, file distribution distinguishing primary vs backup, pending backup retry control, PostgreSQL + DFS statistics, recent download audit log, 10s auto-refresh with unmount cleanup)

### Verification Status Breakdown
- **Build-tested**: `npm --prefix frontend run build` (`vite build`) — **Passed** (`dist/index.html`, `dist/assets/index-CoqmMykt.css`, `dist/assets/index-BYO31WlP.js`, built in 20.56s).
- **Unit-tested**: `npm --prefix backend test` — **3/3 passed**.
- **Runtime-tested**: `test_stage3.mjs` (running `vite preview` on `4173`, Express on `5001`, Neon PostgreSQL, and Java DFS on `6080` / `6001`–`6004`) — **All 14 integration checks passed**:
  - Production React bundle served on `http://localhost:4173`.
  - Teacher, Student, and Admin registration/login (`201`/`200`).
  - Teacher PDF upload stored in Java DFS with sharing code generated in PostgreSQL.
  - Student sharing-code lookup, real file download with byte-for-byte match, and download history update.
  - Admin node status, file distribution inventory, and backup retry.
  - Role-based protection (`403`) and invalid lookup error (`404`).
- **Not tested**: Interactive browser DOM/UI click-through (form clicks, clipboard copy button, React Router redirects in a live browser session) was not executed in headless browser automation.

### Known Limitations
- `DELETE /api/teacher/files/:id` is not implemented in the backend or Teacher UI because `StorageNodeServer` lacks a `DELETE` command.
- `AdminDashboard` auto-refreshes every 10 seconds while mounted; if Java DFS is stopped, it displays an explicit unavailable banner rather than cached/fake status.

### Remaining Work
- **Stage 4**: Full-stack end-to-end browser & fault-tolerance verification. *(Awaiting user approval)*

---

## Stage 3.1: Frontend Browser Verification (Completed)

### Verification Environment
- React production preview (`http://localhost:4173`), Express backend (`http://localhost:5001`), Neon PostgreSQL, and Java DFS (`6080` / `6001`–`6004`) running simultaneously.
- Verified via live browser automation on desktop (`1280x800`) and mobile (`375x812`) viewports.

### Executed Browser Tests & Results
1. **Authentication & Security**:
   - Login page (`/login`) rendered cleanly with 0 console errors.
   - Registration page (`/register`) exposes only **Student** and **Teacher** roles (no Admin option).
   - Teacher registration (`browser.teacher@academicdfs.local`) and Student registration (`browser.student@academicdfs.local`) succeeded and redirected to `/teacher` and `/student`.
   - Page reload on `/teacher` preserved the authenticated session.
   - Cross-role navigation (`/admin` and `/student` as Teacher; `/teacher` and `/admin` as Student) redirected back to the user's own dashboard.
   - Sign-out (`Sign out` → `Confirm`) redirected to `/login` and blocked subsequent direct navigation to `/teacher`.
2. **Teacher Dashboard**:
   - Uploaded `sample_lecture.pdf` (`116 B`); verified success banner (`Primary Node 1`, `Backup: completed`), generated sharing code (`DFS-XN8Z-94MM`), working **Copy Code** button (`Copied` state), and appearance in **Your Uploaded Documents**.
   - Verified zero horizontal overflow on desktop (`1280x800`) and mobile (`375x812`).
3. **Student Dashboard**:
   - Invalid sharing code (`DFS-0000-0000`) returned `404` and displayed `No file found for that sharing code.`
   - Valid sharing code (`DFS-XN8Z-94MM`) displayed `sample_lecture.pdf` metadata.
   - Downloaded `sample_lecture.pdf`, verified success banner (`served from original storage — Node 1`), and verified **Your Download History** updated.
4. **Admin Dashboard**:
   - Logged in as seeded administrator (`admin@academicdfs.local`) and verified redirect to `/admin`.
   - Verified all 4 storage nodes (Nodes 1–4) displayed with **Online** indicators.
   - Verified Platform Statistics, Distributed File Inventory (`sample_lecture.pdf` on Node 1 Primary and Node 4 Backup), and Recent Download Audit Log.
   - Triggered **Retry Pending Backups** (`200 OK`: `0 completed, 0 remaining (Node 4 online)`).
   - Observed ~11.5s auto-refresh cycle (`Last updated` updated) with no duplicate entries and 0 console errors.
   - Verified zero horizontal overflow on desktop (`1280x800`) and mobile (`375x812`).

### Defects Found & Files Changed
- **Defects found**: None.
- **Files modified**: None (only `PROJECT_PROGRESS.md` updated).

---

## Current Stage: Stage 4 — Full-Stack End-to-End Reliability Verification (Completed)

### Verification Scope & Classification
- **Runtime-tested**: All normal, node-failure, backup-failure, coordinator-failure, and security API flows executed against live Java DFS (`6080` / `6001`–`6004`), Express (`5001`), and Neon PostgreSQL (`test_stage4.mjs`).
- **Database-verified**: Direct PostgreSQL queries verified `files` (`5` rows, unique sharing codes, accurate `primary_node`) and `download_logs` (`4` `original`, `2` `backup` on `served_node = 4`) with no duplicate records.
- **File-content-verified**: SHA-256 hashes of all downloaded files (both original and Node 4 backup fallback) matched uploaded originals byte-for-byte, and `storage/node1..4/` disk files matched API inventory.
- **Browser-tested**: Completed in Stage 3.1 across Login, Register, Teacher, Student, and Admin dashboards (desktop `1280x800` and mobile `375x812`).
- **Not tested**: Live browser UI rendering during the exact moment of Coordinator/Node shutdown (the underlying `503` and `online: false` API payloads consumed by `AdminDashboard` were runtime-tested).

### Reliability & Fault-Tolerance Results
1. **Normal Operation**: All 4 nodes `online: true`; 4 uploads (`report.pdf` x2, `slides.pdf`, `notes.pdf`) distributed round-robin `[1, 2, 3, 1]` with 4 unique sharing codes, 4 Node 4 backups on disk, and 4/4 SHA-256 matches on download.
2. **Primary Node Failure & Recovery (Node 1 & Node 2)**:
   - Stopped Node 1 → Admin status reported Node 1 `online: false` → Student download served from `backup` (`X-Served-From: backup`, `X-Served-Node: 4`) with exact SHA-256 match → Restarted Node 1 → `online: true`.
   - Stopped Node 2 → Student download served from `backup` (`X-Served-From: backup`, `X-Served-Node: 4`) with exact SHA-256 match → Restarted Node 2 → `online: true`.
3. **Backup Node Failure & Recovery (Node 4)**:
   - Stopped Node 4 → Uploaded `backup_test.pdf` (`201`, `originalSaved: true`, `backupSaved: false`, `backupStatus: "pending"`) → Restarted Node 4 → `POST /api/admin/backups/retry` returned `200` (`completed: 1, remaining: 0`) → `storage/node4/` confirmed 5 backup files on disk.
4. **Coordinator Failure & Recovery**:
   - Stopped `CoordinatorServer` while Nodes 1–4 remained running → Express `/api/admin/nodes/status` returned `503`, `/api/admin/statistics` returned `dfs.online: false`, and student download returned `503` → Restarted `CoordinatorServer` → status recovered to `200`.
5. **Security & Access Checks**:
   - Student→Teacher (`403`), Teacher→Admin (`403`), Unauthenticated (`401`), Public Admin Registration (`403`), Invalid Sharing Code (`404`), Magic-Byte Mismatch (`400`).

### Bugs Discovered & Fixes Applied
- None in Stage 4 (0 defects found; all test assertions passed on first execution; test data cleaned up from Neon and `storage/`).

### Remaining Limitations
- `DELETE /api/teacher/files/:id` is not implemented (requires adding `DELETE` to `StorageNodeServer`).
- `POST /api/auth/logout` is stateless JWT (no server-side token revocation list).
- If Java DFS upload succeeds and the subsequent PostgreSQL `INSERT` fails, the DFS file is not automatically rolled back.

### Exact Startup Instructions
1. **Java DFS**: Run `start-servers.bat` (starts Nodes 1–4 on ports `6001`–`6004` and Coordinator on TCP `6000` / HTTP `6080`).
2. **Express Backend**: Run `npm --prefix backend start` (starts API on port `5001`, connected to Neon PostgreSQL via `backend/.env`).
3. **React Frontend**: Run `npm --prefix frontend run dev` (starts Vite dev server on port `5173`, or `npm --prefix frontend run preview` for production build on `4173`).

---

## Deep Audit A: Application Logic Correctness (Audit Only)

### Findings
- **LOGIC-01 (Medium — Real Defect)**: Stale `files.backup_status` in PostgreSQL after backup retry
  - **File & Function**: `backend/src/controllers/adminController.js` (`retryBackups`), `src/main/java/com/dfs/server/CoordinatorServer.java` (`retryPendingBackups`)
  - **Expected**: After `POST /api/admin/backups/retry` completes pending backups on Node 4, `files.backup_status` in PostgreSQL should update from `'pending'` to `'completed'`.
  - **Actual**: `CoordinatorServer.retryPendingBackups()` removes the entry from `pending-backups.txt`, but PostgreSQL `files.backup_status` remains `'pending'` permanently in `GET /api/teacher/files`.
  - **Evidence**: `audit_a.mjs` (`AUDIT-STALE-BACKUP-STATUS`) observed `backup_status === "pending"` after `retryRes.completed === 1`.
  - **Recommended Correction**: Sync `files.backup_status = 'completed'` in PostgreSQL for completed `storage_key`s during `adminController.retryBackups` (or return completed keys from Java DFS).
- **LOGIC-02 (Medium — Real Defect)**: Primary-node upload failure (`backup_only`) is not queued for primary recovery
  - **File & Function**: `src/main/java/com/dfs/server/CoordinatorServer.java` (`uploadFromTempFile`)
  - **Expected**: If the selected primary node is offline during upload while Node 4 succeeds, primary restoration should be queued or an online primary node selected.
  - **Actual**: Returns `backupStatus = "backup_only"` without queuing primary restoration.
  - **Recommended Correction**: Skip offline primary nodes during round-robin or add a primary-recovery queue.
- **LOGIC-03 (Medium — Potential Risk)**: Orphaned DFS files if PostgreSQL `createFile` fails
  - **File & Function**: `backend/src/controllers/teacherController.js` (`uploadFile`)
  - **Expected**: DFS upload should be rolled back if PostgreSQL `INSERT` fails.
  - **Actual**: `StorageNodeServer` lacks `DELETE`, so a DB failure leaves orphaned files on DFS nodes.
- **LOGIC-04 (Low — Potential Risk)**: Non-transactional sharing-code uniqueness check
  - **File & Function**: `backend/src/controllers/teacherController.js` (`generateUniqueSharingCode`), `backend/src/models/fileModel.js` (`createFile`)
  - **Expected**: Retry `INSERT` on PostgreSQL `23505` unique violation.
  - **Actual**: Checks `sharingCodeExists` prior to `INSERT`; a rare concurrent collision would return `500`.
- **LOGIC-05 (Low — Real Design Limitation)**: Stateless JWT logout without server-side revocation
  - **File & Function**: `backend/src/controllers/authController.js` (`logout`), `backend/src/middleware/auth.js` (`authenticate`)
  - **Actual**: Tokens remain valid until `8h` expiry if reused after client-side logout.

### Runtime Verification Summary (`audit_a.mjs`)
- **Auth & RBAC**: Passed — Admin reg blocked (`403`), invalid role (`400`), invalid email (`400`), short password (`400`), duplicate email (`409`), tampered JWT (`401`), unauthenticated (`401`), all 6 cross-role checks (`403`).
- **Concurrent Uploads**: Passed — 6 concurrent uploads produced 6 unique sharing codes and exact 2-2-2 round-robin distribution across Nodes 1–3.
- **Concurrent & Repeated Downloads**: Passed — 3 concurrent downloads (2 from Student 1, 1 from Student 2) produced `download_count = 3`, isolated per-student history (`2` vs `1`), and failed `503` download created `0` logs.
- **Admin Sensitive Data Check**: Passed — No `password_hash` or `JWT_SECRET` in `/api/admin/statistics`.
- **Untested**: True concurrent sharing-code collision (`23505`) and simulated DB failure mid-upload rollback.

### Overall Assessment
Core authentication, RBAC, round-robin distribution, duplicate-filename isolation, automatic Node 4 backup fallback, and download logging behave accurately under both normal and concurrent load. One real state-synchronization defect (`LOGIC-01`: stale PostgreSQL `backup_status` after backup retry) and one edge-case defect (`LOGIC-02`: `backup_only` primary recovery) were identified for future hardening.

---

## DISTRIBUTED SYSTEMS CONCEPT AUDIT

### 1. End-to-End File Data Flow (Verified)
- **Upload**: Browser → Express (`multer` temp file + magic-byte validation) → `dfsClient.uploadFile` (`POST http://localhost:6080/api/upload`, streaming) → `CoordinatorHttpApi` → `CoordinatorServer.uploadFromTempFile` (generates `<uuid>__<filename>`, selects `NODE_PORTS[nextNode]` round-robin) → TCP `UPLOAD` to primary node (`6001`–`6003`) + synchronous TCP `UPLOAD` (`node{n}__{storageKey}`) to Node 4 (`6004`) → PostgreSQL `files` metadata insert.
- **Download**: Browser → Express (`GET /api/student/files/:code/download`) → PostgreSQL `storage_key` lookup → `dfsClient.downloadFile` (`GET http://localhost:6080/api/download/{storageKey}`) → `CoordinatorServer.downloadToTempFile` (queries `LIST` on Nodes 1–4, tries primary node first, automatically falls back to Node 4 if primary fails) → streams file back with `X-Served-From` / `X-Served-Node` headers → PostgreSQL `download_logs` insert.

### 2. Runtime Test Scenarios & Evidence (`audit_b.mjs` + Stage 4)
- **`AUDIT-B-1` (Physical Distribution & SHA-256)**: Uploaded 3 files → placed on Nodes 1, 2, 3 (`[1, 2, 3]`); direct disk reads of `storage/node{1,2,3}/` and `storage/node4/node{1,2,3}__*` confirmed **100% byte-for-byte SHA-256 identity**.
- **`AUDIT-B-2` & Stage 4 (Primary Node Failures — Nodes 1, 2, 3)**: Stopping Node 1, Node 2, or Node 3 individually was detected as `online: false` via `PING`/`PONG`; downloads automatically served from Node 4 (`X-Served-From: backup`, `X-Served-Node: 4`) with exact SHA-256 match.
- **`AUDIT-B-3` (Dual Failure Limit — Node 1 + Node 4 Offline)**: Attempting download returned HTTP `404` (because stateless `findCandidateNodes` discovers files via live `LIST` broadcasts and cannot distinguish "file missing" from "all replicas unreachable").
- **`AUDIT-B-4` (Coordinator Restart & Round-Robin State)**: Uploading before and after restarting `CoordinatorServer` placed both files on Node 1, proving in-memory `nextNode` resets to `0` on restart.
- **`AUDIT-B-5` (Pending Queue Persistence & Retry Idempotency)**: Stopping Node 4 queued uploads to `storage/pending-backups.txt`; restarting `CoordinatorServer` preserved the queue on disk; restarting Node 4 and calling `POST /api/backups/retry` twice completed `2` backups on the first call and `0` on the second (no duplicate backups).
- **Stage 4 (Coordinator Failure)**: Stopping `CoordinatorServer` while Nodes 1–4 remained running caused Express `/api/admin/nodes/status` and `/api/student/files/:code/download` to return `503` and `/api/admin/statistics` to report `dfs.online: false`; restarting `CoordinatorServer` restored `200 OK`.

### 3. Distributed Systems Concept Assessment (10 Concepts)
1. **Distribution of Data**: **Implemented** (`CoordinatorServer.selectNextNodeIndex`, round-robin across Nodes 1–3). *Limitation*: In-memory `nextNode` resets to `0` on Coordinator restart; no capacity/load awareness or file chunking.
2. **Replication**: **Implemented (Synchronous Primary + Backup)** (`CoordinatorServer.uploadFromTempFile` writes to primary and Node 4 before responding, with disk-backed `pending-backups.txt` fallback queue). *Limitation*: Single backup node (replication factor = 2 max); no checksums to detect silent disk corruption.
3. **Fault Tolerance**: **Partially Implemented** (survives any single primary node failure via Node 4 fallback, and survives Node 4 downtime via `pending-backups.txt`). *Limitation*: Coordinator is a single point of failure (SPOF); dual failure (primary + Node 4) loses availability; `backup_only` uploads do not auto-restore primary nodes.
4. **Availability**: **Partially Implemented** (read/write availability maintained during single-node failure, though `backup_only` writes lack primary-restore). *Limitation*: Coordinator crash halts all DFS operations.
5. **Data Consistency**: **Partially Implemented** (original and Node 4 backup copies are byte-for-byte identical; `BACKUP_LOCK` and `NODE_SELECTION_LOCK` prevent race conditions). *Limitation*: `files.backup_status` in PostgreSQL becomes stale after `POST /api/backups/retry` (`LOGIC-01`); no checksum verification for bit-rot; `findCandidateNodes` reports `404` when all replicas are offline.
6. **Concurrency Control**: **Implemented** (`Executors.newCachedThreadPool()` in `CoordinatorServer`, `CoordinatorHttpApi`, and `StorageNodeServer`; `NODE_SELECTION_LOCK` and `BACKUP_LOCK`). *Limitation*: Unbounded cached thread pool under extreme load; no distributed locking across multiple coordinators.
7. **Network Communication**: **Implemented** (real TCP sockets with `DataInputStream`/`DataOutputStream` on `6000`–`6004`, 3s connect / 30s read timeouts, HTTP/1.1 on `6080` with `AbortController` timeouts in `dfsClient.js`). *Limitation*: Hardcoded `localhost` and fixed ports `{6001, 6002, 6003}` / `6004`.
8. **Transparency to Users**: **Implemented** (teachers and students interact with sharing codes and original filenames without knowing which node stores or serves the file; backup fallback is transparent).
9. **Scalability**: **Minimally Implemented** (stateless node discovery and multi-threaded I/O). *Limitation*: Fixed `NODE_PORTS` array requires code edit/recompile to add Node 5+; `findCandidateNodes` broadcasts `LIST` to all 4 nodes on every download ($O(N)$ metadata scan); Coordinator buffers full files in `storage/coordinator-temp/`.
10. **Centralized Coordination & SPOF**: **Present** (`CoordinatorServer` is a centralized single coordinator with no leader election, Raft/Paxos consensus, or standby failover).

### 4. Recommended Improvements (Ranked by Importance)
1. **Sync PostgreSQL `files.backup_status` on backup retry** (`LOGIC-01`).
2. **Dynamic node registration / configuration** instead of hardcoded `NODE_PORTS = {6001, 6002, 6003}` and `localhost`.
3. **Distinguish `503 Service Unavailable` from `404 Not Found`** when primary/backup nodes are offline during `findCandidateNodes`.
4. **Add primary-node recovery queue** for `backup_only` uploads (`LOGIC-02`) and **`DELETE` support** on `StorageNodeServer` for rollback/file deletion (`LOGIC-03`).
5. **Store SHA-256 checksums** per file to detect silent corruption, and **persist `nextNode`** to survive Coordinator restarts.
6. **Coordinator high availability** (active/standby or consensus-backed metadata) to eliminate the central SPOF.

---

## Targeted Fix: LOGIC-01 & LOGIC-02 (Completed)

### Files Modified
- `src/main/java/com/dfs/server/CoordinatorServer.java`
- `src/main/java/com/dfs/server/CoordinatorHttpApi.java`
- `backend/src/models/fileModel.js`
- `backend/src/controllers/adminController.js`

### How Each Defect Was Corrected
1. **LOGIC-01 (Synchronize PostgreSQL `files.backup_status` on Backup Retry)**:
   - `CoordinatorServer.processPendingBackups()` now returns the exact `List<String>` of `storageKey`s confirmed uploaded to Node 4, and `BackupRetryResult` includes `completedStorageKeys` and `restoredPrimaryStorageKeys`.
   - `CoordinatorHttpApi.handleBackupsRetry()` includes those arrays in the internal JSON response to Express.
   - `fileModel.markBackupsCompleted(storageKeys)` executes a parameterized `UPDATE files SET backup_status = 'completed' WHERE storage_key = ANY($1::varchar[]) AND backup_status <> 'completed'`.
   - `adminController.retryBackups()` calls `markBackupsCompleted` for the exact completed keys and strips `completedStorageKeys` from the client-facing JSON response.
2. **LOGIC-02 (Persistent Primary Node Recovery Queue)**:
   - Added `storage/pending-primary-restores.txt` (`nodeNumber\tstorageKey`, guarded by `PRIMARY_RECOVERY_LOCK` and deduplicated).
   - When an upload saves to Node 4 while its assigned primary node is offline (`backup_only`), `CoordinatorServer.uploadFromTempFile()` (and `receiveAndReplicate()`) enqueues the entry in `pending-primary-restores.txt`.
   - `CoordinatorServer.processPendingPrimaryRestores()` runs on Coordinator startup, on a 3-second daemon `ScheduledExecutorService` (whenever `pending-primary-restores.txt` is non-empty), and during `retryPendingBackups()`. It downloads `node{n}__{storageKey}` from Node 4, uploads `storageKey` to the assigned primary node, and removes the entry **only** after primary storage confirms `UPLOAD_SUCCESS`.
   - `fileModel.markPrimaryRestoredCompleted()` + `adminController.getNodesFiles()` / `retryBackups()` reconcile `backup_status` from `'backup_only'` to `'completed'` once both primary and backup copies physically exist.

### Test Commands & Results
- `mvn clean compile -B`: **BUILD SUCCESS** (10 Java source files).
- `npm --prefix backend test`: **3/3 unit tests passed**.
- `test_logic_01_02.mjs` (live Java DFS + Express + Neon PostgreSQL): **All passed**:
  - `LOGIC-01`: Stopped Node 4, uploaded `pending1.pdf` (`backup_status: "pending"`), inserted an unrelated pending row, restarted Node 4, called `POST /api/admin/backups/retry` → `pending1.pdf` updated to `'completed'`, unrelated row stayed `'pending'`, and `storage/node4/node1__*` matched uploaded SHA-256.
  - `LOGIC-02` (Node 1 & Node 2): Stopped Node 1, uploaded `recover_n1.pdf` (`backup_status: "backup_only"`), restarted Coordinator while Node 1 was offline (queue persisted), restarted Node 1 → file auto-restored to `storage/node1/`, SHA-256 matched both Node 4 and original bytes, queue cleared, and PostgreSQL `backup_status` reconciled to `'completed'`. Repeated for Node 2 with SHA-256 match.
- `test_stage4.mjs` (full Stage 4 regression suite): **All 12 reliability, consistency, and security suites passed** after final edits.

### Remaining Limitations
- `DELETE /api/teacher/files/:id` is not implemented (`StorageNodeServer` lacks `DELETE`).
- `POST /api/auth/logout` is stateless JWT (no server-side revocation list).
- Automatic background primary recovery updates PostgreSQL `backup_status` from `'backup_only'` to `'completed'` on the next `GET /api/admin/nodes/files` or `POST /api/admin/backups/retry` call (not via a background DB push from Java).

---

## Targeted Fix 3: Missing File (404) vs. Unavailable Storage (503) (Completed)

### Files Modified
- `src/main/java/com/dfs/server/CoordinatorServer.java` (`findCandidateNodesWithStatus`, `CandidateSearchResult`, `downloadToTempFile`)

### Correction Applied
- Added `findCandidateNodesWithStatus(String fileName)` which tracks `anyNodeUnreachable` when any `getNodeFiles(...)` call throws `IOException` across Nodes 1–3 or Node 4 (`findCandidateNodes` delegates to it).
- In `downloadToTempFile(String storageKey)`, when `candidates.isEmpty()`:
  - If `anyNodeUnreachable` is `true`, returns `DownloadResult(true, false, ...)` so `CoordinatorHttpApi` responds with **HTTP `503 Service Unavailable`** (and Express forwards `503`), rather than `404`.
  - If `anyNodeUnreachable` is `false` (all nodes reachable and file confirmed absent), returns `DownloadResult(false, false, ...)` (**HTTP `404 Not Found`**).

### Test Evidence (`test_all_three_fixes.mjs` + `test_stage4.mjs`)
- `mvn clean compile -B`: **BUILD SUCCESS** (10 Java source files).
- `npm --prefix backend test`: **3/3 unit tests passed**.
- **FIX 1 (`LOGIC-01`)**: Uploaded 2 pending files while Node 4 was down + inserted 1 unrelated pending DB row; after Node 4 restart & `POST /api/admin/backups/retry`, both recovered files updated to `'completed'` in PostgreSQL while the unrelated row remained `'pending'`.
- **FIX 2 (`LOGIC-02`)**: Verified `pending-primary-restores.txt` persistence across Coordinator restart, automatic primary restoration to Node 1 on restart, identical SHA-256 hashes, queue cleanup, and PostgreSQL `backup_status = 'completed'`.
- **FIX 3 (`AUDIT-B-3`) Scenarios A–E**:
  - **A** (Invalid sharing code): **HTTP `404`**.
  - **B** (Valid code, primary & backup online): **HTTP `200`** (`X-Served-From: original`, `X-Served-Node: 1`).
  - **C** (Valid code, Node 1 offline & Node 4 online): **HTTP `200`** (`X-Served-From: backup`, `X-Served-Node: 4`).
  - **D** (Valid code, Node 1 & Node 4 both offline): **HTTP `503`**.
  - **E** (Nodes restored): **HTTP `200`** (`X-Served-From: original`, `X-Served-Node: 1`, SHA-256 match).
- **Stage 4 Regression (`test_stage4.mjs`)**: **All 12 reliability, consistency, and security suites passed** after final edit.

---

## Stage 5: Distributed System Concurrency & Failure Stress Test (Testing Only)

### Test Execution
- Script: `test_stage5_stress.mjs` executed against live Java DFS (`6080` / `6001`–`6004`), Express (`5001`), and Neon PostgreSQL (`runtime-tested`, `database-verified`, `file-content-verified`).

### Results Summary
1. **Test 1 — Concurrent Uploads (18 files, 3 teachers, repeated filenames)**: **PASS**
   - 18/18 returned `201`; 18 unique sharing codes and 18 unique `storage_key`s in PostgreSQL; exact `6-6-6` round-robin across Nodes 1–3; 18 backups on Node 4; 18/18 primary and 18/18 backup SHA-256 hashes matched originals; 0 duplicate DB rows.
2. **Test 2 — Concurrent Downloads (18 valid + 3 invalid across 3 students)**: **PARTIAL / DEFECT OBSERVED (`STRESS-01`)**
   - 18/18 valid downloads returned `200`, `X-Served-From: original`, expected `X-Served-Node`, and exact SHA-256 match; 3/3 invalid downloads returned `404` and created 0 spurious logs.
   - **Defect `STRESS-01` (Low/Medium)**: Immediate query of `download_logs` right after `Promise.all` resolved observed `14/18` (run 1) and `10/18` (run 2), reaching `18/18` after a `1.5s` wait.
   - **Location**: `backend/src/controllers/studentController.js` (`downloadFile`).
   - **Cause**: `await pipeline(dfsResult.stream, res)` ends the HTTP response (`res.end()`) before `await downloadLogModel.createDownloadLog(...)` completes its Neon PostgreSQL insert, creating a brief race window if the client immediately queries `GET /api/student/download-history`.
3. **Test 3 — Concurrent Backup Retries (6 pending + 4 overlapping retries)**: **PASS**
   - 4 simultaneous `POST /api/admin/backups/retry` calls completed `6/6` backups with `0` duplicates on Node 4 (`24` files), `pending-backups.txt` cleared, and all 6 PostgreSQL rows updated to `'completed'`.
4. **Test 4 — Node 1 Failure During Active Downloads**: **PASS**
   - In-flight and post-stop downloads succeeded (`200`) via Node 4 fallback (`X-Served-From: backup`, `X-Served-Node: 4`, SHA-256 verified); Node 1 restart restored `original` Node 1 downloads.
5. **Test 5 — Coordinator Restart During Primary Recovery**: **PASS**
   - 3 entries queued for offline Nodes 1 & 2 survived `CoordinatorServer` restart in `pending-primary-restores.txt`; restarting Nodes 1 & 2 auto-restored all 3 files with identical SHA-256 hashes and cleared the queue.
6. **Test 6 — Node 3 Primary Recovery**: **PASS**
   - Upload assigned to offline Node 3 (`backup_only`) persisted in `pending-primary-restores.txt`; restarting Node 3 auto-restored the file to `storage/node3/` with matching SHA-256, cleared the queue, and reconciled PostgreSQL `backup_status` to `'completed'`.

---

## Targeted Fix: STRESS-01 Download History Consistency (Completed)

### Files Modified
- `backend/src/controllers/studentController.js` (`downloadFile`)
- `backend/test/unit.test.js` (added simulated DB failure termination test)

### Root Cause & Correction
- `downloadFile()` previously called `pipeline(dfsResult.stream, res)` (which called `res.end()` immediately) before `await downloadLogModel.createDownloadLog(...)`.
- Furthermore, setting `Content-Length` allowed HTTP clients (`fetch`) to resolve `res.arrayBuffer()` as soon as `Content-Length` bytes arrived, before `res.end()` ran after the PostgreSQL `INSERT`.
- **Correction**:
  - Removed `Content-Length` on the streamed response so Express/Node.js uses `Transfer-Encoding: chunked`, where the terminating `0\r\n\r\n` chunk is sent only when `res.end()` is called.
  - Changed `pipeline(dfsResult.stream, res)` to `await pipeline(dfsResult.stream, res, { end: false })`.
  - If `pipeline` fails, `dfsResult.cleanup?.()` runs, `createDownloadLog` is skipped, and `res` is passed to `next(streamErr)` (if headers unsent) or `res.destroy(streamErr)`.
  - After `pipeline` completes, `await downloadLogModel.createDownloadLog(...)` executes inside `try / catch`, and `finally` guarantees `res.end()` is called so the HTTP response never hangs even if DB logging fails.

### Test Results (All Executed After Final Edit)
- `npm --prefix backend test`: **4/4 unit tests passed**, including simulated `createDownloadLog` failure verifying HTTP `200` full body delivery and clean response termination without hanging.
- `test_stress_01.mjs` (live Java DFS + Express + Neon PostgreSQL):
  - Single download + immediate `GET /api/student/download-history`: **PASS** (`1/1` immediately).
  - Invalid sharing code (`404`): **PASS** (`0` history records created).
  - **5 rounds × 18 concurrent downloads** (`90` total concurrent downloads) with immediate history check after complete body consumption: **5/5 rounds PASSED** (`19/19`, `37/37`, `55/55`, `73/73`, `91/91`), `0` race conditions, `0` duplicate records, and `100%` SHA-256 match.
- `test_stage4.mjs` (full Stage 4 regression): **All 12 reliability, consistency, and security suites passed**.

### Remaining Limitations
- Because `GET /api/student/files/:sharingCode/download` now uses `Transfer-Encoding: chunked` instead of `Content-Length` to guarantee DB log commit before client completion, downloaders will not see an exact total byte size header during the stream (file size is still shown in lookup metadata).

---

## PURE JAVA DFS END-TO-END VERIFICATION

### Scope & Execution
- Executed `test_pure_java_tcp.mjs` directly against Java `CoordinatorServer` (TCP port `6000`) and `Node1Server`–`Node4Server` (ports `6001`–`6004`) using Java `DataInputStream`/`DataOutputStream` binary framing (`writeUTF`, `writeLong`, `readUTF`, `readLong`) with **zero** Express, HTTP (`6080`), React, or PostgreSQL involvement.

### Pure Java TCP Test Results (Tests 1–7)
1. **Test 1 — Round-Robin Distribution**: **PASS** — 9 sequential TCP `UPLOAD`s (`tcp_t1_0.bin`–`tcp_t1_8.bin`) returned `UPLOAD_SUCCESS` with exact `[1, 2, 3, 1, 2, 3, 1, 2, 3]` placement and 9/9 primary + Node 4 backup SHA-256 equality.
2. **Test 2 — Primary Node Failure & Fallback (Nodes 1, 2, 3)**: **PASS** — Stopping Node 1, Node 2, and Node 3 individually still returned `DOWNLOAD_SUCCESS` via Node 4 fallback with matching SHA-256 hashes; restarting each node restored direct availability.
3. **Test 3 — Node 4 Failure & Pending Backups**: **PASS** — Stopping Node 4 caused 2 TCP uploads (`tcp_p1.bin`, `tcp_p2.bin`) to return `UPLOAD_PARTIAL_SUCCESS` and persist to `storage/pending-backups.txt`. Restarting Node 4 and sending `tcp_trigger.bin` triggered `processPendingBackups()`, cleared `pending-backups.txt`, and wrote matching SHA-256 backups to `storage/node4/`. *(Observed timing note: `receiveAndReplicate` sends `UPLOAD_SUCCESS` before `processPendingBackups()` finishes.)*
4. **Test 4 — Primary Recovery Queue (Nodes 1, 2, 3)**: **PASS** — Uploads while Nodes 1, 2, or 3 were offline returned `UPLOAD_PARTIAL_SUCCESS`, stored backups on Node 4, persisted entries in `storage/pending-primary-restores.txt` (verified surviving Coordinator restart while Node 1 remained offline), and auto-restored all 3 nodes upon restart with matching SHA-256 hashes and queue cleanup.
5. **Test 5 — Coordinator Restart**: **PASS** — Stopping `CoordinatorServer` left Nodes 1–4 alive (all 4 returned `PONG` on `6001`–`6004`); restarting Coordinator preserved file accessibility and queues, and the next upload landed on **Node 1** (`nextNode` resets to `0`).
6. **Test 6 — Missing File vs. Unavailable Storage (TCP `6000`)**:
   - Nonexistent key → `NOT_FOUND`
   - Primary & Backup online → `DOWNLOAD_SUCCESS`
   - Primary offline, Node 4 online → `DOWNLOAD_SUCCESS`
   - Primary & Node 4 BOTH offline → `NOT_FOUND`
7. **Test 7 — Concurrent Java TCP Operations**: **PASS** — 15 simultaneous TCP `UPLOAD`s returned 15/15 `UPLOAD_SUCCESS` with `5-5-5` distribution across Nodes 1–3; 15 simultaneous TCP `DOWNLOAD`s returned 15/15 `DOWNLOAD_SUCCESS` with 15/15 SHA-256 match.

### Pure Java TCP vs. HTTP/Express Interface Differences
- **Missing vs. Unreachable Storage**: HTTP (`6080` / Express `5001`) uses `findCandidateNodesWithStatus` and returns **HTTP `503`** when replicas are unreachable, whereas legacy TCP (`6000`) `handleDownload` still calls `findCandidateNodes` and returns **`NOT_FOUND`**.
- **Filename Collisions**: HTTP `POST /api/upload` generates UUID-prefixed `storageKey`s automatically; raw TCP `UPLOAD` stores the caller-supplied filename directly and can trigger interactive `MULTIPLE` selection on `DOWNLOAD` if the same filename is uploaded to multiple nodes.
- **Backup Retry Trigger**: HTTP exposes `POST /api/backups/retry` for on-demand retry; pure TCP has no `RETRY_BACKUPS` command (retries run on Coordinator startup or after a successful `UPLOAD`).
- **Source Reporting**: HTTP download headers expose `X-Served-From` and `X-Served-Node`; TCP `DOWNLOAD` returns only `DOWNLOAD_SUCCESS` + size + bytes.
