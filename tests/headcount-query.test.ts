import { describe, expect, test } from "bun:test";
import { headcountQueryOptions } from "../src/lib/panorama/headcount-query";
import type { HeadcountData } from "../src/lib/panorama/headcount";

describe("headcountQueryOptions", () => {
  test("chave fixa (uma única entrada no cache) e gcTime infinito", () => {
    expect([...headcountQueryOptions.queryKey]).toEqual(["panorama-headcount"]);
    expect(headcountQueryOptions.gcTime).toBe(Infinity);
    expect(headcountQueryOptions.staleTime).toBe(0);
  });

  test("payload típico de /api/demograma fica na casa de dezenas de KB", () => {
    const id = (prefix: string, index: number) => `${prefix}${String(index).padStart(24, "0")}`;
    const processes = 300;
    const shifts = 6;
    const data: HeadcountData = {
      shifts: Array.from({ length: shifts }, (_, index) => ({
        id: id("s", index),
        name: `Escala ${index}`,
        description: "Segunda a sábado, 06h–14h20",
      })),
      targets: Array.from({ length: processes }, (_, index) => ({
        processId: id("p", index),
        target: 12,
      })),
      // Pior caso: todo processo ligado a todas as escalas.
      counts: Array.from({ length: processes * shifts }, (_, index) => ({
        processId: id("p", Math.floor(index / shifts)),
        shiftId: id("s", index % shifts),
        people: 7,
      })),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(data)).length;
    console.log(`payload sintético (300 processos × 6 escalas): ${(bytes / 1024).toFixed(1)} KB`);
    expect(bytes).toBeLessThan(250 * 1024);
  });
});
