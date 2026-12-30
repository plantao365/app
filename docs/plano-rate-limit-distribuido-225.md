# Plano — Rate limit distribuído: store compartilhado + IP real atrás do ALB (#225)

> **Status:** plano. Nada implementado. Não bloqueia o PR #224 (ver §7).
> **Issue:** plantao365/app#225 · **Milestone:** Cybersecurity Pentest · type Task, Priority/Effort Medium.

## 1. Problema

Os limitadores anônimos do PR #224 guardam estado **em memória, por processo**, e derivam o IP
do cliente pelo **último `X-Forwarded-For`**. Em produção com **múltiplas réplicas** + proxies em
cadeia, os dois pressupostos quebram:

| Falha                       | Efeito                                                                                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estado por processo (`Map`) | Com R réplicas, o teto efetivo vira ~R× o configurado; o lock do master-login vale só na réplica que recebeu as falhas — o atacante cai noutra réplica e segue. |
| IP = último hop do XFF      | Numa cadeia `cliente → … → nginx → API`, o último XFF é o do proxy mais próximo, não do cliente. O "por-IP" degenera em **global**: todos caem no mesmo bucket. |

Código afetado (todos marcados com `shortcut:`), já no branch do #224:

- `apps/api/src/rate-limit.ts` — `perIpRateLimit(max, windowMs)`: `Map<ip, number[]>` em memória; `clientIp = xff.split(',').pop()`.
  - Usos: `apps/api/src/oauth/router.ts` → `/oauth/register` (`MAX_REGISTRATIONS_PER_HOUR`), `/oauth/authorize` (`MAX_AUTHORIZE_PER_HOUR`); `apps/api/src/auth/router.ts` → `/auth/login` (`perIpRateLimit(600, 3_600_000)`).
- `apps/api/src/auth/master.ts` — `createLoginLimiter` (master-login, #218): janela de falhas em memória; no #224 já é keyed por `clientIp`, mas o IP e o estado têm os mesmos dois defeitos.

## 2. Topologia real de deploy (levantada no repo)

Verificado em `plantao365/app` (este repo):

- **Réplicas:** `deploy/k8s/api.yaml` → `Deployment … replicas: 2` (PDB `minAvailable: 1`). Confirma R≥2 por padrão → o `Map` em memória **já está partido** hoje entre 2 pods.
- **Entrada em k8s:** `deploy/k8s/ingress.yaml` → `ingressClassName: nginx` (ingress-nginx), TLS por cert-manager. Comentário no arquivo: o host é a **origem para um CDN** (`origin-plantao.example.com`), que encaminha `/api/*`, `/auth/*`, `/oauth/*`. O ingress roteia `/api`, `/auth`, `/oauth/{authorize,register,token}` **direto para o Service da API** — o nginx da SPA (`apps/web`) **não entra** nesse caminho em k8s.
- **nginx da SPA** (`apps/web/nginx.conf.template`): usado no modo imagem-única / `docker-compose.yml`. Proxia `/api`, `/auth`, `/oauth` com `X-Forwarded-For $proxy_add_x_forwarded_for` e `X-Real-IP $remote_addr`. **Não** tem `real_ip_module`/`set_real_ip_from` (não define proxy confiável nem reescreve `$remote_addr`).
- **Compose** (`docker-compose.yml`): `api` sem `deploy.replicas` (1 instância), `web` (nginx) na frente. Sem Redis.

**A cadeia de proxies — e logo o número de hops no XFF — muda por ambiente:**

| Ambiente                        | Cadeia (quem anexa ao XFF)                            | Último XFF visto pela API                               |
| ------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| `docker-compose` / imagem única | cliente → web-nginx → API                             | IP do cliente (web-nginx anexa 1 vez) ✓ às vezes certo  |
| k8s                             | cliente → **CDN** → **ingress-nginx** → Service → API | IP do ingress-nginx (ou do CDN), **não** o do cliente ✗ |
| k8s atrás de ALB/NLB (nuvem)    | cliente → ALB → CDN/ingress → API                     | idem, pior ✗                                            |

Ou seja: um `TRUSTED_PROXY_HOPS` fixo **tem que casar com a cadeia de cada ambiente**, e a cadeia
difere entre compose, k8s e k8s+ALB. É o cerne da falha de IP.

### Dependência de outro repositório (NÃO acessada — só registrada)

A issue cita **ALB + AWS WAF**. Nada neste repo (`plantao365/app`) provisiona ALB, WAF, EKS nem o
CDN — só há os manifestos k8s genéricos (`origin-plantao.example.com`, `plantao.example.com` são
placeholders). A infra de nuvem (cluster, Ingress Controller real, ALB/NLB, WAF, CDN) **muito
provavelmente vive num repositório de infraestrutura separado** (Terraform). **Não foi acessado.**

O que precisa ser confirmado lá antes de decidir/implementar:

1. Existe ALB/NLB na frente do ingress-nginx? Há CloudFront/CDN? → define o **nº de hops** reais.
2. O ingress-nginx está com `use-forwarded-headers`/`proxy-real-ip-cidr` configurado? Ele reescreve o XFF?
3. Já existe AWS WAF associado a algum ALB? (viabiliza a opção A quase de graça)
4. Há Redis/ElastiCache disponível no ambiente? (viabiliza a opção B-Redis)
5. Nº real de réplicas por ambiente (dev/staging/prod) e se há HPA.

## 3. Abordagens

### A. Rate limit na borda — AWS WAF `rate-based rule` no ALB (preferida se houver ALB+WAF)

- **Como:** regra `RateBasedStatement` do WAF por `IP` de origem (o WAF usa o IP real da conexão /
  `X-Forwarded-For` conforme `ForwardedIPConfig`), com `scopeDownStatement` limitando às rotas
  anônimas (`/oauth/register`, `/oauth/authorize`, `/auth/login`, master-login). Ação `Block` (429).
- **Prós:** distribuído por natureza (sem estado em app); resolve o XFF na borda; protege antes de
  gastar pod; bloqueia flood volumétrico que nem chega à API.
- **Contras:** custo de WAF (Web ACL + por regra + por milhão de requisições); granularidade mínima
  do WAF é janela de ~1–10 min com teto por 5 min — menos fino que o in-app; depende da infra de
  nuvem existir e estar no Terraform.
- **Onde:** **repo de infra (Terraform)**, não neste repo. Provável: `aws_wafv2_web_acl` +
  `aws_wafv2_web_acl_association` ao ARN do ALB. Fora do escopo de código deste repo.

### B. In-app robusto (recomendada — ver §4)

Duas partes independentes:

**(b1) IP real por hops confiáveis.** Em vez de "último XFF", pegar o **N-ésimo da direita**, onde
N = nº de proxies confiáveis (`TRUSTED_PROXY_HOPS`). Alternativa/combinável: configurar
`real_ip_module` no nginx/ingress (`set_real_ip_from <cidr dos proxies>; real_ip_header
X-Forwarded-For; real_ip_recursive on;`) para que o proxy entregue **um header já limpo**
(`X-Real-IP` ou XFF com só o cliente) — aí a API confia em 1 valor e não conta hops.

- Trade-off: `TRUSTED_PROXY_HOPS` é simples (só app, sem mexer no nginx) mas **frágil** — precisa de
  um valor por ambiente e quebra silenciosamente se a cadeia mudar. `real_ip` no nginx é mais
  robusto (a confiança fica onde se conhece a topologia) mas exige mudança de infra/ingress.
- **Recomendado:** suportar `TRUSTED_PROXY_HOPS` no app **e** documentar o `real_ip` no ingress como
  o caminho correto em k8s. Se o header limpo existir, `TRUSTED_PROXY_HOPS=1`.

**(b2) Store compartilhado** para substituir o `Map`:

| Store                                                                        | Prós                                                                                                         | Contras                                                                                                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Redis** (`INCR`+`EXPIRE`, ou sliding window com `ZADD`/`ZREMRANGEBYSCORE`) | padrão para rate limit; atômico; TTL nativo; rápido                                                          | **nova dependência** de infra (ElastiCache/Redis em todo ambiente, compose e k8s); novo segredo/URL; ponto de falha a tratar (fail-open?) |
| **Tabela no Postgres** (já é a única dependência)                            | zero infra nova; transacional; há precedente no projeto (`email_outbox` — tabela + índice parcial + cleanup) | carga de escrita no banco a cada request anônima; cleanup periódico; menos "natural" que Redis para TTL/janela                            |

- Trade-off central: **Redis = nova dependência; Postgres = carga no banco.** Como as rotas são
  **anônimas e de baixo volume** (register/authorize/login), o acréscimo de escrita no Postgres é
  pequeno e o `email_outbox` já mostra o padrão de tabela+janela+cleanup no projeto. **Postgres evita
  uma dependência nova em todos os ambientes** (compose single-host inclusive).

## 4. Recomendação

1. **Curto prazo / agora:** manter o in-app do #224 como **defesa-em-profundidade** (§7) e **corrigir
   só o IP (b1)**, que é a correção barata e de maior impacto — sem ela o "por-IP" é global em k8s.
2. **Store compartilhado (b2):** **Postgres**, salvo se o repo de infra confirmar Redis/ElastiCache
   já disponível (então Redis). Motivo: não adicionar dependência nova; reusar o padrão `email_outbox`.
3. **Borda (A):** adotar **em paralelo** se o repo de infra já tiver ALB+WAF — complementa o in-app
   contra flood volumétrico. Não substitui o in-app (defesa em camadas).

## 5. Passo a passo da abordagem recomendada (in-app: b1 IP + b2 Postgres)

### Parte 1 — IP real (b1), independente do store, entregável sozinho

Arquivos:

- `apps/api/src/config.ts` — nova env `TRUSTED_PROXY_HOPS` (zod `coerce.number().int().min(0).default(1)`; doc no mesmo estilo dos outros campos). `0` = sem proxy (dev), `1` = um proxy, etc.
- `apps/api/src/rate-limit.ts` — trocar `clientIp(xff)` por `clientIp(xff, hops)`: `const parts = xff.split(',').map(trim).filter(Boolean); return parts[parts.length - hops] ?? parts[0] ?? 'unknown'`. Validar `hops >= 1`; se `parts.length < hops`, cair para o primeiro (mais à esquerda) — fail-safe que não vira global. `perIpRateLimit(max, windowMs, now, hops)` recebe `hops` por injeção (fábrica), não lê env direto.
- `apps/api/src/auth/router.ts` e `apps/api/src/oauth/router.ts` — passar `config.TRUSTED_PROXY_HOPS` ao criar os limiters; no master-login, o mesmo parsing de `clientIp`.
- `apps/api/src/auth/master.ts` — `createLoginLimiter` passa a receber/usar o IP já resolvido (o parsing fica num helper único em `rate-limit.ts`, importado pelos dois, para não duplicar).
- `deploy/k8s/configmap.yaml` + `docker-compose.yml` + `.env.example` — documentar `TRUSTED_PROXY_HOPS` por ambiente.
- **Infra (outro repo / doc):** opção `real_ip` no ingress-nginx (`use-forwarded-headers`, `proxy-real-ip-cidr`) para entregar header limpo; registrar na wiki de implantação. Só documentação aqui.

### Parte 2 — Store compartilhado Postgres (b2)

- Migração nova: `apps/api/migrations/00NN_rate_limit.up.sql` / `.down.sql` (próximo número livre; hoje o maior é `0020`, mas **conferir no branch do #224 antes**). Tabela:
  ```sql
  create table rate_limit_hits (
    bucket text not null,          -- ex.: 'oauth_register', 'login', 'master_login'
    client_ip text not null,
    hit_at timestamptz not null default now()
  );
  create index rate_limit_hits_window_idx on rate_limit_hits (bucket, client_ip, hit_at);
  ```
  Janela deslizante: `delete` dos vencidos + `count` dos vivos + `insert`, numa transação (ou `count` com `hit_at > now() - window` e `insert`). Cleanup: `delete … where hit_at < now() - :maxWindow` num job periódico (reusar o padrão do `reminders`/`email_outbox` job) ou oportunista a cada N inserts.
- `apps/api/src/rate-limit.ts` — `perIpRateLimit` passa a receber um **store** injetado (interface `{ hit(bucket, ip, max, windowMs): Promise<boolean> }`), com duas implementações: `createMemoryStore()` (atual, p/ testes e dev) e `createPgRateLimitStore(db)` (SQL). Mantém a assinatura de middleware. Fail-open em erro de banco (logar `warn`), para o rate limit não derrubar o login.
- Fiação em `apps/api/src/app.ts`/`AppDeps` — escolher o store por `config` (ex.: `RATE_LIMIT_STORE=memory|postgres`, default `postgres` em prod, `memory` em test/dev).

### Estratégia de teste

- **Parsing de IP (`clientIp`)** — teste de unidade puro, sem HTTP: tabela de casos `(xff, hops) → ip`: 0/1/2 hops, XFF vazio, 1 valor, com espaços, hops > nº de valores (fail-safe para o primeiro), IPv6. É lógica nova com ramos → merece cobertura dedicada (regra do projeto: lógica não-trivial leva teste).
- **Store Postgres** — teste de integração que **pula sem `TEST_DATABASE_URL`** (padrão do projeto; o CI sobe Postgres): insere hits, verifica `count` na janela, expira ao avançar o relógio (`now` injetável), e **compartilhamento entre "réplicas"** = duas instâncias do store sobre o mesmo banco veem o mesmo contador (prova o fix do estado por processo).
- **Middleware `perIpRateLimit`** — manter/estender o `rate-limit.test.ts` do #224 (Hono + store de memória): 429 ao estourar, isolamento por IP, janela desliza com `now` fake.
- **master-login** — teste de que o lock vale entre instâncias (store compartilhado) e por IP correto.
- Antes do PR: `npm run format:check && npm run lint && npm run typecheck && npm test && npm run build`.

### O que fica em cada repo

| Item                                                                      | Repo                                  |
| ------------------------------------------------------------------------- | ------------------------------------- |
| `clientIp`/`TRUSTED_PROXY_HOPS`, store Postgres, migração, fiação, testes | **plantao365/app** (este)             |
| `real_ip`/`use-forwarded-headers` no ingress-nginx                        | infra (ou values do chart) — doc aqui |
| Regra rate-based do AWS WAF no ALB (opção A)                              | **repo de infra (Terraform)**         |
| Confirmar nº de hops/ALB/CDN/Redis por ambiente                           | infra                                 |

## 6. Ordem de entrega sugerida

1. **PR 1 (app):** IP real por hops (b1) + env + testes de parsing. Pequeno, corrige o pior defeito.
2. **PR 2 (app):** store Postgres (b2) + migração + testes de integração + fiação. Remove/atualiza os `shortcut:`.
3. **Infra (outro repo):** `real_ip` no ingress e, se houver ALB+WAF, a regra rate-based (opção A).

Branch da feature: `feature/plan-rate-limit-225-*` (já criada). Sub-issues por PR, se seguir o padrão de branch por feature.

## 7. Relação com o PR #224 e `shortcut:`

- **Não bloqueia o #224.** Numa única réplica o controle funciona; com várias, ainda é
  **defesa-em-profundidade** e **não é pior** que o limitador global anterior (teto vira ~R× o cap,
  mas continua limitando). O #224 pode mergear.
- Ao resolver #225, **remover/atualizar os comentários `shortcut:`** em `rate-limit.ts` (parsing de
  IP e estado em memória) e o racional "global porque o IP atrás de proxy não é confiável" em
  `master.ts` — que deixa de valer quando o IP real passa a ser resolvido.
