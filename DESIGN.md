---
name: Panorama Estrutural de Processos
description: Sala de controle dos processos da empresa — status, eixos e plano de ação num relance.
colors:
  primary: "oklch(0.555 0.1794 257.44)"
  primary-foreground: "oklch(1 0 0)"
  action: "oklch(0.555 0.1794 257.44)"
  action-foreground: "oklch(1 0 0)"
  navy: "oklch(0.2813 0.0692 252.26)"
  navy-foreground: "oklch(0.9738 0.0086 247.91)"
  background: "oklch(0.957 0.0063 255.48)"
  foreground: "oklch(0.264 0.0678 255.34)"
  card: "oklch(1 0 0)"
  secondary: "oklch(0.9341 0.0132 251.56)"
  muted: "oklch(0.944 0.0097 252.81)"
  muted-foreground: "oklch(0.5069 0.0367 251.4)"
  accent: "oklch(0.9543 0.0166 250.84)"
  border: "oklch(0.9125 0.0122 247.96)"
  input: "oklch(0.8964 0.0157 248)"
  destructive: "oklch(0.5758 0.2088 29.48)"
  success: "oklch(0.5245 0.1358 150.21)"
  warning: "oklch(0.8114 0.1656 84.96)"
  info: "oklch(0.5148 0.1462 252.87)"
  critical: "oklch(0.5758 0.2088 29.48)"
  comercial: "oklch(0.6124 0.1578 150.05)"
  operacao: "oklch(0.6994 0.1643 55.74)"
  trafego: "oklch(0.8114 0.1656 84.96)"
  administracao: "oklch(0.555 0.1794 257.44)"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "\"tnum\""
  headline:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
  micro:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1
  mono:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  sm: "0.375rem"
  md: "0.5rem"
  lg: "0.625rem"
  xl: "0.875rem"
  2xl: "1.125rem"
  4xl: "1.625rem"
  full: "9999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.action-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 0.625rem"
    height: "2rem"
  button-navy:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.navy-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 0.625rem"
    height: "2rem"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: "0 0.625rem"
    height: "2rem"
  button-outline-hover:
    backgroundColor: "{colors.muted}"
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
  button-destructive:
    textColor: "{colors.destructive}"
    rounded: "{rounded.lg}"
    height: "2rem"
  input:
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0.25rem 0.625rem"
    height: "2rem"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "1rem"
  status-badge:
    typography: "{typography.micro}"
    rounded: "{rounded.md}"
    padding: "0.125rem 0.375rem"
  badge:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.4xl}"
    height: "1.25rem"
    padding: "0.125rem 0.5rem"
  app-header:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.navy-foreground}"
    height: "3.5rem"
  nav-tab:
    textColor: "{colors.navy-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "0 0.75rem"
    height: "2rem"
---

# Design System: Panorama Estrutural de Processos

<!-- impeccable:design-map -->
Name: Panorama Estrutural de Processos
Colors: primary: primary oklch(0.555 0.1794 257.44); secondary: comercial oklch(0.6124 0.1578 150.05); tertiary: destructive oklch(0.5758 0.2088 29.48); neutral: background oklch(0.957 0.0063 255.48) (+20 more in the sidecar)
Fonts: Inter (display, headline, title, body, label, micro); Geist Mono (mono)
Spacing: 1 0.25rem, 2 0.5rem, 3 0.75rem, 4 1rem, 5 1.25rem, 6 1.5rem
Radius: sm 0.375rem, md 0.5rem, lg 0.625rem, xl 0.875rem, 2xl 1.125rem, 4xl 1.625rem, full 9999px
North Star: "A Sala de Controle"
Rules:
- The Signal Only Rule. Cor saturada só aparece quando informa um status, uma prioridade, um eixo ou uma ação.
- The Same Hue Rule. Todo neutro, nos dois temas, fica no matiz 248–258 da marca.
- The Catalog Wins Rule. A cor e o ícone de um status vêm do catálogo do admin (`statusInfo(...).hex`).
- The 18px Root Rule. A raiz é 112.5%, então todo valor em rem rende 12,5% maior que o padrão do Tailwind (`h-8` = 36px, `text-sm` = 15.75px).
- The Tabular Rule. Qualquer número que se compara com outro (tabelas, cards, KPIs, contagens) usa `tabular-nums`.
- The Layer Shadow Rule. Uma sombra visível diz "isto está por cima do resto".
Elevation:
- Repouso de card: 0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 3px 0 rgb(0 0 0 / 0.03)
- Botão primário: shadow-xs
- Barra fixa: 0 1px 0 0 rgb(0 0 0 / 0.04), 0 4px 16px -8px rgb(0 0 0 / 0.25)
- Camada flutuante: shadow-2xl shadow-black/10
Don't:
- Don't usar cinza puro (`neutral`, `zinc`, `gray`) em superfícies ou texto: os neutros são azulados.
- Don't pintar botões destrutivos de vermelho sólido: o destrutivo é sempre tinta.
- Don't dar sombra marcada a algo que não flutua: card em repouso só tem a sombra de 1–3px e o anel.
- Don't trocar a barra marinho por cinza ou por branco no tema escuro: ela é a âncora da marca nos dois temas.
- Don't usar px para texto de leitura: a base de 18px precisa escalar.
- Don't usar `ease`, `ease-in-out` ou `linear` nativos em interface: as curvas do tema os substituem.
Do:
- Do reservar cor saturada para status, prioridade, eixo e ação (The Signal Only Rule).
- (+7 more)
Map: src/app/globals.css
Map: src/components/ui/stat.tsx
Full: .impeccable/design-full.md (read a section when you need its detail)
