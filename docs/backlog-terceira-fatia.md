# Terceira fatia do MVP: preparar e abrir uma prova

A coordenação pode montar uma prova pela interface. A demonstração começa com uma conta de coordenação e contas de avaliadores já provisionadas. O estudante, o checklist e a nova prova são criados durante a jornada.

| Etapa | Entrega e aceite | Referências |
| --- | --- | --- |
| 1 | Entrar como coordenador. As permissões de gestão valem para vínculos ativos na própria instituição. | RF-03, RF-04 |
| 2 | Cadastrar estudante por nome e matrícula. Matrícula duplicada na instituição é rejeitada. O sistema gera um código de identificação para o avaliador. | RF-06 |
| 3 | Criar, salvar e reabrir um rascunho com critérios ordenados, opções e pontos. Publicar uma versão fixa para uso nas estações. | RF-11, RF-12, RF-15 |
| 4 | Criar prova em preparação e adicionar estações com peso positivo, checklist publicado, avaliadores ativos e estudantes elegíveis. Abrir somente com configuração válida. | RF-17–20 |
| 5 | Entrar como avaliador, selecionar a estação atribuída e finalizar a avaliação do estudante pelo código. Antes da abertura, a estação não aceita novas avaliações. | RF-21–23, RF-27 |

As operações de coordenação reaproveitam o login temporário e o isolamento da segunda fatia. Na publicação, a API grava a primeira versão imutável de cada checklist criado. Revisar uma versão publicada, editar estações já cadastradas e gerir contas ou turmas fazem parte de etapas posteriores. A fatia usa cadastro manual e termina na abertura e na aplicação da prova. Importação em lote, encerramento, Cognito, QR Code e sincronização offline permanecem no backlog.

## Verificação

O teste integrado cobre permissão por papel e instituição, matrícula duplicada, publicação e imutabilidade, vínculos válidos, avaliação bloqueada em preparação e finalização pelo avaliador após a abertura. [Como executar](../README.md#preparar-uma-prova-como-coordenador)

Os builds passaram com Java 25 e TypeScript. O Flyway aplicou V3 na base existente e completou todas as migrações em um banco vazio. Os testes integrados das três fatias passaram. No Chromium, a prova criada na interface foi aberta pela coordenação e aplicada pelo avaliador atribuído, com nota 10,00.
