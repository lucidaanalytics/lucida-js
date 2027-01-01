import Foundation

/// Relayed watch events kept on disk (one JSON per line, newest `cap`) until a reader acks them; used by hosts whose
/// reader starts late (React Native). One pending reader at a time.
public final class WatchFileQueue: @unchecked Sendable {
    private let url: URL
    private let cap: Int
    private let lock = NSLock()
    private var waiter: (([String]?) -> Void)?

    public init(url: URL, cap: Int = 200) {
        self.url = url
        self.cap = cap
    }

    public func add(_ json: String) {
        lock.lock(); defer { lock.unlock() }
        // Raw newlines are only whitespace in JSON.
        let lines = (read() + [json.replacingOccurrences(of: "\n", with: " ")]).suffix(cap)
        write(Array(lines))
        deliver()
    }

    /// Delete events the reader has stored. Matched by content: the cap may have dropped some since `next`.
    public func ack(_ events: [String]) {
        lock.lock(); defer { lock.unlock() }
        let done = Set(events)
        write(read().filter { !done.contains($0) })
    }

    private func write(_ lines: [String]) {
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(lines.joined(separator: "\n").utf8).write(to: url, options: .atomic)
    }

    /// Calls `reader` once with everything queued, now or when the first event arrives; a reader it replaces gets nil.
    /// They stay queued until `ack`.
    public func next(_ reader: @escaping ([String]?) -> Void) {
        lock.lock(); defer { lock.unlock() }
        waiter?(nil)
        waiter = reader
        deliver()
    }

    private func read() -> [String] {
        ((try? String(contentsOf: url, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
    }

    private func deliver() {
        guard let w = waiter else { return }
        let lines = read()
        if lines.isEmpty { return }
        waiter = nil
        w(lines)
    }
}
