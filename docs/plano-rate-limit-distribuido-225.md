# Rate limit distribuído: store compartilhado + IP real (#225)

> **Status:** implementado no [#226](https://github.com/plantao365/app/pull/226) (v2.28.0). Este
> documento registra a decisão e o que ficou de follow-up em infraestrutura.
> **Issue:** plantao365/app#225 · **Milestone:** Cybersecurity Pentest.

## 1. Problema

Os limitadores anônimos do PR #224 guardavam estado **em memória, por processo**, e derivavam o IP
do cliente pelo **último `X-Forwarded-For`**. Em produção com **múltiplas réplicas** + proxies em
cadeia, os dois pressupostos quebravam:

| Falha                       | Efeito                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Estado por processo (`Map`) | Com R réplicas, o teto efetivo virava ~R× o configurado; o lock do master-login valia só na réplica que recebeu as falhas.            |
| IP = último hop do XFF      | Numa cadeia `cliente → … → nginx → API`, o último XFF é o do proxy mais próximo, não do cliente. O "por-IP" degenerava em **global**. |

## 2. Topologia por ambiente

A cadeia de proxies — e logo o nº de hops no XFF — muda por ambiente, por isso o IP real depende de
um `TRUSTED_PROXY_HOPS` ajustado à cadeia de cada um:

| Ambiente                        | Cadeia (quem anexa ao XFF)                    | Hops até o cliente |
| ------------------------------- | --------------------------------------------- | ------------------ |
| `docker-compose` / imagem única | cliente → web-nginx → API                     | 1                  |
| k8s                             | cliente → CDN → ingress-nginx → Service → API | 2+                 |
| k8s atrás de ALB/NLB (nuvem)    | cliente → ALB → CDN/ingress → API             | 3+                 |

## 3. Decisão implementada (in-app, defesa em profundidade)

1. **IP real por hops confiáveis.** `clientIp(xff, trustedProxyHops)` pega o N-ésimo da direita do
   XFF; se o XFF for mais curto que o esperado, cai no mais à esquerda (fail-safe, nunca devolve o IP
   de um proxy). Env `TRUSTED_PROXY_HOPS` (`config.ts`, default 1), documentada em `.env.example`,
   `deploy/k8s/configmap.yaml` e `docker-compose.yml`. Código em `apps/api/src/rate-limit.ts`.
2. **Store compartilhado em Postgres** (`createPgRateLimitStore`, tabela `rate_limit_hits`), para o
   limite valer entre réplicas. **Fail-open**: erro de banco libera e loga — o limitador é defesa em
   profundidade e não deve derrubar login/registro. Store em memória segue como padrão de dev/teste.
   Código em `apps/api/src/rate-limit-store.ts`, migração em `apps/api/migrations`, fiação em
   `apps/api/src/app.ts`.
3. **Master-login** (#218) usa o mesmo `clientIp`, por IP de origem (`auth/master.ts`).

Escolheu-se Postgres (não Redis) para não adicionar dependência de infra nova em todos os ambientes;
reusa o padrão de tabela + janela + cleanup do `email_outbox`. Os comentários `shortcut:` de
`rate-limit.ts`/`master.ts` foram removidos ao entregar.

## 4. Follow-up em infraestrutura (outro repositório — aberto)

Fora deste repo (provavelmente no Terraform de infra); documentar na wiki de implantação:

- **`real_ip` no ingress-nginx** (`use-forwarded-headers`, `set_real_ip_from <cidr dos proxies>`):
  entrega um header já limpo, aí a API confia em 1 valor e `TRUSTED_PROXY_HOPS=1`. Caminho correto em
  k8s — mais robusto que contar hops na aplicação.
- **AWS WAF `rate-based rule` no ALB** (opção de borda, se houver ALB+WAF): bloqueia flood
  volumétrico antes de chegar à API. Complementa o in-app, não o substitui.
- **Confirmar por ambiente** (dev/staging/prod): nº real de hops, presença de ALB/CDN, nº de réplicas.
