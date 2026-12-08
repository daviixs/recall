import { Hono } from "hono";
import { badRequest } from "../http/errors.js";
import { validate } from "../http/validate.js";
import { setVaultRootBodySchema } from "../schemas/vault.js";
import {
  getVaultStatus,
  listMarkdownInDay,
  listRootMarkdown,
  listVaultDays,
  readVaultAsset,
  readVaultNote,
  setVaultRoot,
} from "../services/vault.js";

export const vaultRoutes = new Hono();

/** Status da pasta raiz configurada (env ou runtime). */
vaultRoutes.get("/status", async (c) => c.json(await getVaultStatus()));

/**
 * Define / troca a pasta do vault no PC do usuário.
 * Body: `{ "rootPath": "/caminho/absoluto/Estudos" }`
 */
vaultRoutes.patch(
  "/root",
  validate("json", setVaultRootBodySchema),
  async (c) => {
    const { rootPath } = c.req.valid("json");
    const resolved = setVaultRoot(rootPath);
    const status = await getVaultStatus();
    return c.json({ ...status, rootPath: resolved });
  },
);

/** Pastas do dia (`DD-MM-YY` ou `DD-MM-YYYY`). */
vaultRoutes.get("/days", async (c) => c.json(await listVaultDays()));

/** `.md` na raiz do vault (ex.: Welcome.md). */
vaultRoutes.get("/files", async (c) => c.json(await listRootMarkdown()));

/** `.md` dentro de uma pasta do dia. */
vaultRoutes.get("/days/:day/files", async (c) => {
  const day = c.req.param("day");
  return c.json(await listMarkdownInDay(day));
});

/**
 * Lê o conteúdo de um `.md`.
 * Query: `?path=10-11-2026/WebHook.md` (relativo à raiz do vault).
 */
vaultRoutes.get("/note", async (c) => {
  const relative = c.req.query("path");
  if (!relative) {
    throw badRequest("caminho_obrigatorio", "Informe o caminho da nota.", {
      path: "Campo obrigatório.",
    });
  }
  return c.json(await readVaultNote(relative));
});

/**
 * Serve prints/imagens do vault (Obsidian `![[file.png]]` ou path relativo).
 * Query: `?name=Screenshot….png` ou `?path=pasta/arquivo.png`
 */
vaultRoutes.get("/asset", async (c) => {
  const name = c.req.query("name");
  const assetPath = c.req.query("path");
  if (!name && !assetPath) {
    throw badRequest("arquivo_obrigatorio", "Informe o nome ou o caminho do arquivo.");
  }
  const asset = await readVaultAsset({
    name: name ?? undefined,
    path: assetPath ?? undefined,
  });
  return new Response(new Uint8Array(asset.bytes), {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Cache-Control": "private, max-age=60",
      "X-Vault-Relative-Path": asset.relativePath,
    },
  });
});
