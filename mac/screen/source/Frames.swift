// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channel, in both ways: each message is some JSON, after eight bytes that
// say how long it is (four) and how many bytes come after it (four). Only an
// answer has any: a picture. The app's end is src/main/screen/mac-frames.ts.

import Foundation

struct BadFrame: Error {}

enum Frames {
    static let mostHead = 64 * 1024
    static let prefix = 8

    static func write(head: Data, body: Data = Data()) -> Data {
        var frame = Data(capacity: prefix + head.count + body.count)
        for count in [head.count, body.count] { withUnsafeBytes(of: UInt32(count).bigEndian) { frame.append(contentsOf: $0) } }
        return frame + head + body
    }
}

/// Puts the commands together again as their bytes come. A command is short and carries no bytes: any other ends the channel.
struct CommandReader {
    private var kept = Data()

    mutating func read(_ bytes: Data) throws -> [Data] {
        kept.append(bytes)
        var commands: [Data] = []
        while kept.count >= Frames.prefix {
            let (head, body) = (number(at: 0), number(at: 4))
            guard head <= Frames.mostHead, body == 0 else { throw BadFrame() }
            guard kept.count >= Frames.prefix + head else { break }
            commands.append(Data(kept.dropFirst(Frames.prefix).prefix(head)))
            kept = Data(kept.dropFirst(Frames.prefix + head))
        }
        return commands
    }

    private func number(at start: Int) -> Int { kept.dropFirst(start).prefix(4).reduce(0) { $0 << 8 | Int($1) } }
}
