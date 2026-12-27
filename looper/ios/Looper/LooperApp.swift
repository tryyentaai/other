import SwiftUI
import WebKit

@main
struct LooperApp: App {
    var body: some Scene {
        WindowGroup {
            LooperWeb().ignoresSafeArea().background(Color(red: 0.047, green: 0.043, blue: 0.039))
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        }
    }
}

/// Hosts the same web app that runs at tryyentaai.github.io/other/looper, bundled for offline use,
/// and connects it to the native caddie (voice out, voice in, music untouched).
struct LooperWeb: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleFiles(), forURLScheme: "looper")
        config.userContentController.add(context.coordinator, name: "looper")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        web.backgroundColor = .clear
        #if DEBUG
        web.isInspectable = true
        #endif
        context.coordinator.attach(web)
        web.load(URLRequest(url: URL(string: "looper://app/index.html")!))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

final class BundleFiles: NSObject, WKURLSchemeHandler {
    private let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml",
                         "png": "image/png", "woff2": "font/woff2", "webmanifest": "application/manifest+json", "bin": "application/octet-stream"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let root = Bundle.main.resourceURL?.appendingPathComponent("www").standardizedFileURL else { return }
        let path = url.path.isEmpty || url.path == "/" ? "index.html" : String(url.path.dropFirst())
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let headers = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": "\(data.count)"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private weak var web: WKWebView?
    private let caddie = Caddie()

    func attach(_ web: WKWebView) {
        self.web = web
        caddie.emit = { [weak self] event in
            guard let data = try? JSONSerialization.data(withJSONObject: event), let json = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async { self?.web?.evaluateJavaScript("window.LooperNative?.event(\(json))") }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "say":
            caddie.say(keys: body["keys"] as? [String] ?? [], voice: body["voice"] as? String ?? "michael", volume: (body["volume"] as? NSNumber)?.floatValue ?? 1)
        case "hush": caddie.hush()
        case "listen": caddie.listen(on: body["on"] as? Bool ?? false, phoneMic: (body["mic"] as? String) == "phone")
        case "share": share(name: body["name"] as? String ?? "looper.txt", text: body["text"] as? String ?? "")
        default: break
        }
    }

    private func share(name: String, text: String) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
        guard (try? text.write(to: url, atomically: true, encoding: .utf8)) != nil, let host = web?.window?.rootViewController else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = web
        host.present(sheet, animated: true)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let scheme = url.scheme, scheme.hasPrefix("http") {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        } else { decisionHandler(.allow) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // Used by the CI build: proves the bundled app rendered, storage works and a spoken line played to the end.
        guard ProcessInfo.processInfo.environment["LOOPER_SELFTEST"] == "1" else { return }
        let js = """
        await new Promise(r => setTimeout(r, 2500));
        localStorage.setItem('t','1');
        const c = window.__looper.caddie, t0 = Date.now();
        await c.say(['club_I7','shot_mid_D5','y145']);
        const ms = Date.now() - t0;
        return [document.querySelector('.pitch h1').textContent, localStorage.getItem('t'), ms > 1500 && ms < 9000 ? 'spoke' : 'silent:' + ms].join('|');
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let v): print("SELFTEST \(v)")
            case .failure(let e): print("SELFTEST-FAIL \(e)")
            }
            fflush(stdout)
        }
    }
}
