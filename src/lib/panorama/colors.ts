import type { CSSProperties } from "react";

/** Cores sugeridas para novas áreas (sem qualquer dado inicial). */
export const AREA_COLOR_PALETTE = [
  "#15803D",
  "#0F766E",
  "#0369A1",
  "#1D4ED8",
  "#6D28D9",
  "#7E22CE",
  "#A21CAF",
  "#BE185D",
  "#B91C1C",
  "#C2410C",
  "#B45309",
  "#A16207",
  "#FBBF24",
  "#475569",
  "#0F172A",
];

function normalizeHex(hex: string) {
  const value = hex.trim().replace(/^#/, "");
  if (value.length === 3) {
    return value
      .split("")
      .map((char) => char + char)
      .join("");
  }
  return value;
}

export function isValidHex(hex: string) {
  return /^#?[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function hexToRgb(hex: string) {
  const value = normalizeHex(hex);
  const int = Number.parseInt(value, 16);

  return {
    r: (int >> 16) & 255,
    g: (int >> 8) & 255,
    b: int & 255,
  };
}

export function relativeLuminance(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const channels = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(a: string, b: string) {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);

  return (lighter + 0.05) / (darker + 0.05);
}

/** Texto do cabeçalho da área: branco ou navy, o que tiver melhor contraste. */
export function readableTextColor(background: string) {
  const white = contrastRatio(background, "#ffffff");
  const navy = contrastRatio(background, "#0f172a");

  return white >= navy ? "#ffffff" : "#0f172a";
}

export function textColorName(background: string) {
  return readableTextColor(background) === "#ffffff" ? "branco" : "navy";
}

export function contrastLabel(background: string) {
  const color = readableTextColor(background);
  const ratio = contrastRatio(background, color);
  const aa = ratio >= 4.5 ? "AA ✓" : "AA ✗";

  return {
    color,
    colorName: color === "#ffffff" ? "branco" : "navy",
    ratio,
    label: `${ratio.toFixed(1).replace(".", ",")}:1 (${aa})`,
  };
}

/**
 * Cor quase preta (ex.: navy #0F172A): como cor de ícone ela some no tema
 * escuro, então lá o ícone fica branco (no claro mantém a cor da área).
 */
export function isVeryDark(hex: string | undefined) {
  return Boolean(hex && isValidHex(hex) && relativeLuminance(hex) < 0.03);
}

/**
 * Props de cor para um ícone tingido com `color`: cores quase pretas viram
 * brancas no tema escuro. Combine `className` com o restante das classes.
 */
export function iconTint(color: string | undefined): {
  className?: string;
  style?: CSSProperties;
} {
  if (!color) return {};
  if (!isVeryDark(color)) return { style: { color } };
  return {
    className: "text-(--icon-tint) dark:text-white",
    style: { "--icon-tint": color } as CSSProperties,
  };
}

export function withAlpha(hex: string, alpha: number) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
