import { Hono } from "hono";
import { badRequest, notFound } from "../http/errors.js";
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
  resetHomeStateAndReload,
  updateStudyItem,
} from "../services/home.js";

export const homeRoutes = new Hono();

/** Dashboard: calendário/progresso do vault + kanban SQLite + plano leve. */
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
    await getHomeDashboard({
      year,
      month,
    }),
  );
});

/** Detalhe do dia: eventos persistidos + metas + vault (A+B). */
homeRoutes.get("/day/:date", async (c) => {
  const { date } = c.req.param();
  const detail = await getDayDetail(date);
  if (!detail) {
    throw badRequest("data_invalida", "Data inválida.");
  }
  return c.json(detail);
});

homeRoutes.get("/kanban", (c) => {
  return c.json({
    items: listStudyItems(),
    columns: studyColumnLabels,
  });
});

homeRoutes.post(
  "/kanban",
  validate("json", createStudyItemBodySchema),
  (c) => {
    const body = c.req.valid("json");
    return c.json(createStudyItem(body), 201);
  },
);

homeRoutes.patch(
  "/kanban/:id",
  validate("json", updateStudyItemBodySchema),
  (c) => {
    const { id } = c.req.param();
    const patch = c.req.valid("json");
    const updated = updateStudyItem(id, patch);
    if (!updated) throw notFound("essa tarefa");
    return c.json(updated);
  },
);

homeRoutes.delete("/kanban/:id", (c) => {
  const { id } = c.req.param();
  if (!deleteStudyItem(id)) throw notFound("essa tarefa");
  return c.json({ ok: true, id });
});

homeRoutes.post("/reset", async (c) => {
  return c.json(await resetHomeStateAndReload());
});
