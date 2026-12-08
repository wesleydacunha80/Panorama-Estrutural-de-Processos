import { describe, expect, test } from "bun:test";
import {
  fillStepResponsibles,
  formatResponsibles,
  legacyResponsibles,
  normalizeResponsibles,
  readResponsibles,
  stepResponsibles,
  withResponsibleLists,
} from "../src/lib/panorama/responsibles";
import { panoramaDataSchema } from "../src/lib/panorama/schema";

describe("responsáveis", () => {
  test("normaliza: espaços, vazios e repetidos (sem diferenciar maiúsculas)", () => {
    expect(normalizeResponsibles(["  Ana  Souza ", "", "ana souza", "Bruno"])).toEqual([
      "Ana Souza",
      "Bruno",
    ]);
  });

  test("texto antigo vira lista separando por vírgula ou ponto e vírgula", () => {
    expect(legacyResponsibles("Ana, Bruno; Caio")).toEqual(["Ana", "Bruno", "Caio"]);
    expect(legacyResponsibles("  ")).toEqual([]);
    expect(legacyResponsibles(undefined)).toEqual([]);
    expect(legacyResponsibles(["Ana", 3, "Ana"])).toEqual(["Ana"]);
  });

  test("vírgula nunca fica dentro de um nome; quebras de linha viram espaço", () => {
    expect(normalizeResponsibles(["Silva, João", "Ana\n  Paula"])).toEqual([
      "Silva",
      "João",
      "Ana Paula",
    ]);
  });

  test("lista vazia com texto legado (linha gravada por servidor antigo) usa o texto", () => {
    expect(readResponsibles({ responsibles: [], responsible: "Ana; Bruno" })).toEqual([
      "Ana",
      "Bruno",
    ]);
  });

  test("documento do servidor perde o texto legado e ganha a lista", () => {
    const doc = withResponsibleLists({
      actions: [{ responsible: "Ana", steps: [{ responsible: "" }] }],
    });
    expect(doc.actions[0] as unknown).toEqual({ responsibles: ["Ana"], steps: [{ responsibles: [] }] });
  });

  test("lê os dois formatos de uma versão gravada", () => {
    expect(readResponsibles({ responsible: "Ana, Bruno" })).toEqual(["Ana", "Bruno"]);
    expect(readResponsibles({ responsibles: ["Caio"], responsible: "Ana" })).toEqual(["Caio"]);
    expect(readResponsibles(null)).toEqual([]);
  });

  test("etapa sem responsáveis segue os da ação", () => {
    expect(stepResponsibles({ responsibles: [] }, { responsibles: ["Ana"] })).toEqual(["Ana"]);
    expect(stepResponsibles({ responsibles: ["Bia"] }, { responsibles: ["Ana"] })).toEqual(["Bia"]);
    expect(formatResponsibles(["Ana", "Bruno"])).toBe("Ana, Bruno");
  });

  test("ao salvar, etapa sem responsável recebe uma cópia dos da ação", () => {
    const action = ["Ana", "Bruno"];
    const steps = [
      { id: "s1", responsibles: [] as string[] },
      { id: "s2", responsibles: ["Bia"] },
    ];
    const filled = fillStepResponsibles(steps, action);
    expect(filled).toEqual([
      { id: "s1", responsibles: ["Ana", "Bruno"] },
      { id: "s2", responsibles: ["Bia"] },
    ]);
    // Cópia: mexer na lista da ação depois não altera a etapa.
    expect(filled[0].responsibles).not.toBe(action);
    expect(filled[1]).toBe(steps[1]);
    // Ação sem responsáveis: nada muda.
    expect(fillStepResponsibles(steps, [])).toBe(steps);
  });
});

describe("validação do documento", () => {
  const base = {
    areas: [],
    processes: [],
    updatedAt: "2026-12-06T00:00:00.000Z",
  };
  const action = {
    id: "A-001",
    processId: "p",
    areaId: "a",
    problem: "P",
    action: "A",
    priority: "alta",
    status: "pendente",
    startDate: "",
    dueDate: "",
    progress: 0,
    notes: "",
    createdAt: "2026-12-06T00:00:00.000Z",
  };
  const step = { id: "s1", title: "Etapa", dueDate: "2026-12-10", done: false };

  test("cliente antigo (responsible em texto) vira lista", () => {
    const parsed = panoramaDataSchema.parse({
      ...base,
      actions: [{ ...action, responsible: "Ana, Bruno", steps: [{ ...step, responsible: "" }] }],
    });
    expect(parsed.actions[0].responsibles).toEqual(["Ana", "Bruno"]);
    expect("responsible" in parsed.actions[0]).toBe(false);
    expect(parsed.actions[0].steps?.[0].responsibles).toEqual([]);
  });

  test("cliente novo (lista) tem prioridade e é normalizado", () => {
    const parsed = panoramaDataSchema.parse({
      ...base,
      actions: [{ ...action, responsibles: [" Ana ", "ana"], responsible: "Outro" }],
    });
    expect(parsed.actions[0].responsibles).toEqual(["Ana"]);
  });

  test("texto legado longo reenviado junto da lista não trava a gravação", () => {
    const names = Array.from({ length: 6 }, (_, index) => `Pessoa Com Nome Bem Comprido ${index}`);
    const parsed = panoramaDataSchema.safeParse({
      ...base,
      actions: [{ ...action, responsibles: names, responsible: formatResponsibles(names) }],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.actions[0].responsibles).toEqual(names);
  });

  test("texto legado com nomes demais é limitado, não gravado acima do limite", () => {
    const text = Array.from({ length: 53 }, (_, index) => `n${index}`).join(",");
    const parsed = panoramaDataSchema.parse({ ...base, actions: [{ ...action, responsible: text }] });
    expect(parsed.actions[0].responsibles).toHaveLength(20);
  });

  test("recusa mais de 20 responsáveis", () => {
    const many = Array.from({ length: 21 }, (_, index) => `Pessoa ${index}`);
    expect(
      panoramaDataSchema.safeParse({ ...base, actions: [{ ...action, responsibles: many }] }).success,
    ).toBe(false);
  });
});
