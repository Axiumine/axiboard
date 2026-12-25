// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Parakeet TDT model in Apple's Core ML format, as FluidVoice keeps it: four
// models in a folder, one after the other. The first makes a picture of the
// sound, the second reads it, and the last two write a word piece at a time.
// The folder is only read.

import CoreML
import Foundation

struct NotAModel: LocalizedError {
    let what: String
    var errorDescription: String? { "This is not a model that can be used here: \(what)" }
}

final class Parakeet {
    /// The most the model takes at a time: fifteen seconds, at 16,000 samples each.
    static let most = 240_000
    private static let heard = 1024
    private static let written = 640
    /// Nothing is said here: go on.
    private static let blank = 8192
    /// A model that writes this many pieces without moving on is stuck.
    private static let mostAtOnce = 10

    private let sound: MLModel
    private let reader: MLModel
    private let writer: MLModel
    private let chooser: MLModel
    private let pieces: [Int: String]

    init(folder: URL) throws {
        func model(_ name: String, on units: MLComputeUnits) throws -> MLModel {
            let how = MLModelConfiguration()
            how.computeUnits = units
            return try MLModel(contentsOf: folder.appendingPathComponent("\(name).mlmodelc"), configuration: how)
        }
        func first(of names: [String]) throws -> String {
            guard let name = names.first(where: { FileManager.default.fileExists(atPath: folder.appendingPathComponent($0).path) }) else { throw NotAModel(what: "it has no \(names[0])") }
            return name
        }
        let list = try Data(contentsOf: folder.appendingPathComponent(first(of: ["parakeet_v3_vocab.json", "parakeet_vocab.json"])))
        guard let words = try JSONSerialization.jsonObject(with: list) as? [String: String] else { throw NotAModel(what: "its words cannot be read") }
        pieces = Dictionary(uniqueKeysWithValues: words.compactMap { key, word in Int(key).map { ($0, word) } })
        sound = try model("Preprocessor", on: .cpuOnly)
        // Apple's Neural Engine: as quick as the graphics processor, with a tenth of the memory and of what macOS keeps on the disk.
        reader = try model("Encoder", on: .cpuAndNeuralEngine)
        writer = try model("Decoder", on: .cpuAndNeuralEngine)
        chooser = try model(String(first(of: ["JointDecisionv3.mlmodelc", "JointDecision.mlmodelc"]).dropLast(".mlmodelc".count)), on: .cpuAndNeuralEngine)
    }

    func text(of samples: [Float]) throws -> String {
        let read = try listen(to: samples)
        var state = try State()
        var said = try write(Self.blank, &state)
        let moment = try Self.floats([1, Self.heard, 1])
        var (at, atOnce, found) = (0, 0, [Int]())
        while at < read.count {
            read.copy(at, to: moment)
            let choice = try Self.answer(of: chooser, to: ["encoder_step": moment, "decoder_step": said])
            let (piece, moves) = (try Self.number(choice, "token_id"), try Self.number(choice, "duration"))
            if piece == Self.blank {
                (at, atOnce) = (at + max(1, moves), 0)
                continue
            }
            found.append(piece)
            said = try write(piece, &state)
            atOnce = moves == 0 ? atOnce + 1 : 0
            at += atOnce >= Self.mostAtOnce ? 1 : moves
        }
        return found.compactMap { pieces[$0] }.filter { !$0.hasPrefix("<") }.joined()
            .replacingOccurrences(of: "\u{2581}", with: " ").trimmingCharacters(in: .whitespaces)
    }

    /// What was heard, a moment (80 ms) at a time.
    private struct Moments {
        let values: MLMultiArray
        let count: Int

        func copy(_ at: Int, to moment: MLMultiArray) {
            let (from, to) = (values.dataPointer.assumingMemoryBound(to: Float.self), moment.dataPointer.assumingMemoryBound(to: Float.self))
            let (across, along, step) = (values.strides[1].intValue, values.strides[2].intValue, moment.strides[1].intValue)
            for value in 0..<Parakeet.heard { to[value * step] = from[value * across + at * along] }
        }
    }

    /// What the writer remembers of what it wrote.
    private struct State {
        var short: MLMultiArray
        var long: MLMultiArray

        init() throws {
            short = try Parakeet.floats([2, 1, Parakeet.written])
            long = try Parakeet.floats([2, 1, Parakeet.written])
        }
    }

    private func listen(to samples: [Float]) throws -> Moments {
        let audio = try Self.floats([1, Self.most])
        let count = min(samples.count, Self.most)
        samples.withUnsafeBytes { bytes in _ = bytes.baseAddress.map { memcpy(audio.dataPointer, $0, count * MemoryLayout<Float>.size) } }
        let picture = try Self.answer(of: sound, to: ["audio_signal": audio, "audio_length": Self.whole(count, [1])])
        let read = try Self.answer(of: reader, to: ["mel": Self.values(picture, "mel"), "mel_length": Self.values(picture, "mel_length")])
        let values = try Self.values(read, "encoder")
        guard values.dataType == .float32, values.shape.count == 3, values.shape[1].intValue == Self.heard else { throw NotAModel(what: "what it reads has another shape") }
        return Moments(values: values, count: min(try Self.number(read, "encoder_length"), values.shape[2].intValue))
    }

    private func write(_ piece: Int, _ state: inout State) throws -> MLMultiArray {
        let written = try Self.answer(of: writer, to: ["targets": Self.whole(piece, [1, 1]), "target_length": Self.whole(1, [1]), "h_in": state.short, "c_in": state.long])
        state.short = try Self.values(written, "h_out")
        state.long = try Self.values(written, "c_out")
        return try Self.values(written, "decoder")
    }

    private static func answer(of model: MLModel, to asked: [String: MLMultiArray]) throws -> MLFeatureProvider {
        try model.prediction(from: MLDictionaryFeatureProvider(dictionary: asked.mapValues { MLFeatureValue(multiArray: $0) }))
    }

    private static func values(_ answer: MLFeatureProvider, _ name: String) throws -> MLMultiArray {
        guard let values = answer.featureValue(for: name)?.multiArrayValue else { throw NotAModel(what: "it gives no \(name)") }
        return values
    }

    private static func number(_ answer: MLFeatureProvider, _ name: String) throws -> Int { try values(answer, name)[0].intValue }

    private static func floats(_ shape: [Int]) throws -> MLMultiArray {
        let values = try MLMultiArray(shape: shape.map { NSNumber(value: $0) }, dataType: .float32)
        values.withUnsafeMutableBytes { bytes, _ in _ = bytes.initializeMemory(as: UInt8.self, repeating: 0) }
        return values
    }

    private static func whole(_ number: Int, _ shape: [Int]) throws -> MLMultiArray {
        let values = try MLMultiArray(shape: shape.map { NSNumber(value: $0) }, dataType: .int32)
        values[0] = NSNumber(value: number)
        return values
    }
}
