import { describe, expect, test } from "bun:test";
import { duplicateDenied } from "@/lib/panorama/duplicates";
import { workShiftCreateSchema } from "@/lib/panorama/headcount";
import type { Action, PanoramaData, Process } from "@/lib/panorama/types";

const at = "2026-12-01T00:00:00.000Z";
const area = (id: string, name: string) => ({ id, name, color: "#000000" });
const process = (id: string, name: string, areaId = "a1"): Process => ({
  id, name, areaId, status: "ok", dimensions: [], icon: "layers", manager: "", scope: "", updatedAt: at,
});
const action = (id: string, dueDate = "2026-12-31"): Action => ({
  id, processId: "p1", areaId: "a1", problem: "Fila", action: "Contratar", responsibles: ["Equipe"],
  priority: "alta", status: "pendente", startDate: "2026-12-01", dueDate, progress: 0, notes: "",
  steps: [], createdAt: at,
});
const doc: PanoramaData = {
  areas: [area("a1", "Produção"), area("a2", "Logística")],
  processes: [process("p1", "Corte")],
  actions: [action("A-001")],
  updatedAt: at,
};

describe("cadastros duplicados", () => {
  test("reenviar o mesmo documento é aceito", () => {
    const next = { ...doc, areas: [...doc.areas, area("a3", "Nova")] };
    expect(duplicateDenied(doc, next)).toBeNull();
    expect(duplicateDenied(next, next)).toBeNull();
  });

  test("recusa área repetida, nova ou renomeada", () => {
    expect(duplicateDenied(doc, { ...doc, areas: [...doc.areas, area("a3", " producao ")] })).toContain("área");
    expect(duplicateDenied(doc, { ...doc, areas: [doc.areas[0], area("a2", "Produção")] })).toContain("área");
  });

  test("recusa processo repetido só na mesma área", () => {
    const add = (item: Process) => ({ ...doc, processes: [...doc.processes, item] });
    expect(duplicateDenied(doc, add(process("p2", "CORTE")))).toContain("processo");
    expect(duplicateDenied(doc, add(process("p2", "Corte", "a2")))).toBeNull();
  });

  test("recusa ação idêntica, mas aceita outro prazo", () => {
    const add = (item: Action) => ({ ...doc, actions: [...doc.actions, item] });
    expect(duplicateDenied(doc, add(action("A-002")))).toContain("ação");
    expect(duplicateDenied(doc, add(action("A-002", "2027-01-31")))).toBeNull();
  });

  test("repetição antiga não bloqueia outras edições", () => {
    const old = { ...doc, processes: [...doc.processes, process("p2", "Corte")] };
    const next = { ...old, areas: [...old.areas, area("a3", "Nova")] };
    expect(duplicateDenied(old, next)).toBeNull();
  });
});

test("escala aceita ID do cliente e continua aceitando clientes antigos", () => {
  expect(workShiftCreateSchema.parse({ id: "shift-1", name: "6x1" }).id).toBe("shift-1");
  expect(workShiftCreateSchema.parse({ name: "6x1" }).id).toBeUndefined();
});
