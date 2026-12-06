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

## Overview

**Creative North Star: "A Sala de Controle"**

O Panorama é uma sala de controle para a estrutura de processos da empresa. A barra marinho no topo é o console fixo: ela não muda de cor no tema escuro e ancora todas as telas. Abaixo dela, cards brancos sobre um fundo cinza-azulado funcionam como painéis de instrumentos. Cada um mostra uma leitura (um processo, um indicador, uma ação) e cada leitura carrega um estado codificado por cor: Funcionando, Estruturando, Em alerta, Crítico. O usuário entra para descobrir o que está crítico e o que precisa ser feito agora. A interface responde a isso antes de qualquer outra coisa.

O tom é claro, direto e operacional. A densidade é alta de propósito: botões e campos com 2rem de altura, texto de corpo em 0.875rem, números em fonte tabular, muitos painéis por tela. A cor é reservada para o sinal. Os neutros são todos tingidos com o mesmo azul da marca (matiz ~250–258), então nada na tela é cinza puro. Por isso, quando aparece um vermelho crítico ou um âmbar de alerta, ele se destaca sem disputar com nada. O acabamento aparece em detalhes precisos: curvas de movimento próprias, escala de 0.97 ao pressionar, barras de rolagem discretas, números alinhados.

O app roda na web, no desktop (Tauri) e no Android, e o celular é tratado como cidadão de primeira classe. Abaixo de 64rem a navegação desce para uma barra de abas no rodapé, os modais viram folhas em tela cheia acima dela e os alvos de toque crescem. O tema escuro não é a inversão do claro: é a mesma família de azul com degraus de luminosidade medidos para contraste WCAG.

**Key Characteristics:**
- Barra marinho de marca, fixa e translúcida, igual nos dois temas.
- Cards brancos quase planos sobre um fundo cinza-azulado; separação por anel e tom, não por sombra.
- Cor semântica (status, prioridade, eixo) concentrada em chips, ícones e pontos pequenos.
- Componentes compactos (2rem) e tipografia pequena e precisa, com números tabulares.
- Base tipográfica ampliada (`html { font-size: 112.5% }`): 1rem = 18px.
- Navegação adaptativa: abas em pílula no topo, abas no rodapé em telas menores.

## Colors

Uma paleta de neutros azulados com dois azuis de marca e uma camada semântica vívida, usada apenas onde há informação. Todos os valores são OKLCH em `src/app/globals.css`, que é a fonte da verdade. Cada token tem uma versão própria para o tema escuro, ajustada à mão.

### Primary
- **Azul Sinal** (`primary`): é o azul que diz "aqui você age". Aparece no botão padrão, em links ("Gerenciar Plano de Ação →"), no anel de foco (`ring`), na seleção de texto e no eixo Administração. No escuro sobe para luminosidade 0.70 com texto escuro, mas só como texto, traço e controle pequeno (links, foco, seleção, checkbox): o botão padrão pinta com o token `action`, que no escuro é o mesmo azul do `navy`.
- **Marinho de Comando** (`navy`): a cor da marca. Pinta a barra superior, a barra de abas do rodapé, as faixas de cabeçalho de tabela, a barra flutuante de ações em massa e os botões de confirmação dos diálogos ("Salvar"). No escuro, os botões viram um azul médio de croma contido (`oklch(0.54 0.13 258)`, texto 4.9:1), o mesmo do botão padrão: o tema escuro tem um único azul de botão. As faixas recebem `.surface-navy` (um degrau mais claro que o card) e a barra superior recebe `.surface-navy-brand`.

### Secondary
- **Eixos do panorama** (`comercial`, `operacao`, `trafego`, `administracao`): verde, laranja, amarelo-âmbar e Azul Sinal. Codificam as quatro áreas da empresa. Em `operacao` e `trafego` o texto é marinho, porque o fundo é claro demais para texto branco.

### Tertiary
- **Estados de processo** (`success`, `info`, `warning`, `critical`): Funcionando, Estruturando, Em alerta e Crítico. Na prática, o hex de cada status vem do catálogo editável no admin (padrões `#16a34a`, `#0284c7`, `#f59e0b`, `#dc2626`) e é aplicado como tinta de 10% no fundo, anel de 33% e texto na cor cheia.
- **Destrutivo** (`destructive`): o mesmo vermelho do Crítico. Nos botões aparece como tinta (10% de fundo, texto vermelho), nunca como bloco sólido.

### Neutral
- **Névoa Azulada** (`background`): o fundo da página, um cinza-azulado bem claro que deixa os cards brancos saltarem sem sombra.
- **Papel** (`card`, `popover`): branco puro para painéis, diálogos e menus.
- **Tinta Marinho** (`foreground`): o texto principal. Não é preto: é um marinho escuro de croma 0.068.
- **Grafite Azulado** (`muted-foreground`): texto secundário, descrições, legendas e rótulos de estatística.
- **Véus** (`secondary`, `muted`, `accent`): fundos de hover, rodapés de card e diálogo (`muted/50`) e botões secundários.
- **Linha Fria** (`border`, `input`): divisórias e bordas de campo. A borda de campo é um degrau mais escura e, no escuro, mantém contraste ≥ 3:1.

### Named Rules
**The Signal Only Rule.** Cor saturada só aparece quando informa um status, uma prioridade, um eixo ou uma ação. Superfícies, cabeçalhos de card e decoração ficam nos neutros azulados.

**The Same Hue Rule.** Todo neutro, nos dois temas, fica no matiz 248–258 da marca. Nunca use cinza puro (`neutral`, `zinc`) em superfície ou texto.

**The Catalog Wins Rule.** A cor e o ícone de um status vêm do catálogo do admin (`statusInfo(...).hex`). As classes Tailwind em `STATUS_META` existem só como fallback.

## Typography

**Display Font:** Inter (com ui-sans-serif, system-ui)
**Body Font:** Inter
**Label/Mono Font:** Geist Mono, para códigos e valores técnicos

**Character:** Uma única família sans neutra e muito legível, trabalhada por peso e tamanho em vez de contraste entre fontes. Os títulos usam `tracking-tight` e peso 600–700. Números vivem em `tabular-nums` para que colunas e indicadores não dancem.

### Hierarchy
- **Display** (700, 1.875rem, line-height 1, tabular): números de KPI no dashboard, no panorama, no demograma e no centro dos donuts. Nos KPIs começa em 1.5rem e sobe para 1.875rem a partir de `sm` (`md` no demograma); o centro dos donuts fica fixo em 1.875rem.
- **Headline** (700, 1.5rem, tracking-tight): o `h1` de cada tela (`PanoramaShell`), com 1.25rem no celular. As telas de admin usam 600.
- **Title** (600, 1rem, leading-snug, tracking-tight): títulos de card e de diálogo.
- **Body** (400–500, 0.875rem, ~1.43): o texto padrão de botões, campos, tabelas e descrições. Descrições longas param em `max-w-3xl`.
- **Label** (500, 0.75rem): rótulos, metadados e textos de apoio. É o tamanho mais usado do app.
- **Micro** (600, 11px fixo, line-height 1): chips de status, prioridade e situação de ação, além do subtítulo da marca. As abas do rodapé usam 10px (9px abaixo de 360px).

### Named Rules
**The 18px Root Rule.** A raiz é 112.5%, então todo valor em rem rende 12,5% maior que o padrão do Tailwind (`h-8` = 36px, `text-sm` = 15.75px). Tamanhos em px (`text-[11px]`) não crescem: use-os só para micro-rótulos que precisam ficar fixos.

**The Tabular Rule.** Qualquer número que se compara com outro (tabelas, cards, KPIs, contagens) usa `tabular-nums`. Tabelas e `[data-slot=card]` já herdam isso.

## Layout

A página é uma coluna central: `main` em `max-w-375` (93.75rem) com `px-4 sm:px-6 py-6`. O conteúdo do header alinha em 1500px no app e em `max-w-6xl` no admin. As telas empilham seções com `gap-5` (`PanoramaShell`). Os cards usam padding interno de 1rem, ou 0.75rem no tamanho `sm`. O ritmo segue a escala de 0.25rem do Tailwind, com predominância de 0.5 / 0.75 / 1 / 1.25 / 1.5rem.

A responsividade é estrutural, não cosmética:
- **< 40rem (sm):** diálogos ocupam a tela toda acima da barra de abas, com rodapé de botões fixo; confirmações curtas viram folha inferior.
- **< 64rem (lg) no app / < 48rem (md) no admin:** a navegação vai para a barra de abas do rodapé e a altura dela fica reservada em `--bottom-nav-height`, incluindo `safe-area-inset-bottom`.
- **lg → 1400px → 2xl:** as abas do topo começam só com texto curto, ganham ícone a partir de 1400px e o rótulo numerado ("1. Panorama") a partir de 2xl.
- **viewport-fit=cover:** o conteúdo respeita os recortes da tela (notch) em todas as bordas.

## Elevation & Depth

O sistema é plano em repouso, e a sombra marca camada. Cards e estatísticas se separam do fundo pelo contraste de tom (branco sobre névoa azulada) e por um anel de 8% da cor do texto, com uma sombra quase imperceptível de 1–3px. Sombra marcada só aparece em quem flutua sobre o conteúdo: a barra superior, a barra de abas do rodapé, diálogos, a barra de ações em massa e o botão flutuante do celular. No tema escuro, os cards não têm sombra: a profundidade vem dos degraus de luminosidade (página 0.155 → card 0.215 → popover 0.25).

### Shadow Vocabulary
- **Repouso de card** (`box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 3px 0 rgb(0 0 0 / 0.03)` + anel `foreground/8%`): todo card.
- **Botão primário** (`shadow-xs` tingida de `action/20%`; `black/25%` no escuro): dá ao botão de ação um leve relevo da própria cor.
- **Barra fixa** (`0 1px 0 0 rgb(0 0 0 / 0.04), 0 4px 16px -8px rgb(0 0 0 / 0.25)`, invertida no rodapé): header e abas, combinada com `backdrop-blur-md` sobre `navy/90`.
- **Camada flutuante** (`shadow-2xl shadow-black/10` + anel `foreground/10%`): diálogos, alertas e barra de ações em massa.

### Named Rules
**The Layer Shadow Rule.** Uma sombra visível diz "isto está por cima do resto". Se o elemento não flutua, não ganha sombra além da de repouso.

## Shapes

Os cantos são suaves e partem de um único raio base de 0.625rem (`--radius`), multiplicado por uma escala: sm ×0.6, md ×0.8, lg ×1, xl ×1.4, 2xl ×1.8. Controles (botões, campos) usam `lg`, cards usam `xl` e diálogos usam `2xl` (no celular, só o topo é arredondado). Navegação, badges genéricos, pontos de status, o botão flutuante e as barras de progresso usam a pílula (`rounded-full`). Chips de status são mais quadrados (`md`), para ler como etiqueta e não como botão. Bordas são de 1px. Contornos de destaque são anéis `inset`, que não deslocam o layout.

## Components

### Buttons
Compactos e precisos: muitos cabem numa linha, e cada clique dá uma resposta curta e física.
- **Shape:** cantos suaves (`rounded-lg`, 0.625rem), altura de 2rem no padrão (1.5rem xs, 1.75rem sm, 2.25rem lg), padding horizontal de 0.625rem e ícones de 1rem. Os tamanhos `xs` e `sm` usam um raio menor (`min(radius-md, 10–12px)`).
- **Primary:** pinta com o token `action` (Azul Sinal no claro, o azul do `navy` no escuro), texto branco e sombra tingida; o hover baixa para 90% de opacidade.
- **Navy (confirmação):** Marinho de Comando com `hover:bg-navy/90`. É a ação principal de diálogos e de telas de cadastro ("Salvar", "Nova área").
- **Outline / Secondary / Ghost:** fundo da página com borda, véu `secondary` e transparente. Outline e Ghost passam para `muted` no hover; Secondary escurece 5% em direção ao texto. Todos ficam marcados quando `aria-expanded`.
- **Destructive:** tinta vermelha de 10% com texto vermelho. Nunca é sólido.
- **Hover / Focus / Active:** transição de 150ms em `--ease-out`; foco com borda `ring` e anel de 3px a 50%; escala 0.97 ao pressionar (só com `motion-safe` e nunca em gatilhos de popup); desabilitado a 50% de opacidade.

### Chips
- **Status:** 11px semibold, `rounded-md`, tinta de 10% da cor do status, anel interno de 33% e ícone de 0.75rem antes do rótulo.
- **Prioridade (Alta / Média / Baixa):** a mesma forma em vermelho, âmbar ou ardósia.
- **Dimensão (Pe / Pr / T):** etiqueta mínima de 10px, cantos `rounded`, borda neutra e fundo `muted/70`, com a descrição no `title`.
- **Badge genérico:** pílula de 1.25rem, 0.75rem medium.

### Cards / Containers
- **Corner Style:** `rounded-xl` (0.875rem).
- **Background:** `card` (branco; no escuro, 0.215).
- **Shadow Strategy:** repouso de card (ver Elevation).
- **Border:** anel de 8% (10% no escuro), não `border`.
- **Internal Padding:** 1rem; 0.75rem em `size="sm"`. O rodapé fica em `bg-muted/50` com borda superior.
- **KPIs:** as telas montam o próprio markup (valor Display, rótulo em `muted-foreground`). O componente `src/components/ui/stat.tsx` (valor 1.5rem medium, indicador em pílula ou quadrado tingido) existe, mas hoje não é usado em nenhuma tela.

### Inputs / Fields
- **Style:** 2rem de altura, borda `input` de 1px, fundo transparente (`input/30` no escuro) e `rounded-lg`. O texto é 1rem no celular (evita o zoom do iOS) e 0.875rem a partir de md.
- **Focus:** borda `ring` com anel de 3px a 50%, igual ao botão.
- **Error / Disabled:** `aria-invalid` deixa a borda vermelha com anel vermelho de 20%; desabilitado usa `input/50` com opacidade de 50%. Campos de senha escondem o botão nativo de revelar e usam o próprio.

### Navigation
- **Barra superior:** 3.5rem, marinho a 90% com `backdrop-blur-md` (95% sólido onde não há `backdrop-filter`), fixa no topo e igual nos dois temas. A marca tem selo quadrado com gradiente branco sutil, ícone `Layers` e "Panorama Estrutural" com o subtítulo "Processos · Status · Plano de ação".
- **Abas (topo):** pílulas de 2rem com texto a 70% de opacidade. Hover em `white/8`. A aba ativa tem `white/15` com anel interno de 12% e `aria-current="page"`.
- **Abas (rodapé, < lg):** ícone de 1.25rem dentro de uma pílula (`white/18` quando ativa) sobre um rótulo curto de 10px. Ao navegar, fecha o modal aberto antes.

### Status Indicator (Signature)
Ícone, ponto e chip de status formam a unidade de leitura do panorama. O ícone (`circle-check`, `info`, `triangle-alert`, `circle-x` por padrão) vai pintado na cor do catálogo. O ponto tem 0.625rem e serve para listas densas. O chip é usado onde o rótulo precisa estar escrito. Os três sempre leem a cor de `statusInfo`, nunca uma cor fixa.

### Dialogs
No desktop, o diálogo fica centrado no espaço acima da barra de abas, com `rounded-2xl`, zoom de entrada de 95% e rodapé em `muted/50`. No celular, ocupa a tela toda, entra deslizando de baixo com `--ease-drawer` e mantém o rodapé de botões preso, com o X acompanhando a rolagem.

## Do's and Don'ts

### Do:
- **Do** reservar cor saturada para status, prioridade, eixo e ação (The Signal Only Rule).
- **Do** usar `bg-navy text-navy-foreground hover:bg-navy/90` na ação de confirmação de diálogos e telas de cadastro, e `primary` para ações gerais e links.
- **Do** ler cor e ícone de status do catálogo (`statusInfo`) e aplicar como tinta de 10% + anel interno + texto cheio.
- **Do** manter controles em 2rem de altura e cantos `rounded-lg`; cards em `rounded-xl`; diálogos em `rounded-2xl`.
- **Do** usar `tabular-nums` em qualquer número comparável.
- **Do** usar as curvas do tema (`--ease-out`, `--ease-in-out`, `--ease-drawer`), transições de 150–200ms e escala de 0.97 no `:active`, sempre com `motion-safe`. Com movimento reduzido, mantenha os fades e remova deslocamento e escala.
- **Do** reservar a altura da barra de abas (`--bottom-nav-height`) em tudo que é fixo no rodapé, e respeitar `env(safe-area-inset-*)`.
- **Do** definir toda nova cor nos dois temas, conferindo o contraste no escuro.

### Don't:
- **Don't** usar cinza puro (`neutral`, `zinc`, `gray`) em superfícies ou texto: os neutros são azulados.
- **Don't** pintar botões destrutivos de vermelho sólido: o destrutivo é sempre tinta.
- **Don't** dar sombra marcada a algo que não flutua: card em repouso só tem a sombra de 1–3px e o anel.
- **Don't** trocar a barra marinho por cinza ou por branco no tema escuro: ela é a âncora da marca nos dois temas.
- **Don't** usar px para texto de leitura: a base de 18px precisa escalar. Px só para micro-rótulos de 9–11px.
- **Don't** usar `ease`, `ease-in-out` ou `linear` nativos em interface: as curvas do tema os substituem.
