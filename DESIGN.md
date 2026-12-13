---
name: yosce
description: Interface para aplicação e gestão de avaliações práticas OSCE.
colors:
  background: "#f2f4f2"
  foreground: "#182632"
  card: "#ffffff"
  card-foreground: "#182632"
  popover: "#ffffff"
  popover-foreground: "#182632"
  primary: "#23374d"
  primary-foreground: "#ffffff"
  secondary: "#ebefef"
  secondary-foreground: "#182632"
  muted: "#ebefef"
  muted-foreground: "#49606e"
  accent: "#e7eef1"
  accent-foreground: "#263e50"
  destructive: "#dc2626"
  destructive-foreground: "#ffffff"
  border: "#d6dfe3"
  input: "#8297a2"
  ring: "#23374d"
  accent-border: "#c4d4db"
  brand-accent: "#ad583e"
  brand-light: "#ffccb8"
  station-action: "#376357"
  evaluation-partial: "#965313"
  evaluation-zero: "#a83b2d"
typography:
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
rounded:
  control: "0.625rem"
  card: "0.875rem"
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

A identidade usa as duas versões fornecidas em `assets/logo/`. O cabeçalho usa o logotipo claro sobre azul-marinho da `logo-1.jpeg`. O login usa o logotipo escuro da `logo-2.jpeg`. O favicon é um recorte do símbolo da primeira versão. Os derivados otimizados estão em `frontend/src/assets/` e integram o cache da interface offline no build autenticado.

O painel segue a gravação de 8 de dezembro de 2026. Cartões em duas colunas em tablet largo e desktop, com uma coluna em telas menores. A busca e os filtros refletem os estados da estação e os vínculos cadastrados. No checklist, o cabeçalho mantém estudante e estação visíveis. O rodapé mantém progresso, nota parcial e estado do salvamento durante a rolagem.

## Colors

| Papel | Token CSS | Valor | Uso |
|---|---|---|---|
| Fundo | `--background` | `#f2f4f2` | Fundo geral da aplicação |
| Superfície / Card | `--card` | `#ffffff` | Barra de contexto, cartões e listas |
| Tinta principal | `--foreground` | `#182632` | Títulos, rótulos principais, valores |
| Tinta secundária | `--muted-foreground` | `#49606e` | Subtítulos, metadados, descrições |
| Borda estrutural | `--border` | `#d6dfe3` | Divisórias `1px`, contornos de cards e listas |
| Borda de input | `--input` | `#8297a2` | Campos de texto e selects |
| Ação primária | `--primary` | `#23374d` | Cabeçalho, botão principal, seleção ativa e foco |
| Acento de seleção | `--accent` / `--accent-foreground` | `#e7eef1` / `#263e50` | Fundo de opção ou linha selecionada |
| Terracota | `--brand-accent` | `#ad583e` | Contorno das estações em andamento |
| Terracota clara | `--brand-light` | `#ffccb8` | Indicador de desconexão sobre o cabeçalho |
| Verde operacional | `--station-action` | `#376357` | Início de estação, progresso e resposta com pontuação máxima |
| Âmbar da avaliação | `--color-evaluation-partial` | `#965313` | Opção intermediária selecionada |
| Vermelho da avaliação | `--color-evaluation-zero` | `#a83b2d` | Opção de zero pontos selecionada |
| Erro / Destrutivo | `--destructive` | `#dc2626` | Botões para ações destrutivas |

### Semântica de estados

- **Salvo / Finalizado / Estação concluída:** `emerald` (`bg-emerald-50`, `border-emerald-200`, `text-emerald-700`).
- **Critério pendente / Estação em andamento:** `amber` (`bg-amber-50`, `border-amber-200`, `text-amber-800`).
- **Aguardando início / Em preparação / Prova encerrada:** badge secundário com texto de estado nos cartões.
- **Erro / Sem confirmação:** `red` (`bg-red-50`, `border-red-200`, `text-red-700`).
- **Zero pontos explicitamente marcado:** opção com fundo vermelho, ícone, rótulo e pontos. Um critério pendente mantém todas as opções sem preenchimento. O rodapé conta o zero como resposta.
- **Pontuação por categoria:** a seleção máxima positiva usa verde. Cada opção positiva abaixo do máximo usa âmbar. O resumo mostra a quantidade de critérios e os pontos brutos por categoria, com a nota prevista normalizada na escala de 0 a 10.

## Typography

- **Família principal:** `Inter` (`400`, `500`, `600`, `700`) com fallback de sistema e números tabulares. Rótulos de pontuação e de contexto usam a mesma família, com números tabulares.
- **Escala fixa em `rem`:** `text-2xl sm:text-3xl` para títulos de página, `text-base` para títulos de seção, `text-lg` para títulos de estação e turma, `text-sm` para controles e rótulos, `text-xs` para badges e metadados. Sem kickers/eyebrows acima de títulos.
- **Browser surfaces:** `::selection` com `--accent` e `--accent-foreground`, `caret-color: var(--primary)`, `:focus-visible` com `outline: 2px solid var(--ring)` e barra de rolagem discreta em cinza azulado.

## Layout

- **Navegação dos painéis:** avaliador e coordenador usam uma barra fixa na base em janelas com menos de `40rem` de largura e o cabeçalho azul-marinho a partir dessa largura. No celular, os ícones ficam acima dos rótulos e há espaço reservado abaixo do conteúdo para a barra. As ações de conta e de troca de perfil ficam no cabeçalho. Durante a avaliação, o rodapé do checklist mostra as ações e o progresso da estação.
- **Ergonomia de toque (tablet-first):** botões padrão `h-11` (`44px`), controles de navegação e ações principais do painel com pelo menos `48px`, opções de checklist `min-h-14` (`56px`) em grade `grid-cols-1 sm:grid-cols-3`. A lista de critérios rola entre o cabeçalho de identidade e o rodapé de progresso.
- **Movimento funcional:** `transition-colors duration-150` em estados interativos, barra de progresso `duration-150 ease-out`, zero animações decorativas.

## Elevation & Depth

Os cartões usam borda estrutural de 1 px. O diálogo usa sombra e um fundo que escurece o conteúdo atrás dele.

## Components

Configuração em `frontend/components.json` (`style: new-york`, `baseColor: zinc`, `iconLibrary: lucide`, alias `@/*` -> `src/*`).

- `button.tsx` — `default`, `destructive`, `outline`, `secondary`, `ghost`, `link` + tamanhos `sm`, `default`, `lg`, `icon`.
- `card.tsx` — `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
- `badge.tsx` — `default`, `secondary`, `outline`, `success`, `warning`, `destructive`, `neutral`.
- `input.tsx` & `label.tsx` — campos táteis (`h-11`) com foco nítido e estados `disabled`.
- `alert.tsx` — `default`, `destructive`, `warning`, `success` com suporte a `role="alert"` / `role="status"`.
- `progress.tsx` — barra baseada em `@radix-ui/react-progress`.
- `separator.tsx` — separador baseado em `@radix-ui/react-separator`.
- `skeleton.tsx` — placeholders de carregamento para listas e painéis.
- `tabs.tsx` — navegação por abas baseada em `@radix-ui/react-tabs` (utilizada em `Management.tsx`).
