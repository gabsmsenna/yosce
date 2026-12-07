# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Professor examinador (usuário primário desta fatia):** avalia estudantes de medicina em tempo real durante estações clínicas simuladas (OSCE), geralmente em tablet, com tempo curto por estação e foco total na observação do estudante.
- **Coordenador institucional (próximas fatias):** configura cadastros, checklists versionados, provas, estações, vinculações, revisão, consolidação, publicação e relatórios no desktop.
- **Estudante (posterior):** consulta feedback individual e histórico publicado quando autorizado pela instituição.

## Product Purpose

SaaS B2B para faculdades de medicina digitalizarem o OSCE de ponta a ponta — do cadastro de critérios à emissão de resultados e devolutiva individual — eliminando checklists em papel e transcrição manual de notas, sem substituir a logística física da prova nem o ERP acadêmico da instituição.

O sucesso operacional exige 100% de integridade dos registros (zero perda ou duplicação), treinamento rápido de examinadores (até 15 min) e clareza inequívoca sobre o estado de salvamento e finalização de cada avaliação.

## Positioning

Diferente de formulários genéricos ou ERPs acadêmicos amplos, o produto é desenhado especificamente para a rotina de avaliação prática clínica (OSCE): identificação explícita de estudante elegível por matrícula, visualização contínua de aluno e estação, distinção rígida entre zero pontos e item não respondido, proteção contra envio incompleto e persistência resiliente em ambiente de prova.

## Operating Context

- **Aplicação da prova (tablet-first):** sala/estação clínica simulada, examinador em pé ou sentado segurando tablet, alternando olhar entre o estudante e o checklist; precisa de toques confiáveis, baixa carga cognitiva e confirmação clara de salvamento no servidor.
- **Gestão e análise (desktop, futuras fatias):** preparação pré-prova e consolidação pós-prova pela coordenação.
- **Demonstração atual:** ambiente local com dados fictícios (`DEMO-001`, estação "Acolhimento inicial"), API REST em `/api/v1/stations` e contrato OpenAPI em `contracts/assessment.openapi.yaml`.

## Capabilities and Constraints

- **Implementado na primeira fatia:** listagem de estações atribuídas (`OPEN`, `PREPARATION`, `CLOSED`), busca de estudante elegível por matrícula, confirmação de identidade e abertura/retomada de rascunho, salvamento imediato por critério (opções pontuadas incluindo zero e parcial), bloqueio de finalização com pendências ou erro de salvamento, confirmação em dois passos para finalizar, visualização somente leitura após finalização ou fechamento da prova, e exibição de pontuação interna (`/ 10`) com versão do checklist.
- **Idioma:** interface em português do Brasil (`pt-BR`), com formatação numérica local.
- **Regras invioláveis de domínio:** nenhum critério pode ser marcado automaticamente como zero por ausência de resposta; identidade do estudante e estação devem permanecer visíveis durante toda a avaliação; o estado de salvamento (salvando, rascunho salvo no servidor, falha sem confirmação, finalização confirmada) nunca pode ser ambíguo.
- **Fora de escopo do MVP:** planejamento de circuitos/rodadas, cronometragem sincronizada, gravação audiovisual, app nativo, avaliação por IA, white-label por instituição.
- **Decisões ainda abertas:** marca definitiva, regras finais de pontuação/arredondamento/N.A. (sujeitas à homologação institucional H-05) e telas de gestão da coordenação (próximos incrementos).

## Brand Commitments

- **"Easy OSCE"** é o nome de trabalho atual (não é compromisso definitivo de marca).
- Sem requisito de white-label no MVP; a base de design system deve priorizar consistência institucional própria, escalando da jornada do examinador (tablet-first) para a futura gestão da coordenação (desktop).
- **Preferência visual registrada (Canon):** padrão SaaS contemporâneo baseado em **Tailwind CSS + shadcn/ui** (minimalismo zinc/branco de alta precisão, tipografia limpa e foco em velocidade operacional), calibrado ao nível de acabamento de **Linear, Vercel e Cal.com** — sem ornamento ou excentricidade artificial.

## Evidence on Hand

- Documentação de produto e arquitetura: `docs/prd.md`, `docs/requisitos.md`, `docs/sad.md` e `docs/backlog-primeira-fatia.md`.
- Contrato da API: `contracts/assessment.openapi.yaml`.
- Protótipo funcional da primeira fatia em `frontend/` e `backend/` com dados sintéticos (`DEMO-001`).
- **Ausências que não devem ser fabricadas:** não há clientes reais, depoimentos, números de uso em produção, logos oficiais definitivos ou fotos reais de faculdades/examinadores.

## Product Principles

1. **Zero ambiguidade sob pressão:** em sala de prova, o examinador deve saber em um relance quem está avaliando, em qual estação, o que falta responder e se o servidor confirmou o salvamento.
2. **Integridade acima de velocidade cega:** prevenir erros irreversíveis (aluno errado, critério esquecido, finalização acidental) com confirmações claras e sem atrito desnecessário.
3. **Ergonomia de toque primeiro, escala para desktop depois:** a jornada de avaliação nasce para tablet, mas os fundamentos de componentes e hierarquia devem sustentar as futuras telas densas de gestão no desktop.
4. **Honestidade de estado e demonstração:** distinguir claramente dados fictícios/demonstração, rascunho, erro de rede e registro finalizado.

## Accessibility & Inclusion

- Interface em `pt-BR` com foco visível, semântica acessível (`role="alert"`, `role="status"`, `fieldset`/`legend`), alvos de toque confortáveis para uso prolongado em tablet e contraste elevado para leitura sob iluminação hospitalar/acadêmica. Homologação formal de acessibilidade e dispositivos prevista em H-04.
