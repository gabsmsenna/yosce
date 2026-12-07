# Design System — Easy OSCE

Sistema visual construído em **Tailwind CSS v4 + shadcn/ui (New York / Zinc)** + **Lucide React**, calibrado ao nível de precisão operacional de **Linear, Vercel e Cal.com**. Projetado *tablet-first* para a jornada do examinador em sala OSCE e estruturado para escalar para as telas de gestão da coordenação no desktop.

## 1. Tokens de Cor (`frontend/src/style.css`)

| Papel | Token CSS | Valor | Uso |
|---|---|---|---|
| Ground | `--background` | `#fafafa` | Fundo geral da aplicação |
| Superfície / Card | `--card` | `#ffffff` | Topbar, barra sticky de contexto, cards e listas |
| Tinta principal | `--foreground` | `#18181b` | Títulos, rótulos principais, valores |
| Tinta secundária | `--muted-foreground` | `#52525b` | Subtítulos, metadados, descrições |
| Borda estrutural | `--border` | `#e4e4e7` | Divisórias `1px`, contornos de cards e listas |
| Borda de input | `--input` | `#d4d4d8` | Campos de texto e selects |
| Ação primária | `--primary` | `#2563eb` | Botão principal, seleção ativa (> 0 pts), foco |
| Acento de seleção | `--accent` / `--accent-foreground` | `#eff6ff` / `#1d4ed8` | Fundo de opção ou linha selecionada |
| Erro / Destrutivo | `--destructive` | `#dc2626` | Alertas de falha de rede/validação |

### Semântica de Estados (OSCE)
- **Salvo / Finalizado / Aberta:** `emerald` (`bg-emerald-50`, `border-emerald-200`, `text-emerald-700`).
- **Pendente / Em preparação / Prova fechada:** `amber` (`bg-amber-50`, `border-amber-200`, `text-amber-800`).
- **Erro / Sem confirmação:** `red` (`bg-red-50`, `border-red-200`, `text-red-700`).
- **Zero pontos explicitamente marcado:** `zinc-900` / `zinc-100` (`border-zinc-900 bg-zinc-100 text-zinc-950`) + badge `neutral` (`Salvo · 0 pts`), garantindo distinção visual inequívoca entre *zero confirmado* e *critério pendente*.

## 2. Tipografia e Superfícies do Navegador

- **Família única:** `Inter` (`400`, `500`, `600`, `700`) com fallback de sistema e `font-variant-numeric: tabular-nums` global para pontuações, matrículas e contagens.
- **Escala fixa em `rem`:** `text-2xl sm:text-3xl` para títulos de página, `text-base` para títulos de card/seção, `text-sm` para controles e rótulos, `text-xs` para badges e metadados. Sem kickers/eyebrows acima de títulos.
- **Browser surfaces:** `::selection` em azul suave (`#dbeafe` / `#1e3a8a`), `caret-color: var(--primary)`, `:focus-visible` com `outline: 2px solid var(--ring)` e scrollbar discreta em zinc.

## 3. Elevação, Layout e Movimento

- **Elevação declarada uma vez:** borda limpa de `1px` (`border-border`) sobre `#ffffff` — sem sombras largas sobre cards com borda e sem `border-left` colorido acima de `1px`.
- **Ergonomia de toque (tablet-first):** botões padrão `h-11` (`44px`), opções de checklist `min-h-14` (`56px`) em grade `grid-cols-1 sm:grid-cols-3`, barra sticky de identidade do estudante e estação sempre visível durante a avaliação.
- **Movimento funcional:** `transition-colors duration-150` em estados interativos, barra de progresso `duration-150 ease-out`, zero animações decorativas.

## 4. Primitivos shadcn/ui (`frontend/src/components/ui/`)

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
