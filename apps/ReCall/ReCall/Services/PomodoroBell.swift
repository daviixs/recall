import AppKit

/// Sino tocado quando um timer do Pomodoro chega a zero (foco ou pausa).
@MainActor
enum PomodoroBell {
    /// "Glass" é o som de sino do macOS; toca duas vezes para chamar atenção.
    private static let soundName = NSSound.Name("Glass")
    private static let repeats = 2
    private static let gap: Duration = .milliseconds(900)

    static func ring() {
        Task { @MainActor in
            for i in 0..<repeats {
                // Nova instância a cada toque: NSSound não toca de novo enquanto ainda soa.
                (NSSound(named: soundName)?.copy() as? NSSound)?.play()
                if i < repeats - 1 { try? await Task.sleep(for: gap) }
            }
        }
    }
}
