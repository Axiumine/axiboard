// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app asks and what it is answered. A new thing to ask is a new "do",
// and what a whole new kind of them needs a new word in "can": what is here
// stays as it is. A change to what is here raises `version`, and the two then
// refuse each other. What is asked of the hands is in HandsMessages.swift, and
// about the phones that may say yes in PhonesMessages.swift.

import Foundation

enum Protocol {
    static let version = 1
    static let can = ["see", "act", "sign"]
    static let canWithoutHands = ["see", "sign"]
}

/// What the user said yes to.
enum Allowed: Hashable {
    case app(String)
    case display
}

enum Ask: Equatable {
    case hello(version: Int)
    case windows
    /// Has the system ask for the permission to record the screen.
    case askPermission
    /// With what its question must show, so that the user knows it from another program's. `hands`: also the mouse and the keyboard.
    case unlock(code: String, hands: Bool)
    case allow(Allowed)
    case look(window: String)
    case lookAtDisplay
    case stop
    case hands(HandsAsk)
    case phones(PhonesAsk)
    case unknown
}

struct Command: Decodable {
    let id: Int
    let ask: Ask

    private enum Keys: String, CodingKey { case id, `do`, version, app, display, window, code }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Keys.self)
        id = try fields.decode(Int.self, forKey: .id)
        let hands = try? HandsAsk(from: decoder)
        let phones = try? PhonesAsk(from: decoder)
        ask = hands.map(Ask.hands) ?? phones.map(Ask.phones) ?? Self.ask(in: fields)
    }

    /// Three digits and nothing else: it is shown to the user, in a question of the system's.
    private static func isCode(_ text: String) -> Bool { text.utf8.count == 3 && text.utf8.allSatisfy { (48...57).contains($0) } }

    private static func ask(in fields: KeyedDecodingContainer<Keys>) -> Ask {
        let text = { (key: Keys) in try? fields.decode(String.self, forKey: key) }
        switch text(.do) {
        case "hello": return (try? fields.decode(Int.self, forKey: .version)).map(Ask.hello) ?? .unknown
        case "windows": return .windows
        case "ask-permission": return .askPermission
        case "unlock", "unlock-hands": return text(.code).flatMap { isCode($0) ? .unlock(code: $0, hands: text(.do) == "unlock-hands") : nil } ?? .unknown
        case "allow":
            if let app = text(.app) { return .allow(.app(app)) }
            return (try? fields.decode(Bool.self, forKey: .display)) == true ? .allow(.display) : .unknown
        case "look": return text(.window).map(Ask.look) ?? .unknown
        case "look-at-display": return .lookAtDisplay
        case "stop": return .stop
        default: return .unknown
        }
    }
}

/// Why something was not done. The words for the user and the agent are the app's.
enum Refusal: String, Error, Encodable {
    case version
    case unknown
    case screenLocked = "screen-locked"
    case noPermission = "no-permission"
    case noAccessibility = "no-accessibility"
    case notUnlocked = "not-unlocked"
    case notAllowed = "not-allowed"
    /// No phone may say yes here.
    case noPhone = "no-phone"
    /// It is not what one of those phones signed, or it came too late.
    case notSigned = "not-signed"
    case isPrivate = "private"
    case ours
    case gone
    case often
    case failed
}

/// In points, from the top left corner of the first display.
struct Area: Codable, Equatable { let x, y, width, height: Double }

struct ScreenWindow: Equatable {
    let id: String
    /// The name of its program, in the language of the computer.
    let app: String
    /// The id of its program, the same in every language.
    let bundle: String?
    /// Nil when the system does not tell.
    let title: String?
    let pid: Int32
    let area: Area
    /// Not a bar, a menu or a part of the desktop.
    let isPlain: Bool
    /// Behind the plain ones, as the desktop of the Finder is, with its icons.
    var isBehind = false
    /// What is dragged, which goes along under the mouse.
    var isDragged = false

    /// A menu, a list that opens and the like, over the window it belongs to.
    var isMenu: Bool { !isPlain && !isBehind }
}

/// A window as the app is told of it.
struct ToldWindow: Encodable {
    let id: String
    let app: String
    let bundle: String?
    let title: String?
    let area: Area
    let isPlain: Bool
    let isOurs: Bool
    /// It keeps passwords. Nil for one that does not, and for all of them until the user unlocked this program.
    let isPrivate: Bool?
}

/// Four bytes for each pixel: blue, green, red and alpha.
struct Picture {
    let width: Int
    let height: Int
    let pixels: Data
    let area: Area
}

/// `id` is the command's; 0 for what nobody asked.
struct Answer: Encodable {
    var id: Int
    var ok = true
    var why: Refusal?
    var event: String?
    var version: Int?
    var can: [String]?
    var windows: [ToldWindow]?
    var width: Int?
    var height: Int?
    var area: Area?
    var target: ToldTarget?
    var act: Outcome?
    var thing: Thing?
    var copies: Int?
    var phones: [ToldPhone]?
    var number: Data?
    var text: Data?
    var body = Data()

    private enum CodingKeys: String, CodingKey { case id, ok, why, event, version, can, windows, width, height, area, target, act, thing, copies, phones, number, text }

    init(id: Int) { self.id = id }
    init(id: Int, why: Refusal) { self.id = id; self.why = why; ok = false }

    var head: Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        // Numbers and text alone: there is nothing in it that cannot be written.
        return (try? encoder.encode(self)) ?? Data()
    }
}
