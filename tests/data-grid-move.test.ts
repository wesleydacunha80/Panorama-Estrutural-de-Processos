import { describe, expect, test } from "bun:test";
import { moveItemTo } from "../src/lib/data-grid-utils";

describe("moveItemTo (arrastar coluna)", () => {
  const order = ["select", "a", "b", "c", "d", "actions"];

  test("para a direita cai depois do alvo", () => {
    expect(moveItemTo(order, "a", "c")).toEqual(["select", "b", "c", "a", "d", "actions"]);
  });

  test("para a esquerda cai antes do alvo", () => {
    expect(moveItemTo(order, "d", "b")).toEqual(["select", "a", "d", "b", "c", "actions"]);
  });

  test("vizinho equivale a trocar de lugar (mesmo efeito de Mover)", () => {
    expect(moveItemTo(order, "b", "c")).toEqual(["select", "a", "c", "b", "d", "actions"]);
    expect(moveItemTo(order, "c", "b")).toEqual(["select", "a", "c", "b", "d", "actions"]);
  });

  test("alvo igual ou ausente não muda a ordem", () => {
    expect(moveItemTo(order, "b", "b")).toBe(order);
    expect(moveItemTo(order, "b", "zz")).toBe(order);
    expect(moveItemTo(order, "zz", "b")).toBe(order);
  });
});
