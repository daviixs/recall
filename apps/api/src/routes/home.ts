import { Hono } from "hono";
import { type AppEnv, badRequest } from "../http/errors.js";
import { validate } from "../http/validate.js";
import {
  createStudyItemBodySchema,
  studyColumnLabels,
  updateStudyItemBodySchema,
} from "../schemas/home.js";
import { getDayDetail } from "../services/day-log.js";
import {
  createStudyItem,
  deleteStudyItem,
  getHomeDashboard,
  listStudyItems,
  resetHomeState,
  updateStudyItem,
} from "../services/home.js";

export const homeRoutes = new Hono<AppEnv>();

/** Dashboard do usuário: calendário (dias com eventos) + kanban + plano. */
homeRoutes.get("/", async (c) => {
  const yearRaw = c.req.query("year");
  const monthRaw = c.req.query("month");
  const year = yearRaw ? Number(yearRaw) : undefined;
  const month = monthRaw ? Number(monthRaw) : undefined;

  if (
    (yearRaw && (!Number.isFinite(year) || year! < 2000 || year! > 2100)) ||
    (monthRaw && (!Number.isFinite(month) || month! < 1 || month! > 12))
  ) {
    throw badRequest("ano_ou_mes_invalido", "Ano ou mês inválido.");
  }

  return c.json(
    await getHomeDashboard(c.get("userId"), {
      year,
      month,
    }),
  );
});

/** Detalhe do dia: eventos persistidos + metas (o vault só existe no Mac). */
homeRoutes.get("/day/:date", async (c) => {
  const { date } = c.req.param();
  const detail = await getDayDetail(c.get("userId"), date);
  if (!detail) {
    throw badRequest("data_invalida", "Data inválida.");
  }
  return c.json(detail);
});

homeRoutes.get("/kanban", (c) => {
  return c.json({
    items: listStudyItems(c.get("userId")),
    columns: studyColumnLabels,
  });
});

homeRoutes.post(
  "/kanban",
  validate("json", createStudyItemBodySchema),
  (c) => {
    const body = c.req.valid("json");
    return c.json(createStudyItem(c.get("userId"), body), 201);
  },
);

homeRoutes.patch(
  "/kanban/:id",
  validate("json", updateStudyItemBodySchema),
  (c) => {
    const { id } = c.req.param();
    const patch = c.req.valid("json");
    return c.json(updateStudyItem(c.get("userId"), id, patch));
  },
);

homeRoutes.delete("/kanban/:id", (c) => {
  const { id } = c.req.param();
  deleteStudyItem(c.get("userId"), id);
  return c.json({ ok: true, id });
});

homeRoutes.post("/reset", async (c) => {
  return c.json(await resetHomeState(c.get("userId")));
});
