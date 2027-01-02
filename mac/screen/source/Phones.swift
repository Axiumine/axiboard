// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes that comes from a phone: signed there, by a key that the chip of the
// phone keeps and uses only after a finger or a face. Whoever asks can neither
// make one nor change what it is for: this program writes what is signed, with a
// number of its own that is good once and for a minute, and looks at the
// signature itself. What it opens is one program, or the screen, for some
// minutes, and never all of it, as Touch ID here does.
//
// Which phones may, only an administrator of this Mac says (PhoneFiles.swift).
// The phone and the question of the system both show a code made from the key
// alone, long enough that nobody in between finds a key of theirs with the same.
// A short one would not do, whatever the two promise each other first: whoever
// is in between may start this program, and ask it, as often as they like.

import CryptoKit
import Foundation

/// A phone that may say yes.
struct Phone: Codable, Equatable {
    /// Made from its key, so that two are never mixed up.
    let id: String
    let name: String
    /// Its public key: 65 bytes, in base64.
    let key: String
    /// Whose it is, out of the users of this Mac.
    let user: UInt32

    static let keySize = 65

    init?(name: String, key: Data, user: UInt32) {
        guard key.count == Self.keySize, (try? P256.Signing.PublicKey(x963Representation: key)) != nil else { return nil }
        (id, self.name, self.key, self.user) = (Self.id(of: key), Self.plain(name), key.base64EncodedString(), user)
    }

    static func id(of key: Data) -> String { SHA512.hash(data: key).prefix(16).map { String(format: "%02x", $0) }.joined() }

    /// It is shown in a question of the system's: a name that could pass for a part of it is cut down to one that cannot.
    static func plain(_ name: String) -> String {
        let kept = name.precomposedStringWithCanonicalMapping.unicodeScalars.compactMap { letter -> UnicodeScalar? in
            if [.nonspacingMark, .enclosingMark].contains(letter.properties.generalCategory) { return nil }
            if CharacterSet.whitespacesAndNewlines.contains(letter) { return " " }
            return CharacterSet.alphanumerics.contains(letter) || "-_'’+".unicodeScalars.contains(letter) ? letter : nil
        }
        // By the letter of the computer and not by the one that is seen, which can be as long as one likes.
        let text = String(String.UnicodeScalarView(String(String.UnicodeScalarView(kept)).split(separator: " ").joined(separator: " ").unicodeScalars.prefix(32))).trimmingCharacters(in: .whitespaces)
        return text.isEmpty ? "Phone" : text
    }

    func hasSigned(_ text: Data, _ signature: Data) -> Bool {
        guard let bytes = Data(base64Encoded: key), let key = try? P256.Signing.PublicKey(x963Representation: bytes), let signature = try? P256.Signing.ECDSASignature(derRepresentation: signature) else { return false }
        return key.isValidSignature(signature, for: text)
    }
}

/// Where the phones are kept. Only an administrator writes there, so each change asks for their password.
@MainActor protocol PhoneList: AnyObject {
    /// Those of whoever is at this Mac.
    func all() -> [Phone]
    /// False when they said no.
    func add(_ phone: Phone, code: String) async -> Bool
    func remove(_ phone: Phone) async -> Bool
    func cancel()
}

/// What a yes is for.
struct Wish: Equatable {
    let what: Allowed
    /// The mouse and the keyboard too.
    let hands: Bool
    let minutes: Int
}

/// What a phone signs, as this program writes it and the phone reads it to whoever holds it.
private struct Yes: Encodable {
    let `for` = "axiboard-screen-yes"
    let version = 1
    let computer: String
    let app: String?
    let display: Bool?
    let hands: Bool
    let minutes: Int
    let number: String
}

@MainActor final class Phones {
    /// To read it, and to find one's finger.
    static let signedWithin: TimeInterval = 60
    static let mostOpen = 8
    private nonisolated static let numberSize = 32

    private struct Open {
        let wish: Wish
        let until: TimeInterval
    }

    private let list: PhoneList
    /// As the phone shows it.
    private let computer: () -> String
    private let now: () -> TimeInterval
    private let newNumber: () -> Data
    private var open: [Data: Open] = [:]

    init(list: PhoneList, computer: @escaping () -> String, now: @escaping () -> TimeInterval, newNumber: @escaping () -> Data = Phones.random) {
        (self.list, self.computer, self.now, self.newNumber) = (list, computer, now, newNumber)
    }

    private nonisolated static func random() -> Data { SymmetricKey(size: .init(bitCount: numberSize * 8)).withUnsafeBytes { Data($0) } }

    var all: [Phone] { list.all() }

    // --- A phone that is new ---

    /// False when the administrator said no, or the code is not that of their phone.
    func add(_ phone: Phone) async -> Bool {
        guard let key = Data(base64Encoded: phone.key) else { return false }
        return await list.add(phone, code: Self.code(of: key))
    }

    private nonisolated static let letters = Array("23456789ABCDEFGHJKLMNPQRSTUVWXYZ")
    private nonisolated static let rounds = 4096

    /// Eighty bits of the key, as sixteen letters, four and four. The rounds make it slow to look for a key whose code is only a little like it, while somebody waits in front of the two.
    nonisolated static func code(of key: Data) -> String {
        var sum = Data(SHA512.hash(data: Data("axiboard-screen-code-1".utf8) + key))
        for _ in 1..<rounds { sum = Data(SHA512.hash(data: sum)) }
        let all = sum.prefix(16).map { letters[Int($0) % letters.count] }
        return stride(from: 0, to: all.count, by: 4).map { String(all[$0..<$0 + 4]) }.joined(separator: " ")
    }

    func remove(_ id: String) async throws -> Bool {
        guard let phone = all.first(where: { $0.id == id }) else { throw Refusal.gone }
        return await list.remove(phone)
    }

    // --- A yes ---

    /// What a phone has to sign for this.
    func text(for wish: Wish) throws -> Data {
        guard !all.isEmpty else { throw Refusal.noPhone }
        open = open.filter { $0.value.until >= now() }
        guard open.count < Self.mostOpen else { throw Refusal.often }
        var app: String?
        if case .app(let name) = wish.what { app = name }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let text = try encoder.encode(Yes(computer: computer(), app: app, display: app == nil ? true : nil, hands: wish.hands, minutes: wish.minutes, number: newNumber().base64EncodedString()))
        open[text] = Open(wish: wish, until: now() + Self.signedWithin)
        return text
    }

    /// What was said yes to; nil when it is not one of these phones that signed it, or not in time. One try: the text is no good after it.
    func taken(_ text: Data, _ signature: Data, by id: String) -> Wish? {
        guard let asked = open.removeValue(forKey: text), now() <= asked.until, let phone = all.first(where: { $0.id == id }), phone.hasSigned(text, signature) else { return nil }
        return asked.wish
    }

    /// Nothing that is on its way counts any more.
    func stop() {
        open = [:]
        list.cancel()
    }
}
