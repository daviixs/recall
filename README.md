<p align="center">
  <img src="docs/media/recall-logo.png" alt="ReCall" width="96">
</p>

<h1 align="center">ReCall</h1>

<p align="center"><b>App macOS que transforma notas do Obsidian em cartões de estudo com resposta escrita, correção por LLM e repetição espaçada.</b></p>

<p align="center">
  <a href="https://recall.davixs.com.br">Site</a> ·
  <a href="https://github.com/daviixs/recall/releases/latest">Download</a> ·
  <a href="#por-que-recall">Por quê</a> ·
  <a href="#como-usar">Como usar</a> ·
  <a href="#features">Features</a> ·
  <a href="#repositório">Repositório</a> ·
  <a href="docs/design/design.md">Design</a> ·
  <a href="https://github.com/daviixs/recall/issues">Issues</a>
</p>

<p align="center">
  <a href="https://recall.davixs.com.br"><b>recall.davixs.com.br</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/daviixs/recall/releases/download/v0.1.3/ReCall-0.1.3.dmg"><b>Baixar ReCall 0.1.3 (macOS)</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%2014%2B-000000?logo=apple&logoColor=white" alt="macOS 14+">
  <img src="https://img.shields.io/badge/SwiftUI-6-F05138?logo=swift&logoColor=white" alt="SwiftUI">
  <img src="https://img.shields.io/badge/API-Hono-E36002" alt="Hono API">
  <img src="https://img.shields.io/badge/SRS-Anki%20SM--2-338CED" alt="Anki SM-2">
  <a href="https://github.com/daviixs/recall/stargazers"><img src="https://img.shields.io/github/stars/daviixs/recall?style=social" alt="GitHub stars"></a>
</p>

<p align="center">
  <img src="docs/media/recall-tour.gif" alt="Tour do ReCall pelas telas: Home, Vault, Cards, Estudar, Foco, Metas e Ajustes" width="100%">
</p>

Você escreve notas `.md` em pastas por dia no vault (`ESTUDOS/DD-MM-YY`). O ReCall lê o dia, a LLM gera um pacote de perguntas (**3 abertas + 2 fechadas**), você **escreve** a resposta, a LLM **avalia** (`again` / `hard` / `good` / `easy`) e o app agenda o cartão com **Anki SM-2** — sem virar o card e sem autoavaliação clássica.

## Por que ReCall

- **Recall ativo, não só leitura.** Anotações do dia viram perguntas; a sessão exige resposta digitada.
- **LLM no fluxo, não no lugar do SRS.** Gera o pacote, corrige a resposta e devolve o grade; o app aplica o intervalo.
- **Vault local.** Caminho configurável para a raiz `ESTUDOS/`; o conteúdo fica no Mac, sem sync obrigatório.
- **Dashboard de estudo.** Home com progresso, calendário, plano de hoje, kanban, pomodoro, streaks e vault.

## Como usar

Não precisa rodar backend local. A API já está em [api.recall.davixs.com.br](https://api.recall.davixs.com.br).

1. **Baixe o DMG** — [ReCall 0.1.3](https://github.com/daviixs/recall/releases/download/v0.1.3/ReCall-0.1.3.dmg) (ou a [última release](https://github.com/daviixs/recall/releases/latest)).
2. **Instale** — abra o DMG e arraste `ReCall.app` para **Applications**.
3. **API key** — abra o app → **Ajustes** → escolha o provider (default **OpenRouter**) → cole a key → **Guardar no Keychain**.
4. **Vault** — em **Ajustes**, aponte a raiz da pasta `ESTUDOS/` (subpastas `DD-MM-YY` ou `DD-MM-YYYY` com os `.md` do dia).
5. **Estude** — no **Vault**, escolha o dia → gere o pacote de perguntas → responda na sessão.

Pronto: o app fala com a API remota; as notas ficam só no seu Mac.

> Exemplos sanitizados de notas: [`vault-samples/`](vault-samples). Nunca compartilhe sua API key.

## Features

| Feature | Status | Notes |
| --- | --- | --- |
| Home (progresso, calendário, plano, kanban) | ✅ | Top nav + cards `glassEffect` / material; plano = cards devidos + kanban `todo`/`doing`. |
| Vault local `ESTUDOS/DD-MM-YY` | ✅ | Lê todos os `.md` do dia (concatenados) como contexto da LLM. |
| Pacote LLM 3+2 | ✅ | 3 abertas + 2 múltipla escolha; dificuldade 1–5 por pasta do dia. |
| Sessão com resposta escrita | ✅ | Usuário digita; LLM grade `again/hard/good/easy` sem override manual no MVP. |
| SRS Anki SM-2 | ✅ | Online na API (`scheduleCard`); offline no `SRSScheduler` (fallback). |
| Estudar / kanban | ✅ | Criar e editar itens que alimentam o kanban e o Pomodoro. |
| Pomodoro (`foco`) | ✅ | Timer Flip Disk Matrix; tarefas do kanban. |
| Streak / metas | ✅ | Criar, editar, marcar o dia e acompanhar streaks. |
| Cards / biblioteca | ✅ | Lista + sessão na aba `session`. |
| Providers LLM | ✅ | Default OpenRouter; também OpenAI, Anthropic, Gemini, Groq, DeepSeek, Mistral, Mock. Keys no Keychain (Mac) → API. |
| iOS | Fora do MVP | — |

## Repositório

| Path | O que é |
| --- | --- |
| [`apps/ReCall`](apps/ReCall) | App SwiftUI macOS (XcodeGen). |
| [`apps/api`](apps/api) | Backend Hono (Home, Cards, LLM, SRS, Pomodoro, Streak). |
| [`docs/design`](docs/design) | Design system Liquid Glass Insights. |
| [`docs/superpowers`](docs/superpowers) | Specs e planos. |
| [`vault-samples`](vault-samples) | Notas `.md` de exemplo (sanitizadas). |
| [`docs/media`](docs/media) | Assets do README (logo + tour GIF). |

## Development

Para contribuir / rodar local:

```bash
# API
cd apps/api
cp .env.example .env   # OPENROUTER_API_KEY opcional em dev
npm install && npm run dev   # http://127.0.0.1:8787

# App
cd apps/ReCall && xcodegen generate && open ReCall.xcodeproj
```

Visão de produto e regras para agentes: [`AGENTS.md`](AGENTS.md). Providers LLM: [`docs/llm-providers.md`](docs/llm-providers.md).

## Community

Bugs e ideias em [issues](https://github.com/daviixs/recall/issues). PRs são bem-vindos: rode typecheck/testes da API e abra o app no Xcode antes de mandar.
