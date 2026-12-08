# Auth + dados por usuário — design

Data: 2026-12-08 · Status: aprovado (em fases)

## Por quê

O ReCall salva dados (kanban, cards, metas, Pomodoro, histórico do dia, key da IA) numa
API única na VPS (`api.recall.davixs.com.br`). Hoje esses dados são **globais**: quem
instala o app vê e altera os dados de todo mundo, e a API key da LLM vale para todos.

O usuário quer: **ao abrir o app pela primeira vez, tudo zerado**, com **login por e-mail e
senha**, porque o app guarda dados pessoais. Cada pessoa só enxerga e altera o que é dela.
Tudo sensível **criptografado**. **Nenhum erro bruto** chega ao usuário: toda falha vira
uma mensagem tratada.

Referência obrigatória: <https://aprenda.oprimo.dev/projetos/api-rest-com-autenticacao>.

## Requisitos da referência → como atendemos

| Requisito | Atendimento |
|---|---|
| `POST /registrar` e `POST /login`, senha com hash | `POST /api/auth/registrar`, `POST /api/auth/login`; senha com **scrypt** (hash próprio para senha) |
| Auth por token nas rotas protegidas | JWT de acesso no header `Authorization: Bearer`; middleware em todo `/api/*` exceto auth e `/health` |
| CRUD com dono | Todos os recursos (kanban, cards, notas, metas, Pomodoro, eventos do dia, ajustes de IA) ganham `user_id` |
| Só vê/altera o que é seu | Toda query filtra por `user_id`; id de outro usuário → **403** |
| Validação com erro claro | zod em todo body/query/param; 400 com mensagem por campo, em português |
| Códigos HTTP | 201 criar · 400 inválido · 401 sem/inválido token · 403 sem permissão · 404 não existe · 409 e-mail já usado · 429 muitas tentativas · 500 genérico |
| Persistência em banco, sem array em memória | Remove os caches em memória dos serviços (`studyItems`, `state` de cards/Pomodoro, provider/modelo/key da LLM em RAM); tudo lido do SQLite por requisição |
| Extra: testes dos fluxos | `node:test` + `app.request()` — caminhos felizes **e** de erro (sem token, id de outro usuário, corpo inválido) |
| Extra: expiração + refresh | Acesso 15 min; refresh 30 dias com rotação |
| Extra: rate limit no login | Sim (login, registrar, refresh) |
| Extra: documentação | README da API com todas as rotas |
| (Paginação/busca) | Fora deste escopo — o app não lista notas genéricas |

## Objetivos

- Primeira abertura (ou após sair da conta) → tela de **Entrar / Criar conta**; conta nova = tudo zerado.
- Dados isolados por usuário, inclusive provider, modelo e API key da LLM.
- Senhas, tokens e conteúdo sensível protegidos (hash ou criptografia).
- Erros sempre tratados: API devolve formato único; app mostra frase humana.

## Não-objetivos

- Recuperar senha por e-mail, verificar e-mail, 2FA, Entrar com a Apple.
- Paginação/busca de notas.
- Migrar dados atuais (são de teste; banco é recriado).

## Anti-objetivos (falha mesmo funcionando)

- Qualquer stack trace, `err.message` interno, SQL ou corpo HTTP cru visível no app ou na resposta da API.
- Um usuário conseguir ler/alterar dado de outro por id.
- Senha, refresh token ou API key da LLM legíveis no banco ou em log.

## Abordagens consideradas

1. **JWT de acesso curto + refresh opaco com rotação (escolhida).** Acesso sem consulta ao
   banco, sessão revogável pelo refresh guardado (hash) no banco. Atende "expiração + refresh".
2. **Sessão opaca só no banco.** Mais simples de revogar, mas cada requisição consulta o
   banco e não cobre o extra de refresh/expiração do jeito que a referência sugere.
3. **Provedor externo (Supabase/Clerk).** Menos código, mas dependência e custo novos e os
   dados continuariam na nossa API — não compensa.

Login: **e-mail e senha** (decisão do usuário). Cadastro **aberto a todos**, protegido por rate limit (decisão do usuário).

## Design

### Criptografia (decisões do builder, marcadas)

- **Senha:** `scrypt` do `node:crypto` (N=2^17, r=8, p=1, sal 16 B, chave 64 B),
  formato `scrypt$N$r$p$sal$hash`, comparação com `timingSafeEqual`. Sem dependência
  nativa (o Docker é slim). Login com e-mail inexistente também roda um hash (tempo igual).
  *Call do builder: scrypt em vez de bcrypt/argon2 por não exigir módulo nativo.*
- **Senha — regras:** 8 a 128 caracteres. E-mail validado e normalizado (trim + minúsculas).
- **Token de acesso:** JWT HS256 (`hono/jwt`), 15 min, claims `sub` (user id), `iat`, `exp`.
  Segredo `JWT_SECRET` (≥ 32 bytes) no ambiente.
- **Refresh token:** 32 bytes aleatórios (base64url), guardado só como SHA-256 na tabela
  `sessions`, 30 dias. A cada `/refresh` o antigo é revogado e um novo emitido; reuso de
  refresh já revogado → revoga **todas** as sessões do usuário (roubo provável).
- **Dados em repouso:** AES-256-GCM por campo, chave `DATA_ENCRYPTION_KEY` (32 bytes,
  base64) no ambiente; formato `v1:iv:tag:ciphertext`. Campos cifrados: API key da LLM,
  e-mail, títulos/detalhes do kanban e metas, título/corpo das notas, pergunta/gabarito/
  opções/última resposta/feedback dos cards, título/detalhe dos eventos do dia.
  Busca de e-mail no login por `email_hash` = HMAC-SHA256 (chave derivada via HKDF da
  mesma chave) com índice único.
- **Em trânsito:** HTTPS (já existe no Coolify).
- **No Mac:** refresh token no **Keychain**; token de acesso só em memória. A API key da LLM
  deixa de ficar no Keychain do Mac: passa a ficar cifrada no servidor, por usuário.
- API sobe e **falha rápido** com log claro se `JWT_SECRET` ou `DATA_ENCRYPTION_KEY` faltarem.

### Banco

Nova versão de schema (via `PRAGMA user_version`): as tabelas antigas são **apagadas e
recriadas** (dados de teste).

- `users(id, email_hash UNIQUE, email_enc, password_hash, created_at)`
- `sessions(id, user_id, refresh_hash UNIQUE, expires_at, revoked_at, created_at)`
- `user_llm(user_id PK, provider, model, api_keys_enc)` — substitui provider/modelo/key em RAM
- `user_settings(user_id, key, value)` — substitui `settings` global (ex.: raiz do vault)
- `study_items`, `study_notes`, `flash_cards`, `goals`, `goal_completions`, `day_events`:
  + `user_id NOT NULL` com FK `ON DELETE CASCADE` e índices por `user_id`
- `pomodoro`: PK passa de `id = 1` para `user_id`

### API

Rotas novas (`/api/auth`):

| Método | Rota | Sucesso | Erros |
|---|---|---|---|
| POST | `/registrar` `{email, senha}` | 201 + tokens + usuário | 400, 409, 429 |
| POST | `/login` `{email, senha}` | 200 + tokens + usuário | 400, 401, 429 |
| POST | `/refresh` `{refreshToken}` | 200 + novos tokens | 400, 401, 429 |
| POST | `/logout` `{refreshToken}` | 204 | 400 |
| GET | `/me` | 200 usuário | 401 |
| DELETE | `/conta` `{senha}` | 204 (apaga tudo em cascata) | 400, 401 |

- Middleware de auth em todo `/api/*` (menos `/api/auth/*` exceto `/me` e `/conta`) coloca
  `userId` no contexto; serviços e repositórios recebem `userId` **explicitamente**.
- Recurso por id: existe e é de outro usuário → 403; não existe → 404.
- Rate limit em memória (é controle, não dado): login/registrar 5 falhas por e-mail+IP em
  15 min, refresh 30/min por IP → 429 com `Retry-After`.
- **Formato único de erro:** `{"error": {"code": "credenciais_invalidas", "message": "E-mail ou senha incorretos.", "fields": {...}?, "requestId": "..."}}`.
  `app.onError` e `notFound` nunca devolvem `err.message`/stack; logam no servidor com
  `requestId`. Erros de validação do zod viram 400 com `fields` em português.
  Erros dos providers de LLM continuam traduzidos (já feito em `connect.ts`).
- CORS passa a aceitar o header `Authorization`.

### App macOS

- **Tela de entrada** antes da Home: abas *Entrar* / *Criar conta* (e-mail, senha,
  confirmar senha no cadastro), no visual Liquid Glass; erros inline em português.
- `SessionStore` (@Observable): estado `checando / deslogado / logado(usuario)`.
  Ao abrir: se há refresh no Keychain → `/refresh`; falhou → tela de entrada.
- `EstudosAPIClient`: envia `Bearer`; em 401 tenta **um** refresh e repete; se falhar →
  desloga. Erros viram `APIError` com `userMessage` (vem do `message` da API ou de
  tradução de erro de rede). **Nenhum** `"API 500: {...}"` na UI — todo texto de erro
  mostrado passa por `userMessage`.
- Ajustes ganha seção **Conta**: e-mail, **Sair**, **Apagar conta** (com confirmação e senha).
- Sair/apagar limpa Keychain e preferências locais do usuário (modelo escolhido, pasta)
  → próximo login começa limpo.
- Ajustes de IA: o fluxo de 3 passos continua, mas a key passa a ser salva no servidor
  (cifrada, por usuário); a tela mostra "key salva" a partir do servidor.

### Decisões do builder (após revisão)

- **Vault só no Mac.** O app já lê a pasta localmente (`LocalVaultReader`). As rotas
  `/api/vault/*` que leem arquivos do disco da VPS são **removidas** (hoje qualquer conta
  poderia apontar para `/etc`). As imagens do markdown passam a ser lidas do disco local.
  A pasta fica só nas preferências do Mac; `user_settings` não guarda caminho.
- **Sem key do `.env` em produção.** Usuário sem key própria **não** usa a key do servidor
  nem o mock: gerar/corrigir responde 400 "Conecte uma IA nos Ajustes". `.env`/mock só com
  `NODE_ENV !== "production"` (dev e testes). `LLM_PROVIDER`/`LLM_MODEL` deixam de ser
  globais em produção; o padrão de usuário novo é OpenRouter sem modelo escolhido.
- **Offline.** Erro de rede no `/refresh` **mantém** a sessão (mostra aviso "sem conexão");
  só 401 do servidor desloga. Os fallbacks offline do app continuam.

### Deploy

1. No Coolify (`recall-api`), definir `JWT_SECRET` e `DATA_ENCRYPTION_KEY` (gerados com
   `openssl rand -base64 32`). **Sem eles a API não sobe.**
2. Deploy da API (banco é recriado no primeiro start).
3. Nova build do app (DMG).

### Testes

`node:test` com `app.request()` e banco temporário:
registrar (201) · e-mail repetido (409) · login certo/errado (200/401) · rota sem token (401)
· token expirado (401) · refresh com rotação e reuso detectado · criar/listar kanban (201/200)
· item de outro usuário (403) · inexistente (404) · body inválido (400 com `fields`)
· rate limit (429) · erro interno sem vazar mensagem · banco não contém senha, key nem
conteúdo em texto puro.

## Fases

Cada fase termina com testes passando e commit. Só a fase 5 publica: as fases 3 e 4
quebram a compatibilidade com o app atual, então API e app novos sobem juntos.

1. **Base de erros e criptografia (API).** Formato único de erro, `onError`/`notFound`
   sem vazar nada, validação zod com `fields` em português, `requestId`. Utilitários:
   scrypt, AES-256-GCM, HMAC/HKDF. Checagem de env no start (falha rápido).
2. **Contas e sessões (API).** Tabelas `users`/`sessions`, rotas `/api/auth/*`, JWT 15 min,
   refresh com rotação e detecção de reuso, rate limit, middleware de auth.
3. **Dados por usuário (API).** Schema recriado com `user_id`, fim dos estados em memória,
   serviços recebem `userId`, 403/404 por dono, campos cifrados, IA por usuário (key
   cifrada no banco, sem fallback do `.env` em produção), remoção das rotas de vault.
4. **App macOS.** Tela Entrar/Criar conta, `SessionStore` + Keychain, cliente com `Bearer`
   e refresh automático, erros só com mensagem tratada, seção Conta (Sair/Apagar), IA com
   key no servidor, imagens do markdown lidas do disco, limpeza local ao sair, offline.
5. **Publicação.** Variáveis no Coolify, deploy da API, teste de ponta a ponta em produção,
   README das rotas, `AGENTS.md` atualizado (multi-usuário deixa de ser não-objetivo), DMG.

## Deixado para o builder

- Nomes internos de arquivos/módulos e textos exatos das mensagens.
- Como dividir o refactor dos serviços para receber `userId` (desde que sem estado global).
- Layout fino da tela de entrada, dentro do tema atual.
