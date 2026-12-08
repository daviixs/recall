# Spec: Tour das abas no primeiro arranque

**Data:** 2026-12-08  
**Status:** aprovado — pronto para plano

## Intent

No primeiro arranque, guiar o utilizador pelas 7 abas da top nav para que saiba **para que serve cada uma**. Não é setup (vault/LLM) nem primeira sessão de estudo — só orientação do mapa do app.

## Goals

- Percorrer as 7 abas na ordem da nav, uma a uma.
- Em cada passo: trocar para essa aba e mostrar um balão com título + descrição.
- Avançar só com **Próximo**; UI do app bloqueada (sem clicar nav/conteúdo).
- Sem **Pular** — tem de completar as 7.
- Gravar “já vi” ao concluir; em Ajustes, **Ver tour de novo** (também sem pular).
- No fim, voltar à **Home**.

## Non-goals

- Configurar vault, API key ou gerar cards no tour.
- TipKit / onboarding multi-ecrã fora da nav.
- Voltar entre passos; skip; i18n além do PT já usado nas labels.

## Anti-goals

- Tour que se pode fechar a meio e deixar o utilizador sem o mapa.
- Overlay que não muda de aba (só destaca a nav) — rejeitado a favor do passeio pelas telas.

## Constraints

- App SwiftUI macOS em `apps/ReCall`; top nav = `SidebarItem` / `TopNavBar` em `HomeView`.
- Textos: reutilizar `SidebarItem.label` + `SidebarItem.description` (já existem).
- Persistência local (`UserDefaults` via `AppSettings`); sem API.
- Visual alinhado a Liquid Glass (balão glass, acento `#338CED`).

## Approaches

| | Ideia | Trade-off |
|---|--------|-----------|
| **A (escolhida)** | Coordinator + overlay na `HomeView`: estado do passo troca `sidebarSelection`, bloqueia hits, balão com Próximo | Simples, encaixa no shell atual |
| B | TipKit | Mau fit para tour obrigatório sequencial com UI bloqueada |
| C | Modo tour à parte rehospedando cada feature | Isolado mas duplica navegação; overkill |

**Escolhida:** A — porque o tour é só orquestração da nav que já existe.

## Como (produto)

```
1ª abertura (flag ausente/false)
  → tour ativo, passo 0 = home
  → balão + [Próximo]  … ×7 (ordem SidebarItem.allCases)
  → flag = true, selection = home, overlay some

Ajustes → “Ver tour de novo” → mesmo fluxo (flag só volta a true no fim)
```

Ordem dos passos = `SidebarItem.allCases` (home → study → streak → vault → settings → pomodoro → session), igual à top nav. Arranque no primeiro frame (`onAppear`), sem esperar a rede.

## Deixado ao builder

- Forma exacta do balão (posição tipicamente inferior/centro; glass + botão Próximo; contador “3 / 7” opcional se couber sem ruído).
- Nome do tipo (`TabTourCoordinator` / similar) e onde vive o ficheiro.
- Se o overlay cobre também a top nav (sim — nav não clicável durante o tour; o passo é quem muda a selection).
