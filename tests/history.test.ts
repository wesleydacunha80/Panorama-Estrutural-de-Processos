import { describe, expect, test } from "bun:test";
import { changedActionFields, diffDocuments } from "@/lib/panorama/history";
import type { Action, PanoramaData, Process } from "@/lib/panorama/types";

const process: Process = {
  id: "P-1",
  areaId: "AR-1",
  name: "Emissão",
  status: "ok",
  icon: "",
  manager: "",
  scope: "",
  dimensions: [],
  updatedAt: "2026-12-01T00:00:00.000Z",
} as unknown as Process;

const action = {
  id: "A-039",
  areaId: "AR-1",
  processId: "P-1",
  problem: "1.044 complementos de 2025",
  action: "Direcionamento de responsavel para emissão",
  responsibles: ["Weder"],
  priority: "media",
  status: "em-andamento",
  startDate: "2026-11-01",
  dueDate: "2026-12-11",
  progress: 0,
  notes: "",
  steps: [],
  createdAt: "2026-12-02T19:02:52.301Z",
} as unknown as Action;

function doc(actions: Action[], processes: Process[] = [process]): PanoramaData {
  return {
    areas: [{ id: "AR-1", name: "Fiscal", color: "blue" }],
    processes,
    actions,
  } as unknown as PanoramaData;
}

describe("histórico de alterações", () => {
  test("documento igual não gera alteração", () => {
    expect(diffDocuments(doc([action]), doc([{ ...action }]))).toEqual([]);
  });

  test("só o carimbo updatedAt do processo não conta", () => {
    const touched = { ...process, updatedAt: "2026-12-04T00:00:00.000Z" };
    expect(diffDocuments(doc([action]), doc([action], [touched]))).toEqual([]);
  });

  test("alteração guarda antes e depois e os campos mudados", () => {
    const edited = { ...action, responsibles: ["Ana"], dueDate: "2026-12-20" };
    const [change] = diffDocuments(doc([action]), doc([edited]));
    expect(change).toMatchObject({
      entity: "action",
      entityId: "A-039",
      kind: "update",
      processId: "P-1",
      before: action,
      after: edited,
    });
    expect(changedActionFields(action, edited)).toEqual(["responsibles", "dueDate"]);
  });

  test("criação e exclusão", () => {
    const created = diffDocuments(doc([]), doc([action]));
    expect(created).toMatchObject([{ kind: "create", before: null, after: action }]);
    const deleted = diffDocuments(doc([action]), doc([]));
    expect(deleted).toMatchObject([{ kind: "delete", before: action, after: null }]);
  });

  test("ordem das chaves não gera falso positivo", () => {
    const reordered = Object.fromEntries(Object.entries(action).reverse()) as Action;
    expect(diffDocuments(doc([action]), doc([reordered]))).toEqual([]);
  });
});
