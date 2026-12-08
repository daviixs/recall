# First-launch tab tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** No primeiro arranque, percorrer as 7 abas com overlay bloqueado e botão Próximo, para o utilizador aprender para que cada uma serve.

**Architecture:** `TabTourCoordinator` (@Observable) guarda passo/ativo; `HomeView` sincroniza `sidebarSelection` com o passo e monta `TabTourOverlay` por cima de nav+conteúdo. Flag `hasCompletedTabTour` em `AppSettings` (UserDefaults). Replay via callback a partir de `SettingsView`.

**Tech Stack:** SwiftUI macOS, Observation, UserDefaults

**Spec:** [docs/superpowers/specs/2026-12-08-first-launch-tab-tour-design.md](../specs/2026-12-08-first-launch-tab-tour-design.md)

## Global Constraints

- Sem botão Pular; avançar só com Próximo
- Ordem = `SidebarItem.allCases` (home → study → streak → vault → settings → pomodoro → session)
- Copy = `SidebarItem.label` + `SidebarItem.description` (não inventar textos novos)
- Persistência só local (`AppSettings` / UserDefaults); sem API
- Overlay cobre também a top nav (nav não clicável durante o tour)
- No fim: `hasCompletedTabTour = true` e `sidebarSelection = .home`
- UI em português; visual Liquid Glass (`Theme`, acento `#338CED`)
- Commits só se o usuário pedir
- Projeto Xcode sem target de testes: verificação = build + checklist manual

## Review Focus

- App sem a flag (primeira instalação) → tour começa sozinho na Home
- App com `hasCompletedTabTour = true` → não mostra tour ao abrir
- Durante o tour, cliques na nav/conteúdo não mudam de aba (só Próximo)
- No 7º Próximo → fecha overlay, flag true, seleção Home
- “Ver tour de novo” em Ajustes reinicia o fluxo completo (7 passos, sem pular); flag só fica true de novo no fim

## File map

| File | Responsibility |
|---|---|
| `apps/ReCall/ReCall/Services/AppSettings.swift` | Flag `hasCompletedTabTour` |
| `apps/ReCall/ReCall/Features/Onboarding/TabTourCoordinator.swift` | Estado do tour (passo, ativo, advance/restart/startIfNeeded) |
| `apps/ReCall/ReCall/Features/Onboarding/TabTourOverlay.swift` | Overlay bloqueante + balão glass + Próximo |
| `apps/ReCall/ReCall/Features/Home/HomeView.swift` | Arranque, sync selection, montar overlay |
| `apps/ReCall/ReCall/Features/Settings/SettingsView.swift` | Botão “Ver tour de novo” |
| `apps/ReCall/ReCall.xcodeproj/project.pbxproj` | Incluir os 2 ficheiros Swift novos no target |

---

### Task 1: Flag em AppSettings

**Files:**
- Modify: `apps/ReCall/ReCall/Services/AppSettings.swift`

**Interfaces:**
- Produces:
  - `Keys.hasCompletedTabTour = "hasCompletedTabTour"`
  - `var hasCompletedTabTour: Bool` com `didSet` → `UserDefaults.standard.set`
  - Default no `init`: `defaults.bool(forKey:)` (false se ausente)

- [x] **Step 1: Adicionar `hasCompletedTabTour` a `AppSettings`**

Mesmo padrão de `vaultPath` / `llmProvider`: key privada + property com persistência.

- [x] **Step 2: Verificar no playground mental / leitura**

Ausente no UserDefaults → `false`. Após `hasCompletedTabTour = true` → persiste.

- [x] **Step 3: Commit only if user asked**

---

### Task 2: TabTourCoordinator

**Files:**
- Create: `apps/ReCall/ReCall/Features/Onboarding/TabTourCoordinator.swift`
- Modify: `apps/ReCall/ReCall.xcodeproj/project.pbxproj` (fileRef + Sources)

**Interfaces:**
- Produces:
  - `@MainActor @Observable final class TabTourCoordinator`
  - `private(set) var isActive: Bool`
  - `private(set) var stepIndex: Int`
  - `var currentItem: SidebarItem` → `SidebarItem.allCases[stepIndex]`
  - `var isLastStep: Bool` → `stepIndex == SidebarItem.allCases.count - 1`
  - `var stepLabel: String` → `"\(stepIndex + 1) / \(SidebarItem.allCases.count)"`
  - `func startIfNeeded(hasCompleted: Bool)` → se `!hasCompleted && !isActive`, `isActive = true`, `stepIndex = 0`
  - `func restart()` → `isActive = true`, `stepIndex = 0` (não mexe na flag)
  - `func advance() -> Bool` → se não é último: `stepIndex += 1`, return `false`; se último: `isActive = false`, `stepIndex = 0`, return `true` (finished)

- [x] **Step 1: Implementar `TabTourCoordinator` com a API acima**

`advance()` não grava UserDefaults — quem chama marca `hasCompletedTabTour` quando o retorno é `true`.

- [x] **Step 2: Adicionar o ficheiro ao target ReCall no `project.pbxproj`**

Seguir o padrão de `AppSettings.swift` (PBXFileReference + PBXBuildFile + group + Sources).

- [x] **Step 3: Verificação manual da lógica (sem XCTest)**

Com um coordinator em memória: `startIfNeeded(hasCompleted: true)` não ativa; `startIfNeeded(hasCompleted: false)` → passo 0 home; seis `advance()` → session; sétimo → `true` e `isActive == false`. `restart()` volta a passo 0 ativo.

- [x] **Step 4: Commit only if user asked**

---

### Task 3: TabTourOverlay

**Files:**
- Create: `apps/ReCall/ReCall/Features/Onboarding/TabTourOverlay.swift`
- Modify: `apps/ReCall/ReCall.xcodeproj/project.pbxproj`

**Interfaces:**
- Consumes: `TabTourCoordinator` (`currentItem`, `stepLabel`, `isLastStep`, `advance`)
- Produces:
  - `struct TabTourOverlay: View`
  - `init(tour: TabTourCoordinator, onFinished: @escaping () -> Void)`
  - UI: scrim semi-opaco full-bleed (`allowsHitTesting(true)`), balão glass centrado em baixo com `currentItem.label`, `currentItem.description`, `stepLabel`, botão **Próximo** (último passo pode ler **Começar** se preferires — default **Próximo** em todos)
  - Toque no scrim **não** avança; só o botão chama `advance()`; se finished → `onFinished()`

- [x] **Step 1: Implementar `TabTourOverlay`**

Usar `liquidGlassCard` / tokens de `Theme`. Botão com acento `Theme.accent` / `#338CED`.

- [x] **Step 2: Incluir no `project.pbxproj`**

- [x] **Step 3: Commit only if user asked**

---

### Task 4: Wire na HomeView

**Files:**
- Modify: `apps/ReCall/ReCall/Features/Home/HomeView.swift`

**Interfaces:**
- Consumes: `TabTourCoordinator`, `TabTourOverlay`, `AppSettings.hasCompletedTabTour`
- Produces: tour no primeiro load; sync `sidebarSelection = tour.currentItem` enquanto `tour.isActive`; overlay por cima do `VStack` inteiro (nav incluída)

- [x] **Step 1: Estado + arranque**

`@State private var tabTour = TabTourCoordinator()`. No `.task` existente (ou `.onAppear`), chamar `tabTour.startIfNeeded(hasCompleted: settings.hasCompletedTabTour)`. Se ficou ativo, `sidebarSelection = tabTour.currentItem`.

- [x] **Step 2: Sync + overlay**

`.onChange(of: tabTour.stepIndex)` / `isActive` → quando ativo, `sidebarSelection = tabTour.currentItem`.  
Overlay: `.overlay { if tabTour.isActive { TabTourOverlay(...) } }`.  
`onFinished`: `settings.hasCompletedTabTour = true`; `sidebarSelection = .home`.

- [x] **Step 3: Bloquear seleção manual durante o tour**

Enquanto `tabTour.isActive`, o overlay já come hits; não é preciso desativar `TopNavBar` à parte. Confirmar que o pill da nav ainda reflecte `sidebarSelection` (atualizado pelo coordinator).

- [x] **Step 4: Build**

Run: `xcodebuild -scheme ReCall -project apps/ReCall/ReCall.xcodeproj -destination 'platform=macOS' build`  
Expected: BUILD SUCCEEDED

- [x] **Step 5: Commit only if user asked**

---

### Task 5: Replay em Ajustes

**Files:**
- Modify: `apps/ReCall/ReCall/Features/Settings/SettingsView.swift`
- Modify: `apps/ReCall/ReCall/Features/Home/HomeView.swift` (passar callback)

**Interfaces:**
- Consumes: `TabTourCoordinator.restart()`
- Produces:
  - `SettingsView(..., onRestartTabTour: (() -> Void)? = nil)`
  - Secção “Ajuda” (ou no fim do scroll) com botão **Ver tour de novo** que chama `onRestartTabTour?()`
  - Em `HomeView` case `.settings`: passar `{ tabTour.restart(); sidebarSelection = tabTour.currentItem }`

- [x] **Step 1: Adicionar callback + botão em `SettingsView`**

Não limpar `hasCompletedTabTour` ao reiniciar; só marcar `true` de novo no `onFinished` da Task 4.

- [x] **Step 2: Ligar o callback em `HomeView`**

- [x] **Step 3: Build**

Run: `xcodebuild -scheme ReCall -project apps/ReCall/ReCall.xcodeproj -destination 'platform=macOS' build`  
Expected: BUILD SUCCEEDED

- [x] **Step 4: Commit only if user asked**

---

### Task 6: Checklist manual E2E

**Files:** nenhum (só verificação)

- [x] **Step 1: Simular primeiro arranque**

Apagar a key `hasCompletedTabTour` dos defaults da app (ou reset defaults do bundle). Abrir o app → tour na Home → 7× Próximo → Home, overlay fechado. Reabrir app → sem tour.

- [x] **Step 2: Replay**

Ajustes → Ver tour de novo → 7 passos outra vez → Home.

- [x] **Step 3: Bloqueio**

Durante o tour, tentar clicar noutra aba/conteúdo → nada muda até Próximo.

- [x] **Step 4: Commit only if user asked**
