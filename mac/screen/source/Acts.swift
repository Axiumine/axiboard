// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing for the hands to do, as src/main/hands/acts.ts writes it, and what
// came of it. What may be pressed and typed is checked here again, whoever asks.

import Foundation

/// In points, from the top left corner of the first display.
struct Place: Codable, Equatable { let x, y: Double }

enum Button: String, Decodable { case left, right }
enum Modifier: String, Decodable, CaseIterable { case main, shift, alt }

enum Act: Equatable {
    case click(at: Place, button: Button, times: Int)
    case drag(from: Place, to: Place)
    /// Notches of the wheel, down above zero.
    case scroll(at: Place, by: Int)
    case type(String)
    case keys(with: [Modifier], key: String)
}

/// The window an act is for, and its program by the name the system gives it.
struct On: Decodable, Equatable { let id, app: String }

extension Act: Decodable {
    private enum Fields: String, CodingKey { case act, at, button, times, from, to, by, text, keys }
    private struct Keys: Decodable { let with: [Modifier]; let key: String }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Fields.self)
        let place = { (key: Fields) in try fields.decode(Place.self, forKey: key) }
        switch try fields.decode(String.self, forKey: .act) {
        case "click": self = .click(at: try place(.at), button: try fields.decode(Button.self, forKey: .button), times: try fields.decode(Int.self, forKey: .times))
        case "drag": self = .drag(from: try place(.from), to: try place(.to))
        case "scroll": self = .scroll(at: try place(.at), by: try fields.decode(Int.self, forKey: .by))
        case "type": self = .type(try fields.decode(String.self, forKey: .text))
        case "keys":
            let keys = try fields.decode(Keys.self, forKey: .keys)
            self = .keys(with: keys.with, key: keys.key)
        default: throw DecodingError.dataCorruptedError(forKey: .act, in: fields, debugDescription: "No such act")
        }
    }
}

/// The keys that may be pressed, by what is held under them, in any program and in one alone: allowed-keys.json, which src/main/hands/keys.ts reads too.
struct AllowedKeys: Decodable {
    private typealias Lists = [String: [String]]
    private struct Only: Decodable {
        let system, program: String
        let keys: [String: [String]]
    }
    private let anywhere: [String: [String]]
    private let only: [Only]

    /// `program`: the id of the one that they go to.
    func has(_ key: String, with held: [Modifier], in program: String?) -> Bool {
        let name = Modifier.allCases.filter(held.contains).map(\.rawValue).joined(separator: "+")
        let lists: [Lists] = [anywhere] + only.filter { $0.system == "darwin" && $0.program == program }.map(\.keys)
        return Set(held).count == held.count && lists.contains { $0[name]?.contains(key) == true }
    }
}

extension Act {
    static let mostNotches = 10
    static let mostLetters = 500

    /// Whether it is one that may be done at all, wherever it goes. Which keys may be pressed is up to where they go.
    var isAllowed: Bool {
        switch self {
        case .click(_, _, let times): return (1...2).contains(times)
        case .drag, .keys: return true
        case .scroll(_, let by): return by != 0 && (-Self.mostNotches...Self.mostNotches).contains(by)
        case .type(let text): return !text.isEmpty && text.utf16.count <= Self.mostLetters && isAllSeen(text)
        }
    }
}

/// Whether a text has no line end, which would press Enter, and nothing that nobody sees, such as what turns it around: the user said yes to
/// what they read. An emoji that is made of several has some of that in it, and only there it may be. `readText` in src/main/hands/keys.ts knows each emoji there is, and takes no more than this.
func isAllSeen(_ text: String) -> Bool {
    let letters = Array(flags.reduce(text) { $0.replacingOccurrences(of: $1, with: " ", options: .literal) }.unicodeScalars)
    let isEmoji = { (at: Int) in letters.indices.contains(at) && letters[at].properties.isEmoji && !letters[at].isASCII }
    return letters.indices.allSatisfy { at in
        let properties = letters[at].properties
        switch letters[at] {
        // As a picture, and before the frame of a key.
        case "\u{fe0f}": return isEmoji(at - 1) || (at > 0 && letters[at - 1].properties.isEmoji && at + 1 < letters.count && letters[at + 1] == "\u{20e3}")
        // Between two that are one.
        case "\u{200d}": return isEmoji(at + 1) && (isEmoji(at - 1) || (at > 1 && letters[at - 1] == "\u{fe0f}" && isEmoji(at - 2)))
        default: return !properties.isDefaultIgnorableCodePoint && ![.control, .format, .lineSeparator, .paragraphSeparator, .surrogate].contains(properties.generalCategory)
        }
    }
}

/// Of England, Scotland and Wales: a black flag, and letters that nobody sees.
private let flags = ["gbeng", "gbsct", "gbwls"].map { place in
    String(String.UnicodeScalarView([0x1f3f4] .map { Unicode.Scalar($0)! } + place.unicodeScalars.map { Unicode.Scalar(0xe0000 + $0.value)! } + [Unicode.Scalar(0xe007f)!]))
}

/// Why an act ended before its end: `Why` in src/main/hands/performer.ts.
enum Why: String, Encodable { case user, other, never, stopped, composing, silent, failed }

struct Outcome: Encodable, Equatable {
    var done = true
    var why: Why?
    /// How much of it was done before that, in letters, clicks, notches or keys, a drag being one.
    var did: Int?
    var app: String?
    var never: WhyNever?
}

/// What the system says of a place, as a screen reader would.
struct Thing: Encodable, Equatable {
    let name: String
    let role: String
    let isPassword: Bool
    /// Left out unless it is surely one: what is opened otherwise may be a program.
    var isFolder: Bool?
}
