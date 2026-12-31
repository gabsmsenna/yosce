# Status por estudante na estação

[História KAN-25](https://gabrielmagalhaes3344.atlassian.net/browse/KAN-25) · [Prévia responsiva](kan-25.html) · Proposta para aprovação de Gabriel

## Experiência proposta

No desktop, nome e matrícula ficam à esquerda, com status e ação à direita. No celular, o status e a ação passam para a linha abaixo. Toda a linha é um botão. Manter a confirmação de identidade antes de abrir uma ficha. A seleção destaca a linha e preserva o status. A prévia termina na seleção.

O resumo considera todos os elegíveis da estação, mesmo durante a busca. A lista começa em Todos, com pendentes primeiro, depois conflitos, avaliados e bloqueios. Dentro de cada grupo, ordenar por nome, matrícula e identificador. Combinar o filtro com a busca sem acentos. Limpar a seleção ao mudar a busca ou o filtro.

| Filtro | Estado e ação |
| --- | --- |
| Pendentes | Pendente → Avaliar. Rascunho próprio → Em andamento, Continuar. |
| Avaliados | Avaliado → Ver avaliação, respeitando a autorização existente e exigindo conexão para consultar a ficha remota. Finalização local persistida → Avaliado · envio pendente, Ver envio em modo de leitura. |
| Outros | Conflito → Revisar em modo de leitura. Ausente, Cancelado e Outro avaliador ficam bloqueados. |

Proposta de contagem para o avaliador: cada estudante entra em um único grupo. O envio pendente é um subconjunto dos avaliados. Só incluir após a transação local concluir. O recibo remove o aviso sem incrementar o total de novo. Um conflito retira a ficha da contagem de avaliados e pede revisão. Manter os relatórios oficiais baseados nas confirmações do servidor.

## Diagnóstico e mudanças propostas

1. Em [AssessmentService](../backend/src/main/java/br/com/easyosce/assessment/AssessmentService.java), GET da estação em `/eligible-students` retorna apenas id, matrícula e nome nos fluxos autenticado e demo. O painel informa finalização e rascunho próprio. O pacote offline distingue também ocorrência e outro avaliador. Em [main.tsx](../frontend/src/main.tsx), `mergeRosterWithLocal` combina essas fontes. A alternativa baseada apenas nos elegíveis assume que todos estão disponíveis, e Selecionado substitui o estado.
2. Criar uma projeção exclusiva da lista com os campos atuais mais `availability` e `occurrenceKind`. Reutilizar a classificação do pacote offline em consulta por instituição, estação e estudante, mantendo as verificações de acesso e prova aberta. Evitar consultas por linha. Omitir respostas, notas e identidade de terceiros. Atualizar controladores, OpenAPI e tipos da interface. Sem migração prevista.
3. Usar os elegíveis atualizados como base online e o pacote válido da estação offline. Mesclar registros da mesma conta, instituição, estação e estudante segundo a [KAN-23](plano-kan-23.md). Preservar conflitos e envios locais até resolução, respeitar bloqueios do servidor e impedir edição duplicada. Recalcular lista, filtros e totais pela mesma função após salvar, finalizar, reconectar ou receber o recibo. Se faltar estado confiável, indicar indisponibilidade e permitir nova tentativa.
4. Antes da implementação, validar no Paper os dois tamanhos e aprovar a regra de contagem. Após aprovação, começar com testes que falham para a lista sem painel e para a perda do status na seleção. Cobrir as cinco disponibilidades, isolamento entre estações e avaliadores, rascunhos, recarga offline, envio, conflito, busca e lista vazia. Conferir teclado, foco, anúncio textual de mudanças, alvos de 44 px e nomes longos em 360 px e desktop. Rodar testes da interface, pacote Maven, build da interface e smoke demo.
