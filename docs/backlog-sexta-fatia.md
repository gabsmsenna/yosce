# Sexta fatia do MVP: política de visibilidade, observações e relatórios (PDF individual, coletivo e histórico)

A instituição configura a visibilidade de critérios, pesos e observações nos relatórios entregues (`RF-05`). Examinadores registram observações textuais durante a avaliação (`RF-24`). A coordenação consulta o relatório coletivo da prova com denominadores explícitos e sem contaminar médias com rascunhos (`RF-36`), acompanha o histórico individual de cada estudante (`RF-37`) e emite relatórios individuais em PDF versionados e auditados (`RF-35`, `RF-38`).

| Etapa | Entrega e aceite | Referências |
| --- | --- | --- |
| 1 | Migração `V6` adicionando `assessment.notes` e tabela `institution_report_policy` com RLS por tenant e papel de coordenação. | ADR-006, ADR-007; RF-05, RF-24 |
| 2 | Registro de observação textual no rascunho da avaliação (`PUT /notes`), bloqueado após finalização ou fechamento da prova e exibido em leitura após finalização. | RF-24 |
| 3 | Configuração e consulta da política institucional de visibilidade (`GET/PUT /management/report-policy`) com auditoria (`REPORT_POLICY_UPDATED`). | RF-05, RF-40; RN-09 |
| 4 | Relatório coletivo da prova (`GET /management/exams/{id}/collective-report`) com taxa de conclusão, média/mín/máx, distribuição e desempenho por estação e critério — informando denominadores e excluindo rascunhos. | RF-36; RNF-15 |
| 5 | Histórico individual do estudante (`GET /management/students/{id}/history`) listando provas, versões publicadas, situações e notas históricas imutáveis. | RF-37; RN-11 |
| 6 | Emissão determinística de PDF individual (`GET /management/exams/{id}/students/{student}/report.pdf`) respeitando `RF-05`, omitindo rascunhos não finalizados, exibindo proveniência (sem se apresentar como assinatura formal) e registrando auditoria (`INDIVIDUAL_REPORT_PDF_EXPORTED`). | RF-35, RF-38, RF-40; RN-09 |

Ficam para fatias seguintes: turmas/períodos e importação em lote de estudantes (`RF-07`–`RF-08`), duplicação/arquivamento/importação PDF de checklists (`RF-13`–`RF-16`), acesso direto do estudante (`RF-39`, P1), Cognito/OIDC (`ADR-009`) e QR Code.

## Verificação

- Teste unitário em `backend/src/test/java/br/com/easyosce/management/ResultCalculatorTest.java` cobrindo cálculo de média coletiva e geração determinística de PDF 1.4 (`SimplePdfWriter`).
- Teste integrado ponta a ponta em `scripts/smoke-reports.py` cobrindo observação do avaliador, bloqueio pós-finalização, alteração auditada da política `RF-05`, omissão real de critérios/pesos/observações no PDF gerado, não vazamento de rascunhos, relatório coletivo com denominadores e exclusão de rascunhos, histórico individual e isolamento entre instituições.

## Evidências da implementação

- Backend compilado com Java 25 (`mvn compile` e `test-compile`) e frontend validado com `tsc --noEmit` e `vite build --mode authenticated`.
- Flyway aplicou `V6__visibility_notes_and_reports.sql` sobre a base existente (v5 → v6) sem quebra.
- `ResultCalculatorTest` passou incluindo média coletiva e integridade estrutural de PDF 1.4.
- Os testes integrados `scripts/smoke-authenticated.py`, `scripts/smoke-management.py`, `scripts/smoke-results.py` e `scripts/smoke-reports.py` passaram sobre HTTPS + PostgreSQL 17.
