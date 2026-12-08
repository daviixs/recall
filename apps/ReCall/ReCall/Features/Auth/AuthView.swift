import SwiftUI

private enum AuthMode: Equatable {
    case login
    case register

    var title: String {
        switch self {
        case .login: "Bem-vindo de volta."
        case .register: "Crie sua conta."
        }
    }

    var subtitle: String {
        switch self {
        case .login: "Seu próximo capítulo de estudos começa aqui."
        case .register: "Transforme notas do dia em recall ativo."
        }
    }

    var cta: String {
        switch self {
        case .login: "Entrar"
        case .register: "Criar conta"
        }
    }
}

struct AuthView: View {
    @Bindable var session: AuthSession

    @State private var mode: AuthMode = .login
    @State private var email = ""
    @State private var password = ""
    @State private var confirmPassword = ""
    @State private var showPassword = false
    @State private var isBusy = false
    @State private var errorMessage: String?
    @State private var appeared = false
    @FocusState private var focusedField: Field?

    private enum Field { case email, password, confirm }

    private let easeOut = Animation.timingCurve(0.22, 1, 0.36, 1, duration: 0.85)

    var body: some View {
        VStack(spacing: 0) {
                topBar
                    .padding(.horizontal, 28)
                    .padding(.top, 22)
                    .opacity(appeared ? 1 : 0)
                    .offset(y: appeared ? 0 : -12)

                Spacer(minLength: 12)

                formColumn
                    .frame(maxWidth: 420)
                    .padding(.horizontal, 28)
                    .opacity(appeared ? 1 : 0)
                    .offset(y: appeared ? 0 : 28)
                    .scaleEffect(appeared ? 1 : 0.98, anchor: .center)

                Spacer(minLength: 12)

                footer
                    .padding(.horizontal, 28)
                    .padding(.bottom, 20)
                    .opacity(appeared ? 1 : 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Fundo fora do layout: a foto (scaledToFill) não pode ditar o tamanho da janela.
        .background {
            Color.clear
                .overlay { authAtmosphere }
                .clipped()
                .ignoresSafeArea()
                .allowsHitTesting(false)
        }
        .preferredColorScheme(.dark)
        .onAppear {
            withAnimation(easeOut.delay(0.05)) { appeared = true }
        }
        .onChange(of: mode) { _, _ in
            errorMessage = nil
            password = ""
            confirmPassword = ""
            showPassword = false
            focusedField = .email
        }
    }

    // MARK: - Atmosphere (órbitas + foto)

    private var authAtmosphere: some View {
        ZStack {
            ReferenceBackgroundView()

            // Scrim mais limpo no centro do formulário
            RadialGradient(
                colors: [
                    Theme.bg.opacity(0.15),
                    Theme.bg.opacity(0.55),
                    Theme.bg.opacity(0.82)
                ],
                center: .center,
                startRadius: 40,
                endRadius: 620
            )

            OrbitalRings()
                .opacity(0.55)
                .blendMode(.screen)
        }
    }

    // MARK: - Chrome

    private var topBar: some View {
        HStack {
            // Espaço para traffic lights do macOS
            Color.clear.frame(width: 72, height: 1)
            Spacer()
            Button {
                withAnimation(.spring(response: 0.35, dampingFraction: 0.86)) {
                    mode = mode == .login ? .register : .login
                }
            } label: {
                HStack(spacing: 6) {
                    Text(mode == .login ? "Novo no ReCall?" : "Já tem conta?")
                        .foregroundStyle(Theme.muted)
                    Text(mode == .login ? "Criar conta →" : "Entrar →")
                        .foregroundStyle(Theme.text)
                        .fontWeight(.semibold)
                }
                .font(Theme.metaFont)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
            }
            .buttonStyle(.plain)
            .liquidGlassCapsule()
            .disabled(isBusy)
        }
    }

    private var formColumn: some View {
        VStack(spacing: 18) {
            Image("BrandLogo")
                .resizable()
                .scaledToFill()
                .frame(width: 64, height: 64)
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .shadow(color: Theme.accent.opacity(0.45), radius: 22, y: 10)
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(Color.white.opacity(0.18), lineWidth: 1)
                )

            VStack(spacing: 8) {
                Text(mode.title)
                    .font(Theme.displayFont)
                    .foregroundStyle(Theme.text)
                    .tracking(-0.6)
                    .multilineTextAlignment(.center)

                Text(mode.subtitle)
                    .font(Theme.bodyFont)
                    .foregroundStyle(Theme.muted)
                    .multilineTextAlignment(.center)
            }
            .animation(.easeOut(duration: 0.25), value: mode)

            VStack(spacing: 12) {
                authField(
                    icon: "envelope.fill",
                    placeholder: "E-mail",
                    text: $email,
                    field: .email,
                    isSecure: false
                )

                authField(
                    icon: "lock.fill",
                    placeholder: mode == .register ? "Senha (mín. 8)" : "Senha",
                    text: $password,
                    field: .password,
                    isSecure: !showPassword,
                    trailing: {
                        Button {
                            showPassword.toggle()
                        } label: {
                            Image(systemName: showPassword ? "eye.slash.fill" : "eye.fill")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(Theme.muted)
                                .frame(width: 28, height: 28)
                        }
                        .buttonStyle(.plain)
                    }
                )

                if mode == .register {
                    authField(
                        icon: "lock.fill",
                        placeholder: "Confirmar senha",
                        text: $confirmPassword,
                        field: .confirm,
                        isSecure: !showPassword
                    )
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
            .animation(.spring(response: 0.35, dampingFraction: 0.88), value: mode)

            if let errorMessage {
                Text(errorMessage)
                    .font(Theme.metaFont)
                    .foregroundStyle(Color(hex: 0xFF6B6B))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .transition(.opacity)
            }

            Button(action: submit) {
                HStack(spacing: 10) {
                    if isBusy {
                        ProgressView()
                            .controlSize(.small)
                            .tint(.white)
                    }
                    Text(isBusy ? "…" : mode.cta)
                        .font(Theme.brandFont)
                        .tracking(0.2)
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 16)
                .background(
                    LinearGradient(
                        colors: canSubmit
                            ? [Theme.accentSoft, Theme.accent, Theme.accentDeep]
                            : [Theme.accent.opacity(0.35), Theme.accentDeep.opacity(0.35)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .shadow(color: canSubmit ? Theme.accent.opacity(0.4) : .clear, radius: 18, y: 8)
            }
            .buttonStyle(AuthPressStyle())
            .disabled(!canSubmit || isBusy)
            .padding(.top, 4)
        }
        .padding(28)
        .liquidGlassCard(tint: .warm, cornerRadius: 28)
        .shadow(color: .black.opacity(0.35), radius: 40, y: 18)
    }

    private var footer: some View {
        HStack {
            Text("Escreva hoje. Lembre amanhã.")
                .font(Theme.metaFont)
                .foregroundStyle(Theme.faint)
            Spacer()
        }
    }

    // MARK: - Field

    private func authField<Trailing: View>(
        icon: String,
        placeholder: String,
        text: Binding<String>,
        field: Field,
        isSecure: Bool,
        @ViewBuilder trailing: () -> Trailing = { EmptyView() }
    ) -> some View {
        let focused = focusedField == field
        return HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(focused ? Theme.accentSoft : Theme.muted)
                .frame(width: 18)

            Group {
                if isSecure {
                    SecureField(placeholder, text: text)
                        .textContentType(field == .email ? .username : .password)
                } else if field == .email {
                    TextField(placeholder, text: text)
                        .textContentType(.username)
                } else {
                    TextField(placeholder, text: text)
                        .textContentType(.password)
                }
            }
            .font(Theme.bodyFont)
            .foregroundStyle(Theme.text)
            .textFieldStyle(.plain)
            .focused($focusedField, equals: field)
            .disabled(isBusy)
            .onSubmit {
                if field == .email { focusedField = .password }
                else if field == .password, mode == .register { focusedField = .confirm }
                else { submit() }
            }

            trailing()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 15)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color.white.opacity(focused ? 0.09 : 0.055))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(
                    focused ? Theme.accent.opacity(0.85) : Theme.hairline,
                    lineWidth: focused ? 1.6 : 1
                )
        )
        .shadow(color: focused ? Theme.accent.opacity(0.28) : .clear, radius: 14, y: 0)
        .animation(.easeOut(duration: 0.2), value: focused)
    }

    // MARK: - Actions

    private var canSubmit: Bool {
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard mail.contains("@"), password.count >= 8 else { return false }
        if mode == .register { return password == confirmPassword }
        return true
    }

    private func submit() {
        errorMessage = nil
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard canSubmit else {
            errorMessage = mode == .register && password != confirmPassword
                ? "As senhas não coincidem."
                : "Confira e-mail e senha (mín. 8 caracteres)."
            return
        }

        isBusy = true
        Task {
            do {
                switch mode {
                case .login:
                    try await session.login(email: mail, password: password)
                case .register:
                    try await session.register(email: mail, password: password)
                }
            } catch {
                withAnimation(.easeOut(duration: 0.2)) {
                    errorMessage = error.localizedDescription
                }
            }
            isBusy = false
        }
    }
}

// MARK: - Orbital rings (inspirado no fundo animado da ref.)

private struct OrbitalRings: View {
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { context, size in
                let center = CGPoint(x: size.width * 0.5, y: size.height * 0.42)
                let maxR = min(size.width, size.height) * 0.62
                for i in 0..<7 {
                    let r = maxR * (0.28 + CGFloat(i) * 0.12)
                    var path = Path()
                    path.addEllipse(in: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
                    let phase = t * (0.05 + Double(i) * 0.01)
                    let alpha = 0.08 + 0.045 * sin(phase + Double(i))
                    context.stroke(
                        path,
                        with: .color(Color(hex: 0x6AAEF5).opacity(alpha)),
                        lineWidth: 1
                    )

                    // Pontos orbitando (ref. Pro Sign-in)
                    let angle = phase * (i.isMultiple(of: 2) ? 1 : -1) + Double(i) * 0.7
                    let px = center.x + r * CGFloat(cos(angle))
                    let py = center.y + r * CGFloat(sin(angle))
                    let dot = Path(ellipseIn: CGRect(x: px - 2.2, y: py - 2.2, width: 4.4, height: 4.4))
                    context.fill(dot, with: .color(Color(hex: 0x338CED).opacity(0.35 + 0.2 * alpha)))
                }
            }
        }
        .allowsHitTesting(false)
    }
}

private struct AuthPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

#Preview {
    AuthView(session: AuthSession.shared)
        .frame(width: 1100, height: 760)
}
