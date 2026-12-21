# Deploy no Railway — ambiente dos sócios (`yosce.uselogia.com.br`)

Este guia sobe o `easy-osce` em um único serviço web no Railway conectado a um PostgreSQL 17 gerenciado, sem contas de demonstração (`db/demo` e `db/slice2` ficam desativados) e com deploy automático a cada merge na `main`.

## 1. Criar projeto e banco no Railway

1. Crie um novo projeto no Railway e adicione um serviço **PostgreSQL** (versão 17).
2. No mesmo projeto, adicione um serviço conectado a este repositório GitHub na branch `main`.
   - O arquivo `railway.toml` já configura automaticamente o build por `deploy/Dockerfile.preview` e o healthcheck em `/api/v1/health`.
3. Nas configurações do serviço web (**Settings → Deploy**), habilite **Wait for CI** para que o Railway só faça deploy na `main` após o workflow `.github/workflows/ci.yml` passar.

## 2. Configurar variáveis de ambiente no serviço web

No serviço web (**Variables**), gere dois segredos fortes localmente antes de colar:

```sh
openssl rand -base64 32   # OSCE_JWT_KEY
openssl rand -hex 24      # OSCE_DB_APP_PASSWORD
```

Cadastre as variáveis abaixo no serviço web (referenciando o serviço `Postgres` criado no passo 1):

| Variável | Valor |
|---|---|
| `PGHOST` | `${{Postgres.PGHOST}}` |
| `PGPORT` | `${{Postgres.PGPORT}}` |
| `PGDATABASE` | `${{Postgres.PGDATABASE}}` |
| `PGUSER` | `${{Postgres.PGUSER}}` |
| `PGPASSWORD` | `${{Postgres.PGPASSWORD}}` |
| `OSCE_JWT_KEY` | *(base64 de 32 bytes gerado acima)* |
| `OSCE_DB_APP_PASSWORD` | *(hex aleatório gerado acima)* |
| `OSCE_WEB_ORIGIN` | `https://yosce.uselogia.com.br` |

Na primeira inicialização, o script `deploy/entrypoint.sh` cria automaticamente o papel `easyosce_runtime` (`NOSUPERUSER NOBYPASSRLS`) com `OSCE_DB_APP_PASSWORD` e o Flyway aplica apenas as migrações reais (`V1..V11`).

## 3. Configurar o domínio `yosce.uselogia.com.br`

1. No serviço web do Railway, vá em **Settings → Networking → Custom Domain** e adicione `yosce.uselogia.com.br`.
2. Crie no DNS de `uselogia.com.br` o registro `CNAME` indicado pelo Railway.
3. Aguarde a emissão automática do certificado TLS e confirme que `https://yosce.uselogia.com.br/api/v1/health` responde `{"status":"UP"}`.

## 4. Cadastrar a instituição e as contas individuais dos sócios

O ambiente `preview` não cria contas de teste. Para cadastrar a instituição inicial e cada sócio (podendo acumular papéis de **coordenador** e **avaliador** na mesma conta), execute o utilitário de provisionamento dentro do container do serviço web usando a CLI do Railway (ou o terminal do serviço):

```sh
# Exemplo: primeiro sócio (cria a instituição 1 e cadastra como coordenador + avaliador)
OSCE_PROVISION_PASSWORD='troque-por-uma-senha-forte' \
  /app/entrypoint.sh provision \
  --institution-id=1 \
  --institution-name="Logia" \
  --email="socio1@uselogia.com.br" \
  --name="Nome do Sócio 1" \
  --coordinator=true \
  --evaluator=true
```

Para os demais sócios (a instituição 1 já existe, então `--institution-name` é opcional):

```sh
OSCE_PROVISION_PASSWORD='outra-senha-forte-aqui' \
  /app/entrypoint.sh provision \
  --institution-id=1 \
  --email="socio2@uselogia.com.br" \
  --name="Nome do Sócio 2" \
  --coordinator=true \
  --evaluator=true
```

### Operações úteis com o mesmo comando
- **Trocar senha:** rode novamente com o mesmo `--email` e a nova `OSCE_PROVISION_PASSWORD`.
- **Alterar papéis sem trocar a senha:** omita `OSCE_PROVISION_PASSWORD` e informe `--coordinator=true/false` e `--evaluator=true/false`.
- **Desativar uma conta:** rode com `--email=... --active=false`.

## 5. Boas práticas para manter os dados dos sócios seguros

- Ative backups/snapshots no serviço PostgreSQL do Railway.
- Mantenha todas as futuras migrações Flyway (`V12+`) compatíveis e aditivas para não perder dados existentes entre deploys automáticos na `main`.
