import { describe, expect, test } from "bun:test";
import { applyPanoramaPatch, buildPanoramaPatch, isEmptyPatch } from "@/lib/panorama/patch";
import { panoramaPatchSchema } from "@/lib/panorama/schema";
import {
  diffForStorage,
  hasBrokenReferences,
  hasDuplicateIds,
  isEmptyDiff,
} from "@/lib/panorama/storage-diff";
import type { Action, PanoramaData, Process } from "@/lib/panorama/types";

const area = (id: string, name = id) => ({ id, name, color: "#000" });
const process = (id: string, areaId = "a1", extra: Partial<Process> = {}): Process => ({
  id,
  name: id,
  areaId,
  status: "ok",
  dimensions: ["d1"],
  icon: "",
  manager: "",
  scope: "",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});
const action = (id: string, extra: Partial<Action> = {}): Action => ({
  id,
  processId: "p1",
  areaId: "a1",
  problem: "",
  action: id,
  responsibles: [],
  priority: "media",
  status: "pendente",
  startDate: "",
  dueDate: "",
  progress: 0,
  notes: "",
  steps: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

function bigDoc(): PanoramaData {
  return {
    areas: [area("a1"), area("a2")],
    processes: Array.from({ length: 200 }, (_, i) => process(`p${i}`)),
    actions: Array.from({ length: 1000 }, (_, i) => action(`x${i}`)),
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("buildPanoramaPatch", () => {
  test("edição de uma ação gera patch só com ela", () => {
    const before = bigDoc();
    const after = {
      ...before,
      actions: before.actions.map((item) =>
        item.id === "x5" ? { ...item, notes: "nova" } : item,
      ),
    };
    const patch = buildPanoramaPatch(before, after);
    expect(patch.actions?.upsert?.map((item) => item.id)).toEqual(["x5"]);
    expect(patch.processes).toBeUndefined();
    expect(patch.areas).toBeUndefined();
    expect(applyPanoramaPatch(before, patch)).toEqual(after);
  });

  test("listas recriadas com o mesmo conteúdo geram patch vazio", () => {
    const before = bigDoc();
    const after = {
      ...before,
      actions: before.actions.map((item) => ({ ...item })),
      processes: before.processes.map((item) => ({ ...item })),
    };
    expect(isEmptyPatch(buildPanoramaPatch(before, after))).toBe(true);
  });

  test("criação, exclusão e reordenação de áreas", () => {
    const before = bigDoc();
    const after = {
      ...before,
      areas: [area("a3"), area("a2")],
      actions: [...before.actions.slice(1), action("novo")],
    };
    const patch = buildPanoramaPatch(before, after);
    expect(patch.areas?.remove).toEqual(["a1"]);
    expect(patch.areas?.order).toEqual(["a3", "a2"]);
    expect(patch.actions?.remove).toEqual(["x0"]);
    expect(applyPanoramaPatch(before, patch)).toEqual(after);
  });

  test("schema do PATCH exige versão de base e não aceita documento", () => {
    expect(panoramaPatchSchema.safeParse({ actions: { remove: ["x"] } }).success).toBe(false);
    const parsed = panoramaPatchSchema.safeParse({ baseUpdatedAt: "v1" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const { baseUpdatedAt: _base, ...patch } = parsed.data;
      void _base;
      expect(isEmptyPatch(patch)).toBe(true);
    }
  });
});

describe("diffForStorage", () => {
  test("documento igual não grava nada", () => {
    const doc = bigDoc();
    const copy = structuredClone(doc);
    expect(isEmptyDiff(diffForStorage(doc, copy))).toBe(true);
  });

  test("uma edição grava uma linha, não o documento inteiro", () => {
    const doc = bigDoc();
    const next = {
      ...doc,
      actions: doc.actions.map((item) =>
        item.id === "x9" ? { ...item, progress: 50 } : item,
      ),
    };
    const diff = diffForStorage(doc, next);
    expect(diff.actions.updated.map((item) => item.id)).toEqual(["x9"]);
    expect(diff.actions.created).toHaveLength(0);
    expect(diff.actions.stepsChanged).toHaveLength(0);
    expect(diff.processes.updated).toHaveLength(0);
    expect(diff.areas.updated).toHaveLength(0);
  });

  test("só etapas ou só dimensões alteradas são regravadas com o item", () => {
    const doc = bigDoc();
    const step = { id: "s1", title: "t", responsibles: [], dueDate: "2026-02-01", done: false, notes: "" };
    const next = {
      ...doc,
      processes: doc.processes.map((item) =>
        item.id === "p1" ? { ...item, dimensions: ["d1", "d2"] } : item,
      ),
      actions: doc.actions.map((item) => (item.id === "x1" ? { ...item, steps: [step] } : item)),
    };
    const diff = diffForStorage(doc, next);
    // A linha do processo também é regravada (atualiza `updatedAt`).
    expect(diff.processes.updated.map((item) => item.id)).toEqual(["p1"]);
    expect(diff.processes.dimensionsChanged.map((item) => item.dimensions)).toEqual([["d1", "d2"]]);
    expect(diff.actions.updated).toHaveLength(0);
    expect(diff.actions.stepsChanged.map((item) => item.steps)).toEqual([[step]]);
  });

  test("mesma data em formato diferente não conta como mudança", () => {
    const doc = bigDoc();
    const next = {
      ...doc,
      processes: doc.processes.map((item) => ({ ...item, updatedAt: "2026-01-01T00:00:00Z" })),
    };
    expect(isEmptyDiff(diffForStorage(doc, next))).toBe(true);
  });

  test("só datas alteradas (createdAt/updatedAt) não gravam nem trocam a versão", () => {
    const doc = bigDoc();
    const next = {
      ...doc,
      processes: doc.processes.map((item) => ({ ...item, updatedAt: "2030-01-01T00:00:00.000Z" })),
      actions: doc.actions.map((item) => ({ ...item, createdAt: "2030-01-01T00:00:00.000Z" })),
    };
    expect(isEmptyDiff(diffForStorage(doc, next))).toBe(true);
  });

  test("recusa excluir área/processo ainda referenciado (evita cascata silenciosa)", () => {
    const doc = bigDoc();
    expect(hasBrokenReferences(doc)).toBe(false);
    // Área removida com processos nela.
    expect(hasBrokenReferences({ ...doc, areas: [area("a2")] })).toBe(true);
    // Ação com área diferente da do processo, área dela excluída.
    const misaligned = {
      ...doc,
      areas: [area("a1"), area("a2"), area("a3")],
      actions: [...doc.actions, action("y", { areaId: "a3" })],
    };
    expect(hasBrokenReferences(misaligned)).toBe(false);
    expect(hasBrokenReferences({ ...misaligned, areas: [area("a1"), area("a2")] })).toBe(true);
    // Processo removido com ações.
    expect(hasBrokenReferences({ ...doc, processes: doc.processes.slice(2) })).toBe(true);
  });

  test("detecta ids repetidos", () => {
    const doc = bigDoc();
    expect(hasDuplicateIds(doc)).toBe(false);
    expect(hasDuplicateIds({ ...doc, processes: [...doc.processes, process("p1")] })).toBe(true);
  });
});
