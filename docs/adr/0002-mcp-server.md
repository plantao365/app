# ADR 0002: servidor MCP na API, com OAuth 2.1

- **Status:** aceito
- **Data:** 2026-12-26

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
4. **Desligado por padrão** (`MCP_ENABLED`).
5. **Fase 1 é somente leitura** (escopo `plantao:read`): o despacho interno só faz `GET`.
6. E-mail, telefone, matrícula e foto são removidos das respostas entregues ao cliente MCP.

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
2. Escrita, com escopo próprio e confirmação de impacto na escala (`input_required`; cliente sem
   suporte é orientado a confirmar no web).
3. Ferramentas de plugins declaradas no manifesto (`mcpTools`), revisadas na instalação
   (kernel 2.11.0).
4. Client ID Metadata Documents.

Os tokens de API (contas de serviço, para automação) não valem em `/mcp` nem aprovam consentimento:
o acesso via MCP é sempre de uma pessoa.

## Consequências

- A instalação precisa ser acessível pelo cliente por HTTPS; o ChatGPT chama a partir da internet.
- Dados da equipe passam a ser enviados ao provedor de IA do cliente conectado (LGPD): por isso o
  recurso nasce desligado e o consentimento é por pessoa.
- Texto livre (nomes, motivos) pode carregar injeção de prompt; a fase 2 não pode confiar na IA
  para confirmar escrita.
- Registro dinâmico é uma rota anônima: tem limite de taxa e de tamanho.

## Alternativas descartadas

- **Serviço MCP separado:** mais um deploy em instalação de cliente único.
- **Token pessoal como primeiro mecanismo:** não atende o ChatGPT.
- **Publicar automaticamente toda rota como ferramenta:** expõe administração e gera ferramentas
  ruins para o modelo.
