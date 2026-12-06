import { describe, expect, test } from "bun:test";
import { formatShortDate } from "../src/lib/panorama/format";
import {
  collectMyItems,
  groupMyItems,
  normalizePersonName,
  personMatcher,
} from "../src/lib/panorama/my-actions";
import type { Action, ActionStep } from "../src/lib/panorama/types";

const TODAY = "2026-12-06";

function step(id: string, overrides: Partial<ActionStep> = {}): ActionStep {
  return { id, title: `Etapa ${id}`, responsibles: [], dueDate: "2026-12-10", done: false, notes: "", ...overrides };
}

function action(id: string, overrides: Partial<Action> = {}): Action {
  return {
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
  };
}

describe("personMatcher", () => {
  test("ignora acento, caixa e espaços", () => {
    expect(normalizePersonName("  JOÃO   da Silva. ")).toBe("joao da silva");
    expect(personMatcher("João da Silva")("joao  DA silva")).toBe(true);
  });

  test("casa primeiro + último nome, mas nunca só o primeiro", () => {
    const isMaria = personMatcher("Maria Aparecida de Souza");
    expect(isMaria("Maria Souza")).toBe(true);
    expect(isMaria("Maria")).toBe(false);
    expect(isMaria("Maria Silva")).toBe(false);
    expect(personMatcher("Maria")("Maria Souza")).toBe(false);
    expect(personMatcher("")("")).toBe(false);
  });
});

describe("collectMyItems", () => {
  test("etapa vazia herda o responsável; ação com etapas minhas não se repete", () => {
    const items = collectMyItems(
      [
        action("A-1", { steps: [step("s1"), step("s2", { responsibles: ["Pedro Lima"] })] }),
        action("A-2"),
        action("A-3", { steps: [step("s3", { responsibles: ["Pedro Lima"] })] }),
        action("A-4", { responsibles: ["Pedro Lima"], steps: [step("s4", { responsibles: ["maria souza"] })] }),
      ],
      "Maria Souza",
      TODAY,
    );
    expect(items.map((item) => item.key).sort()).toEqual([
      "action:A-2",
      "action:A-3",
      "step:A-1:s1",
      "step:A-4:s4",
    ]);
  });

  test("separa e ordena por aba", () => {
    const items = collectMyItems(
      [
        action("A-1", { dueDate: "" }),
        action("A-2", { dueDate: "2026-12-08" }),
        action("A-3", { dueDate: "2026-12-01" }),
        action("A-4", { status: "concluida", dueDate: "2026-12-01" }),
        action("A-5", { steps: [step("s1", { done: true, dueDate: "2026-11-01" })] }),
      ],
      "Maria Souza",
      TODAY,
    );
    const groups = groupMyItems(items);
    expect(groups.proximas.map((item) => item.key)).toEqual(["action:A-2", "action:A-1"]);
    expect(groups.atrasadas.map((item) => item.key)).toEqual(["action:A-3"]);
    expect(groups.concluidas.map((item) => item.key)).toEqual(["action:A-4", "step:A-5:s1"]);
  });
});

test("formatShortDate", () => {
  expect(formatShortDate("2026-12-04", TODAY)).toBe("4 dez");
  expect(formatShortDate("2027-01-15", TODAY)).toBe("15 jan 2027");
});
