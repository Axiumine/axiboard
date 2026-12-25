// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app asks of the hands, and what each is answered. All of it is
// answered at once but an act, which takes its time.

import Foundation

enum HandsAsk: Equatable {
    /// Has the system ask for the permission to use the mouse and the keyboard.
    case askToAct
    case begin(apps: [String], seconds: TimeInterval)
    case end
    case under(Place)
    case front
    case raise(window: String)
    case act(Act, on: On)
    /// What is at a place, or has the keyboard.
    case whatIs(at: Place?)
    case copies
    /// Of what a program like this one left down.
    case letGo
}

extension HandsAsk: Decodable {
    private enum Fields: String, CodingKey { case `do`, apps, seconds, at, window, act, on }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Fields.self)
        switch try fields.decode(String.self, forKey: .do) {
        case "ask-to-act": self = .askToAct
        case "begin": self = .begin(apps: try fields.decode([String].self, forKey: .apps), seconds: try fields.decode(TimeInterval.self, forKey: .seconds))
        case "end": self = .end
        case "under": self = .under(try fields.decode(Place.self, forKey: .at))
        case "front": self = .front
        case "raise": self = .raise(window: try fields.decode(String.self, forKey: .window))
        case "act": self = .act(try fields.decode(Act.self, forKey: .act), on: try fields.decode(On.self, forKey: .on))
        case "what-is": self = .whatIs(at: try fields.decodeIfPresent(Place.self, forKey: .at))
        case "copies": self = .copies
        case "let-go": self = .letGo
        default: throw DecodingError.dataCorruptedError(forKey: .do, in: fields, debugDescription: "Not for the hands")
        }
    }
}

/// A window as the app is told of it. Never its title.
struct ToldTarget: Encodable, Equatable {
    let id: String
    let app: String
    let bundle: String?
    let pid: Int32
    /// A menu and the like, which is a window of its own.
    let isMenu: Bool

    init(_ window: ScreenWindow) { (id, app, bundle, pid, isMenu) = (window.id, window.app, window.bundle, window.pid, !window.isPlain) }
}

extension Hands {
    /// What it answers may come later, but it begins here: what is asked next comes after it.
    func answer(_ id: Int, _ ask: HandsAsk, among windows: () -> [ScreenWindow]) -> Task<Answer, Never> {
        var answer = Answer(id: id)
        defer { wereAsked() }
        do {
            switch ask {
            case .act(let what, let on):
                let going = start(what, on: on)
                return Task { [answer] in
                    var done = answer
                    done.act = await going.value
                    return done
                }
            case .whatIs(let place):
                return Task { [answer] in
                    var told = answer
                    told.thing = await thing(at: place)
                    return told
                }
            case .askToAct: askToAct()
            case .begin(let apps, let seconds): try begin(apps: apps, seconds: seconds)
            case .end: end()
            case .under(let at): answer.target = under(at).map(ToldTarget.init)
            case .front: answer.target = front().map(ToldTarget.init)
            case .raise(let window): try raise(window, among: windows())
            case .copies: answer.copies = copies
            case .letGo:
                guard mayLetGo else { throw Refusal.notAllowed }
                return Task { [answer] in
                    do { try await letGoOfAll() } catch { return Answer(id: id, why: error as? Refusal ?? .failed) }
                    return answer
                }
            }
        } catch { answer = Answer(id: id, why: error as? Refusal ?? .failed) }
        return Task { [answer] in answer }
    }
}
