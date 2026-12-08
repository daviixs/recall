import Foundation
import Observation

@MainActor
@Observable
final class TabTourCoordinator {
    private(set) var isActive = false
    private(set) var stepIndex = 0

    private var steps: [SidebarItem] { SidebarItem.allCases }

    var currentItem: SidebarItem {
        steps[stepIndex]
    }

    var isLastStep: Bool {
        stepIndex == steps.count - 1
    }

    var stepLabel: String {
        "\(stepIndex + 1) / \(steps.count)"
    }

    func startIfNeeded(hasCompleted: Bool) {
        guard !hasCompleted, !isActive else { return }
        isActive = true
        stepIndex = 0
    }

    func restart() {
        isActive = true
        stepIndex = 0
    }

    /// Avança um passo. Retorna `true` quando o tour terminou.
    @discardableResult
    func advance() -> Bool {
        guard isActive else { return false }
        if isLastStep {
            isActive = false
            stepIndex = 0
            return true
        }
        stepIndex += 1
        return false
    }
}
