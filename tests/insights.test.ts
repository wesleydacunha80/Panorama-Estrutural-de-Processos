import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_CATALOG } from "../src/lib/panorama/catalog";
import { computeInsights } from "../src/lib/panorama/insights";
import type { Action, ActionStep } from "../src/lib/panorama/types";

const step = (id: string, dueDate: string, extra: Partial<ActionStep> = {}): ActionStep => ({
  id, title: `Etapa ${id}`, responsibles: [], dueDate, done: false, notes: "", ...extra,
});

function compute(steps: ActionStep[], extra: Partial<Action> = {}, copies = 1) {
  const action: Action = {
    id: "A-001", processId: "p1", areaId: "a1", problem: "P", action: "A", responsibles: ["Ana"],
    priority: "media", status: "em-andamento", startDate: "2026-11-25", dueDate: "2027-03-01",
    progress: 0, notes: "", createdAt: "2026-11-25T00:00:00.000Z", steps, ...extra,
  };
  return computeInsights({
    areas: [{ id: "a1", name: "Área", color: "#000" }],
    processes: [{
      id: "p1", name: "Processo", areaId: "a1", status: "funcionando", dimensions: [], icon: "layers",
      manager: "Bia", scope: "", updatedAt: "2026-12-01T00:00:00.000Z",
    }],
    actions: Array.from({ length: copies }, (_, index) => ({ ...action, id: `A-00${index + 1}` })),
    statuses: DEFAULT_CATALOG.statuses,
    dimensionsCatalog: DEFAULT_CATALOG.dimensions,
    today: "2026-12-02",
  });
}

function run(steps: ActionStep[], extra: Partial<Action> = {}) {
  return new Map(
    compute(steps, extra).map((item) => [item.key, renderToStaticMarkup(item.text as never).replace(/<[^>]+>/g, "")]),
  );
}

describe("insights das etapas", () => {
  test("etapa vencida mostra dias e responsável (o da ação, se vazio)", () => {
    const text = run([step("1", "2026-11-30")]).get("late-steps");
    expect(text).toContain("passou do prazo há 2 dias");
    expect(text).toContain("responsável: Ana");
  });

  test("etapas a vencer em 7 dias", () => {
    const result = run([
      step("1", "2026-12-01", { done: true }),
      step("2", "2026-12-09"),
      step("3", "2026-12-10"),
    ]);
    expect(result.has("late-steps")).toBe(false);
    expect(result.get("steps-due-soon")).toContain("1 etapa vence");
  });

  test("concentração de etapas num responsável", () => {
    const list = ["1", "2", "3", "4"].map((id) => step(id, "2027-01-10", { responsibles: ["Caio"] }));
    expect(run(list).get("steps-owner")).toContain("Caio responde por 4 de 4");
  });

  test("todo insight de etapa leva às ações, sem repetir e com limite", () => {
    const list = [
      step("1", "2026-11-30"), step("2", "2026-12-01"), step("3", "2026-12-05"), step("4", "2026-12-06"),
    ].map((item) => ({ ...item, responsibles: ["Caio"] }));
    const links = (copies: number) =>
      compute(list, {}, copies)
        .filter((item) => item.key.includes("steps"))
        .map((item) => [item.key, item.actions?.map((action) => action.id), item.cta]);
    const keys = ["late-steps", "steps-owner", "steps-due-soon"];
    expect(links(1)).toEqual(keys.map((key) => [key, ["A-001"], undefined]));
    expect(links(5)).toEqual(
      keys.map((key) => [key, ["A-001", "A-002", "A-003"], "Mais 2 no plano de ação"]),
    );
  });

  test("ação que vence em 7 dias vira botão que abre a ação (caso da A-039)", () => {
    const insight = computeInsights({
      areas: [{ id: "a1", name: "Área", color: "#000" }],
      processes: [{
        id: "p1", name: "Processo", areaId: "a1", status: "funcionando", dimensions: [], icon: "layers",
        manager: "Bia", scope: "", updatedAt: "2026-12-01T00:00:00.000Z",
      }],
      actions: [{
        id: "A-039", processId: "p1", areaId: "a1", problem: "P",
        action: "Direcionamento de responsavel para emissão", responsibles: ["Ana"],
        priority: "media", status: "em-andamento", startDate: "2026-11-25", dueDate: "2026-12-11",
        progress: 0, notes: "", createdAt: "2026-11-25T00:00:00.000Z", steps: [],
      }],
      statuses: DEFAULT_CATALOG.statuses,
      dimensionsCatalog: DEFAULT_CATALOG.dimensions,
      today: "2026-12-06",
    }).find((item) => item.key === "due-soon");
    expect(renderToStaticMarkup(insight?.text as never).replace(/<[^>]+>/g, "")).toBe(
      "1 ação vence nos próximos 7 dias: A-039.",
    );
    expect(insight?.actions?.map((action) => action.id)).toEqual(["A-039"]);
  });

  test("causa provável não confunde a dimensão com a contagem de processos", () => {
    const processes = ["1", "2", "3"].map((id, index) => ({
      id: `p${id}`, name: `P${id}`, areaId: "a1", status: "critico",
      dimensions: index < 2 ? ["pr"] : ["pe"], icon: "layers", manager: "", scope: "",
      updatedAt: "2026-12-01T00:00:00.000Z",
    }));
    const cause = computeInsights({
      areas: [{ id: "a1", name: "Área", color: "#000" }],
      processes,
      actions: [],
      statuses: DEFAULT_CATALOG.statuses,
      dimensionsCatalog: DEFAULT_CATALOG.dimensions,
      today: "2026-12-02",
    }).find((item) => item.key === "cause");
    const text = renderToStaticMarkup(cause?.text as never).replace(/<[^>]+>/g, "");
    expect(text).toStartWith("Causa mais comum: ");
    expect(text).toContain(", marcada em 2 de 3 processos em atenção");
  });

  test("sem etapas ou com a ação concluída, não gera insight de etapa", () => {
    for (const result of [run([]), run([step("1", "2026-11-30")], { status: "concluida" })]) {
      expect([...result.keys()].filter((key) => key.includes("steps"))).toEqual([]);
    }
  });
});
