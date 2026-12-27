import AVFoundation
import Speech

/// Speaks pre-recorded clips and listens for short replies without ever stopping the user's music.
/// Every audio session here uses .mixWithOthers, which is what lets Spotify keep playing.
final class Caddie: NSObject, AVAudioPlayerDelegate {
    var emit: ([String: Any]) -> Void = { _ in }

    private struct Pack { let index: [String: [Double]]; let data: Data }
    private var packs: [String: Pack] = [:]
    private var player: AVAudioPlayer?
    private var queue: [String] = []
    private var voice = "michael"
    private var volume: Float = 1
    private var speaking = false
    private var run = 0

    private let engine = AVAudioEngine()
    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var quiet: DispatchWorkItem?
    private var heard = ""
    private var round = 0
    private var wantsMic = false
    private var phoneMic = false

    private let phrases = ["nailed it", "pured it", "flushed it", "striped it", "pushed it", "pushed left", "pushed right", "pulled it", "pulled left", "pulled right",
                           "hooked it", "sliced it", "blocked it", "chunked it", "fat", "thin", "topped it", "shanked it", "left", "right", "short", "long", "a little left",
                           "a little right", "way left", "way right", "didn't draw", "didn't fade", "stayed straight", "over cooked it", "double crossed it", "carried",
                           "scratch that", "say that again", "repeat", "skip", "harder", "easier", "pause", "resume", "I'm done"]

    override init() {
        super.init()
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        nc.addObserver(self, selector: #selector(engineChanged), name: .AVAudioEngineConfigurationChange, object: engine)
    }

    // MARK: Session

    private func configure() {
        let session = AVAudioSession.sharedInstance()
        do {
            if wantsMic {
                var options: AVAudioSession.CategoryOptions = [.mixWithOthers, .allowBluetoothA2DP, .defaultToSpeaker]
                if !phoneMic {
                    options.insert(.allowBluetooth)
                    #if compiler(>=6.2)
                    // iOS 26 on supported AirPods: full-bandwidth link, so music isn't squeezed to call quality.
                    if #available(iOS 26.0, *) { options.insert(.bluetoothHighQualityRecording) }
                    #endif
                }
                try session.setCategory(.playAndRecord, mode: .default, options: options)
            } else {
                try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            }
            try session.setActive(true)
            if wantsMic && phoneMic, let builtIn = session.availableInputs?.first(where: { $0.portType == .builtInMic }) { try session.setPreferredInput(builtIn) }
        } catch { print("Audio session: \(error.localizedDescription)") }
    }

    // MARK: Speaking

    private func pack(_ name: String) -> Pack? {
        if let p = packs[name] { return p }
        guard name.allSatisfy(\.isLetter), let root = Bundle.main.resourceURL?.appendingPathComponent("www/voice"),
              let bin = try? Data(contentsOf: root.appendingPathComponent("\(name).bin")), let ix = try? Data(contentsOf: root.appendingPathComponent("\(name).json")),
              let index = try? JSONDecoder().decode([String: [Double]].self, from: ix) else { return nil }
        let p = Pack(index: index, data: bin)
        packs[name] = p
        return p
    }

    func say(keys: [String], voice: String, volume: Float) {
        hush()
        if !wantsMic { configure() }
        self.voice = voice
        self.volume = min(1, (volume / 2.4).squareRoot())
        queue = keys
        speaking = true
        step()
    }

    func hush() {
        run += 1
        player?.delegate = nil
        player?.stop()
        player = nil
        queue = []
        speaking = false
    }

    private func step() {
        let mine = run
        guard !queue.isEmpty else {
            player = nil
            emit(["type": "spoken"])
            // A short tail keeps the recognizer from catching our own last word off the speaker.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                guard let self, self.run == mine else { return }
                self.speaking = false
                if self.wantsMic { self.startRequest() }
            }
            return
        }
        let key = queue.removeFirst()
        if let ms = Double(key) {
            DispatchQueue.main.asyncAfter(deadline: .now() + ms / 1000) { [weak self] in if self?.run == mine { self?.step() } }
            return
        }
        guard let p = pack(voice), let e = p.index[key], e.count >= 2 else { step(); return }
        let start = Int(e[0]), end = start + Int(e[1])
        guard end <= p.data.count, let next = try? AVAudioPlayer(data: p.data.subdata(in: start..<end)) else { step(); return }
        next.volume = volume
        next.delegate = self
        player = next
        if !next.play() { step() }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in if self?.player === player { self?.step() } }
    }

    // MARK: Listening

    func listen(on: Bool, phoneMic: Bool) {
        self.phoneMic = phoneMic
        guard on else { wantsMic = false; stopEngine(); configure(); emit(["type": "mic", "state": "off"]); return }
        wantsMic = true
        SFSpeechRecognizer.requestAuthorization { [weak self] speech in
            AVAudioApplication.requestRecordPermission { mic in
                DispatchQueue.main.async {
                    guard let self, self.wantsMic else { return }
                    if speech == .authorized && mic { self.startEngine() } else { self.wantsMic = false; self.emit(["type": "mic", "state": "denied"]) }
                }
            }
        }
    }

    private func startEngine() {
        stopEngine()
        configure()
        let input = engine.inputNode, format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { emit(["type": "mic", "state": "denied"]); return }
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            guard let self else { return }
            self.lock.lock(); let r = self.request; self.lock.unlock()
            r?.append(buffer)
        }
        engine.prepare()
        do { try engine.start(); emit(["type": "mic", "state": "on"]); if !speaking { startRequest() } }
        catch { print("Engine: \(error.localizedDescription)"); emit(["type": "mic", "state": "denied"]) }
    }

    private func stopEngine() {
        endRequest()
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
    }

    private func endRequest() {
        round += 1
        quiet?.cancel(); quiet = nil
        lock.lock(); let r = request; request = nil; lock.unlock()
        r?.endAudio()
        task?.cancel(); task = nil
        heard = ""
    }

    private func startRequest() {
        endRequest()
        guard wantsMic, !speaking, let recognizer else { return }
        guard recognizer.isAvailable else {
            let mine = round
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in if self?.round == mine { self?.startRequest() } }
            return
        }
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.shouldReportPartialResults = true
        r.contextualStrings = phrases
        r.taskHint = .confirmation
        if recognizer.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        lock.lock(); request = r; lock.unlock()
        let mine = round, began = Date()
        task = recognizer.recognitionTask(with: r) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.round == mine else { return }
                if let text = result?.bestTranscription.formattedString, !text.isEmpty, text != self.heard {
                    self.heard = text
                    self.quiet?.cancel()
                    let w = DispatchWorkItem { [weak self] in self?.settle(mine) }
                    self.quiet = w
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.85, execute: w)
                }
                if result?.isFinal == true { self.settle(mine) }
                else if error != nil {
                    let wait = Date().timeIntervalSince(began) < 1 ? 1.5 : 0.1
                    DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in if self?.round == mine { self?.startRequest() } }
                }
            }
        }
    }

    /// The golfer stopped talking: hand over the sentence and open a fresh request.
    private func settle(_ mine: Int) {
        guard round == mine else { return }
        let text = heard
        startRequest()
        if !text.isEmpty && !speaking { emit(["type": "heard", "text": text]) }
    }

    // MARK: Recovery

    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, let kind = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            // A phone call or Siri can kill a clip without a finish callback, so close it out here.
            if kind == .began { if self.speaking { self.hush(); self.emit(["type": "spoken"]) }; return }
            if self.wantsMic { self.startEngine() } else { self.configure() } }
    }

    @objc private func engineChanged() {
        // AirPods in or out: rebuild on the new route.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in guard let self, self.wantsMic, !self.engine.isRunning else { return }; self.startEngine() }
    }
}
