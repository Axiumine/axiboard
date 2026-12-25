// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two ends of the channel: the input and the output this program was
// started with. There is no socket with a name, which others could find. When
// the app closes its end, or says what is not a command, this program ends, and
// what the user unlocked with it.

import Foundation

final class Channel: @unchecked Sendable {
    private static let input: Int32 = 0
    private let output: Int32
    private let writing = DispatchQueue(label: "answers")
    /// The app is gone.
    private let ended: @Sendable () -> Void

    /// Takes the output for the answers: whatever a library prints goes nowhere.
    init(ended: @escaping @Sendable () -> Void) {
        self.ended = ended
        signal(SIGPIPE, SIG_IGN)
        output = dup(1)
        dup2(open("/dev/null", O_WRONLY), 1)
    }

    func send(_ answer: Answer) {
        writing.async { [output, ended] in
            let frame = Frames.write(head: answer.head, body: answer.body)
            let isSent = frame.withUnsafeBytes { bytes in
                var sent = 0
                while sent < bytes.count {
                    let count = write(output, bytes.baseAddress! + sent, bytes.count - sent)
                    if count <= 0 { return false }
                    sent += count
                }
                return true
            }
            if !isSent { ended() }
        }
    }

    /// Reads for as long as the app is there, away from the main thread.
    func read(_ hear: @escaping @Sendable (Command) -> Void) {
        Thread.detachNewThread { [ended] in
            var reader = CommandReader()
            var bytes = [UInt8](repeating: 0, count: Frames.mostHead)
            while true {
                let count = Darwin.read(Self.input, &bytes, bytes.count)
                guard count > 0, let commands = try? reader.read(Data(bytes[0..<count])).map({ try JSONDecoder().decode(Command.self, from: $0) }) else { return ended() }
                commands.forEach(hear)
            }
        }
    }
}
