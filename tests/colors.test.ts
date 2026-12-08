import { describe, expect, test } from "bun:test";
import { AREA_COLOR_PALETTE, iconTint, isVeryDark } from "@/lib/panorama/colors";

describe("iconTint", () => {
  test("cor comum: só a cor inline; sem cor: nada", () => {
    expect(iconTint("#15803D")).toEqual({ style: { color: "#15803D" } });
    expect(iconTint(undefined)).toEqual({});
  });

  test("cor quase preta: cor da área no claro e branco no escuro (sem style.color, que venceria a classe)", () => {
    const tint = iconTint("#0F172A");
    expect(tint.className).toBe("text-(--icon-tint) dark:text-white");
    expect(tint.style).toEqual({ "--icon-tint": "#0F172A" } as never);
  });
});

describe("isVeryDark (ícone branco no tema escuro)", () => {
  test("só o navy quase preto da paleta de áreas", () => {
    expect(AREA_COLOR_PALETTE.filter((color) => isVeryDark(color))).toEqual(["#0F172A"]);
  });

  test("sem cor ou cor inválida não conta como escura", () => {
    expect(isVeryDark(undefined)).toBe(false);
    expect(isVeryDark("")).toBe(false);
    expect(isVeryDark("navy")).toBe(false);
    expect(isVeryDark("#000000")).toBe(true);
  });
});
