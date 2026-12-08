import Foundation

enum AppTelemetry {
    private enum Keys {
        static let installId = "telemetryInstallId"
        static let hasSentInstall = "telemetryHasSentInstall"
    }

    static func installId() -> String {
        let defaults = UserDefaults.standard
        if let existing = defaults.string(forKey: Keys.installId), !existing.isEmpty {
            return existing
        }
        let id = UUID().uuidString
        defaults.set(id, forKey: Keys.installId)
        return id
    }

    /// 1ª abertura → `app_install`; aberturas seguintes → `app_open`. Falhas silenciosas.
    static func trackLaunch(apiBase: URL) async {
        let id = installId()
        let defaults = UserDefaults.standard
        let type = defaults.bool(forKey: Keys.hasSentInstall) ? "app_open" : "app_install"
        let ok = await postEvent(apiBase: apiBase, type: type, installId: id)
        if ok, type == "app_install" {
            defaults.set(true, forKey: Keys.hasSentInstall)
        }
    }

    private static func postEvent(apiBase: URL, type: String, installId: String) async -> Bool {
        guard let url = URL(string: "/api/telemetry/event", relativeTo: apiBase)?.absoluteURL else {
            return false
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 8
        let body: [String: String] = ["type": type, "installId": installId]
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            return (200..<300).contains(code)
        } catch {
            return false
        }
    }
}
