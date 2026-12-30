# [v2.28.1](https://github.com/plantao365/app/compare/v2.28.0...v2.28.1) (2026-12-30)

## 🐛 Bug Fixes
- [`cad50ce`](https://github.com/plantao365/app/commit/cad50ce)  fix(plugins): listIdentities devolve só membros com convite aceito

# [v2.28.0](https://github.com/plantao365/app/compare/v2.27.3...v2.28.0) (2026-12-30)

## ✨ New Features
- [`ccb9737`](https://github.com/plantao365/app/commit/ccb9737)  feat(api): rate limit distribuído (store compartilhado + IP real) (#225) (Issues: [`#225`](https://github.com/plantao365/app/issues/225) [`#218`](https://github.com/plantao365/app/issues/218) [`#219`](https://github.com/plantao365/app/issues/219) [`#225`](https://github.com/plantao365/app/issues/225))

# [v2.27.3](https://github.com/plantao365/app/compare/v2.27.2...v2.27.3) (2026-12-30)

## 🐛 Bug Fixes
- [`390c2f0`](https://github.com/plantao365/app/commit/390c2f0)  fix(users): escopar contato e preferências a colegas da equipe (#215) (Issues: [`#215`](https://github.com/plantao365/app/issues/215))
- [`2153afb`](https://github.com/plantao365/app/commit/2153afb)  fix(permissions): feriados e recálculo passam a Admin-only (#214) (Issues: [`#214`](https://github.com/plantao365/app/issues/214))
- [`9387cc8`](https://github.com/plantao365/app/commit/9387cc8)  fix(auth): OIDC só vincula por e-mail verificado (nOAuth) (#217) (Issues: [`#217`](https://github.com/plantao365/app/issues/217))
- [`5347a3c`](https://github.com/plantao365/app/commit/5347a3c)  fix(mcp): omitir texto livre (note/reason) nas respostas à IA (#220) (Issues: [`#220`](https://github.com/plantao365/app/issues/220))
- [`165e406`](https://github.com/plantao365/app/commit/165e406)  fix(teams): sair da última equipe dá papel Convidado, não Membro (#216) (Issues: [`#216`](https://github.com/plantao365/app/issues/216))
- [`2846c76`](https://github.com/plantao365/app/commit/2846c76)  fix(auth): limitar master-login por IP e invalidar sessões na troca (#218) (Issues: [`#218`](https://github.com/plantao365/app/issues/218))
- [`87ba81e`](https://github.com/plantao365/app/commit/87ba81e)  fix(oauth): rate limit por IP nas rotas anônimas (#219) (Issues: [`#219`](https://github.com/plantao365/app/issues/219))

# [v2.27.2](https://github.com/plantao365/app/compare/v2.27.1...v2.27.2) (2026-12-30)

## 🐛 Bug Fixes
- [`5aab8fc`](https://github.com/plantao365/app/commit/5aab8fc)  fix(permissions): auditoria e sua retenção viram Admin-only (log global) (Issues: [`#209`](https://github.com/plantao365/app/issues/209) [`#210`](https://github.com/plantao365/app/issues/210) [`#209`](https://github.com/plantao365/app/issues/209) [`#210`](https://github.com/plantao365/app/issues/210))
- [`57c9a20`](https://github.com/plantao365/app/commit/57c9a20)  fix(web): CSP e HSTS no documento da SPA (#212) (Issues: [`#212`](https://github.com/plantao365/app/issues/212) [`#212`](https://github.com/plantao365/app/issues/212) [`#212`](https://github.com/plantao365/app/issues/212))
- [`daff21b`](https://github.com/plantao365/app/commit/daff21b)  fix(plugins): escopos do core não são barreira de segurança na revisão (#213) (Issues: [`#213`](https://github.com/plantao365/app/issues/213) [`#213`](https://github.com/plantao365/app/issues/213) [`#213`](https://github.com/plantao365/app/issues/213))
- [`2d396e7`](https://github.com/plantao365/app/commit/2d396e7)  fix(permissions): menu — gestor não vê mais Auditoria (#209) (Issues: [`#209`](https://github.com/plantao365/app/issues/209) [`#209`](https://github.com/plantao365/app/issues/209))
- [`d26c43c`](https://github.com/plantao365/app/commit/d26c43c)  fix(permissions): testes de /api/audit assumiam gestor (#209) (Issues: [`#209`](https://github.com/plantao365/app/issues/209) [`#209`](https://github.com/plantao365/app/issues/209))

# [v2.27.1](https://github.com/plantao365/app/compare/v2.27.0...v2.27.1) (2026-12-30)

## 🐛 Bug Fixes
- [`8913e44`](https://github.com/plantao365/app/commit/8913e44)  fix(plugins): instalar/ativar/configurar/remover plugin vira exclusivo de Admin (Issues: [`#73`](https://github.com/plantao365/app/issues/73) [`#205`](https://github.com/plantao365/app/issues/205))
- [`9bb9114`](https://github.com/plantao365/app/commit/9bb9114)  fix(users): barra auto-escalada de papel global via PATCH /users/:id (Issues: [`#206`](https://github.com/plantao365/app/issues/206))
- [`99873f5`](https://github.com/plantao365/app/commit/99873f5)  fix(plugins): corrige rollback da 0039 e instalador Admin nos testes (Issues: [`#205`](https://github.com/plantao365/app/issues/205))
- [`250363f`](https://github.com/plantao365/app/commit/250363f)  fix(teams): barra escalada por exclusão de equipe e vazamento de perfil pendente (Issues: [`#207`](https://github.com/plantao365/app/issues/207) [`#211`](https://github.com/plantao365/app/issues/211) [`#207`](https://github.com/plantao365/app/issues/207) [`#211`](https://github.com/plantao365/app/issues/211))
- [`49bb225`](https://github.com/plantao365/app/commit/49bb225)  fix(users): escopa desativação e renome de usuário (não derruba Admin nem outra equipe) (Issues: [`#208`](https://github.com/plantao365/app/issues/208) [`#208`](https://github.com/plantao365/app/issues/208))
- [`40d599b`](https://github.com/plantao365/app/commit/40d599b)  fix(users): ajusta teste do último Admin ao escopo de desativação (Issues: [`#208`](https://github.com/plantao365/app/issues/208) [`#208`](https://github.com/plantao365/app/issues/208))

# [v2.27.0](https://github.com/plantao365/app/compare/v2.26.0...v2.27.0) (2026-12-29)

## ✨ New Features
- [`38db55e`](https://github.com/plantao365/app/commit/38db55e)  feat(plugins): acesso schedule:import para importar escalas

# [v2.26.0](https://github.com/plantao365/app/compare/v2.25.1...v2.26.0) (2026-12-29)

## ✨ New Features
- [`ed0de97`](https://github.com/plantao365/app/commit/ed0de97)  feat(api-tokens): token pessoal com equipes e permissões escolhidas na criação

# [v2.25.1](https://github.com/plantao365/app/compare/v2.25.0...v2.25.1) (2026-12-29)

## 🐛 Bug Fixes
- [`b731db0`](https://github.com/plantao365/app/commit/b731db0)  fix(plugins): esconde opções de MCP desligado nos parâmetros

# [v2.25.0](https://github.com/plantao365/app/compare/v2.24.1...v2.25.0) (2026-12-28)

## ✨ New Features
- [`ca11aa8`](https://github.com/plantao365/app/commit/ca11aa8)  feat(mcp): ativação do MCP como parâmetro em Configurações 
- [`29218b2`](https://github.com/plantao365/app/commit/29218b2)  feat(mcp): remove MCP_ENABLED e MCP_WRITE_ENABLED

# [v2.24.1](https://github.com/plantao365/app/compare/v2.24.0...v2.24.1) (2026-12-28)

## 🐛 Bug Fixes
- [`b0ae876`](https://github.com/plantao365/app/commit/b0ae876)  fix(api-tokens): formulário de token não exige role:view

# [v2.24.0](https://github.com/plantao365/app/compare/v2.23.0...v2.24.0) (2026-12-28)

## ✨ New Features
- [`a6303ee`](https://github.com/plantao365/app/commit/a6303ee)  feat(web): painel de conexão do assistente de IA no perfil

# [v2.23.0](https://github.com/plantao365/app/compare/v2.22.0...v2.23.0) (2026-12-28)

## ✨ New Features
- [`705c0a3`](https://github.com/plantao365/app/commit/705c0a3)  feat(mcp): ferramentas de alteração declaradas por plugins

# [v2.22.0](https://github.com/plantao365/app/compare/v2.21.0...v2.22.0) (2026-12-28)

## ✨ New Features
- [`cb71c21`](https://github.com/plantao365/app/commit/cb71c21)  feat(mcp): ferramentas de escala para o gestor

# [v2.21.0](https://github.com/plantao365/app/compare/v2.20.0...v2.21.0) (2026-12-28)

## ✨ New Features
- [`e0573a7`](https://github.com/plantao365/app/commit/e0573a7)  feat(mcp): ferramentas de exceções e trocas para o membro

# [v2.20.0](https://github.com/plantao365/app/compare/v2.19.0...v2.20.0) (2026-12-28)

## ✨ New Features
- [`5b92bd5`](https://github.com/plantao365/app/commit/5b92bd5)  feat(mcp): ferramentas de alteração com confirmação por parâmetro

# [v2.19.0](https://github.com/plantao365/app/compare/v2.18.0...v2.19.0) (2026-12-27)

## ✨ New Features
- [`ad5a95c`](https://github.com/plantao365/app/commit/ad5a95c)  feat(api): servidor MCP com OAuth 2.1 e ferramentas de leitura 
- [`39853d0`](https://github.com/plantao365/app/commit/39853d0)  feat(api): ferramentas MCP de plugins declaradas no manifesto (kernel 2.11.0) 
- [`25d3fd1`](https://github.com/plantao365/app/commit/25d3fd1)  feat(web): administrador liga ou desliga o MCP de cada plugin 

## 🐛 Bug Fixes
- [`0fa44be`](https://github.com/plantao365/app/commit/0fa44be)  fix(api): responde MCP no modo automático, sem aviso por requisição 
- [`261b725`](https://github.com/plantao365/app/commit/261b725)  fix(deploy): repassa MCP_ENABLED e roteia /mcp no compose e no ingress 
- [`0ae1770`](https://github.com/plantao365/app/commit/0ae1770)  fix(web): assistentes de IA em aba própria e ferramentas recolhíveis na instalação (Issues: [`#184`](https://github.com/plantao365/app/issues/184))
- [`ee02205`](https://github.com/plantao365/app/commit/ee02205)  fix(plugins): revisão com liga/desliga do MCP e versão correta na RC 
- [`ccdd1fb`](https://github.com/plantao365/app/commit/ccdd1fb)  fix(web): mescla a main na feat/mcp mantendo os ícones de compatibilidade 
- [`b21b6a5`](https://github.com/plantao365/app/commit/b21b6a5)  fix(plugins): liga/desliga por ferramenta MCP e seções recolhíveis na revisão 
- [`d03b722`](https://github.com/plantao365/app/commit/d03b722)  fix(web): aba de assistentes de IA segue o padrão de listagem

# [v2.18.0](https://github.com/plantao365/app/compare/v2.17.0...v2.18.0) (2026-12-27)

## ✨ New Features
- [`c178256`](https://github.com/plantao365/app/commit/c178256)  feat: CRUD de tokens de API na aba do perfil

# [v2.17.0](https://github.com/plantao365/app/compare/v2.16.0...v2.17.0) (2026-12-26)

## ✨ New Features
- [`68d9623`](https://github.com/plantao365/app/commit/68d9623)  feat(web): ícones de compatibilidade na revisão do plugin

# [v2.16.0](https://github.com/plantao365/app/compare/v2.15.1...v2.16.0) (2026-12-26)

## ✨ New Features
- [`ea07067`](https://github.com/plantao365/app/commit/ea07067)  feat(api): tokens de API com conta de serviço para automação

# [v2.15.1](https://github.com/plantao365/app/compare/v2.15.0...v2.15.1) (2026-12-24)

## 🐛 Bug Fixes
- [`e885e16`](https://github.com/plantao365/app/commit/e885e16)  fix(web): abre na equipe em que o usuário tem vínculo

# [v2.15.0](https://github.com/plantao365/app/compare/v2.14.0...v2.15.0) (2026-12-23)

## ✨ New Features
- [`34499a5`](https://github.com/plantao365/app/commit/34499a5)  feat(web): dica com os detalhes de cada acesso ao core

# [v2.14.0](https://github.com/plantao365/app/compare/v2.13.0...v2.14.0) (2026-12-23)

## ✨ New Features
- [`9a7eec2`](https://github.com/plantao365/app/commit/9a7eec2)  feat(web): ícones de autorizado e negado no acesso ao core

# [v2.13.0](https://github.com/plantao365/app/compare/v2.12.0...v2.13.0) (2026-12-23)

## ✨ New Features
- [`248a90b`](https://github.com/plantao365/app/commit/248a90b)  feat(plugins): transporte de e-mail por plugin (kernel 2.10.0)

# [v2.12.0](https://github.com/plantao365/app/compare/v2.11.0...v2.12.0) (2026-12-23)

## ✨ New Features
- [`27096b7`](https://github.com/plantao365/app/commit/27096b7)  feat(api): aviso de conflitos pendentes no aceite do convite

# [v2.11.0](https://github.com/plantao365/app/compare/v2.10.2...v2.11.0) (2026-12-23)

## ✨ New Features
- [`2d53371`](https://github.com/plantao365/app/commit/2d53371)  feat(teams): foto do gestor na listagem de equipes

# [v2.10.2](https://github.com/plantao365/app/compare/v2.10.1...v2.10.2) (2026-12-23)

## 🐛 Bug Fixes
- [`0fd680b`](https://github.com/plantao365/app/commit/0fd680b)  fix(teams): lista mostra gestor com convite pendente

# [v2.10.1](https://github.com/plantao365/app/compare/v2.10.0...v2.10.1) (2026-12-22)

## 🐛 Bug Fixes
- [`5dc2bc9`](https://github.com/plantao365/app/commit/5dc2bc9)  fix(email): logo embutido em todo e-mail

# [v2.10.0](https://github.com/plantao365/app/compare/v2.9.1...v2.10.0) (2026-12-22)

## ✨ New Features
- [`8474b1d`](https://github.com/plantao365/app/commit/8474b1d)  feat(web): acessos do plugin em diálogo por categoria

# [v2.9.1](https://github.com/plantao365/app/compare/v2.9.0...v2.9.1) (2026-12-22)

## 🐛 Bug Fixes
- [`24c9588`](https://github.com/plantao365/app/commit/24c9588)  fix(plugins): autorizar acesso ao core depois da instalação

# [v2.9.0](https://github.com/plantao365/app/compare/v2.8.0...v2.9.0) (2026-12-22)

## ✨ New Features
- [`db3969d`](https://github.com/plantao365/app/commit/db3969d)  feat(web): resumo de acesso na listagem de plugins

# [v2.8.0](https://github.com/plantao365/app/compare/v2.7.0...v2.8.0) (2026-12-21)

## ✨ New Features
- [`ec9477b`](https://github.com/plantao365/app/commit/ec9477b)  feat(plugins): contrato members:identity com e-mail e matrícula dos membros 
- [`c0a8088`](https://github.com/plantao365/app/commit/c0a8088)  feat(plugins): contrato teams:read com o nome da equipe

# [v2.7.0](https://github.com/plantao365/app/compare/v2.6.0...v2.7.0) (2026-12-10)

## ✨ New Features
- [`aff3086`](https://github.com/plantao365/app/commit/aff3086)  feat(web): banner avisa quando a chave de criptografia não está configurada 

## 🐛 Bug Fixes
- [`7407cf2`](https://github.com/plantao365/app/commit/7407cf2)  fix(test): e2e configura ENCRYPTION_KEY para o banner de aviso não alterar os snapshots

# [v2.6.0](https://github.com/plantao365/app/compare/v2.5.0...v2.6.0) (2026-12-10)

## ✨ New Features
- [`dc66675`](https://github.com/plantao365/app/commit/dc66675)  feat(plugins): acessos crypto:encrypt e crypto:decrypt para ctx.crypto 
- [`3b663d2`](https://github.com/plantao365/app/commit/3b663d2)  feat(plugins): kernel 2.7.0 com acessos crypto:encrypt e crypto:decrypt 

## 🐛 Bug Fixes
- [`19324e7`](https://github.com/plantao365/app/commit/19324e7)  fix(plugins): ctx.core aceita o id fixo da equipe principal

# [v2.5.0](https://github.com/plantao365/app/compare/v2.4.0...v2.5.0) (2026-12-10)

## ✨ New Features
- [`04ffbd2`](https://github.com/plantao365/app/commit/04ffbd2)  feat(api): criptografia de segredos no core (ctx.crypto)

# [v2.4.0](https://github.com/plantao365/app/compare/v2.3.0...v2.4.0) (2026-12-09)

## ✨ New Features
- [`40e2ba8`](https://github.com/plantao365/app/commit/40e2ba8)  feat(api): versão usa o git como fallback de commit e data no dev

# [v2.3.0](https://github.com/plantao365/app/compare/v2.2.0...v2.3.0) (2026-12-08)

## ✨ New Features
- [`04eda54`](https://github.com/plantao365/app/commit/04eda54)  feat(web-sdk): datas sempre em dd/MM/yyyy via formatDate/formatDateTime

# [v2.2.0](https://github.com/plantao365/app/compare/v2.1.2...v2.2.0) (2026-12-08)

## ✨ New Features
- [`39549e9`](https://github.com/plantao365/app/commit/39549e9)  feat(api): parâmetro de janela de geração da escala 

## 🐛 Bug Fixes
- [`990cf78`](https://github.com/plantao365/app/commit/990cf78)  fix(test): e2e de papéis confere a origem do plugin no cabeçalho do grupo 
- [`8088396`](https://github.com/plantao365/app/commit/8088396)  fix(deploy): compose repassa commit e data do build à imagem

# [v2.1.2](https://github.com/plantao365/app/compare/v2.1.1...v2.1.2) (2026-12-08)

## 🐛 Bug Fixes
- [`4754eae`](https://github.com/plantao365/app/commit/4754eae)  fix(web): só o botão da linha abre o registro nas listagens

# [v2.1.1](https://github.com/plantao365/app/compare/v2.1.0...v2.1.1) (2026-12-08)

## 🐛 Bug Fixes
- [`f5b0ebf`](https://github.com/plantao365/app/commit/f5b0ebf)  fix(web): alinha campos do formulário de membro da equipe

# [v2.1.0](https://github.com/plantao365/app/compare/v2.0.0...v2.1.0) (2026-12-08)

## ✨ New Features
- [`6624b48`](https://github.com/plantao365/app/commit/6624b48)  feat(api): avisa escala publicada ao tirar membro do rodízio

# [v2.0.0](https://github.com/plantao365/app/compare/v1.32.0...v2.0.0) (2026-12-08)

## ✨ New Features
- [`ce94552`](https://github.com/plantao365/app/commit/ce94552)  feat(api): kernel de plugins com hot install (Issues: [`#54`](https://github.com/plantao365/app/issues/54) [`#54`](https://github.com/plantao365/app/issues/54))
- [`1be16c1`](https://github.com/plantao365/app/commit/1be16c1)  feat(plugins): hooks de plugin nos fluxos do core (Issues: [`#55`](https://github.com/plantao365/app/issues/55) [`#55`](https://github.com/plantao365/app/issues/55))
- [`12d89b3`](https://github.com/plantao365/app/commit/12d89b3)  feat(web): kernel do front para plugins (Module Federation) (Issues: [`#56`](https://github.com/plantao365/app/issues/56) [`#56`](https://github.com/plantao365/app/issues/56))
- [`33dccbe`](https://github.com/plantao365/app/commit/33dccbe)  feat(plugins): CLI, tela /plugins e sincronização entre réplicas (Issues: [`#58`](https://github.com/plantao365/app/issues/58))
- [`56a8d0c`](https://github.com/plantao365/app/commit/56a8d0c)  feat(plugins): plugin de referência emergency-contacts, docs e E2E (Issues: [`#59`](https://github.com/plantao365/app/issues/59))
- [`661f42d`](https://github.com/plantao365/app/commit/661f42d)  feat(web): resumo por membro colapsável e botão salvar rascunho 
- [`b9f078b`](https://github.com/plantao365/app/commit/b9f078b)  feat(plugins): loja de plugins com catálogo, chaves confiáveis e instalação pela tela (Issues: [`#73`](https://github.com/plantao365/app/issues/73))
- [`065b8a9`](https://github.com/plantao365/app/commit/065b8a9)  feat(web): opção de habilitar o plugin durante a instalação 
- [`cd5fe7f`](https://github.com/plantao365/app/commit/cd5fe7f)  feat(web): nome do app no menu leva para a home 
- [`511eda8`](https://github.com/plantao365/app/commit/511eda8)  feat(web): permite recolher as seções do menu 
- [`319d137`](https://github.com/plantao365/app/commit/319d137)  feat(web): tela inicial /home com slot para plugins 
- [`ad63843`](https://github.com/plantao365/app/commit/ad63843)  feat(plugins): instala plugin sem assinatura, com aceite do risco (Issues: [`#88`](https://github.com/plantao365/app/issues/88))
- [`5d18911`](https://github.com/plantao365/app/commit/5d18911)  feat(api): modelo de papéis e permissões, catálogo do core e migração (Issues: [`#102`](https://github.com/plantao365/app/issues/102) [`#101`](https://github.com/plantao365/app/issues/101))
- [`a2f1959`](https://github.com/plantao365/app/commit/a2f1959)  feat(api): autorização por permissão no lugar de papéis fixos (Issues: [`#102`](https://github.com/plantao365/app/issues/102))
- [`7557b6d`](https://github.com/plantao365/app/commit/7557b6d)  feat(web): menus, telas e botões conforme as permissões do usuário (Issues: [`#104`](https://github.com/plantao365/app/issues/104))
- [`e286957`](https://github.com/plantao365/app/commit/e286957)  feat(api): cadastro de papéis e consulta de permissões (Issues: [`#103`](https://github.com/plantao365/app/issues/103))
- [`e0bc8d7`](https://github.com/plantao365/app/commit/e0bc8d7)  feat(web): telas de papéis e permissões em Configuração 
- [`179857f`](https://github.com/plantao365/app/commit/179857f)  feat(plugins): permissões declaradas por plugins (Issues: [`#106`](https://github.com/plantao365/app/issues/106))
- [`d74d73e`](https://github.com/plantao365/app/commit/d74d73e)  feat(web): membros da equipe no padrão de listagem e formulário 
- [`6e8dcba`](https://github.com/plantao365/app/commit/6e8dcba)  feat(api,web): convite de equipe com aceite e data de ingresso 
- [`5317551`](https://github.com/plantao365/app/commit/5317551)  feat(web): aplica paginação padrão na tela de auditoria 
- [`0c08c89`](https://github.com/plantao365/app/commit/0c08c89)  feat(web): aplica paginação padrão na tela de auditoria 
- [`e09bdb2`](https://github.com/plantao365/app/commit/e09bdb2)  feat(schedule): parâmetro para não repetir a mesma pessoa em dias seguidos 
- [`ff6238c`](https://github.com/plantao365/app/commit/ff6238c)  feat(web): permissões do papel em grid paginado 
- [`07c5574`](https://github.com/plantao365/app/commit/07c5574)  feat(plugins): revisão na instalação, versão do app e acessos ao core 
- [`882ffa5`](https://github.com/plantao365/app/commit/882ffa5)  feat(parameters): retenção configurável do histórico de auditoria 
- [`10083c3`](https://github.com/plantao365/app/commit/10083c3)  feat(plugins): plugin declara seções de menu no manifesto (kernel 2.1.0) 
- [`cedbc20`](https://github.com/plantao365/app/commit/cedbc20)  feat(plugins): atualiza plugin instalado com pacote de versão maior 
- [`de07b74`](https://github.com/plantao365/app/commit/de07b74)  feat(web): botão Atualizar na listagem de plugins 
- [`864fe59`](https://github.com/plantao365/app/commit/864fe59) : feat(roles): seletor de equipe livre e papel padrão configurável (#134) (Issues: [`#134`](https://github.com/plantao365/app/issues/134))
- [`af8e811`](https://github.com/plantao365/app/commit/af8e811)  feat(parameters): considerar convites pendentes na geração da escala 
- [`252bbf3`](https://github.com/plantao365/app/commit/252bbf3)  feat(events): publica eventos de férias, folga e horário de trabalho 
- [`1d4c19a`](https://github.com/plantao365/app/commit/1d4c19a)  feat(plugins): kernel 2.2.0 com eventos de disponibilidade 
- [`fa457af`](https://github.com/plantao365/app/commit/fa457af)  feat(schedules): exclusão de escala com confirmação e evento para plugins 
- [`bcf2846`](https://github.com/plantao365/app/commit/bcf2846)  feat(events): inclui teamId no payload de schedule.deleted 
- [`1781ba8`](https://github.com/plantao365/app/commit/1781ba8)  feat(schedules): evento schedule.changed para plugins de escala 
- [`1658433`](https://github.com/plantao365/app/commit/1658433)  feat(web): permissões em matriz por papel com aba de acesso ao core 
- [`490f5f4`](https://github.com/plantao365/app/commit/490f5f4)  feat(plugins): escopo members:email, joinedAt e listOnRotation no ctx.core 
- [`e9c6c1c`](https://github.com/plantao365/app/commit/e9c6c1c)  feat(web): versão e compilação do sistema no rodapé do menu 

## 🐛 Bug Fixes
- [`28a147c`](https://github.com/plantao365/app/commit/28a147c)  fix(web): host importa o CSS do web-sdk direto do src 
- [`5e88ad7`](https://github.com/plantao365/app/commit/5e88ad7)  fix(plugins): escopa o CSS do plugin em .plg-&lt;id&gt; e roda o gate só no install 
- [`792b93a`](https://github.com/plantao365/app/commit/792b93a)  fix(plugins): build da CLI ignora o env de teste herdado 
- [`776c806`](https://github.com/plantao365/app/commit/776c806)  fix(plugins): install por token funciona no app completo 
- [`bf47bdc`](https://github.com/plantao365/app/commit/bf47bdc)  fix(plugins): usa root absoluto no build do remote para compartilhar o React do host 
- [`0d2db2f`](https://github.com/plantao365/app/commit/0d2db2f)  fix(plugins): versiona a URL do remoteEntry pelo hash do pacote 
- [`85c399f`](https://github.com/plantao365/app/commit/85c399f)  fix(plugins): corrige empacotamento e implantação dos plugins (Issues: [`#79`](https://github.com/plantao365/app/issues/79))
- [`781b7f6`](https://github.com/plantao365/app/commit/781b7f6)  fix(e2e): usa o commit do plugin com o lockfile corrigido 
- [`4f58745`](https://github.com/plantao365/app/commit/4f58745)  fix(web): aviso de risco da instalação de plugin sai âmbar 
- [`2413f92`](https://github.com/plantao365/app/commit/2413f92)  fix(web): atualiza menu e telas de plugins sem recarregar a página 
- [`383d285`](https://github.com/plantao365/app/commit/383d285)  fix(web): botão do seletor de arquivo segue o padrão .btn 
- [`e3cfce1`](https://github.com/plantao365/app/commit/e3cfce1)  fix(events): entrega a plugin vence pelo relógio da aplicação 
- [`430cc4b`](https://github.com/plantao365/app/commit/430cc4b)  fix(api): ordena as permissões independentemente da collation 
- [`6a51952`](https://github.com/plantao365/app/commit/6a51952)  fix(api): restringe saldo e exceções à equipe ativa (Issues: [`#110`](https://github.com/plantao365/app/issues/110))
- [`7c645f2`](https://github.com/plantao365/app/commit/7c645f2)  fix(api): restringe saldo e exceções à equipe ativa (Issues: [`#110`](https://github.com/plantao365/app/issues/110))
- [`5b95905`](https://github.com/plantao365/app/commit/5b95905)  fix(plugins): origem do catálogo é o id do plugin e reserva o id core (Issues: [`#106`](https://github.com/plantao365/app/issues/106))
- [`e6f2c67`](https://github.com/plantao365/app/commit/e6f2c67)  fix(web): exibe 23:59 em vez de 24:00 no fim dos plantões do calendário 
- [`70d1574`](https://github.com/plantao365/app/commit/70d1574)  fix(api): rota de parâmetros sem middleware genérico em /api/* 
- [`759eeb7`](https://github.com/plantao365/app/commit/759eeb7)  fix(test): ajusta testes de parâmetros e do e2e de papéis ao RBAC 
- [`4f7e63e`](https://github.com/plantao365/app/commit/4f7e63e)  fix(test): e2e de papéis marca permissão pela busca da grade paginada 
- [`067bcbe`](https://github.com/plantao365/app/commit/067bcbe)  fix(web): relê permissões ao recarregar plugins para exibir o menu sem F5 
- [`22ff4ac`](https://github.com/plantao365/app/commit/22ff4ac)  fix(plugins): repete a transação do plugin quando o plano preparado fica velho 
- [`fbcce2c`](https://github.com/plantao365/app/commit/fbcce2c)  fix(api): aceita membro pendente na edição de plantão e nas trocas 
- [`98ebef4`](https://github.com/plantao365/app/commit/98ebef4)  fix(web): seletor de responsável lista só membros elegíveis da equipe 
- [`7ca5015`](https://github.com/plantao365/app/commit/7ca5015)  fix(plugins): entrega de evento roda com search_path do schema do plugin (Issues: [`#86`](https://github.com/plantao365/app/issues/86))
- [`b3a9dc4`](https://github.com/plantao365/app/commit/b3a9dc4)  fix(web-sdk): paginação mostra o intervalo da página no rodapé 
- [`55d2008`](https://github.com/plantao365/app/commit/55d2008)  fix(web-sdk): contagem do rodapé mostra quantos registros a página exibe 
- [`d1320ab`](https://github.com/plantao365/app/commit/d1320ab)  fix(e2e): rbac confere a origem do plugin na linha do recurso da matriz (Issues: [`#144`](https://github.com/plantao365/app/issues/144))
- [`4604b95`](https://github.com/plantao365/app/commit/4604b95)  fix(web-sdk): select e input não estouram a coluna do grid de campos 

## 🔒 Security Issues
- [`0f9bb70`](https://github.com/plantao365/app/commit/0f9bb70) ️ feat(web): avisa do risco e exige confirmação na instalação de plugin (Issues: [`#88`](https://github.com/plantao365/app/issues/88) [`#88`](https://github.com/plantao365/app/issues/88))

## 💥 Breaking Changes
- [`0c54433`](https://github.com/plantao365/app/commit/0c54433)  feat(plugins): identidade visual preservada em plugins (Issues: [`#57`](https://github.com/plantao365/app/issues/57))

# [v1.32.0](https://github.com/diovanibmotta/plantao365/compare/v1.31.0...v1.32.0) (2026-11-27)

## ✨ New Features
- [`801e639`](https://github.com/diovanibmotta/plantao365/commit/801e639)  feat(schedules): valida membros elegíveis antes de gerar a escala

# [v1.31.0](https://github.com/diovanibmotta/plantao365/compare/v1.30.0...v1.31.0) (2026-11-27)

## ✨ New Features
- [`3fbd1a7`](https://github.com/diovanibmotta/plantao365/commit/3fbd1a7)  feat(api): aplica migrações pendentes no warmup

# [v1.30.0](https://github.com/diovanibmotta/plantao365/compare/v1.29.1...v1.30.0) (2026-11-26)

## ✨ New Features
- [`8ca3fae`](https://github.com/diovanibmotta/plantao365/commit/8ca3fae) : feat(schedules): filtros, paginação e motivo de conflito na escala; edição de plantão em tela própria

# [v1.29.1](https://github.com/diovanibmotta/plantao365/compare/v1.29.0...v1.29.1) (2026-11-26)

## 🐛 Bug Fixes
- [`884041b`](https://github.com/diovanibmotta/plantao365/commit/884041b)  fix(schedules): aplica férias e exceções antes de distribuir a escala

# [v1.29.0](https://github.com/diovanibmotta/plantao365/compare/v1.28.0...v1.29.0) (2026-11-26)

## ✨ New Features
- [`1608a1a`](https://github.com/diovanibmotta/plantao365/commit/1608a1a)  feat(web): relatório PDF e exportação CSV da escala

# [v1.28.0](https://github.com/diovanibmotta/plantao365/compare/v1.27.0...v1.28.0) (2026-11-25)

## ✨ New Features
- [`c101469`](https://github.com/diovanibmotta/plantao365/commit/c101469)  feat(web): máscara de celular no telefone do perfil

# [v1.27.0](https://github.com/diovanibmotta/plantao365/compare/v1.26.1...v1.27.0) (2026-11-25)

## ✨ New Features
- [`15007de`](https://github.com/diovanibmotta/plantao365/commit/15007de) : feat(schedules): avisa gestor e tela quando alteração atinge escala publicada 
- [`cdb2231`](https://github.com/diovanibmotta/plantao365/commit/cdb2231) : feat(schedules): confirma impacto em escala publicada antes de salvar e coluna de status 

## 🐛 Bug Fixes
- [`fbde472`](https://github.com/diovanibmotta/plantao365/commit/fbde472) : fix(api): corrige testes de impacto em escala e catálogo de eventos

# [v1.26.1](https://github.com/diovanibmotta/plantao365/compare/v1.26.0...v1.26.1) (2026-11-25)

## 🐛 Bug Fixes
- [`1030c12`](https://github.com/diovanibmotta/plantao365/commit/1030c12) : fix(web): mantém acesso master na tela de login quando /auth/config falha (#45) (Issues: [`#45`](https://github.com/diovanibmotta/plantao365/issues/45))

# [v1.26.0](https://github.com/diovanibmotta/plantao365/compare/v1.25.0...v1.26.0) (2026-11-25)

## ✨ New Features
- [`b4373eb`](https://github.com/diovanibmotta/plantao365/commit/b4373eb) : feat(teams): mostra gestor e ajusta visual da listagem de equipes (#44) (Issues: [`#44`](https://github.com/diovanibmotta/plantao365/issues/44))

# [v1.25.0](https://github.com/diovanibmotta/plantao365/compare/v1.24.1...v1.25.0) (2026-11-25)

## ✨ New Features
- [`74d8614`](https://github.com/diovanibmotta/plantao365/commit/74d8614) : feat(web): migra férias para listagem e formulário e calcula término por dias

# [v1.24.1](https://github.com/diovanibmotta/plantao365/compare/v1.24.0...v1.24.1) (2026-11-25)

## 🐛 Bug Fixes
- [`647ec15`](https://github.com/diovanibmotta/plantao365/commit/647ec15) : fix(web): ícone da busca sobrepondo o placeholder (#37) (Issues: [`#37`](https://github.com/diovanibmotta/plantao365/issues/37))

# [v1.24.0](https://github.com/diovanibmotta/plantao365/compare/v1.23.0...v1.24.0) (2026-11-25)

## ✨ New Features
- [`b8fb4de`](https://github.com/diovanibmotta/plantao365/commit/b8fb4de) : feat(users): vincular equipes no pré-cadastro e link de acesso 
- [`e248298`](https://github.com/diovanibmotta/plantao365/commit/e248298) : feat(schedules): exceções de horário de plantão por data 
- [`c36c026`](https://github.com/diovanibmotta/plantao365/commit/c36c026) : feat(schedules): horário do plantão por dia da semana e feriado 
- [`1c5dbe4`](https://github.com/diovanibmotta/plantao365/commit/1c5dbe4) : feat(schedules): nome opcional nos períodos da jornada de trabalho 
- [`ca69017`](https://github.com/diovanibmotta/plantao365/commit/ca69017) : feat(web): busca e filtros em horários dos plantões e jornada de trabalho 

## 🐛 Bug Fixes
- [`3963f64`](https://github.com/diovanibmotta/plantao365/commit/3963f64) : fix(users): remove declaração duplicada de UUID_FORMAT

# [v1.23.0](https://github.com/diovanibmotta/plantao365/compare/v1.22.0...v1.23.0) (2026-11-25)

## ✨ New Features
- [`67363f2`](https://github.com/diovanibmotta/plantao365/commit/67363f2) : feat(users): crachá do membro e cartão de contato no calendário

# [v1.22.0](https://github.com/diovanibmotta/plantao365/compare/v1.21.0...v1.22.0) (2026-11-25)

## ✨ New Features
- [`542b361`](https://github.com/diovanibmotta/plantao365/commit/542b361) : feat(teams): cartão do membro para o gestor da equipe

# [v1.21.0](https://github.com/diovanibmotta/plantao365/compare/v1.20.0...v1.21.0) (2026-11-25)

## ✨ New Features
- [`ef34eaa`](https://github.com/diovanibmotta/plantao365/commit/ef34eaa) : feat(web): lista editável de plantões e ações reorganizadas na tela de escala (#32) (Issues: [`#32`](https://github.com/diovanibmotta/plantao365/issues/32))
- [`412d0af`](https://github.com/diovanibmotta/plantao365/commit/412d0af) : feat(api): eventos de domínio e e-mails de notificação (#33) (Issues: [`#33`](https://github.com/diovanibmotta/plantao365/issues/33))

# [v1.20.0](https://github.com/diovanibmotta/plantao365/compare/v1.19.0...v1.20.0) (2026-11-25)

## ✨ New Features
- [`fe2ddfe`](https://github.com/diovanibmotta/plantao365/commit/fe2ddfe) : feat(web): foto do Entra ID ou iniciais no perfil (#31) (Issues: [`#31`](https://github.com/diovanibmotta/plantao365/issues/31))

# [v1.19.0](https://github.com/diovanibmotta/plantao365/compare/v1.18.0...v1.19.0) (2026-11-24)

## ✨ New Features
- [`cf2a1a2`](https://github.com/diovanibmotta/plantao365/commit/cf2a1a2) : feat(web): banner fixo de recursos não configurados na implantação (#30) (Issues: [`#30`](https://github.com/diovanibmotta/plantao365/issues/30))

# [v1.18.0](https://github.com/diovanibmotta/plantao365/compare/v1.17.0...v1.18.0) (2026-11-24)

## ✨ New Features
- [`ddfd0bb`](https://github.com/diovanibmotta/plantao365/commit/ddfd0bb) : feat(web): toast de sucesso, alerta e erro com interceptor HTTP (#29) (Issues: [`#29`](https://github.com/diovanibmotta/plantao365/issues/29))

# [v1.17.0](https://github.com/diovanibmotta/plantao365/compare/v1.16.0...v1.17.0) (2026-11-24)

## ✨ New Features
- [`fd4080f`](https://github.com/diovanibmotta/plantao365/commit/fd4080f) : feat(web): abas e diálogo de geração na tela de Escala (#27) (Issues: [`#27`](https://github.com/diovanibmotta/plantao365/issues/27))

# [v1.16.0](https://github.com/diovanibmotta/plantao365/compare/v1.15.0...v1.16.0) (2026-11-24)

## ✨ New Features
- [`b5122a2`](https://github.com/diovanibmotta/plantao365/commit/b5122a2) : feat(web): CRUD de equipes com papel e rodízio por equipe (#24) (Issues: [`#24`](https://github.com/diovanibmotta/plantao365/issues/24))

# [v1.15.0](https://github.com/diovanibmotta/plantao365/compare/v1.14.0...v1.15.0) (2026-11-24)

## ✨ New Features
- [`79657f8`](https://github.com/diovanibmotta/plantao365/commit/79657f8) : feat(api): múltiplas equipes com seletor no menu lateral (#22) (Issues: [`#22`](https://github.com/diovanibmotta/plantao365/issues/22))

# [v1.14.0](https://github.com/diovanibmotta/plantao365/compare/v1.13.0...v1.14.0) (2026-11-24)

## ✨ New Features
- [`d4107be`](https://github.com/diovanibmotta/plantao365/commit/d4107be)  feat(web): URL da API configurável para front em outro domínio (#20) (Issues: [`#20`](https://github.com/diovanibmotta/plantao365/issues/20))
- [`a943cbf`](https://github.com/diovanibmotta/plantao365/commit/a943cbf)  feat(api): imagem única com API e front (#21) (Issues: [`#21`](https://github.com/diovanibmotta/plantao365/issues/21))

# [v1.14.0](https://github.com/diovanibmotta/plantao365/compare/v1.13.0...v1.14.0) (2026-11-24)

## ✨ New Features
- [`d4107be`](https://github.com/diovanibmotta/plantao365/commit/d4107be)  feat(web): URL da API configurável para front em outro domínio (#20) (Issues: [`#20`](https://github.com/diovanibmotta/plantao365/issues/20))

# [v1.13.0](https://github.com/diovanibmotta/plantao365/compare/v1.12.0...v1.13.0) (2026-11-24)

## ✨ New Features
- [`7535af7`](https://github.com/diovanibmotta/plantao365/commit/7535af7)  feat(web): filtro &quot;Meus plantões&quot; no calendário (#17) (Issues: [`#17`](https://github.com/diovanibmotta/plantao365/issues/17))

# [v1.12.0](https://github.com/diovanibmotta/plantao365/compare/v1.11.0...v1.12.0) (2026-11-24)

## ✨ New Features
- [`80acc4d`](https://github.com/diovanibmotta/plantao365/commit/80acc4d)  feat(web): visões de semana e dia no calendário com jornada de trabalho (#16) (Issues: [`#16`](https://github.com/diovanibmotta/plantao365/issues/16))

# [v1.11.0](https://github.com/diovanibmotta/plantao365/compare/v1.10.1...v1.11.0) (2026-11-24)

## ✨ New Features
- [`7f05baf`](https://github.com/diovanibmotta/plantao365/commit/7f05baf)  feat(auth): master key, convite por e-mail e papel convidado (#15) (Issues: [`#15`](https://github.com/diovanibmotta/plantao365/issues/15))

# [v1.10.1](https://github.com/diovanibmotta/plantao365/compare/v1.10.0...v1.10.1) (2026-11-24)

## 🔒 Security Issues
- [`0372ada`](https://github.com/diovanibmotta/plantao365/commit/0372ada) ️ fix(api): COOKIE_SECURE configurável para o cookie de sessão (#14) (Issues: [`#14`](https://github.com/diovanibmotta/plantao365/issues/14))

# [v1.10.0](https://github.com/diovanibmotta/plantao365/compare/v1.9.0...v1.10.0) (2026-11-24)

## ✨ New Features
- [`bb69397`](https://github.com/diovanibmotta/plantao365/commit/bb69397)  feat(web): menu Calendário/Escala e pesquisa e exclusão na tela Escala

# [v1.9.0](https://github.com/diovanibmotta/plantao365/compare/v1.8.0...v1.9.0) (2026-11-24)

## ✨ New Features
- [`a9d0722`](https://github.com/diovanibmotta/plantao365/commit/a9d0722)  feat(web): semana inicia no domingo e destaca fins de semana e feriados

# [v1.8.0](https://github.com/diovanibmotta/plantao365/compare/v1.7.0...v1.8.0) (2026-11-24)

## ✨ New Features
- [`7eaa27f`](https://github.com/diovanibmotta/plantao365/commit/7eaa27f)  feat: horário do plantão por tipo de dia e foto do usuário via Entra ID

# [v1.7.0](https://github.com/diovanibmotta/plantao365/compare/v1.6.0...v1.7.0) (2026-11-24)

## ✨ New Features
- [`e1741fd`](https://github.com/diovanibmotta/plantao365/commit/e1741fd)  feat(web): adiciona ícone da Microsoft no botão de login

# [v1.6.0](https://github.com/diovanibmotta/plantao365/compare/v1.5.0...v1.6.0) (2026-11-24)

## ✨ New Features
- [`09b3294`](https://github.com/diovanibmotta/plantao365/commit/09b3294)  feat(web): perfil pela foto do usuário e tela única de Férias

# [v1.5.0](https://github.com/diovanibmotta/plantao365/compare/v1.4.1...v1.5.0) (2026-11-24)

## ✨ New Features
- [`535f344`](https://github.com/diovanibmotta/plantao365/commit/535f344)  feat(release): publica a API como pacote Node no GitHub Packages

# [v1.4.1](https://github.com/diovanibmotta/plantao365/compare/v1.4.0...v1.4.1) (2026-11-23)

## 🐛 Bug Fixes
- [`3f9e6e4`](https://github.com/diovanibmotta/plantao365/commit/3f9e6e4)  fix(api): ordem de locks, outbox sem SMTP em transação e PII fora dos logs 
- [`531e35c`](https://github.com/diovanibmotta/plantao365/commit/531e35c)  fix(api): notificações entram no outbox na mesma transação da mudança

# [v1.4.0](https://github.com/diovanibmotta/plantao365/compare/v1.3.0...v1.4.0) (2026-11-23)

## ✨ New Features
- [`e8df491`](https://github.com/diovanibmotta/plantao365/commit/e8df491)  feat: fecha lacunas do checklist final do PRD (Req 1, 4, 5, 9 e 13)

# [v1.3.0](https://github.com/diovanibmotta/plantao365/compare/v1.2.0...v1.3.0) (2026-11-23)

## ✨ New Features
- [`04f52f8`](https://github.com/diovanibmotta/plantao365/commit/04f52f8)  feat: recálculo por feriado, telas de trocas e e-mails de troca 

## 🐛 Bug Fixes
- [`ee04b33`](https://github.com/diovanibmotta/plantao365/commit/ee04b33)  fix(api): guard de gestor da auditoria bloqueava membros em todo /api

# [v1.2.0](https://github.com/diovanibmotta/plantao365/compare/v1.1.0...v1.2.0) (2026-11-23)

## ✨ New Features
- [`9ed8967`](https://github.com/diovanibmotta/plantao365/commit/9ed8967)  feat: gerenciamento de escala, trocas de plantão e e-mails de escala

# [v1.1.0](https://github.com/diovanibmotta/plantao365/compare/v1.0.0...v1.1.0) (2026-11-23)

## ✨ New Features
- [`c80d21b`](https://github.com/diovanibmotta/plantao365/commit/c80d21b)  feat(api): edita, publica e altera escalas com auditoria

# v1.0.0 (2026-11-23)

## ✨ New Features
- [`5dc3d65`](https://github.com/diovanibmotta/plantao365/commit/5dc3d65)  feat: implementa base do Plantão360 (api, web e domínio compartilhado)
