# Quinta fatia do MVP: encerrar prova, consolidar, retificar, publicar e exportar notas

A coordenação acompanha as pendências da prova, encerra a aplicação sem descartar rascunhos, registra ausências ou cancelamentos sem convertê-los em zero, consolida notas ponderadas, retifica avaliações finalizadas com justificativa preservando o histórico, publica versões oficiais e exporta o CSV protegido contra fórmulas. Todos os eventos relevantes ficam registrados em trilha de auditoria append-only.

| Etapa | Entrega e aceite | Referências |
| --- | --- | --- |
| 1 | Migração `V5` com status `PUBLISHED`, `station_student_occurrence`, `assessment_rectification`, `exam_publication` e `audit_log` append-only sob RLS e permissões restritas do papel de aplicação. | ADR-006, ADR-007, ADR-015; RNF-01, RNF-05 |
| 2 | Reconciliação por estudante × estação (`FINALIZED`, `DRAFT`, `PENDING`, `ABSENT`, `CANCELLED`), registro de ocorrência justificada sem converter em zero e encerramento da prova (`OPEN` → `CLOSED`) preservando rascunhos e bloqueando novos envios. | RF-20, RF-31, RF-41; RN-10 |
| 3 | Consolidação ponderada decimal determinística: `soma(nota_estacao * peso) / soma(pesos)` com arredondamento `HALF_UP` apenas ao final (2 casas). Estudante com estação pendente, rascunho ou ausência aparece como `INCOMPLETE`/`ABSENT` sem nota final. | RF-29, RF-30; RN-04–06, RN-10; RNF-15 |
| 4 | Retificação motivada de avaliação finalizada preservando nota e respostas anteriores. Publicação versionada da prova (`CLOSED` → `PUBLISHED`). Retificação pós-publicação revoga a versão publicada e retorna a prova para `CLOSED`, exigindo nova publicação explícita. | RF-32, RF-33; RN-08, RN-09; ADR-015 |
| 5 | Exportação CSV com matrícula, nome, situação, versão publicada, nota final e notas por estação; pendências ficam vazias (nunca `0`) e textos potencialmente perigosos (`=`, `+`, `-`, `@`, `\t`, `\r`) são neutralizados. Trilha de auditoria consultável pela coordenação e protegida contra `UPDATE`/`DELETE` no banco. | RF-34, RF-40; RNF-05, RNF-14 |

Ficam para fatias seguintes: relatórios individuais e coletivos em PDF (RF-35–38), importação em lote de alunos e PDF (RF-08, RF-14), acesso direto do estudante (RF-39), Cognito/OIDC (ADR-009) e QR Code.

## Verificação

- Testes unitários de cálculo ponderado e proteção contra CSV/formula injection em `backend/src/test/java/br/com/easyosce/management/ResultCalculatorTest.java`.
- Teste integrado ponta a ponta em `scripts/smoke-results.py` cobrindo 2 estações com pesos distintos (`2` e `1`), estudante completo (nota ponderada `7,33`), estudante incompleto com rascunho preservado após encerramento, registro de ausência sem nota zero, retificação pré e pós-publicação com revogação e republicação (`v1` → `v2`), exportação CSV segura contra fórmulas, isolamento entre instituições e imutabilidade de `audit_log` para o papel `easyosce_runtime`.

## Evidências da implementação

- Backend compilado com Java 25 (`mvn compile` e `test-compile`) e frontend compilado sem erros de TypeScript (`tsc --noEmit`) nos modos `authenticated` e `demo`.
- Flyway aplicou `V5__exam_results_and_audit.sql` sobre a base existente sem quebra.
- `ResultCalculatorTest` validou cálculo ponderado (`7,33`, `3,33`, `6,67`), arredondamento `HALF_UP` (`.005 → .01`), nulidade para estação incompleta, notas de estação (`0`, `5`, `10`), rejeição de resposta ausente (`422`) e neutralização contra CSV/formula injection.
- Os testes integrados `scripts/smoke-authenticated.py`, `scripts/smoke-management.py` e `scripts/smoke-results.py` passaram em sequência sobre HTTPS + PostgreSQL 17, confirmando não regressão das fatias 2–4, isolamento entre instituições e bloqueio de `UPDATE`/`DELETE` em `audit_log` para `easyosce_runtime`.
