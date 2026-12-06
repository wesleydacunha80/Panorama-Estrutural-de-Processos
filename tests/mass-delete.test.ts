import { describe, expect, test } from "bun:test";
import { massDeleteDenied } from "@/lib/panorama/mass-delete";

const area = (id: string) => ({ id, name: id, color: "#000" });
const process = (id: string, areaId = "a1") => ({ id, areaId }) as never;
const action = (id: string, processId = "p1") => ({ id, processId }) as never;

function doc(areas: number, processes: number, actions: number) {
  return {
    areas: Array.from({ length: areas }, (_, i) => area(`a${i + 1}`)),
    processes: Array.from({ length: processes }, (_, i) => process(`p${i + 1}`)),
    actions: Array.from({ length: actions }, (_, i) => action(`x${i + 1}`)),
  };
}

describe("massDeleteDenied", () => {
  test("recusa esvaziar o documento (incidente de 06/12)", () => {
    expect(massDeleteDenied(doc(7, 36, 57), doc(0, 0, 0))).not.toBeNull();
  });

  test("aceita documento vazio quando já estava vazio", () => {
    expect(massDeleteDenied(doc(0, 0, 0), doc(0, 0, 0))).toBeNull();
  });

  test("aceita edição sem exclusões e exclusões comuns da interface", () => {
    expect(massDeleteDenied(doc(7, 36, 57), doc(7, 36, 57))).toBeNull();
    // uma área (sem processos), um processo, várias ações em lote
    expect(massDeleteDenied(doc(7, 36, 57), doc(6, 35, 40))).toBeNull();
  });

  test("recusa várias áreas ou muitos processos num salvamento", () => {
    expect(massDeleteDenied(doc(7, 36, 57), doc(5, 36, 57))).not.toBeNull();
    expect(massDeleteDenied(doc(7, 36, 57), doc(7, 32, 57))).not.toBeNull();
  });

  test("recusa apagar todas as ações quando havia muitas", () => {
    expect(massDeleteDenied(doc(7, 36, 57), doc(7, 36, 0))).not.toBeNull();
    expect(massDeleteDenied(doc(7, 36, 3), doc(7, 36, 0))).toBeNull();
  });
});
