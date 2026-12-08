# Admin access panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Painel `/adminsysdavi` com senha em hash, métricas de install/open/login do app Mac, e beacon Cloudflare na landing.

**Architecture:** Eventos em SQLite (`app_events`); telemetria pública rate-limited; login/registo gravam eventos nos handlers de auth; painel HTML+cookie servido pela API Hono. Web analytics só via script Cloudflare no `apps/web/index.html`.

**Tech Stack:** Hono, SQLite (`node:sqlite`), scrypt (`crypto.ts`), SwiftUI (`UserDefaults` installId), Vite landing HTML

**Spec:** [docs/superpowers/specs/2026-12-08-admin-access-panel-design.md](../specs/2026-12-08-admin-access-panel-design.md)

## Global Constraints

- Nunca commitár a senha em plaintext; só `ADMIN_PASSWORD_HASH` (scrypt, mesmo formato de `hashPassword`)
- Rota exacta: `/adminsysdavi` (sem link na nav da landing)
- Tipos de evento: `app_install` | `app_open` | `register` | `login`
- UI admin em português
- Telemetria sem PII (sem e-mail no painel)
- Commits só se o usuário pedir
- Beacon CF: token `763088dc46e44865a3eb840eae1d0ccc` no `index.html` (é público por natureza)

## Review Focus

- Login admin com senha errada → 401 e sem cookie; certo → cookie + stats 200
- Sem `ADMIN_PASSWORD_HASH` → login admin falha fechado (503/401), API do resto continua
- `app_install` duplicado com o mesmo `installId` → não cria segundo install (idempotente)
- `/api/telemetry/event` sob flood → rate limit (429)
- Landing inclui o beacon Cloudflare no HTML buildado

## File map

| File | Responsibility |
|---|---|
| `apps/api/src/db/migrate.ts` | Schema v3: tabela `app_events` |
| `apps/api/src/db/repos/app-events.ts` | Insert + aggregates + recent |
| `apps/api/src/services/app-events.ts` | recordEvent / recordInstallOnce |
| `apps/api/src/routes/telemetry.ts` | `POST /api/telemetry/event` |
| `apps/api/src/routes/admin.ts` | `/adminsysdavi` HTML + login + stats |
| `apps/api/src/admin/session.ts` | Cookie HMAC sign/verify |
| `apps/api/src/admin/dashboard.html` | UI do painel (ou string template) |
| `apps/api/src/app.ts` | Montar rotas (telemetry **fora** de requireAuth; admin fora de `/api`) |
| `apps/api/src/routes/auth.ts` | Gravar `register` / `login` após sucesso |
| `apps/api/src/security/env.ts` | Ler `ADMIN_PASSWORD_HASH` opcional |
| `apps/api/.env.example` | Documentar `ADMIN_PASSWORD_HASH` |
| `apps/api/src/routes/admin.test.ts` | Testes login + stats |
| `apps/api/src/routes/telemetry.test.ts` | Testes install idempotente + rate |
| `apps/web/index.html` | Beacon Cloudflare |
| `apps/ReCall/.../Services/AppTelemetry.swift` | installId + POST eventos |
| `apps/ReCall/.../ReCallApp.swift` | Disparar telemetria no launch |
| `apps/ReCall/.../project.pbxproj` | Incluir ficheiro Swift |

---

### Task 1: Schema + repo de eventos

**Files:**
- Modify: `apps/api/src/db/migrate.ts` (`SCHEMA_VERSION = 3`, tabela nova sem dropar v2)
- Create: `apps/api/src/db/repos/app-events.ts`
- Create: `apps/api/src/services/app-events.ts`
- Test: `apps/api/src/db/repos/app-events.test.ts` (ou junto de migrate.test)

**Interfaces:**
- Produces:
  - Tabela `app_events(id TEXT PK, type TEXT NOT NULL, install_id TEXT, user_id TEXT, created_at TEXT NOT NULL)` + indexes `(type, created_at)`, `(install_id, type)`
  - `recordEvent(input: { type; installId?: string; userId?: string }): void`
  - `recordInstallOnce(installId: string): boolean` — `false` se já existe `app_install` com esse id
  - `statsSummary(): { today, d7, d30, all: Record<EventType, number> }`
  - `listRecent(limit: number): Array<{ id; type; installId; createdAt }>`

- [ ] **Step 1: Write failing tests for recordInstallOnce idempotency + summary counts**

- [ ] **Step 2: Run — expect FAIL**

Run: `cd apps/api && npm test -- app-events`  
Expected: FAIL module/table missing

- [ ] **Step 3: Migrate v3 + implement repo/service**

Migração: se `user_version === 2`, `CREATE TABLE app_events ...` e `PRAGMA user_version = 3` (não dropar dados v2).

- [ ] **Step 4: Tests PASS**

- [ ] **Step 5: Commit only if user asked**

---

### Task 2: Telemetry route + auth hooks

**Files:**
- Create: `apps/api/src/routes/telemetry.ts`
- Create: `apps/api/src/routes/telemetry.test.ts`
- Modify: `apps/api/src/app.ts` — `app.route("/api/telemetry", telemetryRoutes)` **antes**/fora do `requireAuthForApi` (path exacto público)
- Modify: `apps/api/src/routes/auth.ts` — após createUser/login ok, `recordEvent({ type: "register"|"login", userId })`
- Modify: `apps/api/src/auth/middleware.ts` se preciso exempt `/api/telemetry/*`

**Interfaces:**
- Produces:
  - `POST /api/telemetry/event` body `{ type: "app_install"|"app_open", installId: string (uuid) }`
  - 204 on success; install idempotente → 204 mesmo se já existia
  - Rate limit: ex. 60/min por IP

**Nota:** `requireAuthForApi` actual cobre `/api/*`. Exemptar `telemetry` no middleware (como auth login) **ou** montar em `/telemetry` fora de `/api`. Preferir exempt em `requireAuthForApi` para path `/api/telemetry`.

- [ ] **Step 1: Failing tests — install once, open always inserts, unauthenticated 204**

- [ ] **Step 2: Implement route + middleware exempt + auth hooks**

- [ ] **Step 3: Tests PASS**

Run: `cd apps/api && npm test -- telemetry`  
Expected: PASS

- [ ] **Step 4: Commit only if user asked**

---

### Task 3: Admin session + `/adminsysdavi`

**Files:**
- Create: `apps/api/src/admin/session.ts`
- Create: `apps/api/src/routes/admin.ts` (+ HTML embutido ou ficheiro)
- Create: `apps/api/src/routes/admin.test.ts`
- Modify: `apps/api/src/app.ts` — `app.route("/adminsysdavi", adminRoutes)` (e aliases login/stats sob o mesmo router)
- Modify: `apps/api/src/security/env.ts` — `adminPasswordHash(): string | null` de `process.env.ADMIN_PASSWORD_HASH`
- Modify: `apps/api/.env.example` — documentar hash (sem plaintext)

**Interfaces:**
- Produces:
  - `GET /adminsysdavi` → HTML (form se sem cookie; dashboard shell se com cookie)
  - `POST /adminsysdavi/login` body `{ password }` → Set-Cookie `admin_session` se `verifyPassword(password, ADMIN_PASSWORD_HASH)`
  - `POST /adminsysdavi/logout` → clear cookie
  - `GET /adminsysdavi/stats` → JSON summary + recent (401 sem cookie válido)
  - Cookie: httpOnly, path=/adminsysdavi, SameSite=Lax, Secure se `NODE_ENV=production`, valor = HMAC payload `{ exp }` com `jwtSecret()`

**Hash de referência (dev):** gerar com `hashPassword("…")` localmente; **não** documentar a senha no plano commitado além de “definir no `.env`”. Para o ambiente do Davi, o operador já conhece a senha conversada; gravar só o hash no `.env` do servidor.

- [ ] **Step 1: Failing tests — bad password 401; good password + stats 200; stats without cookie 401**

Use hash gerado no teste via `hashPassword("test-admin-pass")` em env de teste.

- [ ] **Step 2: Implement session + routes + HTML mínimo**

Dashboard: cards hoje/7d/30d/all; tabela recent; link “Analytics web (Cloudflare)” → `process.env.CLOUDFLARE_ANALYTICS_URL || "https://dash.cloudflare.com/"`.

- [ ] **Step 3: Tests PASS**

Run: `cd apps/api && npm test -- admin`  
Expected: PASS

- [ ] **Step 4: Commit only if user asked**

---

### Task 4: Cloudflare beacon na landing

**Files:**
- Modify: `apps/web/index.html`

- [ ] **Step 1: Antes de `</body>`, adicionar:**

```html
<!-- Cloudflare Web Analytics -->
<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "763088dc46e44865a3eb840eae1d0ccc"}'></script>
<!-- End Cloudflare Web Analytics -->
```

(Usar `defer` em vez de `type=module` — o snippet oficial da CF é script clássico; se o user insistir no snippet exacto com `type='module'`, usar o que colou.)

- [ ] **Step 2: `npm run build` em `apps/web` e confirmar que o beacon está no `dist/index.html`**

- [ ] **Step 3: Commit only if user asked**

---

### Task 5: Swift AppTelemetry

**Files:**
- Create: `apps/ReCall/ReCall/Services/AppTelemetry.swift`
- Modify: `apps/ReCall/ReCall/ReCallApp.swift` — `.task` / launch
- Modify: `apps/ReCall/ReCall.xcodeproj/project.pbxproj`

**Interfaces:**
- Produces:
  - `enum AppTelemetry`
  - `static func installId() -> String` — UUID em `UserDefaults` key `telemetryInstallId`
  - `static func trackLaunch(apiBase: URL) async` — se nunca enviou install → `app_install`; senão `app_open`; flags `hasSentInstall` / last open session
  - POST JSON para `{apiBase}/api/telemetry/event` (sem auth); falhas silenciosas (não bloquear UI)

- [ ] **Step 1: Implement AppTelemetry + call from ReCallApp on appear/task**

Usar `AppSettings.shared.apiBaseURLValue`.

- [ ] **Step 2: Add to pbxproj + build**

Run: `xcodebuild -scheme ReCall -project apps/ReCall/ReCall.xcodeproj -destination 'platform=macOS' build`  
Expected: BUILD SUCCEEDED

- [ ] **Step 3: Commit only if user asked**

---

### Task 6: Wire env no servidor + checklist manual

**Files:**
- Modify: `.env` local / secrets VPS (não git) — `ADMIN_PASSWORD_HASH=...`

- [ ] **Step 1: Gerar hash com o helper do projecto**

Run (exemplo): `cd apps/api && node -e` que importa `hashPassword` e imprime; colar no `.env` do API.

- [ ] **Step 2: Checklist**

1. Abrir landing → Network mostra beacon CF.  
2. `POST /api/telemetry/event` install → aparece em stats.  
3. Repetir install mesmo id → contagem install não sobe.  
4. Login API → evento `login` sobe.  
5. `/adminsysdavi` com senha certa → dashboard; errada → recusa.

- [ ] **Step 3: Commit only if user asked**
