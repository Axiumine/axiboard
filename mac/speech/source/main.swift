// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writes what is said, with a Core ML model that another app of the Mac has.
// Started with the folder of the model, by the process of the dictation engine
// (src/main/speech/core-ml.ts), it says when the model is loaded, or why it is
// not. Then for each piece of audio it is given (how many samples, in four
// bytes, and the samples) it answers with a line of JSON. It ends when nobody
// speaks to it any more. Audio and text go through the two pipes and nowhere else.

import Foundation

setvbuf(stdout, nil, _IONBF, 0)
signal(SIGPIPE, SIG_DFL)

func say(_ answer: [String: String]) {
    guard let line = try? JSONSerialization.data(withJSONObject: answer) else { exit(1) }
    FileHandle.standardOutput.write(line + Data("\n".utf8))
}

/// Exactly this many bytes, or nil when there are no more.
func read(_ count: Int) -> Data? {
    var bytes = Data(capacity: count)
    while bytes.count < count {
        guard let more = try? FileHandle.standardInput.read(upToCount: count - bytes.count), !more.isEmpty else { return nil }
        bytes.append(more)
    }
    return bytes
}

func nextPiece() -> [Float]? {
    guard let length = read(4) else { return nil }
    let count = Int(length.withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(as: UInt32.self)) })
    guard (1...Parakeet.most).contains(count), let bytes = read(count * MemoryLayout<Float>.size) else { return nil }
    return bytes.withUnsafeBytes { all in (0..<count).map { all.loadUnaligned(fromByteOffset: $0 * MemoryLayout<Float>.size, as: Float.self) } }
}

guard CommandLine.arguments.count == 2 else { exit(2) }
do {
    let model = try Parakeet(folder: URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true))
    say(["ready": "yes"])
    while let samples = nextPiece() {
        autoreleasepool {
            do { say(["text": try model.text(of: samples)]) } catch { say(["error": error.localizedDescription]) }
        }
    }
} catch {
    say(["error": error.localizedDescription])
    exit(1)
}
