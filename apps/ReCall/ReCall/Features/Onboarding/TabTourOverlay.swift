import SwiftUI

struct TabTourOverlay: View {
    @Bindable var tour: TabTourCoordinator
    var onFinished: () -> Void

    private let stepAnimation = Animation.easeOut(duration: 0.18)

    var body: some View {
        ZStack(alignment: .bottom) {
            // Scrim leve: a aba por baixo continua legível.
            LinearGradient(
                colors: [
                    Color.black.opacity(0.08),
                    Color.black.opacity(0.22)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()
            .contentShape(Rectangle())
            .onTapGesture {}

            balloon
                .padding(.horizontal, Theme.gutter)
                .padding(.bottom, 28)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        }
        .allowsHitTesting(true)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Tour das abas")
    }

    private var balloon: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                HStack(spacing: 8) {
                    Image(systemName: tour.currentItem.symbol)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.accent)
                        .contentTransition(.symbolEffect(.replace))
                    Text(tour.currentItem.label)
                        .font(Theme.panelTitle)
                        .foregroundStyle(Theme.text)
                }

                Spacer(minLength: 8)

                Text(tour.stepLabel)
                    .font(Theme.metaFont)
                    .foregroundStyle(Theme.muted)
                    .monospacedDigit()
            }

            Text(tour.currentItem.description)
                .font(Theme.bodyFont)
                .foregroundStyle(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)

            HStack {
                Spacer(minLength: 0)
                Button(action: advance) {
                    Text(tour.isLastStep ? "Começar" : "Próximo")
                        .font(Theme.navFont)
                        .foregroundStyle(Theme.bg)
                        .padding(.horizontal, 18)
                        .padding(.vertical, 10)
                        .background(Theme.accent)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(maxWidth: 420)
        .liquidGlassCard(tint: .warm, cornerRadius: 18)
        .frame(maxWidth: .infinity)
        .id(tour.stepIndex)
        .transition(
            .asymmetric(
                insertion: .opacity.combined(with: .offset(y: 8)),
                removal: .opacity.combined(with: .offset(y: -6))
            )
        )
        .animation(stepAnimation, value: tour.stepIndex)
    }

    private func advance() {
        withAnimation(stepAnimation) {
            let finished = tour.advance()
            if finished {
                onFinished()
            }
        }
    }
}
