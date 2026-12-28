---
name: yosce
description: Interface para aplicação e gestão de avaliações práticas OSCE.
colors:
  background: "#f1f4f1"
  foreground: "#17252f"
  card: "#ffffff"
  card-foreground: "#17252f"
  popover: "#ffffff"
  popover-foreground: "#17252f"
  primary: "#24384e"
  primary-foreground: "#ffffff"
  secondary: "#e4e9e7"
  secondary-foreground: "#17252f"
  muted: "#e9eeec"
  muted-foreground: "#4f606c"
  accent: "#e9edf1"
  accent-foreground: "#24384e"
  destructive: "#b3261e"
  destructive-foreground: "#ffffff"
  border: "#dce3e1"
  input: "#8796a1"
  ring: "#24384e"
  accent-border: "#c3ceda"
  brand-accent: "#b75c41"
  brand-light: "#ffccb8"
  station-action: "#366354"
  evaluation-partial: "#965313"
  evaluation-zero: "#a83b2d"
  primary-hover: "#1a2a3c"
  success: "#366354"
  success-soft: "#e3efe9"
  warning: "#955113"
  warning-soft: "#fbf0df"
  destructive-soft: "#fbe9e7"
  pending: "#c3ceda"
  sidebar: "#24384e"
  sidebar-accent: "#41526a"
  sidebar-track: "#1a2a3a"
typography:
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
rounded:
  control: "0.625rem"
  card: "1rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.control}"
    height: "2.75rem"
---

# Sistema visual da yosce

## Overview

Sistema visual construído em **Tailwind CSS v4 + shadcn/ui (New York / Zinc)** + **Lucide React**, calibrado ao nível de precisão operacional de **Linear, Vercel e Cal.com**. Projetado *tablet-first* para a jornada do examinador em sala OSCE e estruturado para escalar para as telas de gestão da coordenação no desktop.

A identidade usa as duas versões fornecidas em `assets/logo/`. A barra lateral e a barra superior usam o logotipo claro sobre azul-marinho da `logo-1.jpeg`. O login usa o logotipo escuro da `logo-2.jpeg`. O favicon é um recorte do símbolo da primeira versão. Os derivados otimizados estão em `frontend/src/assets/` e integram o cache da interface offline no build autenticado.

A coordenação segue os protótipos do Paper exportados no KAN-21 (22 telas da página 1, dezembro de 2026). O painel do avaliador segue a gravação de 8 de dezembro de 2026. Cartões em duas colunas em tablet largo e desktop, com uma coluna em telas menores. A busca e os filtros refletem os estados da estação e os vínculos cadastrados. No checklist, o cabeçalho mantém estudante e estação visíveis. O rodapé mantém progresso, nota parcial e estado do salvamento durante a rolagem.

## Colors

| Papel | Token CSS | Valor | Uso |
|---|---|---|---|
| Fundo | `--background` | `#f1f4f1` | Fundo geral da aplicação |
| Superfície / Card | `--card` | `#ffffff` | Barra de contexto, cartões e listas |
| Tinta principal | `--foreground` | `#17252f` | Títulos, rótulos principais, valores |
| Tinta secundária | `--muted-foreground` | `#4f606c` | Subtítulos, metadados, descrições |
| Borda estrutural | `--border` | `#dce3e1` | Divisórias `1px`, contornos de cards e listas |
| Borda de input | `--input` | `#8796a1` | Campos de texto e selects |
| Ação primária | `--primary` | `#24384e` | Cabeçalho, botão principal, seleção ativa e foco |
| Acento de seleção | `--accent` / `--accent-foreground` | `#e9edf1` / `#24384e` | Fundo de opção ou linha selecionada |
| Terracota | `--brand-accent` | `#b75c41` | Contorno das estações em andamento |
| Terracota clara | `--brand-light` | `#ffccb8` | Indicador de desconexão sobre o cabeçalho |
| Verde operacional | `--station-action` | `#366354` | Início de estação, progresso e resposta com pontuação máxima |
| Âmbar da avaliação | `--color-evaluation-partial` | `#965313` | Opção intermediária selecionada |
| Vermelho da avaliação | `--color-evaluation-zero` | `#a83b2d` | Opção de zero pontos selecionada |
| Erro / Destrutivo | `--destructive` | `#b3261e` | Botões para ações destrutivas |

### Semântica de estados

- **Finalizado / Prova aberta / Sucesso:** `--success` sobre `--success-soft`.
- **Rascunho / Prova encerrada / Atenção:** `--warning` sobre `--warning-soft`.
- **Pendente / Ausente / Em preparação:** badge secundário neutro. Na barra de progresso, pendente usa `--pending`.
- **Erro:** `--destructive` sobre `--destructive-soft`.
- **Aproveitamento por critério:** abaixo de 50% usa `--destructive`, de 50% a 74% usa `--warning` e a partir de 75% usa `--success`. O percentual acompanha sempre a cor.
- **Zero pontos explicitamente marcado:** opção com fundo vermelho, ícone, rótulo e pontos. Um critério pendente mantém todas as opções sem preenchimento. O rodapé conta o zero como resposta.
- **Pontuação por categoria:** a seleção máxima positiva usa verde. Cada opção positiva abaixo do máximo usa âmbar. O resumo mostra a quantidade de critérios e os pontos brutos por categoria, com a nota prevista normalizada na escala de 0 a 10.

## Typography

- **Família:** `Inter` (`400`, `500`, `600`, `700`) com fallback de sistema e algarismos proporcionais.
- **Título de página:** 26 px no celular e 30 px a partir de `md`, peso 600 e espaçamento de -0,035em. Sai sempre de `PageHeader`.
- **Seções e diálogos:** 18 px em seções, 20 px em títulos de cartão em destaque e 22 px em diálogos.
- **Corpo:** 15 px em tabelas, controles e descrições. 14 px em detalhes, rótulos de campo e textos de apoio do dashboard. 13 px em badges.
- **Números em destaque:** 44 px, peso 600, com o contexto ao lado ("1 de 3 avaliações finalizadas").
- Não há rótulos acima dos títulos (kickers).
- **Navegador:** `::selection` com `--accent`, `caret-color` com `--primary` e `:focus-visible` com contorno de 2 px em `--ring`.

## Layout

- **Navegação:** a partir de `lg` (1024 px), `Sidebar` do shadcn em azul-marinho, com 232 px, menu, troca de perfil ("Usar o yosce como") e "Minha conta". Ela recolhe para 76 px, só com ícones e tooltips, pelo botão "Recolher menu", pela borda da barra ou por Ctrl+B. A escolha fica no cookie `sidebar_state`. Abaixo de `lg`, barra superior de 64 px com o mesmo menu em gaveta (`Sheet`). Configurações, troca de instituição e saída ficam em "Minha conta".
- **Conteúdo:** `page-content` limita a largura a 1208 px, com margens de 20 px no celular, 32 px em tablet e 48 px a partir de `xl`.
- **Estrutura da página:** `PageHeader` (voltar, título, badge, descrição e ações), filtros e lista em cartão branco. Os cabeçalhos das tabelas somem no celular e cada linha vira um cartão empilhado.
- **Toque:** botões de 44 px e ações dentro de linhas de 40 px. Opções do checklist têm no mínimo 56 px.
- **Movimento:** transições de cor de 150 ms. A barra lateral recolhe em 200 ms e a gaveta desliza em 300 ms (`tw-animate-css`). Sem animação decorativa, e a barra respeita `prefers-reduced-motion`.

## Elevation & Depth

Os cartões usam borda estrutural de 1 px. O diálogo usa sombra e um fundo que escurece o conteúdo atrás dele.

## Components

Configuração em `frontend/components.json` (`style: new-york`, `baseColor: zinc`, `iconLibrary: lucide`, alias `@/*` -> `src/*`).

- `button.tsx` — `default`, `destructive`, `outline`, `outline-destructive`, `secondary`, `ghost`, `link` + tamanhos `sm`, `default`, `lg`, `icon`.
- `card.tsx` — `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
- `badge.tsx` — `default`, `secondary`, `outline`, `success`, `warning`, `destructive`, `neutral`.
- `input.tsx` & `label.tsx` — campos táteis (`h-11`) com foco nítido e estados `disabled`.
- `alert.tsx` — `default`, `destructive`, `warning`, `success` com suporte a `role="alert"` / `role="status"`.
- `progress.tsx` — barra baseada em `@radix-ui/react-progress`.
- `separator.tsx` — separador baseado em `@radix-ui/react-separator`.
- `skeleton.tsx` — placeholders de carregamento para listas e painéis.
- `sidebar.tsx`, `sheet.tsx` e `tooltip.tsx` — componentes oficiais do shadcn, com os tokens `--sidebar-*` e as medidas do protótipo.
- `tabs.tsx` — abas sublinhadas baseadas em `@radix-ui/react-tabs` (detalhe da prova).

Componentes de composição em `frontend/src/components/`:

- `AppShell.tsx` — casca das páginas com menu, com o `SidebarProvider`.
- `AppHeader.tsx` — conteúdo da barra lateral, barra superior e menu da conta.
- `PageHeader.tsx` — cabeçalho de todas as páginas.
- `StatePanel.tsx` — estados vazio, de erro e de conclusão, sempre com o próximo passo, e o esqueleto de listas.
- `SearchField.tsx`, `ActionMenu.tsx` e `UpdatedAgo.tsx` — busca, menu "mais ações" e horário da última atualização.

As confirmações dizem a consequência no título ou no texto e nomeiam a ação no botão ("Encerrar mesmo assim", "Manter turma"). Diálogos com botão "Cancelar" não repetem o fechamento em um "X".
