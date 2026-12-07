# Primeira fatia de desenvolvimento do MVP

A demonstração local foi aprovada após teste do usuário. Os requisitos adiados mantêm a prioridade P0 para o piloto. Fontes: [PRD](prd.md), [requisitos](requisitos.md) e [arquitetura](sad.md).

## Objetivo e demonstração

Com dados inteiramente fictícios, um examinador abre uma estação preparada, confirma o estudante, preenche um checklist, retoma um rascunho após recarregar a página e finaliza a avaliação completa. O servidor persiste o registro e apresenta a pontuação calculada para conferência interna.

Essa fatia exercita uma jornada central de ponta a ponta e os riscos de integridade das respostas, sem depender de construir todos os cadastros primeiro. É uma demonstração local, não uma liberação para aplicação de prova ou uso com dados reais.

**Cenário mínimo:** uma instituição, um examinador, um estudante elegível, uma prova aberta, uma estação e um checklist publicado com pelo menos dois critérios obrigatórios e opções pontuadas, incluindo zero e uma opção parcial. Esses dados são preparados por carga sintética reproduzível; não há telas de gestão nesta fatia.

## Backlog ordenado

| Ordem | Item | Entrega e aceite verificável | Referências |
| --- | --- | --- | --- |
| 1 | Fundação executável | Organizar o monorepo com frontend React/TypeScript/Vite, backend Java 25/Spring Boot, PostgreSQL, migrações Flyway e contrato OpenAPI. Documentar comandos para iniciar, carregar dados fictícios e executar verificações em ambiente local limpo. | ADR-001–004, 006, 008, 011; H-01 |
| 2 | Cenário e integridade | Persistir o cenário sintético e as relações necessárias. A estação aponta para uma versão publicada de checklist e uma regra de cálculo fixada; não há edição da versão publicada. Restringir a uma tentativa por estudante e estação no cenário. | RF-15, RF-18–19, RF-28; RN-01, RN-02, RN-07 |
| 3 | Abrir e identificar | Na interface, selecionar a estação preparada, localizar o estudante elegível por matrícula e confirmar explicitamente sua identidade antes de iniciar. Nome, matrícula e estação permanecem visíveis durante o preenchimento. Prova não aberta ou estudante não elegível não permite iniciar. | RF-20–22; RN-07 |
| 4 | Responder e retomar | Escolher e alterar uma opção válida por critério; apresentar pendências e diferenciar resposta zero de ausência. Salvar o rascunho no servidor e recuperá-lo após recarregar a página; indicar claramente salvamento confirmado ou falho. | RF-23, RF-25 parcialmente; RN-03 |
| 5 | Finalizar e conferir | O servidor rejeita finalização incompleta ou opção inválida. Após confirmação do servidor, registra autoria, horário e versão, impede alteração do registro finalizado e apresenta a pontuação da estação para conferência interna. Usar decimal, máximo positivo e a fórmula proposta de 0 a 10, sem arredondamento intermediário. | RF-27, RF-29 parcialmente; RN-03, RN-04, RN-06, RN-08 |
| 6 | Verificar a jornada | Automatizar testes das regras e da persistência, incluindo zero versus ausência, opção inválida, máximo, parcial, retomada e bloqueio de finalização incompleta. Executar um teste integrado da jornada e registrar comandos e resultado. | T03 parcialmente; RNF-15 |

Os itens são ordenados por dependência; a implementação pode ser dividida em tarefas menores. A pontuação segue a regra **proposta**, sujeita à homologação institucional (H-05), e não constitui resultado publicado.

## Limites e dependências

- A identidade local é apenas um mecanismo de desenvolvimento com dados sintéticos, isolado de configurações distribuíveis; não substitui Cognito, OIDC, BFF, sessão ou autorização. Nenhum ambiente exposto ou dado real deve depender desse mecanismo. A implementação definitiva segue ADR-009 e H-03.
- Modelar `tenant_id` e integridade das relações desde o início, conforme ADR-007. Esta fatia não comprova isolamento entre instituições: RLS com papéis reais, autorização por vínculo e testes de acessos cruzados são obrigatórios antes do piloto (H-02/T01).
- O rascunho desta fatia é confirmado pelo servidor enquanto há conexão. Persistência local, operação durante queda, fila, idempotência, resolução de conflitos e concorrência entre dispositivos permanecem pendentes; não declarar RF-25–28 completos ou T04 aprovado. Uma falha de rede deve ser visível e não pode ser apresentada como salvamento confirmado.
- Cadastros, edição e importação de checklists, abertura por coordenador, múltiplas estações, consolidação, revisão, publicação, relatórios, auditoria operacional e infraestrutura de produção ficam para incrementos posteriores. A carga fictícia não satisfaz os critérios de gestão desses requisitos.
- A interface deve ser utilizável em tablet e português, mas acessibilidade, dispositivos e contingência precisam de ensaio próprio (H-04). Não considerar esta demonstração evidência de prontidão para piloto.

## Critérios de conclusão da fatia

1. Em ambiente local limpo, seguir a documentação e demonstrar a jornada completa com os dados fictícios, inclusive recarga e recuperação do rascunho.
2. Demonstrar que um critério com zero é respondido, um critério sem resposta impede finalização e um envio inválido também é rejeitado pelo servidor.
3. Conferir os cálculos de zero, pontuação parcial e máxima; confirmar que o registro finalizado mantém a versão do checklist e não pode ser alterado pelo fluxo de rascunho.
4. Executar as verificações documentadas e registrar limitações ou falhas abertas. Nenhum requisito parcialmente coberto é marcado como concluído para o piloto.

## Próximos incrementos sugeridos

1. Identidade e isolamento efetivos: vínculos, autorização, Cognito/BFF, RLS e T01, com validação H-02/H-03.
2. Gestão mínima para substituir a carga fictícia: estudantes, checklist versionado, prova, estação e atribuições; avançar T02/T03.
3. Resiliência da aplicação: persistência local, fila idempotente, reconciliação e concorrência; ensaiar T04 e H-04.
4. Consolidação, revisão, publicação e relatórios; validar regras com a coordenação e avançar T05/H-05.

Essa sequência é uma hipótese de planejamento, sujeita à validação dos responsáveis e às dependências do piloto. A liberação real continua condicionada aos critérios do PRD e às homologações do SAD.

## Evidências da demonstração local

- Builds de backend com Java 25 e frontend com TypeScript/Vite concluídos. O Flyway aplicou o esquema e a carga sintética em PostgreSQL 17 vazio. Após reiniciar o backend com Java 25, a avaliação já finalizada permaneceu disponível.
- O cenário integrado da API confirmou elegibilidade, recuperação de rascunho, rejeição de opção inválida e finalização incompleta, notas 0, 5 e 10 e bloqueio de edição após finalização. Os comandos estão no [README](../README.md).
- No navegador, a avaliação de DEMO-001 manteve a resposta de zero pontos após recarregar. O envio com 0, 1 e 2 pontos exibiu 5,00 de 10 e deixou o checklist disponível para consulta. A tela final foi conferida em larguras de 390 e 820 pixels.
