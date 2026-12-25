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

/// The keys that may be pressed, by what is held under them: allowed-keys.json, which src/main/hands/keys.ts reads too.
struct AllowedKeys: Decodable {
    private let lists: [String: [String]]

    init(from decoder: Decoder) throws { lists = try decoder.singleValueContainer().decode([String: [String]].self) }
    init(_ lists: [String: [String]]) { self.lists = lists }

    func has(_ key: String, with held: [Modifier]) -> Bool {
        let name = Modifier.allCases.filter(held.contains).map(\.rawValue).joined(separator: "+")
        return Set(held).count == held.count && lists[name]?.contains(key) == true
    }
}

extension Act {
    static let mostNotches = 10
    static let mostLetters = 500

    /// Whether it is one that may be done at all, wherever it goes.
    func isAllowed(by keys: AllowedKeys) -> Bool {
        switch self {
        case .click(_, _, let times): return (1...2).contains(times)
        case .drag: return true
        case .scroll(_, let by): return by != 0 && (-Self.mostNotches...Self.mostNotches).contains(by)
        case .type(let text): return !text.isEmpty && text.utf16.count <= Self.mostLetters && !text.unicodeScalars.contains(where: Self.isNoLetter)
        case .keys(let held, let key): return keys.has(key, with: held)
        }
    }

    /// A line end would press Enter, and what turns the text around shows the user another one than is typed.
    private static func isNoLetter(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .control, .lineSeparator, .paragraphSeparator, .surrogate: return true
        case .format: return scalar.properties.isBidiControl
        default: return false
        }
    }
}

/// Why an act ended before its end: `Why` in src/main/hands/performer.ts.
enum Why: String, Encodable { case user, other, never, stopped, composing, failed }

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
}
