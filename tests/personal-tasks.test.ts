import { describe, expect, test } from "bun:test";
import {
  MAX_TASK_NOTES_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  personalTaskCreateSchema,
  personalTaskIdSchema,
  personalTaskRangeSchema,
  personalTaskUpdateSchema,
} from "@/lib/panorama/personal-tasks";
import {
  doneTasksWhere,
  personalTaskUpdateData,
  reopens,
  toPersonalTask,
} from "@/lib/panorama/server/personal-tasks";

const now = new Date("2026-12-06T12:00:00.000Z");

describe("contrato das tarefas pessoais", () => {
  test("criação exige título (aparado) e data AAAA-MM-DD", () => {
    expect(personalTaskCreateSchema.parse({ title: "  Ligar  ", dueDate: "2026-12-10" })).toEqual({
      title: "Ligar",
      dueDate: "2026-12-10",
      notes: "",
    });
    expect(personalTaskCreateSchema.safeParse({ title: "   ", dueDate: "2026-12-10" }).success).toBe(false);
    expect(personalTaskCreateSchema.safeParse({ title: "x", dueDate: "10/12/2026" }).success).toBe(false);
    expect(personalTaskCreateSchema.safeParse({ title: "x", dueDate: "2026-13-01" }).success).toBe(false);
    expect(
      personalTaskCreateSchema.safeParse({ title: "a".repeat(MAX_TASK_TITLE_LENGTH + 1), dueDate: "2026-12-10" })
        .success,
    ).toBe(false);
  });

  test("observações: opcionais (viram \"\"), aparadas e com limite de tamanho", () => {
    const base = { title: "t", dueDate: "2026-12-10" };
    expect(personalTaskCreateSchema.parse({ ...base, notes: "  levar a ata \n" }).notes).toBe("levar a ata");
    expect(personalTaskCreateSchema.parse({ ...base, notes: "   " }).notes).toBe("");
    expect(personalTaskCreateSchema.parse({ ...base, notes: "a".repeat(MAX_TASK_NOTES_LENGTH) }).notes).toHaveLength(
      MAX_TASK_NOTES_LENGTH,
    );
    expect(personalTaskCreateSchema.safeParse({ ...base, notes: "a".repeat(MAX_TASK_NOTES_LENGTH + 1) }).success).toBe(
      false,
    );
    expect(personalTaskCreateSchema.safeParse({ ...base, notes: 1 }).success).toBe(false);
    expect(personalTaskCreateSchema.safeParse({ ...base, notes: null }).success).toBe(false);

    expect(personalTaskUpdateSchema.parse({ notes: " x " })).toEqual({ notes: "x" });
    expect(personalTaskUpdateSchema.parse({ notes: "" })).toEqual({ notes: "" });
    expect(personalTaskUpdateSchema.safeParse({ notes: "a".repeat(MAX_TASK_NOTES_LENGTH + 1) }).success).toBe(false);
  });

  test("edição parcial recusa corpo vazio e campos desconhecidos sozinhos", () => {
    expect(personalTaskUpdateSchema.safeParse({ done: true }).success).toBe(true);
    expect(personalTaskUpdateSchema.safeParse({}).success).toBe(false);
    expect(personalTaskUpdateSchema.safeParse({ userId: "outro" }).success).toBe(false);
    expect(personalTaskUpdateSchema.safeParse({ done: "sim" }).success).toBe(false);
  });

  test("id só aceita uuid", () => {
    expect(personalTaskIdSchema.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(personalTaskIdSchema.safeParse("1").success).toBe(false);
    expect(personalTaskIdSchema.safeParse("' or 1=1 --").success).toBe(false);
  });
});

describe("regras das tarefas pessoais", () => {
  test("concluir define doneAt; reabrir limpa; concluir de novo mantém a data", () => {
    expect(personalTaskUpdateData({ done: true }, false, now)).toEqual({ done: true, doneAt: now });
    expect(personalTaskUpdateData({ done: false }, true, now)).toEqual({ done: false, doneAt: null });
    expect(personalTaskUpdateData({ done: true }, true, now)).toEqual({ done: true });
    expect(personalTaskUpdateData({ title: "t", dueDate: "2026-12-31" }, true, now)).toEqual({
      title: "t",
      dueDate: "2026-12-31",
    });
  });

  test("notes entra no UPDATE só quando enviado ('' limpa)", () => {
    expect(personalTaskUpdateData({ notes: "detalhe" }, false, now)).toEqual({ notes: "detalhe" });
    expect(personalTaskUpdateData({ notes: "" }, false, now)).toEqual({ notes: "" });
    expect(personalTaskUpdateData({ title: "t" }, false, now)).not.toHaveProperty("notes");
  });

  test("só reabrir uma concluída conta no limite de abertas", () => {
    expect(reopens({ done: false }, true)).toBe(true);
    expect(reopens({ done: false }, false)).toBe(false);
    expect(reopens({ title: "x" }, true)).toBe(false);
  });

  test("concluídas: filtradas pelo dono e pelo período do prazo (sem período, sem limite de data)", () => {
    expect(doneTasksWhere("u1", { from: "", to: "" })).toEqual({ userId: "u1", done: true });
    expect(doneTasksWhere("u1", { from: "2026-12-01", to: "2026-12-31" })).toEqual({
      userId: "u1",
      done: true,
      dueDate: { gte: "2026-12-01", lte: "2026-12-31" },
    });
    expect(doneTasksWhere("u1", { from: "", to: "2026-12-31" })).toEqual({
      userId: "u1",
      done: true,
      dueDate: { lte: "2026-12-31" },
    });
  });

  test("período da query: vazio ou AAAA-MM-DD válido", () => {
    expect(personalTaskRangeSchema.parse({})).toEqual({ from: "", to: "" });
    expect(personalTaskRangeSchema.parse({ from: "2026-12-01" })).toEqual({ from: "2026-12-01", to: "" });
    expect(personalTaskRangeSchema.safeParse({ from: "01/12/2026" }).success).toBe(false);
    expect(personalTaskRangeSchema.safeParse({ to: "2026-13-01" }).success).toBe(false);
    expect(personalTaskRangeSchema.safeParse({ from: "' or 1=1" }).success).toBe(false);
  });

  test("serializa datas em ISO e não expõe userId", () => {
    const row = {
      id: "id",
      title: "t",
      notes: "obs",
      dueDate: "2026-12-10",
      done: true,
      doneAt: now,
      createdAt: now,
      updatedAt: now,
      userId: "u1",
    };
    const task = toPersonalTask(row);
    expect(task).toEqual({
      id: "id",
      title: "t",
      notes: "obs",
      dueDate: "2026-12-10",
      done: true,
      doneAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    expect("userId" in task).toBe(false);
    expect(toPersonalTask({ ...row, doneAt: null }).doneAt).toBeNull();
  });
});
