// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The yes that a phone signs: what it opens, for how long, and all that is no
// such yes. The keys are made here, and the files are in a folder of the test's.

import CryptoKit
import Foundation

/// A phone that is made up, with a real key.
struct FakePhone {
    let secret = P256.Signing.PrivateKey()
    var key: Data { secret.publicKey.x963Representation }
    var id: String { Phone.id(of: key) }
    func signs(_ text: Data) -> Data { try! secret.signature(for: text).derRepresentation }
    func phone(_ name: String = "Pixel") -> Phone { Phone(name: name, key: key, user: 501)! }
}

@MainActor final class FakeList: PhoneList {
    var phones: [Phone] = []
    var says = true
    var codes: [String] = []
    var cancelled = 0
    func all() -> [Phone] { phones }
    func add(_ phone: Phone, code: String) async -> Bool {
        codes.append(code)
        if says { phones.append(phone) }
        return says
    }
    func remove(_ phone: Phone) async -> Bool {
        if says { phones.removeAll { $0 == phone } }
        return says
    }
    func cancel() { cancelled += 1 }
}

@MainActor private func greeted(_ phones: [FakePhone]) async -> World {
    let world = World()
    world.list.phones = phones.map { $0.phone() }
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    return world
}

private let safari = #""app":"Firefox","minutes":10"#

@MainActor private extension World {
    func text(_ wish: String = safari) async -> Data { await ask(#"{"id":4,"do":"text-to-sign",\#(wish)}"#).text ?? Data() }
    func signed(_ text: Data, by phone: FakePhone, signature: Data? = nil) async -> Refusal? {
        await why(#"{"id":5,"do":"signed","phone":"\#(phone.id)","text":"\#(text.base64EncodedString())","signature":"\#((signature ?? phone.signs(text)).base64EncodedString())"}"#)
    }
}

private let begin = #"{"id":6,"do":"begin","apps":["Firefox"],"seconds":900}"#

@MainActor func testPhones() async {
    await test("a phone signs for one app and some minutes, with nothing unlocked, and for no other") {
        let phone = FakePhone()
        let world = await greeted([phone])
        same(await world.why(look), .notUnlocked)
        same(await world.signed(await world.text(), by: phone), nil)
        same(await world.why(look), nil)
        same(world.key.asked, 0)
        same(world.desk.isUnlocked, false)
        same(world.desk.isOpen, true)
        same(await world.why(#"{"id":9,"do":"look","window":"2"}"#), .notAllowed)
        same(await world.why(lookAtDisplay), .notAllowed)
        same(await world.why(#"{"id":3,"do":"allow","app":"Notes"}"#), .notUnlocked)
        same(await world.why(begin), .notUnlocked)
        same(world.shown, [["Firefox"]])
        world.now += 601
        same(await world.why(look), .notUnlocked)
        world.desk.forgetOld()
        same(world.shown, [["Firefox"], []])
    }

    await test("what is signed says what it is for, on which computer and for how long") {
        let world = await greeted([FakePhone()])
        let told = try JSONSerialization.jsonObject(with: await world.text(#""app":"Firefox","hands":true,"minutes":15"#)) as? [String: Any] ?? [:]
        same(told["for"] as? String, "axiboard-screen-yes")
        same([told["computer"] as? String, told["app"] as? String], ["Desk", "Firefox"])
        same([told["minutes"] as? Int, told["version"] as? Int], [15, 1])
        same(told["hands"] as? Bool, true)
        same(Data(base64Encoded: told["number"] as? String ?? "")?.count, 32)
        let display = try JSONSerialization.jsonObject(with: await world.text(#""display":true,"minutes":5"#)) as? [String: Any] ?? [:]
        same([display["display"] as? Bool, display["hands"] as? Bool], [true, false])
        same(display["app"] == nil, true)
    }

    await test("a signature is good once, for a minute, and for what was signed") {
        let phone = FakePhone()
        let world = await greeted([phone])
        let text = await world.text()
        same(await world.signed(text, by: phone), nil)
        world.desk.stop()
        same(await world.signed(text, by: phone), .notSigned)
        let late = await world.text()
        world.now += 61
        same(await world.signed(late, by: phone), .notSigned)
        let (one, whole) = (await world.text(), await world.text(#""display":true,"minutes":10"#))
        same(await world.signed(whole, by: phone, signature: phone.signs(one)), .notSigned)
        same(await world.signed(Data(String(decoding: one, as: UTF8.self).replacingOccurrences(of: "Firefox", with: "Notes").utf8), by: phone), .notSigned)
        same(await world.signed(one, by: phone), nil)
    }

    await test("a phone that no administrator let in signs for nothing, and a wrong try is the last") {
        let (phone, other) = (FakePhone(), FakePhone())
        let world = await greeted([phone])
        let text = await world.text()
        same(await world.signed(text, by: other), .notSigned)
        same(await world.signed(text, by: phone), .notSigned)
        same(await world.signed(await world.text(), by: phone, signature: other.signs(text)), .notSigned)
        same(await world.signed(await world.text(), by: phone, signature: Data("yes".utf8)), .notSigned)
        same(await world.why(look), .notUnlocked)
        world.list.phones = []
        same(await world.why(#"{"id":4,"do":"text-to-sign",\#(safari)}"#), .noPhone)
    }

    await test("the mouse and the keyboard need a yes that names them, and go no further than it") {
        let phone = FakePhone()
        let world = await greeted([phone])
        same(await world.signed(await world.text(#""app":"Firefox","hands":true,"minutes":5"#), by: phone), nil)
        same(await world.why(#"{"id":6,"do":"begin","apps":["Firefox","Notes"],"seconds":900}"#), .notUnlocked)
        same(await world.why(begin), nil)
        same(world.hands.hasPermit, true)
        world.now += 301
        world.hands.look()
        same(world.hands.hasPermit, false)
        same(await world.why(begin), .notUnlocked)
    }

    await test("what would be refused after the yes is refused before it") {
        let phone = FakePhone()
        let world = await greeted([phone])
        for wish in [#""app":"Firefox","minutes":11"#, #""app":"Firefox","minutes":0"#, #""app":"…","minutes":5"#, #""app":"Firefox","hands":true,"minutes":16"#, #""app":"Firefox","display":true,"minutes":5"#, #""display":true,"hands":true,"minutes":5"#, #""minutes":5"#] {
            same(await world.why(#"{"id":4,"do":"text-to-sign",\#(wish)}"#), .unknown)
        }
        same(await world.why(#"{"id":4,"do":"text-to-sign","app":"Terminal","hands":true,"minutes":5}"#), .notAllowed)
        world.touch.mayAct = false
        same(await world.why(#"{"id":4,"do":"text-to-sign","app":"Firefox","hands":true,"minutes":5}"#), .noAccessibility)
        let text = await world.text()
        world.sight.isScreenLocked = true
        same(await world.signed(text, by: phone), .screenLocked)
        same(await world.why(#"{"id":4,"do":"text-to-sign",\#(safari)}"#), .screenLocked)
        world.sight.isScreenLocked = false
        world.sight.mayRecord = false
        same(await world.why(#"{"id":4,"do":"text-to-sign",\#(safari)}"#), .noPermission)
    }

    await test("without hands a phone signs for none") {
        let world = World()
        world.hasHands = false
        world.list.phones = [FakePhone().phone()]
        same(await world.ask(#"{"id":1,"do":"hello","version":1}"#).can, ["see", "sign"])
        same(await world.why(#"{"id":4,"do":"text-to-sign","app":"Firefox","hands":true,"minutes":5}"#), .unknown)
    }

    await test("a password manager on the screen holds for a signed yes too") {
        let phone = FakePhone()
        let world = await greeted([phone])
        _ = await world.signed(await world.text(), by: phone)
        world.sight.shown.append(window("4", "1Password"))
        same(await world.why(look), .isPrivate)
    }

    await test("a stop takes back what was signed, and what is on its way; the lock of the screen is found out") {
        let phone = FakePhone()
        let world = await greeted([phone])
        _ = await world.signed(await world.text(#""app":"Firefox","hands":true,"minutes":5"#), by: phone)
        let text = await world.text()
        world.desk.stop()
        same(await world.why(look), .notUnlocked)
        same(await world.why(begin), .notUnlocked)
        same(await world.signed(text, by: phone), .notSigned)
        same(world.list.cancelled, 1)
        _ = await world.signed(await world.text(), by: phone)
        world.sight.isScreenLocked = true
        same(world.desk.lockIfAway(), true)
        world.sight.isScreenLocked = false
        same(await world.why(look), .notUnlocked)
    }

    await test("a yes that is of no use any more is taken back, and no other") {
        let phone = FakePhone()
        let world = await greeted([phone])
        for app in ["Firefox", "Notes"] { _ = await world.signed(await world.text(#""app":"\#(app)","hands":true,"minutes":5"#), by: phone) }
        same(await world.why(#"{"id":7,"do":"unsign","app":"Firefox"}"#), nil)
        same(await world.why(look), .notAllowed)
        same(await world.why(begin), .notUnlocked)
        same(await world.why(#"{"id":9,"do":"look","window":"2"}"#), nil)
        same(await world.why(#"{"id":7,"do":"unsign"}"#), .unknown)
        same(world.shown.last, ["Notes"])
    }

    await test("only so many texts wait for a signature") {
        let world = await greeted([FakePhone()])
        for _ in 1...Phones.mostOpen { same((await world.text()).isEmpty, false) }
        same(await world.why(#"{"id":4,"do":"text-to-sign",\#(safari)}"#), .often)
        world.now += 61
        same(await world.why(#"{"id":4,"do":"text-to-sign",\#(safari)}"#), nil)
    }

    await test("a phone promises its key, and the administrator reads the digits it shows") {
        let (phone, other) = (FakePhone(), FakePhone())
        let world = await greeted([])
        let theirs = Data(repeating: 7, count: 32)
        let meet = { () async -> Data? in await world.ask(#"{"id":2,"do":"meet-phone","name":"Pixel","promise":"\#(Phones.promise(phone.key, theirs).base64EncodedString())"}"#).number }
        let add = { (key: Data) in #"{"id":3,"do":"add-phone","key":"\#(key.base64EncodedString())","number":"\#(theirs.base64EncodedString())"}"# }
        same(await world.why(add(phone.key)), .notSigned)
        _ = await meet()
        same(await world.why(add(other.key)), .notSigned)
        same(await world.why(add(phone.key)), .notSigned)
        _ = await meet()
        world.now += 61
        same(await world.why(add(phone.key)), .notSigned)
        same(world.list.codes, [])
        let ours = await meet() ?? Data()
        same(ours.count, 32)
        same(await world.ask(add(phone.key)).phones?.map(\.id), [phone.id])
        same(world.list.codes, [Phones.code(phone.key, theirs, ours)])
        same(await world.ask(#"{"id":4,"do":"phones"}"#).phones, [ToldPhone(phone.phone())])
        same(await world.why(#"{"id":2,"do":"meet-phone","name":"Pixel","promise":"AAAA"}"#), .unknown)
    }

    await test("after a no the administrator is not asked again at once, and a phone goes only with a yes") {
        let phone = FakePhone()
        let world = await greeted([phone])
        let remove = #"{"id":3,"do":"remove-phone","phone":"\#(phone.id)"}"#
        world.list.says = false
        same(await world.why(remove), .notUnlocked)
        same(await world.why(remove), .often)
        world.now += 31
        world.list.says = true
        same(await world.why(remove), nil)
        same(await world.why(remove), .gone)
        same(world.list.phones, [])
    }

    await test("the digits and the promise are those the phone makes of the same key and numbers") {
        // The same in companion/src/screen-yes/__tests__ and test/screen-signing.test.js.
        let key = Data([4]) + Data(repeating: 1, count: 64)
        let (theirs, ours) = (Data(repeating: 2, count: 32), Data(repeating: 3, count: 32))
        same(Phones.promise(key, theirs).prefix(8).base64EncodedString(), "MrPhT5vx+V0=")
        same(Phones.code(key, theirs, ours), "683 986")
    }

    await test("a name is cut down to what cannot pass for a part of the question") {
        same(Phone.plain("Ada's Pixel 9"), "Ada's Pixel 9")
        same(Phone.plain("Pixel”\n\nCode 111 111. \u{202e}"), "Pixel Code 111 111")
        same(Phone.plain(" \n"), "Phone")
        same(Phone.plain(String(repeating: "a", count: 90)).count, 32)
        same(Phone(name: "Pixel", key: Data(count: 65), user: 501), nil)
    }

    await test("a phone is kept in a file that only its owner writes, and any other file counts for nothing") {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("phones \(UUID().uuidString)").path
        defer { try? FileManager.default.removeItem(atPath: folder) }
        var words: [String] = []
        let files = { (owner: uid_t, user: uid_t) in
            PhoneFiles(folder: folder, owner: owner, user: user, run: { command, said in
                words.append(said)
                let shell = Process()
                (shell.executableURL, shell.arguments) = (URL(fileURLWithPath: "/bin/sh"), ["-c", command])
                return shell
            })
        }
        let (phone, mine) = (FakePhone().phone(), files(getuid(), 501))
        same(mine.all(), [])
        same(await mine.add(phone, code: "123 456"), true)
        same(mine.all(), [phone])
        same(words[0].contains("“Pixel”") && words[0].contains("Code 123 456."), true)
        same(files(getuid(), 502).all(), [])
        same(files(0, 501).all(), [])
        let file = "\(folder)/501-\(phone.id).json"
        for (mode, seen) in [(0o666, []), (0o644, [phone])] as [(Int, [Phone])] {
            try FileManager.default.setAttributes([.posixPermissions: mode], ofItemAtPath: file)
            same(mine.all(), seen)
        }
        try FileManager.default.setAttributes([.posixPermissions: 0o777], ofItemAtPath: folder)
        same(mine.all(), [])
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: folder)
        let copy = "\(folder)/501-\(FakePhone().id).json"
        try FileManager.default.copyItem(atPath: file, toPath: copy)
        try FileManager.default.createSymbolicLink(atPath: "\(folder)/link.json", withDestinationPath: file)
        same(mine.all(), [phone])
        same(await mine.remove(phone), true)
        same(mine.all(), [])
        same(PhoneFiles(id: "com.example.app.screen") == nil, false)
        for id in ["", "../x", "a'b", ".a", "a b"] { same(PhoneFiles(id: id) == nil, true) }
    }
}
