# Distributed Academic File Sharing System (AcademicDFS)

**Academic Project Report**

| Field | Details |
| --- | --- |
| **Project Title** | Distributed Academic File Sharing System (AcademicDFS) |
| **Team Members** | [FILL IN] |
| **Course** | [FILL IN] |
| **Instructor** | [FILL IN] |
| **Date** | [FILL IN] |

---

## Abstract

The Distributed Academic File Sharing System (AcademicDFS) was designed and implemented to provide reliable, role-based document storage and code-based sharing for academic environments. Traditional single-server file sharing applications introduce a single point of failure for stored files and expose users to manual file-management issues such as filename collisions and unmonitored downtime. To address these limitations, AcademicDFS combines a custom multi-threaded Java Distributed File Storage (DFS) cluster with a Node.js and Express REST API, a cloud-hosted Neon PostgreSQL metadata database, and a React web application built with Vite and Tailwind CSS.

The storage layer consists of one coordinator server, three primary storage nodes, and one dedicated backup node. Incoming uploads are assigned across the three primary nodes using a round-robin policy and synchronously replicated to the backup node. When a primary node fails, downloads transparently fall back to the backup node. When either the backup node or a primary node is offline during an upload, persistent disk-backed recovery queues record the pending replication or restoration work for subsequent recovery. Authentication and authorization were enforced using JSON Web Tokens (JWT), bcrypt password hashing, and role-based access control across teacher, student, and administrator roles. End-to-end automated verification confirmed normal upload and download integrity, cross-role sharing, automatic Node 4 failover, primary node restoration, backup retry synchronization, HTTP `404` versus `503` error separation, access control enforcement, file-type validation, oversize rejection, and immediate download history consistency under concurrent load.

---

## Table of Contents

1. [Title Page](#distributed-academic-file-sharing-system-academicdfs)
2. [Abstract](#abstract)
3. [Table of Contents](#table-of-contents)
4. [Introduction](#1-introduction)
5. [Requirements](#2-requirements)
6. [System Architecture and Design Rationale](#3-system-architecture-and-design-rationale)
7. [Implementation](#4-implementation)
8. [REST API Reference](#5-rest-api-reference)
9. [Database Design](#6-database-design)
10. [Security](#7-security)
11. [Testing and Evaluation](#8-testing-and-evaluation)
12. [How to Run Locally and Environment Configuration](#9-how-to-run-locally-and-environment-configuration)
13. [Known Limitations](#10-known-limitations)
14. [Conclusion](#11-conclusion)
15. [Future Work](#12-future-work)
16. [References](#13-references)

---

## 1. Introduction

### 1.1 Problem Statement

Academic institutions require a dependable mechanism for distributing lecture materials, reference documents, and student submissions among teachers and students. Conventional centralized web applications typically store uploaded files on a single local directory. If that storage host or directory becomes unavailable, users lose immediate access to course materials. In addition, basic file servers often suffer from filename collisions when multiple users upload documents with identical names (such as `lecture1.pdf` or `assignment1.pdf`), weak validation of uploaded file contents, and limited visibility for administrators into storage health and replication status.

### 1.2 Objectives

The project was undertaken with the following objectives:

1. **Distributed storage and replication:** Distribute uploaded documents across multiple independent primary storage nodes while maintaining a synchronized backup copy on a dedicated backup node.
2. **Fault tolerance and transparent failover:** Serve downloads automatically from the backup node whenever a primary storage node is offline, without requiring user intervention or knowledge of node locations.
3. **Recovery from transient node outages:** Persist pending backup and primary restoration operations to disk so that temporary node failures can be recovered once nodes return online.
4. **Secure role-based academic workflows:** Provide authenticated portals for teachers, students, and administrators with enforced permissions, content-based upload validation, and random sharing codes.
5. **Operational observability:** Enable administrators to inspect live node health, file distribution across nodes, pending recovery queues, platform statistics, recent download audit logs, and local cluster process status.

### 1.3 Scope

The implemented scope covers a multi-process Java DFS cluster running on localhost TCP ports `6000`–`6004` and HTTP port `6080`, a Node.js/Express REST backend on port `4000` backed by Neon PostgreSQL, and a React single-page application served on port `4001` (development) or `4002` (production preview). The system supports account registration (teacher and student only), login, role-protected dashboards, document upload up to 50 MB, sharing-code lookup and download for both teachers and students, download history tracking, administrator monitoring, backup retry, and local cluster process management. Features outside the implemented scope—such as file deletion, multi-coordinator consensus, and distributed rate limiting—are documented in Section 10.

### 1.4 Justification for a Distributed Design

A distributed storage design was selected over a single-server design to demonstrate core distributed systems properties directly in a working academic platform:

- **Fault isolation:** Separating storage across three primary nodes ensures that a failure on one node affects only the primary copies placed on that node rather than halting access to all files.
- **Redundancy and availability:** Pairing primary nodes with a dedicated backup node allows reads to continue transparently during any single primary node failure.
- **Load spreading:** Round-robin placement distributes incoming files evenly across primary storage nodes instead of accumulating all primary files in one directory.
- **Location transparency:** Users interact exclusively with logical sharing codes (`DFS-XXXX-XXXX`) and original filenames rather than hostnames, ports, or internal node identifiers.

---

## 2. Requirements

### 2.1 Functional Requirements

| Role | Functional Requirements Implemented |
| --- | --- |
| **Teacher** | Register and log in as a teacher; upload supported academic documents up to 50 MB; receive and copy a unique `DFS-XXXX-XXXX` sharing code per upload; view personal uploaded files with download counts; look up and download any shared file (including other teachers' materials or student submissions) by sharing code; view personal download history. |
| **Student** | Register and log in as a student; upload and store personal files with generated sharing codes so they can be shared; view and re-download personal uploaded files; look up and download shared documents by sharing code; observe whether a downloaded file was served from original or backup storage; view personal download history. |
| **Administrator** | Log in using a seeded administrator account (public admin registration is blocked); monitor live `PING`/`PONG` health of Storage Nodes 1–4; inspect distributed file inventory across primary and backup nodes; inspect pending backup and primary recovery queues; trigger pending backup retries; view platform statistics and recent download audit logs; inspect cluster process status and start, stop, or restart backend-managed Java DFS processes. |

### 2.2 Non-Functional Requirements

| Category | Requirement and How It Was Addressed |
| --- | --- |
| **Reliability** | Files uploaded while all nodes are online are written to both a primary node and Node 4. Content integrity during end-to-end tests was verified via SHA-256 comparison. Pending backup and primary restore queues are persisted on disk (`storage/pending-backups.txt` and `storage/pending-primary-restores.txt`). |
| **Availability** | Any single primary node failure is masked by automatic failover to Node 4. Temporary Node 4 outages still allow uploads to succeed on a primary node (`backup_status = 'pending'`), and primary node outages still allow uploads to succeed on Node 4 (`backup_status = 'backup_only'`). Request timeouts prevent backend requests from hanging indefinitely when the coordinator is unreachable. |
| **Security** | Passwords are hashed with `bcrypt` (cost factor 12). Endpoints require signed JWT Bearer tokens and explicit role checks. Uploaded files undergo extension filtering, 50 MB size enforcement, and magic-byte content validation. Internal `storage_key` identifiers are omitted from client upload and list responses. |
| **Performance** | Both `CoordinatorServer` (TCP and HTTP) and `StorageNodeServer` use `ExecutorService` thread pools (`Executors.newCachedThreadPool()`) to process concurrent requests without serializing network I/O. File uploads and downloads are streamed through Express rather than buffered completely in Node.js heap memory. |
| **Usability & Maintainability** | The React frontend enforces responsive role-specific navigation, persists sessions across page reloads via `localStorage` and `/api/auth/me`, and displays clear error messages for invalid sharing codes, offline nodes, and unsupported file types. |

---

## 3. System Architecture and Design Rationale

### 3.1 Architecture Description

AcademicDFS follows a four-tier architecture composed of a React frontend, an Express backend API, a cloud-hosted Neon PostgreSQL database, and a local Java DFS cluster. The browser communicates exclusively with the Express backend over HTTP/JSON and streamed binary downloads. Express authenticates and authorizes each request, stores and retrieves structured metadata in PostgreSQL, and communicates with the Java DFS coordinator over localhost HTTP (`http://localhost:6080`). The coordinator coordinates file placement, replication, node discovery, health checks, and recovery across four independent Java storage node processes over localhost TCP sockets (`6001`–`6004`), storing files in `storage/node1/` through `storage/node4/`. A legacy TCP interface remains active on coordinator port `6000` for compatibility with the desktop `FileClient` utility.

### 3.2 Port Allocation

| Service | Port | Protocol / Notes |
| --- | --- | --- |
| Express Backend API | `4000` | HTTP/REST; default `PORT` in `backend/src/config/env.js` |
| React Frontend (Vite dev) | `4001` | HTTP; configured in `frontend/vite.config.js` and `frontend/package.json` |
| React Frontend (Vite preview) | `4002` | HTTP; configured in `frontend/package.json` |
| Java Coordinator (TCP) | `6000` | Binary TCP (`DataInputStream`/`DataOutputStream`) for `FileClient.java` |
| Java Coordinator (HTTP) | `6080` | HTTP/1.1 via `CoordinatorHttpApi.java` (`com.sun.net.httpserver.HttpServer`) |
| Storage Node 1 (Primary) | `6001` | TCP; `Node1Server.java` storing files in `storage/node1/` |
| Storage Node 2 (Primary) | `6002` | TCP; `Node2Server.java` storing files in `storage/node2/` |
| Storage Node 3 (Primary) | `6003` | TCP; `Node3Server.java` storing files in `storage/node3/` |
| Storage Node 4 (Backup) | `6004` | TCP; `Node4Server.java` storing backup copies in `storage/node4/` |

### 3.3 Design Decisions, Rationale, and Trade-Offs

| Design Decision | Rationale | Accepted Trade-Off |
| --- | --- | --- |
| **Three primary nodes + one backup node** | Provides horizontal separation of primary files across three independent processes while ensuring every uploaded file has a second copy on a distinct backup process (`node{n}__{storageKey}`). Keeps local resource usage manageable for academic deployment. | Replication factor is limited to 2. Node 4 becomes a single backup bottleneck and a single point of failure for redundancy; simultaneous loss of a file's primary node and Node 4 makes the file unavailable (`503`). |
| **Round-robin placement across Nodes 1–3** | Simple, deterministic, lock-protected (`NODE_SELECTION_LOCK`) algorithm that distributes uploads evenly regardless of filename or user role. | The round-robin index (`nextNode`) is held in memory and resets to `0` on coordinator restart. Placement does not consider node disk usage, file size, or load. |
| **HTTP API on port `6080` alongside legacy TCP on port `6000`** | Adding a zero-dependency HTTP server (`com.sun.net.httpserver.HttpServer`) allowed the Node.js backend to stream uploads/downloads, return structured JSON, and expose explicit headers (`X-Served-From`, `X-Served-Node`, `X-Original-Node`) without breaking the existing Java Swing `FileClient` on port `6000`. | Two protocol surfaces must be maintained. Behavior differs slightly between them: HTTP `6080` distinguishes unreachable storage (`503`) from missing files (`404`), whereas legacy TCP `6000` still returns `NOT_FOUND` when all candidate nodes are unreachable. |
| **Chunked transfer encoding on code-based downloads** | In `studentController.downloadFile`, omitting `Content-Length` and piping with `{ end: false }` ensures the terminating HTTP chunk is sent only after `downloadLogModel.createDownloadLog(...)` finishes writing to PostgreSQL. This eliminated the race condition where clients queried download history immediately after receiving file bytes and observed incomplete counts. | Browsers and HTTP clients do not receive a `Content-Length` header for progress bars on code-based downloads (though file size is still provided by the lookup endpoint). |
| **Stateless JWT authentication** | Enables straightforward authentication between the decoupled React SPA and Express API using `Authorization: Bearer <token>` headers without server-side session storage in PostgreSQL. | Logout (`POST /api/auth/logout`) is client-side only; a previously issued token remains valid until its configured expiration (`8h` default). Role or account changes are not revoked mid-token. |
| **Magic-byte upload validation** | Checking only the filename extension allows renamed executables (for example, an `.exe` renamed to `.pdf`) to bypass validation. Inspecting the first 4096 bytes catches executable signatures (`MZ`, `ELF`, Mach-O) and mismatched headers immediately, deleting invalid temporary files before forwarding to DFS. | Magic-byte checks verify only the file prefix, not full internal document structure, and do not substitute for antivirus scanning. |
| **Random `DFS-XXXX-XXXX` sharing codes** | Decouples user-facing file access from internal DFS `storage_key` identifiers and database IDs, allowing teachers and students to share documents easily via short, copyable codes drawn from an unambiguous 32-character alphabet. | Sharing codes act as bearer secrets for authenticated users; without rate limiting on lookup/download endpoints, repeated online guessing would only be bounded by request throughput. |
| **PostgreSQL (Neon) for metadata** | Separates relational metadata (users, ownership, sharing codes, primary node assignment, backup status, and download logs) from raw file bytes stored in the Java DFS. Supports transactional schema migrations, foreign keys, uniqueness constraints, and parameterized queries. | Introduces a split-state boundary between DFS file storage and PostgreSQL metadata: because `StorageNodeServer` has no `DELETE` command, a PostgreSQL `INSERT` failure after a successful DFS upload can leave an orphaned file on disk. |

---

## 4. Implementation

### 4.1 Repository Structure

```text
DistributedFileStorage/
├── package.json                        # Root workspace scripts (dev, build, test)
├── scripts/
│   └── dev.js                          # Starts Express (4000) and Vite (4001) together
├── start-servers.bat                   # Launches Java DFS Nodes 1-4 and Coordinator
├── stop-servers.bat                    # Stops Java DFS processes
├── DOCUMENTATION.md                    # Academic project report
├── src/main/java/com/dfs/              # Java DFS source files
│   ├── DistributedFileStorage.java
│   ├── client/FileClient.java
│   ├── server/
│   │   ├── CoordinatorServer.java      # Round-robin, replication, recovery queues
│   │   ├── CoordinatorHttpApi.java     # Zero-dependency HTTP API on port 6080
│   │   └── FileServer.java
│   └── storage/
│       ├── StorageNodeServer.java      # Multi-threaded TCP node server
│       ├── Node1Server.java
│       ├── Node2Server.java
│       ├── Node3Server.java
│       └── Node4Server.java
├── backend/                            # Node.js + Express backend
│   ├── package.json
│   ├── .env.example
│   ├── test/unit.test.js               # Automated unit tests
│   └── src/
│       ├── app.js                      # Express app, CORS, route mounts, error handler
│       ├── server.js
│       ├── config/                     # db.js, env.js
│       ├── db/                         # migrate.js, seedAdmin.js, migrations/001_init.sql
│       ├── middleware/                 # auth.js, upload.js, errorHandler.js
│       ├── models/                     # userModel, fileModel, downloadLogModel, statsModel
│       ├── services/                   # dfsClient.js, clusterManager.js, fileUploadService.js
│       ├── controllers/                # auth, teacher, student, admin controllers
│       ├── routes/                     # auth.js, teacher.js, student.js, admin.js
│       └── utils/                      # sharingCode.js, validation.js
└── frontend/                           # React 18 + Vite + Tailwind CSS
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── main.jsx
        ├── index.css
        ├── api/client.js               # Axios client, JWT interceptor, header extraction
        ├── context/AuthContext.jsx     # Auth state persisted via localStorage
        ├── components/                 # Layout.jsx, ProtectedRoute.jsx
        ├── utils/format.js
        └── pages/
            ├── LoginPage.jsx
            ├── RegisterPage.jsx
            ├── TeacherDashboard.jsx
            ├── StudentDashboard.jsx
            └── AdminDashboard.jsx
```

### 4.2 Major Engineering Problems Identified and Solutions Applied

During development and reliability testing, several concrete engineering issues were discovered and resolved:

1. **Filename collisions and single-threaded socket handling:**
   The initial storage layer could overwrite files when multiple users uploaded identical filenames and risked blocking concurrent clients. `CoordinatorServer` and `StorageNodeServer` were updated to run concurrent thread pools, synchronize round-robin selection and queue access with dedicated locks (`NODE_SELECTION_LOCK`, `BACKUP_LOCK`, `PRIMARY_RECOVERY_LOCK`), and prefix stored files with UUIDs (`<uuid>__<sanitizedOriginalFilename>`).

2. **Hidden DFS source headers and missing upload/timeout safeguards:**
   Browser clients could not inspect `X-Served-From`, `X-Served-Node`, or `X-Original-Node` across origins, uploads checked only file extensions, and stalled Java DFS calls could hang Node.js requests indefinitely. These gaps were resolved by configuring `exposedHeaders` in Express CORS settings, adding magic-byte header validation in `backend/src/middleware/upload.js`, enforcing `AbortController` timeouts in `backend/src/services/dfsClient.js` (`15000 ms` control timeout, `60000 ms` transfer timeout returning HTTP `503`), and omitting internal `storage_key` fields from client-facing upload and list responses.

3. **Stale PostgreSQL backup status after retry:**
   When Node 4 recovered and pending backups were completed on disk, `CoordinatorServer` cleared its queue file (`storage/pending-backups.txt`), but PostgreSQL `files.backup_status` remained `'pending'`. The coordinator HTTP retry response was extended to return `completedStorageKeys` and `restoredPrimaryStorageKeys`, and `adminController.retryBackups()` now invokes `fileModel.markBackupsCompleted()` and `fileModel.markPrimaryRestoredCompleted()` to synchronize database state while stripping internal storage keys from the public response.

4. **Unrecovered primary copies after primary node outage during upload:**
   When a file was assigned to an offline primary node while Node 4 was online, the upload succeeded with `backup_status = 'backup_only'` but had no mechanism to restore the primary copy later. A persistent queue file (`storage/pending-primary-restores.txt`) was implemented, guarded by `PRIMARY_RECOVERY_LOCK`. `CoordinatorServer` runs `processPendingPrimaryRestores()` on startup, on a 3-second scheduled background task whenever the queue is non-empty, and during backup retries. Once both primary and backup copies are confirmed present on `GET /api/admin/nodes/files` or `POST /api/admin/backups/retry`, PostgreSQL updates `backup_status` from `'backup_only'` to `'completed'`.

5. **Conflation of missing files (`404`) and unreachable storage (`503`):**
   When both a file's primary node and Node 4 were offline, the coordinator previously could not distinguish an absent file from an unreachable replica and returned `404`. `findCandidateNodesWithStatus()` was added in `CoordinatorServer.java` to track whether any node query failed with an `IOException`. If no candidates are found and at least one node was unreachable, `CoordinatorHttpApi` returns HTTP `503 Service Unavailable`, which Express forwards to the client; HTTP `404 Not Found` is reserved for files confirmed absent across all reachable nodes.

6. **Download history race condition under concurrent requests:**
   In `studentController.downloadFile()`, piping with automatic response termination (`pipeline(dfsResult.stream, res)`) finished sending the response body before the asynchronous PostgreSQL `INSERT` into `download_logs` completed. Clients that immediately queried `GET /api/student/download-history` observed fewer entries than completed downloads. The controller was updated to omit `Content-Length` (enabling `Transfer-Encoding: chunked`), pass `{ end: false }` to `pipeline()`, execute `downloadLogModel.createDownloadLog()` in a `try/catch` block after streaming completes, and guarantee `res.end()` in `finally` so responses still terminate cleanly if logging fails.

7. **Cross-role file sharing and local cluster management:**
   To support student file sharing and teacher retrieval of student or peer files, `routes/student.js` gained personal file upload/list/download routes (`/my-files`), and `routes/teacher.js` mounted `lookupFile`, `downloadFile`, and `getDownloadHistory`. Additionally, `backend/src/services/clusterManager.js` and `/api/admin/cluster/*` routes were introduced to let administrators start, stop, and restart backend-managed Java DFS processes from the web dashboard, alongside `scripts/dev.js` (`npm run dev`) for launching Express and Vite together in one terminal.

---

## 5. REST API Reference

All routes are served by the Express backend on `http://localhost:4000` and were verified directly against `backend/src/app.js` and `backend/src/routes/*.js`.

### 5.1 Health and Authentication

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Verifies API health and PostgreSQL connectivity (`SELECT 1`) |
| `POST` | `/api/auth/register` | Public | Registers a `teacher` or `student` account (`admin` rejected with `403`) |
| `POST` | `/api/auth/login` | Public | Authenticates credentials and returns a signed JWT |
| `POST` | `/api/auth/logout` | Public | Stateless logout acknowledgment instructing the client to discard its JWT |
| `GET` | `/api/auth/me` | JWT | Returns the authenticated user's profile from PostgreSQL |

### 5.2 Teacher Routes (`/api/teacher` — Requires `teacher` Role)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/teacher/files` | Lists files owned by the authenticated teacher with download counts |
| `POST` | `/api/teacher/files` | Uploads a validated document to Java DFS and generates a sharing code |
| `POST` | `/api/teacher/files/lookup` | Looks up any shared file by sharing code |
| `GET` | `/api/teacher/files/:sharingCode/download` | Streams a shared file by code and logs the download |
| `GET` | `/api/teacher/download-history` | Returns the teacher's download history |

### 5.3 Student Routes (`/api/student` — Requires `student` Role)

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/student/files/lookup` | Looks up a shared file by sharing code |
| `GET` | `/api/student/files/:sharingCode/download` | Streams a shared file by code and logs the download |
| `GET` | `/api/student/download-history` | Returns the student's download history |
| `GET` | `/api/student/my-files` | Lists personal files uploaded by the student |
| `POST` | `/api/student/my-files` | Uploads a personal document to Java DFS and generates a sharing code |
| `GET` | `/api/student/my-files/:fileId/download` | Streams one of the student's own uploaded files (not logged in `download_logs`) |

### 5.4 Administrator Routes (`/api/admin` — Requires `admin` Role)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/admin/nodes/status` | Live `PING`/`PONG` health status for Storage Nodes 1–4 |
| `GET` | `/api/admin/nodes/files` | File inventory across primary and backup nodes (also reconciles `backup_only` rows when both copies exist) |
| `POST` | `/api/admin/backups/retry` | Triggers pending Node 4 backup retry and synchronizes completed statuses in PostgreSQL |
| `GET` | `/api/admin/statistics` | Returns PostgreSQL statistics, recent downloads, and DFS summary |
| `GET` | `/api/admin/queues` | Returns snapshots of pending backups and pending primary recovery queues |
| `GET` | `/api/admin/cluster/status` | Returns process status, PIDs, and management mode (`backend-managed` vs `externally managed`) |
| `POST` | `/api/admin/cluster/nodes/start-all` | Starts all storage nodes (Nodes 1–4) |
| `POST` | `/api/admin/cluster/nodes/stop-all` | Stops all backend-managed storage nodes |
| `POST` | `/api/admin/cluster/nodes/:nodeId/start` | Starts a specific storage node |
| `POST` | `/api/admin/cluster/nodes/:nodeId/stop` | Stops a backend-managed storage node |
| `POST` | `/api/admin/cluster/nodes/:nodeId/restart` | Restarts a backend-managed storage node |
| `POST` | `/api/admin/cluster/coordinator/restart` | Restarts the coordinator process if backend-managed |

---

## 6. Database Design

### 6.1 Schema Overview (`backend/src/db/migrations/001_init.sql`)

| Table | Columns and Constraints |
| --- | --- |
| `schema_migrations` | `filename` (tracked applied migration), `applied_at` (managed by `backend/src/db/migrate.js`) |
| `users` | `id SERIAL PRIMARY KEY`, `full_name VARCHAR(150) NOT NULL`, `email VARCHAR(255) NOT NULL UNIQUE`, `password_hash VARCHAR(255) NOT NULL`, `role VARCHAR(20) NOT NULL CHECK (role IN ('teacher', 'student', 'admin'))`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL` |
| `files` | `id SERIAL PRIMARY KEY`, `teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `storage_key VARCHAR(255) NOT NULL UNIQUE`, `original_filename VARCHAR(255) NOT NULL`, `file_size BIGINT NOT NULL CHECK (file_size >= 0)`, `mime_type VARCHAR(150) NOT NULL`, `sharing_code VARCHAR(32) NOT NULL UNIQUE`, `primary_node SMALLINT NOT NULL CHECK (primary_node BETWEEN 1 AND 3)`, `backup_status VARCHAR(30) NOT NULL`, `created_at TIMESTAMPTZ NOT NULL` |
| `download_logs` | `id SERIAL PRIMARY KEY`, `file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE`, `student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `served_from VARCHAR(20) NOT NULL CHECK (served_from IN ('original', 'backup'))`, `served_node SMALLINT NOT NULL CHECK (served_node BETWEEN 1 AND 4)`, `downloaded_at TIMESTAMPTZ NOT NULL` |

Indexes were created on `users(role)`, `files(teacher_id)`, `files(sharing_code)`, `download_logs(student_id)`, `download_logs(file_id)`, and `download_logs(downloaded_at DESC)`.

### 6.2 `backup_status` Values

At the application layer, `files.backup_status` takes three operational values:

- **`completed`**: Both the assigned primary node copy and the Node 4 backup copy exist.
- **`pending`**: The primary node copy was saved, but Node 4 was unreachable during upload; the file is queued in `storage/pending-backups.txt`.
- **`backup_only`**: The assigned primary node was unreachable during upload, so the file was saved only on Node 4; the file is queued in `storage/pending-primary-restores.txt`.

Notably, `001_init.sql` defines `backup_status VARCHAR(30) NOT NULL` **without** a PostgreSQL `CHECK` constraint enforcing those values at the database level.

### 6.3 Column Naming Note: `files.teacher_id` and `download_logs.student_id`

Because student file uploads and teacher code-based downloads were added after the initial schema migration, two column names no longer match their full runtime semantics:

- `files.teacher_id` stores the uploading user's `users.id` for **both** teachers and students (`studentController.uploadMyStoredFile` calls `uploadDocumentForOwner(req.user.id, req.file)`).
- `download_logs.student_id` stores the downloading user's `users.id` for **both** students and teachers (`backend/src/routes/teacher.js` reuses `studentController.downloadFile` and `studentController.getDownloadHistory`).

Renaming them is recommended for long-term clarity. A forward migration would be:

```sql
ALTER TABLE files RENAME COLUMN teacher_id TO owner_id;
ALTER TABLE download_logs RENAME COLUMN student_id TO downloader_id;
ALTER INDEX idx_files_teacher_id RENAME TO idx_files_owner_id;
ALTER INDEX idx_download_logs_student_id RENAME TO idx_download_logs_downloader_id;
```

The corresponding queries in `backend/src/models/fileModel.js`, `backend/src/models/downloadLogModel.js`, `backend/src/models/statsModel.js`, and response formatting in `backend/src/services/fileUploadService.js` would need to be updated in the same change.

---

## 7. Security

### 7.1 Implemented Controls

- **Authentication:** `backend/src/middleware/auth.js` extracts `Authorization: Bearer <token>` and verifies signatures with `jsonwebtoken` against `JWT_SECRET` from `backend/.env`. Invalid, missing, or expired tokens return HTTP `401`.
- **Password hashing:** Both `authController.register` and `seedAdmin.js` hash passwords with `bcrypt` using a cost factor of `12`. Plaintext passwords are never stored or returned.
- **Role-based access control (RBAC):** `authorize(...allowedRoles)` guards every `/api/teacher/*`, `/api/student/*`, and `/api/admin/*` router, returning HTTP `403` for cross-role requests. Public registration (`POST /api/auth/register`) explicitly blocks `role === 'admin'` with HTTP `403`.
- **Upload validation:** `backend/src/middleware/upload.js` enforces a 50 MB limit (`413` via `errorHandler.js`), an allowlist of 14 extensions (`.pdf`, `.doc`, `.docx`, `.ppt`, `.pptx`, `.xls`, `.xlsx`, `.txt`, `.md`, `.csv`, `.zip`, `.png`, `.jpg`, `.jpeg`), and magic-byte inspection over the first 4096 bytes. Executable headers (`MZ`, `ELF`, Mach-O) are explicitly rejected, and files failing validation are immediately unlinked from `backend/uploads-tmp/`.
- **Parameterized SQL and data exposure:** Database queries use PostgreSQL `$1, $2, ...` placeholders. `storage_key` is kept in PostgreSQL and excluded from client-facing upload and file-listing responses.
- **Sharing-code generation and guessability:** `backend/src/utils/sharingCode.js` generates codes in the format `DFS-XXXX-XXXX` using `crypto.randomBytes(8)` mapped modulo `32` onto the unambiguous 32-character alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (excluding `0`, `1`, `I`, and `O`). Because `32` divides `256` evenly, there is no modulo bias. Each code carries $32^8 = 2^{40} = 1{,}099{,}511{,}627{,}776$ possible values (40 bits of entropy, roughly 1.1 trillion combinations).

### 7.2 Security Gaps and Unprotected Surfaces

The following areas are **not** protected in the current implementation:

1. **No rate limiting:** Neither `/api/auth/login`, `/api/auth/register`, nor `/files/lookup` / `/files/:sharingCode/download` enforce request rate limiting, leaving authentication and sharing codes exposed to automated online guessing.
2. **Stateless JWT revocation:** `POST /api/auth/logout` does not revoke tokens server-side; stolen tokens remain usable until the `8h` expiration elapses.
3. **Unauthenticated Java DFS internal ports:** Ports `6000`–`6004` and `6080` rely on localhost binding only and perform no authentication or TLS encryption.
4. **No full-content malware scanning:** Magic-byte validation checks only the first 4096 bytes; malicious payloads embedded inside valid container formats (such as macros in `.docx` or scripts inside `.zip`) are not scanned.
5. **No explicit `sharing_code` format validation or per-user authorization:** Any authenticated teacher or student who possesses a valid sharing code can look up and download the corresponding file. There is no expiration timestamp, download quota, or share revocation mechanism.
6. **Non-transactional sharing-code collision handling:** `uploadDocumentForOwner` checks `sharingCodeExists` before `INSERT`, rather than retrying on PostgreSQL unique-violation error `23505`.
7. **Default permissive CORS fallback:** In `backend/src/config/env.js`, `corsOrigin` defaults to `true` (reflecting the request `Origin` header) if `CORS_ORIGIN` is not set in `backend/.env`.

---

## 8. Testing and Evaluation

### 8.1 Backend Unit Tests

The automated unit test suite (`npm --prefix backend test`, running `node --test test/*.test.js`) was executed against the current codebase with all **7/7 tests passing** (duration `1235.8 ms`):

- `Admin cluster & queue routes enforce 401 and 403` — **PASS**
- `clusterManager rejects invalid node IDs and prevents duplicate starts & external kills` — **PASS**
- `clusterManager handles start-all, stop-all, coordinator restart, failed startup, timeout, and concurrent ops` — **PASS**
- `validateFileSignature accepts valid PDF and DOCX magic bytes` — **PASS**
- `validateFileSignature rejects mismatched extension/content and executables` — **PASS**
- `dfsClient returns 503 timeout error when Java DFS hangs` — **PASS** *(requires loopback socket access; failed with `fetch failed` inside the restricted sandbox, passed outside the sandbox)*
- `studentController.downloadFile terminates HTTP response when downloadLog INSERT fails` — **PASS**

### 8.2 Live End-to-End and Failover Test Results

A live full-stack test harness (`verify_report.mjs`) was executed against freshly started Java DFS processes (`Node1Server`–`Node4Server`, `CoordinatorServer`), the Express backend (`http://localhost:4000`), and the live Neon PostgreSQL database. All test records and temporary disk files were cleaned up after execution. Every result below reflects the actual output recorded from that run.

| ID | Scenario | Steps | Expected Result | Actual Result | Pass / Fail |
| --- | --- | --- | --- | --- | --- |
| **TC-01** | Upload & download happy path | Register teacher and student; teacher uploads valid PDF; student looks up and downloads by sharing code; compare SHA-256. | `201` upload, `200` lookup, `200` download from primary node, SHA-256 match. | Upload `201` (Node `1`, `backup=completed`), lookup `200`, download `200`, `X-Served-From: original`, `X-Served-Node: 1`, `sha256Match=true`, `Transfer-Encoding: chunked`. | **PASS** |
| **TC-02** | Student upload & teacher download by code | Student uploads `assignment1.pdf` via `/api/student/my-files`; teacher looks up and downloads via `/api/teacher/files/*`. | `201` upload, `200` lookup, `200` download, SHA-256 match. | Upload `201` (Node `2`), teacher lookup `200`, teacher download `200`, `X-Served-From: original`, `X-Served-Node: 2`, `sha256Match=true`. | **PASS** |
| **TC-03** | Primary node failure with failover to Node 4 | Stop `Node1Server`; student downloads TC-01 file using the same sharing code. | `200` download served transparently from backup Node `4`, SHA-256 match. | Download `200`, `X-Served-From: backup`, `X-Served-Node: 4`, `X-Original-Node: 1`, `sha256Match=true`. | **PASS** |
| **TC-04** | Primary recovery after restart | With `Node1Server` offline, upload until round-robin assigns Node `1`; restart `Node1Server`; wait for scheduled restore; call `/api/admin/nodes/files`; inspect disk and DB. | Initial `backup_only`; file auto-restored to `storage/node1/` with matching SHA-256; DB reconciled to `completed`. | `initialStatus=backup_only`, `assignedNode=1`, `restoredOnDisk=true`, `diskSha256Match=true`, `dbStatusAfterReconcile=completed`. | **PASS** |
| **TC-05** | Backup Node 4 failure & retry | Stop `Node4Server`; teacher uploads `pending_backup.pdf`; call retry while Node `4` down; restart `Node4Server`; call retry again; check DB. | Initial `pending`; retry `503` while Node `4` offline; retry `200` with `completed >= 1` when online; DB updated to `completed`. | `initialStatus=pending`, retry while down `503`, retry when up `200` (`completed=1`, `remaining=0`), `dbStatus=completed`. | **PASS** |
| **TC-06** | Missing file (`404`) vs unreachable storage (`503`) | Request nonexistent code `DFS-0000-0000`; then stop both `Node1Server` and `Node4Server` and request the valid TC-01 code. | `404` for nonexistent code; `503` when both primary and backup are offline. | `invalidCode=404`, `dualOffline=503`. | **PASS** |
| **TC-07** | Authentication & RBAC violations | Call `/api/admin/nodes/status` without token, as student, and as teacher; call `/api/teacher/files` as student; attempt public `admin` registration. | `401` unauthenticated; `403` for all cross-role and admin registration attempts. | `noAuth=401`, `s->admin=403`, `s->teacher=403`, `t->admin=403`, `regAdmin=403`. | **PASS** |
| **TC-08** | Invalid file type & spoofed magic bytes | Upload an `MZ`-header payload renamed to `spoofed.pdf`, and a file named `payload.exe`. | `400` for both uploads. | `spoofedPdf=400` (`File content does not match the claimed .pdf file format.`), `exeExt=400`. | **PASS** |
| **TC-09** | Oversize file upload (>50 MB) | Upload a 50 MB + 1 KB PDF buffer via `/api/teacher/files`. | `413 Payload Too Large`. | `413` (`File exceeds maximum allowed size of 50 MB.`). | **PASS** |
| **TC-10** | Download history race condition (5 concurrent) | Record current student history count; execute 5 concurrent downloads of the TC-01 file; immediately call `/api/student/download-history`. | `5/5` return `200` and history count increases by `5` immediately. | `all200=true`, `before=2`, `afterImmediate=7`, `delta=5`. | **PASS** |

*Observed runtime warning:* Node's `pg` client emitted a standard SSL mode deprecation warning noting that `sslmode=require` is currently treated as an alias for `verify-full` and suggesting `sslmode=verify-full` explicitly ahead of `pg-connection-string` v3.0.0.

---

## 9. How to Run Locally and Environment Configuration

### 9.1 Local Startup and Shutdown

1. Start the Java DFS cluster (if not starting it from `/admin`):

```cmd
start-servers.bat
```

2. Start the Express backend (`4000`) and Vite dev server (`4001`) together from the project root:

```cmd
npm run dev
```

3. Open `http://localhost:4001` in a browser. Pressing `Ctrl + C` in the terminal stops Express and Vite.

4. To stop the Java DFS cluster:

```cmd
stop-servers.bat
```

*(In PowerShell, run `.\stop-servers.bat`.)*

### 9.2 Workspace Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Runs Express backend (`4000`) and Vite dev server (`4001`) via `scripts/dev.js` |
| `npm run build` | Builds the production React bundle (`frontend/dist`) |
| `npm test` | Runs backend unit tests (`node --test test/*.test.js`) |
| `npm --prefix backend run migrate` | Applies PostgreSQL migrations (`001_init.sql`) |
| `npm --prefix backend run seed:admin` | Seeds the initial administrator account (`admin@academicdfs.local`) |

### 9.3 Environment Configuration (`backend/.env`)

| Variable | Required | Default (`backend/src/config/env.js`) | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | Neon PostgreSQL connection string |
| `JWT_SECRET` | Yes | — | Secret used to sign and verify JWT tokens |
| `PORT` | No | `4000` | Express server port |
| `JWT_EXPIRES_IN` | No | `8h` | JWT expiration duration |
| `DFS_API_URL` | No | `http://localhost:6080` | Base URL for `CoordinatorHttpApi` |
| `DFS_TIMEOUT_MS` | No | `15000` | Timeout for DFS metadata/status requests |
| `DFS_TRANSFER_TIMEOUT_MS` | No | `60000` | Timeout for DFS file transfers and retries |
| `JAVA_BIN` | No | `C:\Program Files\Apache NetBeans\jdk\bin\java.exe` | Java executable path used by `clusterManager.js` |
| `CORS_ORIGIN` | No | `true` | Allowed CORS origin |
| `ADMIN_EMAIL` | No | `admin@academicdfs.local` | Seeded administrator email |
| `ADMIN_PASSWORD` | No | `""` | Seeded administrator password |
| `ADMIN_FULL_NAME` | No | `System Administrator` | Seeded administrator display name |

---

## 10. Known Limitations

1. **Node 4 single backup bottleneck and dual-failure unavailability:** All backup copies are written synchronously to a single process (`Node4Server`). Node 4 is a throughput bottleneck during concurrent uploads, and losing both a file's primary node and Node 4 simultaneously causes HTTP `503`.
2. **Centralized coordinator single point of failure:** `CoordinatorServer` is a single coordinator instance with no standby failover or consensus protocol; stopping it halts all DFS operations. Its round-robin index (`nextNode`) also resets to `0` on restart.
3. **No stored checksums or silent-corruption detection:** Files are stored and served as raw bytes without persisted SHA-256 checksums in PostgreSQL or on storage nodes, so silent disk corruption (bit-rot) cannot be detected automatically during reads.
4. **No `DELETE` command in `StorageNodeServer`:** File deletion endpoints and automatic DFS rollback when a PostgreSQL `INSERT` fails after a DFS upload are not implemented.
5. **No SQL `CHECK` constraint on `files.backup_status`:** Valid values (`completed`, `pending`, `backup_only`) are maintained by application logic rather than enforced in `001_init.sql`.
6. **In-memory PID tracking in `clusterManager.js`:** Restarting `npm run dev` clears the backend's in-memory child-process map, causing previously spawned Java DFS processes to appear as externally managed with Stop/Restart controls disabled until stopped manually via `stop-servers.bat`.
7. **Legacy TCP vs HTTP error semantics:** Pure TCP downloads on port `6000` return `NOT_FOUND` when both primary and backup nodes are offline, whereas HTTP `6080` returns `503`.
8. **Chunked downloads omit `Content-Length`:** Code-based downloads intentionally use `Transfer-Encoding: chunked` so `download_logs` commits before response completion, preventing progress bars from displaying total byte size.
9. **Delayed DB reconciliation for automatic primary recovery:** Primary restoration occurs automatically on disk via Java's background scheduler, but PostgreSQL updates `backup_status` from `'backup_only'` to `'completed'` only on a subsequent `GET /api/admin/nodes/files` or `POST /api/admin/backups/retry` call.
10. **Personal student downloads are not logged:** `studentController.downloadMyStoredFile()` streams a student's own file without writing a `download_logs` record.
11. **Legacy column naming and `pg` SSL warning:** `files.teacher_id` and `download_logs.student_id` hold IDs for both teachers and students, and `backend/.env` triggers a `pg` SSL mode deprecation warning regarding `sslmode=require`.
12. **Outdated dependency warning:** `backend/package.json` uses `multer` `^1.4.5-lts.1` (1.x branch).

---

## 11. Conclusion

AcademicDFS demonstrates how a custom multi-threaded Java distributed file storage cluster can be integrated into a modern full-stack web application to satisfy practical academic file-sharing requirements. The completed system distributes documents across three primary storage nodes with synchronous backup replication to a fourth node, handles primary node failures transparently via backup failover, recovers from both backup and primary node outages through persistent disk-backed queues, and protects user workflows with JWT authentication, bcrypt hashing, role-based access control, and magic-byte upload validation. Live end-to-end verification confirmed that all ten evaluated scenarios—covering normal operations, cross-role sharing, failover, recovery, error semantics, security enforcement, file validation, and concurrent download history consistency—passed against the running system.

---

## 12. Future Work

1. **Multi-backup or peer-replicated storage:** Replicate files across at least two backup nodes (or peer primary nodes) to remove Node 4 as a single backup bottleneck.
2. **Persisted checksums and integrity verification:** Compute and store SHA-256 checksums on upload and verify them during download and recovery to detect silent disk corruption.
3. **`DELETE` support and upload rollback:** Add a `DELETE` protocol command to `StorageNodeServer` and `CoordinatorServer` to support user file deletion and automatic rollback if PostgreSQL metadata insertion fails.
4. **Coordinator high availability and dynamic node registration:** Replace the fixed `NODE_PORTS` array and single coordinator with dynamic node registration and an active/standby coordinator design.
5. **Schema cleanup and database constraints:** Rename `files.teacher_id` to `owner_id` and `download_logs.student_id` to `downloader_id`, add a `CHECK` constraint for `files.backup_status`, and handle PostgreSQL unique-violation retries (`23505`) for sharing-code generation.
6. **Security hardening:** Add rate limiting on authentication and sharing-code endpoints, implement server-side JWT revocation, add mutual authentication or TLS for internal Java DFS ports, require an explicit `CORS_ORIGIN`, and update `sslmode=verify-full` in the PostgreSQL connection configuration.
7. **Persistent PID tracking for `clusterManager.js`:** Store backend-spawned Java process IDs in a local PID file so Express can safely re-adopt managed processes across `npm run dev` restarts.

---

## 13. References

1. Ghemawat, S., Gobioff, H., & Leung, S.-T. (2003). *The Google File System*. Proceedings of the 19th ACM Symposium on Operating Systems Principles (SOSP '03), pp. 29–43.
2. Jones, M., Bradley, J., & Sakimura, N. (2015). *JSON Web Token (JWT)* (RFC 7519). Internet Engineering Task Force (IETF). https://datatracker.ietf.org/doc/html/rfc7519
3. Provos, N., & Mazières, D. (1999). *A Future-Adaptable Password Scheme*. Proceedings of the FREENIX Track: USENIX Annual Technical Conference, pp. 81–91.
4. Node.js Foundation. *Node.js Documentation*. https://nodejs.org/docs/latest/api/
5. OpenJS Foundation. *Express — Node.js Web Application Framework*. https://expressjs.com/
6. The PostgreSQL Global Development Group. *PostgreSQL Documentation*. https://www.postgresql.org/docs/
7. Neon. *Neon Serverless Postgres Documentation*. https://neon.tech/docs
8. Meta Open Source. *React Documentation*. https://react.dev/
9. Vite Contributors. *Vite Documentation*. https://vite.dev/guide/
10. Tailwind Labs. *Tailwind CSS Documentation*. https://tailwindcss.com/docs
