# Infraestrutura self-hosted — Supabase + Cloudflare R2

Arquitetura híbrida (Opção 1) para o SaaS multi-tenant de assistência técnica:

```
Internet ──► Caddy :80/:443 (HTTPS Let's Encrypt)
              ├─ API_DOMAIN    ──► Kong ──► auth · rest · realtime (WS) · storage · functions
              └─ STUDIO_DOMAIN ──► basic auth ──► Studio ──► meta
                                                    │
                       rede interna "db" (sem internet) ──► PostgreSQL (volume local)
Storage API ──► Cloudflare R2 (bucket de mídias: PDFs, fotos, vídeos)
Backup diário (cron) ──► pg_dump .sql.gz ──► Cloudflare R2 (bucket de backup separado)
```

| Arquivo | Função |
|---|---|
| `docker-compose.yml` | Stack oficial enxuta (db, kong, auth, rest, realtime, storage, meta, studio) + Caddy; `functions` opcional |
| `Caddyfile` | HTTPS automático, rotas da API, WebSocket, basic auth no Studio |
| `.env.example` | Todas as variáveis (copie para `.env`) |
| `scripts/setup-vps.sh` | Prepara Ubuntu 22.04/24.04 (Docker, UFW, Fail2ban, rclone) |
| `scripts/backup-postgres.sh` | Backup diário para o R2 com retenção local de 7 dias |
| `sql/multi-tenant-rls-template.sql` | Modelo de isolamento por `empresa_id` + RLS + Storage |

As versões das imagens são exatamente as do `docker/` oficial do Supabase no commit
`9a003b4ac08434d9b2cdce9d024ebf3785f653ca` (2026-12-21). O `setup-vps.sh` baixa os
arquivos `docker/volumes` **desse mesmo commit** — atualize imagens e volumes sempre juntos.

> **Decisões da stack enxuta:** sem Supavisor (pooler), Logflare/Vector (logs) e imgproxy
> (transformação de imagens só funciona com backend de arquivo local). Edge Functions ficam
> no profile `functions` — **este projeto precisa delas** (`manage-users`, `travel-route`).

---

## 1. DNS

Crie registros **A** (e AAAA se houver IPv6) apontando para o IP da VPS:

| Nome | Tipo | Valor |
|---|---|---|
| `api.seudominio.com.br` | A | IP da VPS |
| `studio.seudominio.com.br` | A | IP da VPS |

Se o DNS estiver na Cloudflare, deixe **DNS only (nuvem cinza)** até o primeiro certificado
ser emitido. Depois pode ativar o proxy laranja com SSL **Full (strict)**.

> A VPS Contabo atual (`app.alphagestao.app.br`) já usa as portas 80/443 com outro Caddy.
> Use **uma VPS nova** para esta stack (recomendado) ou adicione os dois blocos do `Caddyfile`
> ao Caddy existente e remova o serviço `caddy` deste compose.

## 2. Gerar os segredos

Rode em qualquer máquina com `openssl` (pode ser a própria VPS):

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "JWT_SECRET=$(openssl rand -hex 32)"
echo "SECRET_KEY_BASE=$(openssl rand -hex 32)"     # 64 caracteres
echo "REALTIME_DB_ENC_KEY=$(openssl rand -hex 8)"  # exatamente 16 caracteres
echo "PG_META_CRYPTO_KEY=$(openssl rand -hex 32)"
echo "DASHBOARD_PASSWORD=$(openssl rand -hex 16)"
```

### ANON_KEY e SERVICE_ROLE_KEY

São JWTs HS256 assinados com o `JWT_SECRET`. Gere com Docker (não precisa instalar Node):

```bash
JWT_SECRET='cole-o-jwt-secret-gerado-acima'
docker run --rm -e JWT_SECRET="$JWT_SECRET" node:24-alpine node -e '
const crypto = require("crypto");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 5 * 365 * 24 * 3600; // 5 anos
for (const [nome, role] of [["ANON_KEY", "anon"], ["SERVICE_ROLE_KEY", "service_role"]]) {
  const corpo = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ role, iss: "supabase", iat, exp });
  const assinatura = crypto.createHmac("sha256", process.env.JWT_SECRET).update(corpo).digest("base64url");
  console.log(nome + "=" + corpo + "." + assinatura);
}'
```

- `ANON_KEY` é pública (vai no frontend). `SERVICE_ROLE_KEY` **ignora RLS**: nunca coloque no
  frontend, no app Android ou no Git.
- Trocar o `JWT_SECRET` invalida as duas chaves e todas as sessões: gere tudo de novo.
- Alternativa oficial: `sh utils/generate-keys.sh` do repositório `supabase/supabase/docker`.

### Senha do Studio (basic auth do Caddy)

```bash
docker run --rm caddy:2.10-alpine caddy hash-password --plaintext 'SUA-SENHA-FORTE'
```

Cole no `.env` **entre aspas simples** (o hash tem `$`):
`STUDIO_BASIC_AUTH_HASH='$2a$14$...'`

## 3. Cloudflare R2

No painel Cloudflare → **R2 Object Storage**:

1. **Buckets** (ambos privados, sem domínio público, sem "Public Development URL"):
   - `alpha-midias` → mídias (`R2_BUCKET_NAME`)
   - `alpha-backups` → dumps do banco (`R2_BACKUP_BUCKET`)
2. **Account ID**: copie da página inicial do R2 → `R2_ACCOUNT_ID`.
3. **Tokens** (R2 → *Manage R2 API Tokens* → *Create API token*) — crie **dois**, com
   permissão **Object Read & Write** e escopo *Apply to specific buckets only*:
   - token de mídia, só `alpha-midias` → `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`
   - token de backup, só `alpha-backups` → `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY`
4. **Retenção remota do backup**: `alpha-backups` → *Settings* → *Object lifecycle rules* →
   regra "Delete objects" após **30 dias** (ou o prazo desejado) no prefixo `postgres/`.
5. **CORS** do bucket `alpha-midias` (*Settings → CORS Policy*). Os uploads passam pela
   Storage API (servidor → R2), então o CORS só é necessário se o navegador acessar o R2
   diretamente (ex.: URLs pré-assinadas do protocolo S3). Política restritiva sugerida:

```json
[
  {
    "AllowedOrigins": ["https://app.seudominio.com.br"],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": ["content-type", "content-length", "authorization", "x-amz-*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
    "MaxAgeSeconds": 3600
  }
]
```

Dentro do bucket de mídia a Storage API organiza os objetos como
`<STORAGE_TENANT_ID>/<bucket_supabase>/<caminho>` — por exemplo
`producao/order-media/<company_id>/<uuid>.mp4`. Nada de mídia fica no disco da VPS.

## 4. Subir na VPS (ordem exata)

```bash
# 4.1 Acesso como root na VPS nova (Ubuntu 22.04/24.04)
ssh root@IP_DA_VPS

# 4.2 Clonar o repositório e preparar o servidor
apt-get update && apt-get install -y git
git clone https://github.com/lenonjonas-rgb/app.alpha.git /root/app.alpha
cd /root/app.alpha/infra
bash scripts/setup-vps.sh          # Docker, UFW (22/80/443), Fail2ban, rclone, /opt/supabase-infra

# 4.3 Preencher o .env (seções 2 e 3)
cd /opt/supabase-infra
nano .env                          # já criado com chmod 600

# 4.4 Edge Functions do projeto (manage-users, travel-route)
cp -r /root/app.alpha/supabase/functions/manage-users /root/app.alpha/supabase/functions/travel-route volumes/functions/

# 4.5 Validar e subir
docker compose config --quiet      # erro aqui = variável faltando no .env
docker compose --profile functions pull
docker compose --profile functions up -d
docker compose ps                  # todos devem ficar "healthy"

# 4.6 Testes
curl -s https://api.seudominio.com.br/auth/v1/health -H "apikey: $(grep ^ANON_KEY= .env | cut -d= -f2)"
curl -s -o /dev/null -w '%{http_code}\n' https://api.seudominio.com.br/rest/v1/   # 401 sem chave = OK
curl -s -o /dev/null -w '%{http_code}\n' https://studio.seudominio.com.br         # 401 = basic auth ativo
```

Se algum serviço não ficar `healthy`: `docker compose logs -f <serviço>`.

### 4.7 Banco do projeto

Os arquivos de `docker/volumes/db` criam as roles e schemas do Supabase na **primeira**
inicialização (pasta `volumes/db/data` vazia). Depois aplique as migrations do projeto
**em ordem**, uma por vez (nunca `supabase db push` às cegas):

```bash
cd /opt/supabase-infra
for f in /root/app.alpha/supabase/migrations/*.sql; do
  echo ">> $f"
  docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$f" || break
done
```

O arquivo `sql/multi-tenant-rls-template.sql` é um **modelo de referência** (tabelas
`empresas`/`profiles`/`agendamentos`/`maquinas`/`manuais`); o sistema Alpha Tec já tem seu
próprio isolamento por `company_id` nas migrations acima.

### 4.8 Migrar dados do Supabase Cloud (quando for virar a chave)

Com o [Supabase CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase):

```bash
# na sua máquina, com a connection string do projeto Cloud (Session pooler)
supabase db dump --db-url "$CLOUD_DB_URL" -f roles.sql --role-only
supabase db dump --db-url "$CLOUD_DB_URL" -f schema.sql
supabase db dump --db-url "$CLOUD_DB_URL" -f data.sql --use-copy --data-only

# na VPS (banco recém-criado, SEM aplicar as migrations do 4.7 antes).
# supabase_admin é o superusuário (necessário para session_replication_role);
# a senha já está em PGPASSWORD dentro do container.
{ cat roles.sql schema.sql; echo 'SET session_replication_role = replica;'; cat data.sql; } \
  | docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 --single-transaction
```

- Os usuários (`auth.users`) e senhas vêm junto; o `JWT_SECRET` é novo, então todos fazem
  login de novo.
- Arquivos do Storage (bucket `order-media`) **não** vêm no dump: copie-os com um script que
  baixe da API do Cloud e envie para a API nova (supabase-js `download` → `upload`), para que
  a Storage API grave no R2 com o caminho correto.

## 5. Backup diário (cron)

```bash
# Teste manual primeiro
/opt/supabase-infra/scripts/backup-postgres.sh

# Agendar todo dia às 03:00
( crontab -l 2>/dev/null; echo '0 3 * * * /opt/supabase-infra/scripts/backup-postgres.sh >> /opt/supabase-infra/logs/backup.log 2>&1' ) | crontab -
crontab -l
```

- Local: `/opt/supabase-infra/backups`, últimos 7 dias (`BACKUP_RETENTION_DAYS`).
- Remoto: `alpha-backups/postgres/AAAA/MM/`, retenção pela regra de ciclo de vida do R2.
- **Restaurar** (em uma instância nova, depois do primeiro `up -d`):
  `gunzip -c postgres_<data>.sql.gz | docker exec -i supabase-db psql -U supabase_admin -d postgres`
  — mensagens "already exists" para objetos internos do Supabase (schemas `auth`,
  `storage`, `realtime`...) são esperadas; confira as tabelas `public`, `auth.users` e
  `storage.objects` ao final.
- Teste uma restauração periodicamente em outra VPS — backup não testado não é backup.

## 6. Apontar o frontend e o app para o novo servidor

O app lê `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (ou `VITE_SUPABASE_ANON_KEY`),
ver `app/src/supabase.ts`.

```env
VITE_SUPABASE_URL=https://api.seudominio.com.br
VITE_SUPABASE_ANON_KEY=<ANON_KEY do .env>
```

1. **Vercel**: *Settings → Environment Variables* → atualize as duas variáveis → *Redeploy*.
2. **Contabo** (`app.alphagestao.app.br`): rebuild com as novas variáveis e copie o `dist`.
3. **App Android (técnico)**: as variáveis são embutidas no build — gere um novo APK.
4. No `.env` da stack, ajuste `SITE_URL` e `ADDITIONAL_REDIRECT_URLS` para as URLs reais do
   frontend (ex.: `https://app.alphagestao.app.br/**,https://app-alpha-theta.vercel.app/**`)
   e rode `docker compose up -d auth`.

## 7. Segurança — checklist

- [ ] Somente 22, 80 e 443 abertos (`ufw status`); 5432 **não** aparece em `docker compose ps`.
- [ ] `.env` com `chmod 600` e fora do Git (`infra/.gitignore`).
- [ ] Login SSH por chave; depois desabilite senha (`PasswordAuthentication no`).
- [ ] Studio com basic auth e, se possível, `STUDIO_ALLOWED_IPS` restrito ao seu IP.
- [ ] Tokens R2 separados e restritos por bucket.
- [ ] Toda tabela de negócio com RLS + `empresa_id`/`company_id`.
- [ ] Backup do dia presente no R2 e restauração testada.

## 8. Operação

```bash
cd /opt/supabase-infra
docker compose ps
docker compose logs -f --tail=100 storage
docker compose --profile functions restart functions     # após atualizar volumes/functions
docker exec -it supabase-db psql -U postgres              # psql interno (sem porta exposta)
```

Para acessar o Postgres da sua máquina sem expor a porta, use túnel SSH até o IP do
container: `ssh -L 5432:$(docker inspect -f '{{(index .NetworkSettings.Networks "supabase_db").IPAddress}}' supabase-db):5432 root@IP_DA_VPS`.
