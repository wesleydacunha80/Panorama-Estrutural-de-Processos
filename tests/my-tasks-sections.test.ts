import { describe, expect, test } from "bun:test";
import { collectMyActionItems, collectMyStepItems } from "../src/lib/panorama/my-actions";
import {
  groupPersonalTasks,
  personalTaskCreateSchema,
  personalTaskUpdateSchema,
  type PersonalTask,
} from "../src/lib/panorama/personal-tasks";
import type { Action, ActionStep } from "../src/lib/panorama/types";

const TODAY = "2026-12-06";

const step = (id: string, overrides: Partial<ActionStep> = {}): ActionStep => ({
  id,
  title: `Etapa ${id}`,
  responsibles: [],
  dueDate: "2026-12-10",
  done: false,
  notes: "",
  ...overrides,
});

const action = (id: string, overrides: Partial<Action> = {}): Action => ({
  id,
  processId: "p1",
  areaId: "a1",
  problem: "",
  action: `Ação ${id}`,
  responsibles: ["Maria Souza"],
  priority: "media",
  status: "pendente",
  startDate: "",
  dueDate: "2026-12-20",
  progress: 0,
  notes: "",
  steps: [],
  createdAt: "",
  ...overrides,
});

describe("seções de Minhas tarefas", () => {
  const actions = [
    action("A-1", { steps: [step("s1"), step("s2", { responsibles: ["João Lima"] })] }),
    action("A-2"),
    action("A-3", { responsibles: ["João Lima"], steps: [step("s3", { responsibles: ["Maria Souza"] })] }),
  ];

  test("Plano de ação: todas as ações em que sou responsável, com ou sem etapas", () => {
    expect(collectMyActionItems(actions, "Maria Souza", TODAY).map((i) => i.action.id)).toEqual([
      "A-1",
      "A-2",
    ]);
  });

  test("Etapas: minhas etapas, inclusive as sem responsável (herdam o da ação)", () => {
    expect(collectMyStepItems(actions, "Maria Souza", TODAY).map((i) => i.key)).toEqual([
      "step:A-1:s1",
      "step:A-3:s3",
    ]);
    expect(collectMyStepItems(actions, "João Lima", TODAY).map((i) => i.key)).toEqual([
      "step:A-1:s2",
    ]);
  });
});

const task = (id: string, dueDate: string, overrides: Partial<PersonalTask> = {}): PersonalTask => ({
  id,
  title: `Tarefa ${id}`,
  notes: "",
  dueDate,
  done: false,
  doneAt: null,
  createdAt: `2026-12-01T00:00:0${id.length}.000Z`,
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

describe("tarefas pessoais", () => {
  test("agrupa em atrasadas, hoje, próximas e concluídas", () => {
    const groups = groupPersonalTasks(
      [
        task("a", "2026-12-08"),
        task("b", "2026-12-01"),
        task("c", TODAY),
        task("d", "2026-12-07"),
        task("e", "2026-11-30", { done: true, doneAt: "2026-12-02T10:00:00.000Z" }),
        task("f", TODAY, { done: true, doneAt: "2026-12-05T10:00:00.000Z" }),
      ],
      TODAY,
    );
    expect(groups.atrasadas.map((t) => t.id)).toEqual(["b"]);
    expect(groups.hoje.map((t) => t.id)).toEqual(["c"]);
    expect(groups.proximas.map((t) => t.id)).toEqual(["d", "a"]);
    // Concluídas: as mais recentes primeiro; concluída atrasada não conta como atrasada.
    expect(groups.concluidas.map((t) => t.id)).toEqual(["f", "e"]);
  });

  test("validação: texto obrigatório (sem só espaços) e data válida", () => {
    expect(personalTaskCreateSchema.safeParse({ title: "  ", dueDate: TODAY }).success).toBe(false);
    expect(personalTaskCreateSchema.safeParse({ title: "Enviar ata", dueDate: "06/12/2026" }).success).toBe(false);
    const ok = personalTaskCreateSchema.safeParse({ title: "  Enviar ata ", dueDate: TODAY });
    expect(ok.success && ok.data.title).toBe("Enviar ata");
    // Observações: opcionais (viram ""), com limite de tamanho.
    expect(ok.success && ok.data.notes).toBe("");
    const withNotes = personalTaskCreateSchema.safeParse({ title: "Ata", dueDate: TODAY, notes: "  Pedido do João  " });
    expect(withNotes.success && withNotes.data.notes).toBe("Pedido do João");
    expect(personalTaskCreateSchema.safeParse({ title: "Ata", dueDate: TODAY, notes: "x".repeat(2001) }).success).toBe(false);
    expect(personalTaskUpdateSchema.safeParse({}).success).toBe(false);
    expect(personalTaskUpdateSchema.safeParse({ done: true }).success).toBe(true);
  });
});
