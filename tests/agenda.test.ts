import { describe, expect, test } from "bun:test";
import {
  agendaByDate,
  agendaBucket,
  buildAgendaItems,
  filterAgenda,
  groupAgenda,
  matchesStatus,
  presetRange,
  monthGrid,
  shiftMonth,
  type AgendaFilter,
} from "../src/lib/panorama/agenda";
import type { PersonalTask } from "../src/lib/panorama/personal-tasks";
import type { Action } from "../src/lib/panorama/types";

const TODAY = "2026-12-06"; // domingo

const action = (id: string, dueDate: string, overrides: Partial<Action> = {}): Action => ({
  id,
  processId: "p1",
  areaId: "a1",
  problem: "",
  action: `Ação ${id}`,
  responsibles: ["Maria Souza"],
  priority: "media",
  status: "pendente",
  startDate: "",
  dueDate,
  progress: 0,
  notes: "",
  steps: [],
  createdAt: "",
  ...overrides,
});

const task = (id: string, dueDate: string, done = false): PersonalTask => ({
  id,
  title: `Tarefa ${id}`,
  notes: "",
  dueDate,
  done,
  doneAt: done ? "2026-12-05T10:00:00.000Z" : null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

describe("agenda", () => {
  const items = buildAgendaItems(
    [
      action("A-1", "2026-12-06", {
        steps: [{ id: "s1", title: "Etapa", responsibles: [], dueDate: "2026-12-07", done: false, notes: "" }],
      }),
      action("A-2", "2026-12-01"),
      action("A-3", "", {}),
      action("A-4", "2026-12-30", { responsibles: ["Outra Pessoa"] }),
    ],
    "Maria Souza",
    [task("t1", "2026-12-06"), task("t2", "2026-12-10"), task("t3", "2026-12-04", true)],
    TODAY,
  );

  test("junta ações, etapas e tarefas do usuário", () => {
    expect(items.map((i) => i.key).sort()).toEqual(
      ["action:A-1", "action:A-2", "action:A-3", "step:A-1:s1", "task:t1", "task:t2", "task:t3"].sort(),
    );
  });

  test("grupos por data, sem abas: atrasadas, hoje, amanhã, 7 dias, depois, sem prazo", () => {
    const { open, done } = groupAgenda(items, TODAY);
    expect(open.atrasadas.map((i) => i.key)).toEqual(["action:A-2"]);
    // Mesmo dia: tarefa antes da ação.
    expect(open.hoje.map((i) => i.key)).toEqual(["task:t1", "action:A-1"]);
    expect(open.amanha.map((i) => i.key)).toEqual(["step:A-1:s1"]);
    expect(open.semana.map((i) => i.key)).toEqual(["task:t2"]);
    expect(open.semPrazo.map((i) => i.key)).toEqual(["action:A-3"]);
    expect(done.map((i) => i.key)).toEqual(["task:t3"]);
    expect(agendaBucket({ dueDate: "2026-12-20", overdue: false }, TODAY)).toBe("depois");
  });

  test("busca (sem acento), período e tipos", () => {
    const name = () => "Expedição";
    const base: AgendaFilter = { search: "", from: "", to: "", kinds: ["action", "step", "task"] };
    const keys = (filter: Partial<AgendaFilter>) =>
      filterAgenda(items, { ...base, ...filter, kinds: [...(filter.kinds ?? base.kinds)] }, name)
        .map((i) => i.key)
        .sort();
    expect(keys({ search: "TAREFA T1" })).toEqual(["task:t1"]);
    // Busca pelo processo e pela ação da etapa.
    expect(keys({ search: "expedicao", kinds: ["step"] })).toEqual(["step:A-1:s1"]);
    // Período: só prazos dentro; sem prazo sai.
    expect(keys({ from: "2026-12-06", to: "2026-12-07" })).toEqual(
      ["action:A-1", "step:A-1:s1", "task:t1"].sort(),
    );
    expect(keys({ kinds: ["task"] })).toEqual(["task:t1", "task:t2", "task:t3"]);
  });

  test("situação: em aberto inclui atrasadas; abas atrasadas e concluídas", () => {
    const late = { done: false, overdue: true };
    expect(matchesStatus(late, "abertas")).toBe(true);
    expect(matchesStatus(late, "atrasadas")).toBe(true);
    expect(matchesStatus(late, "concluidas")).toBe(false);
    expect(matchesStatus({ done: true, overdue: false }, "concluidas")).toBe(true);
  });

  test("concluídas seguem o mesmo período do prazo das em aberto", () => {
    const name = () => "";
    const filter = (from: string, to: string) =>
      filterAgenda(items, { search: "", from, to, kinds: ["task"] }, name)
        .filter((i) => i.done)
        .map((i) => i.key);
    // t3: concluída, prazo 04/12.
    expect(filter("", "")).toEqual(["task:t3"]);
    expect(filter("2026-12-01", "2026-12-04")).toEqual(["task:t3"]);
    expect(filter("2026-12-05", "")).toEqual([]);
  });

  test("períodos prontos", () => {
    expect(presetRange("hoje", TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(presetRange("semana", TODAY)).toEqual({ from: TODAY, to: "2026-12-12" });
    expect(presetRange("mes", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });

  test("calendário: itens por dia e grade começando na segunda", () => {
    const byDate = agendaByDate(items);
    expect(byDate.get("2026-12-06")?.map((i) => i.key)).toEqual(["task:t1", "action:A-1"]);
    expect(byDate.has("")).toBe(false);
    const grid = monthGrid("2026-12");
    // 1/12/2026 é terça: a grade começa na segunda 30/11.
    expect(grid[0]).toBe("2026-11-30");
    expect(grid.length % 7).toBe(0);
    expect(grid).toContain("2026-12-31");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});
