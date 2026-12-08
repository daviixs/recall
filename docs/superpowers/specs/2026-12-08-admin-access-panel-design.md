# Spec: Painel admin de acessos (app + Cloudflare)

**Data:** 2026-12-08  
**Status:** aprovado — implementado

## Intent

Ter um painel web secreto para o dono ver se há interesse real no ReCall: **primeira abertura do app Mac** (= instalou/lançou) e **login/registo**, enquanto o tráfego da landing fica na **Cloudflare Web Analytics**.

## Goals

- Rota web `/adminsysdavi` com login por senha (só **hash** em env; nunca plaintext no git).
- Ver totais e lista recente: `app_install` (1ª abertura), `app_open` (sessões), `register`, `login`.
- Beacon Cloudflare na landing (`apps/web`) — visitas/web ficam no dashboard CF.
- No painel: link para o dashboard Cloudflare (web) + métricas do app (API).

## Non-goals

- Contador próprio de pageviews da landing (Cloudflare cobre).
- Multi-admin / OAuth / RBAC.
- Analytics PII ricos (sem e-mail no painel; só contagens + timestamps + installId opaco).
- Auth UI Swift completa neste trabalho (login conta na API quando `/login`/`/registrar` forem usados).

## Anti-goals

- Senha em plaintext no repo ou no bundle web.
- Painel indexado / ligado na nav da landing.

## Constraints

- API Hono + SQLite existentes (`apps/api`).
- Landing Vite React (`apps/web`); beacon no `index.html`.
- Hash de admin: mesmo formato `scrypt` de `hashPassword` / `verifyPassword` em `apps/api/src/security/crypto.ts`.
- Env: `ADMIN_PASSWORD_HASH` (obrigatório em prod para o painel funcionar).
- Telemetria app: endpoint público rate-limited; `installId` UUID local no Mac.
- UI admin em português.

## Approaches

| | Ideia | Trade-off |
|---|--------|-----------|
| **A (escolhida)** | Painel HTML servido pela **API** em `/adminsysdavi` + cookie httpOnly; eventos em SQLite; CF só na landing | Um sítio para auth+stats; landing não precisa de router |
| B | Rota React em `apps/web` + APIs de stats | Precisa react-router/rewrites; senha mais exposta no front |
| C | Ferramenta externa (Posthog etc.) | Overkill; sai do controlo do repo |

**Escolhida:** A.

## Como (produto)

```
Landing (apps/web)
  → Cloudflare beacon (visitas/web)

Mac app
  → 1ª abertura: POST /api/telemetry/event { type: "app_install", installId }
  → Aberturas seguintes (1×/sessão): type "app_open"
  → Login/registo (quando existirem): a API grava nos handlers /login e /registrar

Admin
  GET  /adminsysdavi          → HTML login/dashboard
  POST /adminsysdavi/login    → cookie se hash ok
  POST /adminsysdavi/logout
  GET  /adminsysdavi/stats    → JSON (exige cookie)
```

Painel mostra: totais hoje / 7d / 30d / all-time para install, open, register, login; tabela dos últimos N eventos; link “Web (Cloudflare)”.

## Segurança

- Senha do chat deve ser considerada comprometida no histórico → hash em env; rotação futura = novo hash.
- Rate limit no login do admin e no telemetry.
- Cookie `admin_session` httpOnly, Secure em prod, SameSite=Lax, assinatura HMAC com `JWT_SECRET` (ou secret derivado).
- Rota obscura ≠ segurança; a senha é a barreira.

## Deixado ao builder

- Visual minimal do HTML admin (legível, dark ok).
- URL exacta do dashboard Cloudflare no link (env `CLOUDFLARE_ANALYTICS_URL` opcional, ou placeholder).
- Frequência `app_open`: uma vez por cold start da app.
