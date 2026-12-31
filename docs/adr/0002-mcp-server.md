# ADR 0002: servidor MCP na API, com OAuth 2.1

- **Status:** aceito
- **Data:** 2026-12-26 (fase 2 revista em 2026-12-28)

## Contexto

Os recursos do Plantão365, inclusive os de plugins, precisam ser usados por assistentes de IA via
MCP. Os clientes exigidos de início são ChatGPT e Claude Code. O ChatGPT só autentica servidores
remotos com OAuth (ou sem autenticação): não aceita token fixo.

## Decisão

1. **Servidor MCP dentro da API**, em `/mcp` (Streamable HTTP, sem sessão), com o SDK
   `@modelcontextprotocol/server`. Funciona com várias réplicas.
2. **Ferramentas despacham para as rotas REST** por um app interno, com o usuário do token no lugar
   da sessão. Permissões, equipe e validação continuam em um lugar só. Chamar os services direto
   pularia regras que vivem nos routers (ex.: quem vê rascunho de escala).
3. **O app é o authorization server** (OAuth 2.1, código com PKCE S256). A pessoa entra como hoje
   (Entra ID ou master) e autoriza em uma tela do front.
   - Clientes públicos, registrados por Dynamic Client Registration (RFC 7591), que ChatGPT e
     Claude Code suportam.
   - Redirect URI: `https` ou `http` em loopback (porta livre, RFC 8252).
   - Token opaco, guardado só como hash; acesso de 1 h e refresh de 30 dias com rotação. Reuso de
     refresh revoga a concessão inteira.
   - Audiência única: `<URL pública>/mcp`. O token não vale nas rotas `/api`.
4. **Desligado por padrão.** É um parâmetro global em Configurações > Parâmetros, só para quem tem
   `mcp:edit` (Admin por padrão; o Responsável não tem, porque o MCP vale para todas as equipes).
   Vale na hora, em todas as réplicas, sem reiniciar. Não há variável de ambiente para ligar: toda
   instalação começa desligada. Desligado, `/mcp`, OAuth, metadados e conexões respondem 404;
   as conexões são mantidas e voltam a valer ao religar. `MCP_PUBLIC_URL` segue só no ambiente.
5. **Leitura por padrão** (escopo `plantao:read`): sem o escopo de escrita, o despacho interno só
   faz `GET`.
6. E-mail, telefone, matrícula e foto são removidos das respostas entregues ao cliente MCP;
   texto livre que pode carregar dado sensível (`note`, `reason`) sai como `[texto omitido]`,
   nunca o conteúdo.
7. **Escrita com três travas**, todas fechadas por padrão:
   - a instalação permite alterações (parâmetro na mesma tela);
   - o cliente pede o escopo `plantao:write` e a pessoa marca "Permitir que faça alterações em meu
     nome" no consentimento. Conexão anterior continua só leitura até ser refeita;
   - cada chamada traz `confirm: true`. Sem ele nada é executado e a resposta manda o assistente
     mostrar à pessoa o que vai mudar e perguntar.
8. **Impacto em escala publicada** usa a mesma trava do web: a rota responde
   `schedule_impact_confirmation_required`, nada é gravado, e o assistente só repete com
   `confirmImpact: true` depois de a pessoa aceitar.
9. **Férias coletivas não são alteradas pelo MCP:** afetam a equipe toda. Elas dividem rota com as
   exceções de membro, então o app interno retira as permissões `collective-vacation:*`.
10. **Escala com dia sem responsável não é publicada pelo MCP:** `publish_schedule` não envia
    `confirmUnassigned`. Excluir escala também fica só na tela.
11. **Auditoria:** a alteração é registrada pela própria rota, em nome da pessoa, e cada chamada
    confirmada grava também `mcp.tool_call` com a ferramenta, o assistente e se deu certo.

## Rotas

| Rota                                                  | Função                                       |
| ----------------------------------------------------- | -------------------------------------------- |
| `/mcp`                                                | endpoint MCP                                 |
| `/.well-known/oauth-protected-resource[/mcp]`         | metadados do recurso (RFC 9728)              |
| `/.well-known/oauth-authorization-server`             | metadados do authorization server (RFC 8414) |
| `/oauth/register`, `/oauth/authorize`, `/oauth/token` | registro, autorização e tokens               |
| `/api/oauth/requests/:id`, `/api/me/connections`      | consentimento e revogação (sessão + CSRF)    |

## Fases

1. OAuth, `/mcp` e leitura do core.
2. Escrita, com escopo próprio, `confirm` e `confirmImpact` como parâmetros da ferramenta. Cobre
   exceções de membro, trocas e escala (gerar rascunho, alterar plantão e publicar).
3. Ferramentas de plugins declaradas no manifesto, revisadas na instalação: consultas em `mcpTools`
   (kernel 2.11.0) e alterações em `mcpWriteTools` (kernel 2.12.0), estas desligadas até o
   administrador ligar. A chave é separada porque o kernel 2.11.0 ignoraria um `method` em
   `mcpTools` e publicaria a rota de alteração como consulta.
4. Client ID Metadata Documents.

Os tokens de API (contas de serviço, para automação) não valem em `/mcp` nem aprovam consentimento:
o acesso via MCP é sempre de uma pessoa.

## Consequências

- A instalação precisa ser acessível pelo cliente por HTTPS; o ChatGPT chama a partir da internet.
- Dados da equipe passam a ser enviados ao provedor de IA do cliente conectado (LGPD): por isso o
  recurso nasce desligado e o consentimento é por pessoa.
- Texto livre pode carregar injeção de prompt e dado sensível (saúde, LGPD): `note` e `reason`
  saem omitidos da resposta ao cliente MCP (ver decisão 6); nomes de pessoas ainda vão.
- **Limite conhecido da escrita:** quem preenche `confirm` e `confirmImpact` é a IA. Eles evitam
  engano, mas não provam que a pessoa confirmou; uma IA enganada por texto malicioso pode enviá-los
  sozinha. O que limita o dano é a permissão da pessoa na rota, a escrita opcional no consentimento,
  a pergunta do próprio cliente antes de usar a ferramenta, a auditoria e a revogação no perfil.
- Registro dinâmico é uma rota anônima: tem limite de taxa e de tamanho.

## Alternativas descartadas

- **Serviço MCP separado:** mais um deploy em instalação de cliente único.
- **Token pessoal como primeiro mecanismo:** não atende o ChatGPT.
- **Alteração pendente com confirmação em tela do web:** provaria a confirmação, mas tira a pessoa
  da conversa a cada alteração e exige tabela, rotas e tela próprias.
- **`input_required` do protocolo:** depende de suporte do cliente; o parâmetro funciona em todos.
- **Publicar automaticamente toda rota como ferramenta:** expõe administração e gera ferramentas
  ruins para o modelo.
