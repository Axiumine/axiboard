// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app asks about the phones that may say yes, and what each is
// answered. The bytes are in base64, both ways.

import Foundation

enum PhonesAsk: Equatable {
    /// Which phones may say yes.
    case all
    /// A phone wants to: it promises its key, and is told a number.
    case meet(name: String, promise: Data)
    /// The key it promised. The administrator of the Mac is asked.
    case add(key: Data, number: Data)
    case remove(phone: String)
    /// What a phone has to sign for this.
    case text(Wish)
    case signed(text: Data, signature: Data, phone: String)
    /// What was signed is of no use any more.
    case unsign(Allowed)
}

extension PhonesAsk: Decodable {
    private enum Fields: String, CodingKey { case `do`, name, promise, key, number, phone, app, display, hands, minutes, text, signature }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Fields.self)
        switch try fields.decode(String.self, forKey: .do) {
        case "phones": self = .all
        case "meet-phone": self = .meet(name: try fields.decode(String.self, forKey: .name), promise: try fields.decode(Data.self, forKey: .promise))
        case "add-phone": self = .add(key: try fields.decode(Data.self, forKey: .key), number: try fields.decode(Data.self, forKey: .number))
        case "remove-phone": self = .remove(phone: try fields.decode(String.self, forKey: .phone))
        case "text-to-sign": self = .text(try Self.wish(in: fields))
        case "signed": self = .signed(text: try fields.decode(Data.self, forKey: .text), signature: try fields.decode(Data.self, forKey: .signature), phone: try fields.decode(String.self, forKey: .phone))
        case "unsign": self = .unsign(try Self.what(in: fields))
        default: throw DecodingError.dataCorruptedError(forKey: .do, in: fields, debugDescription: "Not about the phones")
        }
    }

    /// An app, or the whole display: never both, and never neither. The mouse and the keyboard are for an app.
    private static func wish(in fields: KeyedDecodingContainer<Fields>) throws -> Wish {
        let (what, hands) = (try what(in: fields), try fields.decodeIfPresent(Bool.self, forKey: .hands) ?? false)
        guard what != .display || !hands else { throw DecodingError.dataCorruptedError(forKey: .hands, in: fields, debugDescription: "For one app") }
        return Wish(what: what, hands: hands, minutes: try fields.decode(Int.self, forKey: .minutes))
    }

    private static func what(in fields: KeyedDecodingContainer<Fields>) throws -> Allowed {
        let (app, display) = (try fields.decodeIfPresent(String.self, forKey: .app), try fields.decodeIfPresent(Bool.self, forKey: .display) ?? false)
        guard (app != nil) != display else { throw DecodingError.dataCorruptedError(forKey: .app, in: fields, debugDescription: "For one app, or for the display") }
        return app.map(Allowed.app) ?? .display
    }
}

/// A phone as the app is told of it.
struct ToldPhone: Encodable, Equatable {
    let id: String
    let name: String

    init(_ phone: Phone) { (id, name) = (phone.id, phone.name) }
}
