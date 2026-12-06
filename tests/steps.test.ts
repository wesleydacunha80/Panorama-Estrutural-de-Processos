import { describe, expect, test } from "bun:test";
import { panoramaDataSchema } from "../src/lib/panorama/schema";
import { applySteps, dueSoonSteps, isStepLate, lateSteps, matchesStepFilter, nextStep, STEP_FILTERS, stepsError, stepsOverview } from "../src/lib/panorama/steps";
import type { Action, ActionStatus, ActionStep } from "../src/lib/panorama/types";

function steps(...done: boolean[]): ActionStep[] {
  return done.map((value, index) => ({
    id: `s${index}`,
    title: `Etapa ${index}`,
    responsibles: [],
    dueDate: `2026-12-1${index}`,
    done: value,
    notes: "",
  }));
}

function run(status: ActionStatus, progress: number, ...done: boolean[]) {
  const result = applySteps({ status, progress, steps: steps(...done) });
  return [result.status, result.progress];
}

describe("applySteps", () => {
  test("sem etapas mantém o preenchimento manual", () => {
    expect(run("pendente", 35)).toEqual(["pendente", 35]);
  });

  test("calcula o % e arredonda para baixo", () => {
    expect(run("em-andamento", 0, true, true, false, false)).toEqual(["em-andamento", 50]);
    expect(run("em-andamento", 0, true, true, false)).toEqual(["em-andamento", 66]);
  });

  test("transições de status", () => {
    expect(run("pendente", 0, true, true)).toEqual(["concluida", 100]);
    expect(run("concluida", 100, true, false)).toEqual(["em-andamento", 50]);
    expect(run("pendente", 0, true, false)).toEqual(["em-andamento", 50]);
    expect(run("pendente", 0, false)).toEqual(["pendente", 0]);
    expect(run("atrasada", 0, true, false)).toEqual(["atrasada", 50]);
  });
});

describe("prazos das etapas", () => {
  test("precisam ficar entre o início e o prazo da ação (inclusive)", () => {
    const list = steps(false, false); // 10 e 11/12
    expect(stepsError({ steps: list, startDate: "2026-12-10", dueDate: "2026-12-11" })).toBeNull();
    expect(stepsError({ steps: list, startDate: "2026-12-11", dueDate: "" })).toContain("início");
    expect(stepsError({ steps: list, startDate: "", dueDate: "2026-12-10" })).toContain("prazo da ação");
    expect(stepsError({ steps: list, startDate: "", dueDate: "" })).toBeNull();
  });

  test("atraso e próxima etapa", () => {
    const [open] = steps(false);
    expect(isStepLate(open, "2026-12-10")).toBe(false);
    expect(isStepLate(open, "2026-12-11")).toBe(true);
    expect(isStepLate({ ...open, done: true }, "2026-12-11")).toBe(false);
    expect(nextStep(steps(true, false, false))?.id).toBe("s1");
    expect(nextStep(steps(true))).toBeUndefined();
  });
});

describe("stepsOverview", () => {
  const action = (id: string, list: ActionStep[], status: ActionStatus = "em-andamento"): Action => ({
    id, processId: "p", areaId: "a", problem: "", action: "", responsibles: [], priority: "alta",
    status, startDate: "", dueDate: "", progress: 0, notes: "", createdAt: "x", steps: list,
  });

  test("lateSteps: só vencidas em aberto, da mais antiga para a mais recente", () => {
    const list = [
      action("A-001", steps(true, false)),
      action("A-002", steps(false, false, false)),
      action("A-003", steps(false), "concluida"),
    ];
    const late = (today: string) =>
      lateSteps(list, today).map((item) => `${item.action.id}:${item.step.id}`);
    expect(late("2026-12-12")).toEqual(["A-002:s0", "A-001:s1", "A-002:s1"]);
    // No dia do prazo ainda não venceu.
    expect(late("2026-12-10")).toEqual([]);
  });

  test("dueSoonSteps: de hoje até 3 dias, sem vencidas nem concluídas", () => {
    const list = [
      action("A-001", steps(true, false, false, false, false, false)), // 10 a 15/12
      action("A-002", steps(false, false), "concluida"),
    ];
    const soon = (today: string) => dueSoonSteps(list, today).map((item) => item.step.id);
    expect(soon("2026-12-12")).toEqual(["s2", "s3", "s4", "s5"]);
    expect(soon("2026-12-09")).toEqual(["s1", "s2"]);
    expect(soon("2026-12-07")).toEqual([]);
  });

  test("matchesStepFilter: situações das etapas, sem ações concluídas", () => {
    const match = (item: Action) =>
      STEP_FILTERS.filter((filter) => matchesStepFilter(item, filter, "2026-12-11"));
    expect(match(action("A-001", steps(false, false)))).toEqual(["vencidas", "a-vencer", "em-aberto"]);
    expect(match(action("A-002", steps(true, false)))).toEqual(["a-vencer", "em-aberto"]);
    expect(match(action("A-003", []))).toEqual(["sem-etapas"]);
    expect(match(action("A-004", [], "concluida"))).toEqual([]);
    expect(match(action("A-005", steps(true), "concluida"))).toEqual([]);
  });

  test("soma só ações em aberto e ordena pela etapa da vez", () => {
    const result = stepsOverview(
      [
        action("A-001", steps(true, true, false)), // próxima: 12/12
        action("A-002", steps(false, false)), // próxima: 10/12 (atrasada)
        action("A-003", []),
        action("A-004", steps(true), "concluida"),
      ],
      "2026-12-11",
    );
    expect(result.rows.map((row) => [row.action.id, row.next.id])).toEqual([
      ["A-002", "s0"],
      ["A-001", "s2"],
    ]);
    expect(result).toMatchObject({ total: 5, done: 2, late: 1, withoutSteps: 1 });
  });
});

describe("schema", () => {
  const parse = (list?: ActionStep[]) =>
    panoramaDataSchema.safeParse({
      areas: [],
      processes: [],
      updatedAt: "x",
      actions: [
        {
          id: "A-001", processId: "p", areaId: "a", problem: "", action: "", responsibles: [],
          priority: "alta", status: "pendente", startDate: "", dueDate: "", progress: 0,
          notes: "", createdAt: "x", steps: list,
        },
      ],
    }).success;

  test("aceita ausência de steps e recusa etapas inválidas", () => {
    expect(parse()).toBe(true);
    expect(parse(steps(true, false))).toBe(true);
    const [item] = steps(false);
    expect(parse([item, item])).toBe(false);
    expect(parse([{ ...item, title: "  " }])).toBe(false);
    expect(parse([{ ...item, dueDate: "" }])).toBe(false);
    expect(parse([{ ...item, notes: "x".repeat(2001) }])).toBe(false);
  });
});
