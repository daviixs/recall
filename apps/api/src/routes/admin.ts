import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import {
  adminCookieName,
  adminSessionCookieOptions,
  issueAdminSessionToken,
  verifyAdminSessionToken,
} from "../admin/session.js";
import { clientIp, rateLimit } from "../auth/rate-limit.js";
import { AppError, type AppEnv, unauthorized } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { verifyPassword } from "../security/crypto.js";
import { adminPasswordHash } from "../security/env.js";
import { listRecentAppEvents, statsSummary } from "../services/app-events.js";

const LOGIN_MAX = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const loginSchema = z.object({
  password: z.string().min(1).max(128),
});

function isSecureCookie(): boolean {
  return process.env.NODE_ENV === "production";
}

function requireAdmin(c: { req: { header: (n: string) => string | undefined }; raw?: unknown }) {
  const token = getCookie(c as never, adminCookieName());
  if (!verifyAdminSessionToken(token)) {
    throw unauthorized("admin_nao_autenticado", "Faça login no painel admin.");
  }
}

function dashboardHtml(loggedIn: boolean): string {
  const cf =
    process.env.CLOUDFLARE_ANALYTICS_URL?.trim() || "https://dash.cloudflare.com/";
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>ReCall Admin</title>
  <style>
    :root { color-scheme: dark; --bg:#0b1622; --card:#122033; --text:#f1f5f3; --muted:#9fb0c0; --accent:#338ced; --edge:#ffffff18; }
    * { box-sizing: border-box; }
    body { margin:0; font: 14px/1.45 system-ui, sans-serif; background: var(--bg); color: var(--text); min-height:100vh; }
    main { max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    p { color: var(--muted); }
    .card { background: var(--card); border: 1px solid var(--edge); border-radius: 16px; padding: 18px; margin-top: 16px; }
    .grid { display:grid; grid-template-columns: repeat(auto-fit,minmax(160px,1fr)); gap:12px; }
    .metric strong { display:block; font-size: 28px; margin-top: 6px; }
    .metric span { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
    input, button { font: inherit; }
    input { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--edge); background:#0a1420; color: var(--text); }
    button { margin-top: 12px; background: var(--accent); color: #041018; border:0; border-radius: 10px; padding: 11px 16px; font-weight: 650; cursor:pointer; }
    button.secondary { background: transparent; color: var(--accent); border: 1px solid var(--edge); }
    table { width:100%; border-collapse: collapse; margin-top: 10px; }
    th, td { text-align:left; padding: 8px 6px; border-bottom: 1px solid var(--edge); font-size: 13px; }
    th { color: var(--muted); font-weight: 600; }
    .err { color: #ff8f8f; margin-top: 10px; min-height: 1.2em; }
    a { color: var(--accent); }
    .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; justify-content: space-between; }
  </style>
</head>
<body>
<main>
  <div class="row">
    <div>
      <h1>ReCall · acessos</h1>
      <p>Instalações e logins do app. Web na Cloudflare.</p>
    </div>
    ${loggedIn ? `<button class="secondary" id="logout" type="button">Sair</button>` : ""}
  </div>

  ${
    loggedIn
      ? `<div class="card">
    <div class="row">
      <strong>Resumo</strong>
      <a href="${cf}" target="_blank" rel="noreferrer">Analytics web (Cloudflare)</a>
    </div>
    <p id="window-label" style="margin-top:8px">Carregando…</p>
    <div class="grid" id="metrics"></div>
  </div>
  <div class="card">
    <strong>Eventos recentes</strong>
    <table>
      <thead><tr><th>Quando</th><th>Tipo</th><th>Install</th></tr></thead>
      <tbody id="recent"></tbody>
    </table>
  </div>`
      : `<div class="card" style="max-width:420px">
    <strong>Entrar</strong>
    <form id="login" style="margin-top:12px">
      <input type="password" name="password" placeholder="Senha" autocomplete="current-password" required />
      <button type="submit">Entrar</button>
      <div class="err" id="err"></div>
    </form>
  </div>`
  }
</main>
<script>
const loggedIn = ${loggedIn ? "true" : "false"};
const labels = { app_install: "Instalações", app_open: "Aberturas", register: "Registos", login: "Logins" };

async function loadStats() {
  const res = await fetch("/adminsysdavi/stats", { credentials: "same-origin" });
  if (!res.ok) { location.reload(); return; }
  const data = await res.json();
  const windowKey = "d7";
  document.getElementById("window-label").textContent = "Últimos 7 dias (também há hoje / 30d / total na API)";
  const metrics = document.getElementById("metrics");
  metrics.innerHTML = Object.entries(labels).map(([key, label]) => {
    const n = data.summary?.[windowKey]?.[key] ?? 0;
    const all = data.summary?.all?.[key] ?? 0;
    return '<div class="metric card" style="margin:0"><span>' + label + '</span><strong>' + n + '</strong><span style="text-transform:none">total ' + all + '</span></div>';
  }).join("");
  const recent = document.getElementById("recent");
  recent.innerHTML = (data.recent || []).map((e) => {
    const when = new Date(e.createdAt).toLocaleString("pt-BR");
    const install = e.installId ? e.installId.slice(0, 8) + "…" : "—";
    return "<tr><td>" + when + "</td><td>" + e.type + "</td><td>" + install + "</td></tr>";
  }).join("") || "<tr><td colspan=3>Sem eventos ainda</td></tr>";
}

if (!loggedIn) {
  document.getElementById("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const password = new FormData(ev.target).get("password");
    const err = document.getElementById("err");
    err.textContent = "";
    const res = await fetch("/adminsysdavi/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      err.textContent = body?.error?.message || "Senha incorreta";
      return;
    }
    location.reload();
  });
} else {
  document.getElementById("logout")?.addEventListener("click", async () => {
    await fetch("/adminsysdavi/logout", { method: "POST", credentials: "same-origin" });
    location.reload();
  });
  loadStats();
}
</script>
</body>
</html>`;
}

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.get("/", (c) => {
  const loggedIn = verifyAdminSessionToken(getCookie(c, adminCookieName()));
  return c.html(dashboardHtml(loggedIn));
});

adminRoutes.post("/login", validate("json", loginSchema), async (c) => {
  rateLimit(`admin-login:${clientIp(c)}`, LOGIN_MAX, LOGIN_WINDOW_MS);
  const hash = adminPasswordHash();
  if (!hash) {
    throw new AppError(500, "admin_nao_configurado", "Painel admin sem ADMIN_PASSWORD_HASH.");
  }
  const { password } = c.req.valid("json");
  if (!(await verifyPassword(password, hash))) {
    throw unauthorized("admin_senha_invalida", "Senha incorreta.");
  }
  setCookie(
    c,
    adminCookieName(),
    issueAdminSessionToken(),
    adminSessionCookieOptions(isSecureCookie()),
  );
  return c.json({ ok: true });
});

adminRoutes.post("/logout", (c) => {
  deleteCookie(c, adminCookieName(), { path: "/adminsysdavi" });
  return c.body(null, 204);
});

adminRoutes.get("/stats", (c) => {
  requireAdmin(c);
  return c.json({
    summary: statsSummary(),
    recent: listRecentAppEvents(40),
  });
});
