---
version: 1
slug: "frontend-src-main-tsx"
primary_target: "frontend/src/main.tsx"
related_targets: []
---

# Surface Brief — Jornada do Examinador (Easy OSCE)

- **Target:** `frontend/src/main.tsx` (e componentes extraídos em `frontend/src/`)
- **Visitor mode:** `Operate` (build path: `code-led`)
- **Audience & job:** Professor examinador em estação prática OSCE (tablet-first, sob pressão de tempo e iluminação forte), selecionando estação, identificando estudante elegível por matrícula, pontuando critérios com salvamento imediato no servidor e finalizando sem ambiguidade. Base visual projetada para escalar para futuras telas densas de gestão da coordenação no desktop.
- **Constraints:** `pt-BR`, contrato OpenAPI atual intacto (`/api/v1/stations`), zero pontos explicitamente distinto de item não respondido, identidade do estudante e estação sempre visíveis durante a avaliação, estados de salvamento/erro/finalização inequívocos, alvos de toque confortáveis em tablet (`>= 48px`).

## Direction contract

- **THESIS:** Interface SaaS operacional de precisão cirúrgica em **Tailwind CSS + shadcn/ui**, calibrada ao padrão de acabamento de **Linear, Vercel e Cal.com**, recusando tanto dashboards clínicos genéricos carregados de decoração quanto temas experimentais que distraiam o examinador em sala de prova.
- **OWN-WORLD:** Superfície clara zinc/branco (`#FAFAFA` ground, `#FFFFFF` cards, `#E4E4E7` bordas 1px, `#18181B` tinta principal, `#52525B`/`#71717A` secundária), acento azul-ação nítido (`#2563EB` / `#1D4ED8`, fill `#EFF6FF`) restrito à ação primária e seleção ativa, semântica rigorosa para estados (esmeralda para salvo/finalizado, âmbar para pendência, vermelho para erro, zinc-escuro para zero pontos explicitamente marcado). Tipografia sans limpa de família única com `tabular-nums`, escala fixa em `rem`, ícones Lucide uniformes (`16px`/`18px`) e micro-transições de estado rápidas (`150ms`).
- **STORY:** O examinador entende em menos de 1 segundo em qual etapa está, quem está avaliando e se o servidor confirmou o último toque; acredita na integridade do registro pela clareza de cada estado; completa o checklist e confirma a finalização sem medo de erro irreversível.
- **FIRST VIEWPORT:** Topbar branca minimalista (`56px`, borda inferior 1px) com marca `easyosce` à esquerda e badge neutro `Demonstração · Dados fictícios` à direita; sub-barra sticky de contexto (exibida durante a avaliação) com nome/matrícula do estudante à esquerda e estação/versão à direita; área principal centrada (`max-w-4xl`) com título da etapa, resumo de progresso + status de sincronização e lista limpa de cards de critério (grade de 3 colunas no tablet/desktop, 1 coluna no mobile) seguida por barra de finalização ancorada no fluxo.
- **FORM:** Padrão SaaS Clínico (`canon`, calibrado a Linear / Vercel / Cal.com), escolhido sobre a rodada `bolder`, `seed:667cb160e9f38bcf`, referência estrutural em `.impeccable/mocks/decision/canon.html`.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Signature interaction & motion grammar

- **Diferenciação explícita Zero vs. Pendente:** selecionar `0 pontos` ativa visualmente o cartão da opção com contraste firme e badge `Salvo · 0 pts`, enquanto critérios sem resposta mantêm indicador `Pendente` em âmbar sutil — impossível confundir zero com ausência.
- **Feedback de sincronização sem ruído:** transições rápidas de `150ms` (sem bounce nem animações decorativas) ao selecionar opção, atualizar badge de salvamento (`Salvando…` → `Rascunho salvo no servidor`) e expandir confirmação em dois passos para finalizar.
- **Base shadcn/ui escalável:** componentes reutilizáveis (`Button`, `Card`, `Badge`, `Input`, `Label`, `Alert`, `Progress`, `Separator`, `Skeleton`, `AlertDialog` ou confirmação inline acessível) prontos para receber as próximas telas de gestão da coordenação no desktop.
