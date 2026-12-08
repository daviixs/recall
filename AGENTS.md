# AGENTS.md — ReCall

Instruções para agentes de IA que trabalhem neste repositório.
Responda sempre em português, a menos que o usuário peça outro idioma.

## O que é este projeto

**ReCall** (repo `recall`) é um app **macOS (SwiftUI)** que lê anotações Markdown do dia (estilo Obsidian), usa uma **LLM** para gerar perguntas, deixa o usuário **escrever a resposta**, a LLM **avalia se está correta**, e agenda o cartão com **repetição espaçada** (fluxo estilo Anki).

Fluxo desejado (visão de produto):

1. O usuário escreve notas `.md` em pastas por dia (vault local).
2. O app macOS conecta a essa pasta/vault e lê o conteúdo do dia (ou selecionado).
3. A **LLM gera perguntas** sobre o tema das notas.
4. Na sessão de revisão, o usuário **escreve a resposta** (não só “revelar verso”).
5. A LLM **julga** se a resposta está correta / parcial / errada.
6. O resultado alimenta o **SRS** (intervalos no estilo Anki).

## Problema que resolve

Anotações do dia capturam conhecimento, mas não forçam recall ativo. Este app transforma o material do dia em perguntas, exige resposta escrita e usa IA + SRS para praticar de verdade.

## Escopo atual (fase 0)

Já existe implementação inicial do app e da **biblioteca/sessão de cards** (correção mock até a LLM).

Já existe:

- Estrutura de pastas do projeto
- Este `AGENTS.md` com a visão
- App SwiftUI macOS em `apps/ReCall`
- Spec/plano da Home em `docs/superpowers/`
- Cards: modelo, SRS lite, lista, sessão com resposta digitada + feedback mock

### Decisões fechadas

- Cliente: **app nativo em Swift para macOS** (SwiftUI).
- Modelo de domínio: **Nota → Cartão → SessãoDeRevisao** com SRS embutido.
- **Não** depende do Anki oficial no MVP (sem `.apkg` / AnkiConnect obrigatório).
- **Geração de perguntas:** LLM.
- **Resposta:** o usuário **escreve**; a LLM **avalia** correção (não é autoavaliação clássica do Anki puro).
- **Fonte de conteúdo:** caminho **fixo** configurado no app; raiz do tipo `ESTUDOS/`, com **uma pasta por dia**.
- **Convenção de pastas do dia:** `DD-MM-YY` ou `DD-MM-YYYY` (ex.: `20-10-26/`, `10-11-2026/`), com os `.md` dentro. Raiz do vault é **configurável** por usuário (nunca hardcodar path pessoal).
- Código do app vive em `apps/ReCall`.
- **Home:** top nav + progresso + calendário + plano/revisões + kanban.
- **Estudar:** aba na top nav para criar/editar itens que alimentam o kanban (e o Pomodoro).
- **Tema visual:** Liquid Glass Insights (`docs/design/design.md`) — top nav, cards `glassEffect`, fundo fotográfico, Manrope, acentos azuis (`#338CED`).
- **Pomodoro:** aba na top nav (`foco`); tarefas vêm do kanban; timer Flip Disk Matrix (ref. 21st.dev).
- **Streak / Metas:** aba na top nav para criar, editar, marcar o dia e acompanhar streaks.
- **Cards / Sessão:** aba `session` com biblioteca + revisão.
- **Pacote LLM:** sempre **3 perguntas abertas** + **2 fechadas** (múltipla escolha).
- **Contexto do dia para a LLM:** **todos** os `.md` da pasta do dia são concatenados (separador `---` + título por ficheiro) num único contexto; gera **um** pacote 3+2. Não há ficheiro “principal” no MVP.
- **Dificuldade na geração:** sobe ao longo do tempo (níveis 1–5) por pasta do dia / origem — recall → porquê → mecanismos → comparar/aplicar → síntese. Sempre ancorada nas notas; sem inventar fora do vault.
- **Correção → SRS:** a LLM grade sozinha (`again/hard/good/easy`) e o app aplica no SRS **sem override manual** no MVP.
- **SRS:** Anki SM-2 clássico (learning `1m/10m`, review, lapse → relearning `10m`). Resposta continua escrita.
- iOS fora do MVP.

### Ainda aberto

- Caminho absoluto completo da raiz `ESTUDOS/` na máquina do usuário (ex.: `~/Documents/ESTUDOS` — configurável, não hardcodar path pessoal no repo).
- Afinar critérios de correção no prompt (já há again/hard/good/easy; pode endurecer o tom depois).
- Nice-to-have SRS: UI “próximo em 10 min”, leech, FSRS, steps configuráveis.

### SRS + Plano (fechado)

- **SRS online:** só a API agenda (`scheduleAnkiSm2` via `scheduleCard`); o Mac aplica o card devolvido.
- **SRS offline:** mesmo Anki SM-2 no `SRSScheduler` (fallback).
- Spec/plano: `docs/superpowers/specs/2026-12-04-anki-srs-design.md`, `docs/superpowers/plans/2026-12-04-anki-srs.md`.
- **Plano de hoje:** API monta com cards devidos + kanban `todo`/`doing`; Home refresca ao abrir a aba.

### LLM (fechado o suficiente para o adapter)

- Backend: `apps/api` com padrão **adapter** (`LlmProvider`: `generatePack` + `gradeAnswer`).
- **Default de produto:** OpenRouter (`LLM_PROVIDER=openrouter`).
- Usuário pode trocar provider via env / `POST /api/llm/provider`: OpenAI, Anthropic, Google Gemini, Groq, DeepSeek, Mistral, OpenCode Zen, Mock. Modelo por provider escolhido em Ajustes → `POST /api/llm/model` (lista via `GET /api/llm/models`).
- API keys: **Keychain no Mac** (produto) → `POST /api/llm/keys` (RAM). `.env` = fallback de dev. Nunca no git. Sem key → mock.
- Spec/plano Keychain: `docs/superpowers/specs/2026-12-04-llm-keychain-design.md`, `docs/superpowers/plans/2026-12-04-llm-keychain.md`.
- Docs: `docs/llm-providers.md`.

Não comece a implementar código de produto sem alinhamento explícito do usuário sobre as decisões ainda abertas.

## Estrutura do repositório

```
recall/
  AGENTS.md          # Visão + regras para agentes (este arquivo)
  README.md          # Visão humana curta do projeto
  docs/              # Specs, designs e notas de produto
  apps/
    ReCall/     # App SwiftUI macOS
    api/             # Backend Hono (TypeScript) — Home e próximos recursos
  vault-samples/     # Exemplos de notas .md por dia (sem dados pessoais)
```

## Modelo de domínio

### Nota (origem)

Arquivo `.md` (ou conjunto do dia) lido do vault. Serve de contexto para a LLM gerar perguntas. Manter rastreio: caminho do arquivo + data da pasta.

### Cartão

Unidade de prática. No MVP:

- **Pergunta** gerada pela LLM (a partir do tema/nota).
- **Resposta de referência** opcional (a LLM pode guardar um gabarito interno para corrigir).
- Estado SRS: intervalo, próxima revisão, histórico de acertos/erros.

Diferença do Anki clássico: o usuário **digita** a resposta; não basta virar o cartão.

### Sessão de revisão

1. Seleciona cartões **devidos** (próxima revisão ≤ agora), ou gera novos a partir das notas do dia.
2. Mostra a **pergunta**.
3. Usuário **escreve** a resposta.
4. LLM **avalia** (correto / parcial / incorreto + feedback curto).
5. O app mapeia o resultado para o SRS (ex.: incorreto → “de novo”; parcial → “difícil”; correto → “bom/fácil”).
6. Segue para o próximo cartão.

## Conexão com os .md (decisão do usuário)

Acesso por **caminho fixo configurável** (não bookmark obrigatório no MVP).

### Convenção

```
ESTUDOS/
  20-10-26/
    nota-a.md
    nota-b.md
  21-10-26/
    outro.md
```

- Raiz: pasta `ESTUDOS/` (path absoluto definido nas settings do app; nunca commitado com path pessoal).
- Subpasta do dia: **`DD-MM-YY`** (ex.: `20-10-26`).
- Conteúdo: arquivos `.md` dentro da pasta do dia.

### Comportamento do app

1. Lê o path raiz de `ESTUDOS` nas preferências.
2. Resolve “hoje” (ou um dia escolhido) para `ESTUDOS/<DD-MM-YY>/`.
3. Lista os `.md` dessa pasta e usa como contexto da LLM.
4. Indexa metadados (caminho, data da pasta, hash, última geração de cards) sem copiar o vault para dentro do app.

### Nota de implementação (macOS)

Com caminho fixo + sandbox, pode ser necessário **App Sandbox desligado** no MVP local, ou pedir acesso à pasta uma vez. Preferir desenvolvimento local sem App Store no início; se sandbox entrar depois, migrar para security-scoped bookmark na mesma raiz `ESTUDOS/`.

## Como o Anki entra neste produto

Usamos o Anki como **inspiração de SRS e sessão**, não como clone 1:1:

- Cartões devidos + intervalos: sim.
- Autoavaliação “Bom/Fácil” pura: **substituída** pela correção da LLM (com possível override manual depois).
- Export para Anki oficial: fora do MVP.

## Visão de produto (rascunho)

### Objetivos

- Conectar pasta de notas diárias `.md` no Mac
- Gerar perguntas via LLM a partir do tema das notas
- Sessão em que o usuário escreve a resposta e a LLM corrige
- Agendar revisões com SRS
- Rastrear origem (arquivo/data → cartão)

### Não-objetivos (por enquanto)

- Substituir o Obsidian
- iOS / web no MVP
- Integração obrigatória com Anki oficial
- Multi-usuário / sync na nuvem do produto (além do vault local do usuário)

### Hipóteses abertas (precisam do usuário)

1. Modelo default específico no OpenRouter (hoje `openai/gpt-4o-mini`).
2. Se a LLM deve também gravar um gabarito na criação do cartão (já grava `referenceAnswer` no card).

## Regras para agentes

- Não inventar decisões de produto fechadas; registre ambiguidades e pergunte.
- Preferir mudanças pequenas e alinhadas à fase atual (docs/visão antes de apps).
- Não commitár secrets, caminhos absolutos de vaults pessoais, nem conteúdo privado do usuário.
- Exemplos em `vault-samples/` devem ser fictícios / sanitizados.
- API keys de LLM nunca no git; usar Keychain / secrets locais.
- Ao implementar no futuro: diffs focados; sem refactors oportunistas.
- Commits e PRs só quando o usuário pedir.

## Próximos passos sugeridos

1. Spec curta em `docs/` (fluxo: path `ESTUDOS/DD-MM-YY` → gerar perguntas → responder → corrigir → SRS).
2. Fechar provedor LLM.
3. Scaffold SwiftUI macOS em `apps/`.
