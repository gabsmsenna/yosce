---
version: 1
slug: "frontend-src-main-tsx"
primary_target: "frontend/src/main.tsx"
related_targets: ["frontend/src/ExaminerDashboard.tsx", "frontend/src/AssessmentWorkspace.tsx", "frontend/src/style.css"]
---

# Jornada do avaliador da yosce

- **Target:** `frontend/src/main.tsx` (e componentes extraídos em `frontend/src/`)
- **Visitor mode:** `Operate` (build path: `code-led`)
- **Audience & job:** Professor examinador em estação prática OSCE (tablet-first, sob pressão de tempo e iluminação forte), selecionando estação, identificando estudante elegível por matrícula, pontuando critérios com salvamento imediato no servidor e finalizando sem ambiguidade. Base visual projetada para escalar para futuras telas densas de gestão da coordenação no desktop.
- **Constraints:** `pt-BR`, contrato OpenAPI atual intacto (`/api/v1/stations`), zero pontos explicitamente distinto de item não respondido, identidade do estudante e estação sempre visíveis durante a avaliação, estados de salvamento/erro/finalização inequívocos, alvos de toque confortáveis em tablet (`>= 48px`).

## Direction contract

- **THESIS:** Interface SaaS operacional de precisão cirúrgica em **Tailwind CSS + shadcn/ui**, calibrada ao padrão de acabamento de **Linear, Vercel e Cal.com**, recusando tanto dashboards clínicos genéricos carregados de decoração quanto temas experimentais que distraiam o examinador em sala de prova.
- **OWN-WORLD:** Cabeçalho azul-marinho com a marca yosce, fundo claro, superfícies brancas, terracota em uso pontual e verde para início de estação e progresso. Indicadores textuais acompanham as cores de estado.
- **STORY:** O examinador entende em menos de 1 segundo em qual etapa está, quem está avaliando e se o servidor confirmou o último toque; acredita na integridade do registro pela clareza de cada estado; completa o checklist e confirma a finalização sem medo de erro irreversível.
- **FIRST VIEWPORT:** Navegação para Minhas estações, Turmas e alunos e Notas e relatórios. A estação aparece em cartão com turma, checklist, progresso e ação. O checklist mantém a identificação do estudante e da estação no cabeçalho. O rodapé reúne progresso, sincronização, nota parcial e ação de finalizar.
- **FORM:** Gravações fornecidas de 8 de dezembro de 2026 como referência do painel, do checklist e da troca de estudante. Primitivos Tailwind e shadcn/ui para controles e estados.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Signature interaction & motion grammar

- **Zero e pendência:** a opção de zero ganha preenchimento vermelho e conta no progresso. Um critério pendente mantém as opções sem preenchimento. A resposta ainda não sincronizada recebe o texto `Salvo neste dispositivo`.
- **Finalização e troca:** resumo com identidade, pontuação por categoria e observação. Após a finalização confirmada pelo servidor, o seletor abre, e a identidade da próxima avaliação é escolhida explicitamente.
- **Feedback de sincronização sem ruído:** transições rápidas de `150ms` (sem bounce nem animações decorativas) ao selecionar opção, atualizar badge de salvamento (`Salvando…` → `Rascunho salvo no servidor`). A finalização pede confirmação em dois passos.
- **Base shadcn/ui escalável:** componentes reutilizáveis (`Button`, `Card`, `Badge`, `Input`, `Label`, `Alert`, `Progress`, `Separator`, `Skeleton`, `AlertDialog` ou confirmação inline acessível) prontos para receber as próximas telas de gestão da coordenação no desktop.
