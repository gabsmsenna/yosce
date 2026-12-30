# Quarta fatia do MVP: retomar a avaliação durante uma queda de rede

O avaliador abre um checklist com conexão, responde durante uma queda e retoma o mesmo rascunho ao recarregar no dispositivo. A abertura da avaliação e o login inicial exigem conexão.

| Entrega | Critério de aceite |
| --- | --- |
| Preparar o dispositivo | O build autenticado carrega a interface durante uma queda sem guardar respostas HTTP da API no cache. Apenas a avaliação já preparada pode ser retomada offline. |
| Registrar cada resposta | A resposta aparece como salva neste dispositivo após a gravação local. A lista mantém a distinção entre zero pontos e ausência de resposta. |
| Sincronizar | Ao reconectar, o navegador envia a fila na ordem em que foi gravada. A mesma operação retransmitida recebe a confirmação original. Se outra sessão editou o rascunho, a interface mostra o conflito e conserva as respostas locais até descarte explícito ou retomada. |
| Finalizar | A finalização exige conexão e fila confirmada. A API valida a revisão do rascunho e só então retorna a avaliação finalizada. |

O rascunho é separado por conta, instituição, estação e estudante. O IndexedDB guarda a cópia e a fila cifradas com uma chave não exportável do navegador. Essa proteção é local ao perfil do navegador. Na entrega inicial da quarta fatia (KAN-15), a cópia offline ficava acessível por 30 minutos e era limpa após 24 horas; no KAN-23 (abaixo), a janela passou para 2 horas (renovada ao reconectar) e fichas pendentes ou em conflito passaram a ser protegidas contra limpeza automática. Logout e troca de conta encerram os leases locais sem descartar pendências cifradas. A sincronização exige sessão válida da conta proprietária.

O escopo original cobriu o fluxo de RF-25–28 (retomada de rascunho único offline). No **KAN-23**, o fluxo offline foi evoluído para suportar avaliação e conclusão sequencial de múltiplos estudantes da mesma estação sem internet:
- Download automático do pacote da estação aberta (`GET /offline-pack`) ao entrar na estação com internet, com selo *"Pronta para uso offline"*.
- IndexedDB v2 cifrado com migração transparente da v1 (preservando filas pendentes), janela offline de **2 horas** (renovada ao reconectar) e proteção permanente contra limpeza automática de fichas pendentes ou em conflito.
- Finalização offline como intenção imutável com UUID (somente leitura até confirmação), exigência de concluir ou descartar rascunho em edição antes de trocar de estudante offline, persistência local de observações e confirmação explícita no logout com pendências em tablet compartilhado.
- Sincronização sequencial por ficha via `PUT /offline-submissions/{submission}` (entrega transacional única idempotente com códigos `409` distinguíveis, reconciliação híbrida via `pendingOperationIds` e isolamento de conflitos preservados para conferência com a coordenação).
- Reabertura excepcional de prova encerrada permanece fora de escopo (contingência pela coordenação com consulta à ficha preservada no aparelho).

## Ensaio de aceite

1. Preparar uma avaliação com conexão e desligar a rede. Marcar uma resposta de zero que ainda estava vazia.
2. Simular 15 minutos sem conexão, recarregar a mesma URL e verificar que as respostas novas continuam marcadas. O servidor ainda não deve ter confirmado essas alterações.
3. Reconectar. Simular a perda da resposta de uma operação já gravada e verificar que o reenvio confirma a revisão original. Finalizar e conferir nota e autoria.
4. Em dois dispositivos com o mesmo avaliador, alterar o mesmo rascunho na mesma revisão de base. O servidor aceita a primeira mudança e sinaliza conflito na segunda. Conferir as respostas locais, o aviso e a ação explícita para carregar a versão do servidor.

Referências: [T04](requisitos.md), [H-04 e ADR-005](sad.md). A homologação nos dispositivos e navegadores do piloto continua pendente.

## Evidências da demonstração

- O Flyway aplicou a migração de sincronização na base existente e completou as migrações em PostgreSQL vazio. Os testes das três fatias anteriores e o cenário de reenvio e revisão da API passaram.
- Em Chromium, foram simulados 15 minutos sem rede com recarga offline e recuperação de uma resposta de zero pontos. Uma confirmação perdida foi reenviada sem duplicata e a avaliação foi finalizada com nota 5,00.
- Em dois contextos de navegador, uma edição concorrente produziu conflito, preservou a resposta local e exigiu descarte explícito para carregar a versão do servidor. Também foi verificado o bloqueio após logout offline e a recuperação após novo login da mesma conta.
- Com o IndexedDB bloqueado, a interface informou a indisponibilidade do modo offline e continuou salvando com conexão.
