// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the program lets through, tried without a screen: the messages, the
// limits, and the windows that are private. It is built with the program's own
// files but the ones that touch the system, and never goes into the app
// (test/screen-mac-limits.test.js runs it).

import Foundation

// Each line goes out at once: of a run that hangs or falls, the last one says where.
setvbuf(stdout, nil, _IOLBF, 0)

var failed = 0

@MainActor func test(_ name: String, _ body: @MainActor () async throws -> Void) async {
    let before = failed
    do { try await body() } catch { failed += 1; print("  threw \(error)") }
    print("\(failed == before ? "ok" : "FAILED") \(name)")
}

func same<T: Equatable>(_ found: T, _ wanted: T, line: Int = #line) {
    guard found != wanted else { return }
    failed += 1
    print("  line \(line): \(found) is not \(wanted)")
}

/// What this Mac cannot try, and nothing else: whoever runs the tests is told (test/screen-mac-limits.test.js).
func skip(_ what: String) { print("SKIPPED \(what)") }

func command(_ json: String) throws -> Command { try JSONDecoder().decode(Command.self, from: Data(json.utf8)) }

let lists = PrivateApps(brands: ["1password", "keychainaccess", "securityagent"], words: ["passwords"], browsers: ["safari"], inBrowser: ["passwordmanager"], pages: ["passwords", "contraseñas"])
let place = Area(x: 10, y: 20, width: 300, height: 200)
func window(_ id: String, _ app: String, title: String? = "A page", bundle: String? = nil, pid: Int32 = 50) -> ScreenWindow {
    ScreenWindow(id: id, app: app, bundle: bundle, title: title, pid: pid, area: place, isPlain: true)
}

/// A screen that is made up.
@MainActor final class FakeSight: Sight {
    var isScreenLocked = false
    var mayRecord = true
    var asked = 0
    var shown = [window("1", "Firefox"), window("2", "Notes"), window("3", "Axiboard", pid: 7)]
    var looked: [String] = []
    /// What happens while a picture is taken.
    var meanwhile: () -> Void = {}

    func askToRecord() { asked += 1 }
    func windows() -> [ScreenWindow] { shown }
    func look(at window: ScreenWindow) async -> Picture? { take(window.id) }
    func lookAtDisplay() async -> Picture? { take("display") }
    private func take(_ what: String) -> Picture? {
        looked.append(what)
        meanwhile()
        return Picture(width: 2, height: 1, pixels: Data(count: 8), area: place)
    }
}

@MainActor final class FakeKey: Key {
    var says = true
    var asked = 0
    var cancelled = 0
    var meanwhile: () -> Void = {}
    var codes: [String] = []
    var forHands: [Bool] = []
    func unlock(code: String, hands: Bool) async -> Bool { asked += 1; codes.append(code); forHands.append(hands); meanwhile(); return says }
    func cancel() { cancelled += 1 }
}

@MainActor final class World {
    let sight = FakeSight()
    let key = FakeKey()
    let touch = FakeTouch()
    let list = FakeList()
    var used: [[String]] = []
    var touched = 0
    var now: TimeInterval = 1000
    var shown: [[String]] = []
    /// As in a test package.
    var hasHands = true
    lazy var hands = Hands(Hands.Deps(
        touch: touch, limits: limits, commander: 7, isAway: { [unowned self] in sight.isScreenLocked }, now: { [unowned self] in now },
        pause: { [unowned self] seconds in now += seconds; touch.waits(seconds); await Task.yield() }, changed: { [unowned self] in used.append($0) }, touched: { [unowned self] in touched += 1 }))
    lazy var phones = Phones(list: list, computer: { "Desk" }, now: { [unowned self] in now })
    lazy var desk = Desk(sight: sight, key: key, hands: hands, phones: phones, hasHands: hasHands, privateApps: lists, commander: 7, now: { [unowned self] in now }, changed: { [unowned self] in shown.append($0) })

    func ask(_ json: String) async -> Answer { await desk.answer(try! command(json)) }
    func why(_ json: String) async -> Refusal? { await ask(json).why }
    /// Greeted, unlocked, and allowed to look at Firefox.
    func open() async {
        _ = await ask(#"{"id":1,"do":"hello","version":1}"#)
        _ = await ask(#"{"id":2,"do":"unlock","code":"417"}"#)
        _ = await ask(#"{"id":3,"do":"allow","app":"Firefox"}"#)
    }
}

let look = #"{"id":9,"do":"look","window":"1"}"#
let lookAtDisplay = #"{"id":9,"do":"look-at-display"}"#

await test("a command is read whole, however it is cut on its way") {
    let sent = Frames.write(head: Data(#"{"id":1}"#.utf8)) + Frames.write(head: Data("{}".utf8))
    var reader = CommandReader()
    var read: [String] = []
    for byte in sent { read += try reader.read(Data([byte])).map { String(decoding: $0, as: UTF8.self) } }
    same(read, [#"{"id":1}"#, "{}"])
    var other = CommandReader()
    same(try other.read(sent).count, 2)
}

await test("a command that is too long, or that carries bytes, ends the channel") {
    for start in [[0, 1, 0, 1, 0, 0, 0, 0], [0, 0, 0, 2, 0, 0, 0, 1], [255, 255, 255, 255, 0, 0, 0, 0]] as [[UInt8]] {
        var reader = CommandReader()
        do { _ = try reader.read(Data(start)); same("read", "refused") } catch { same(error is BadFrame, true) }
    }
}

await test("a command says what it asks, and one that is not known is still answered") {
    same(try command(#"{"id":1,"do":"hello","version":1}"#).ask, .hello(version: 1))
    same(try command(#"{"id":2,"do":"allow","app":"Firefox"}"#).ask, .allow(.app("Firefox")))
    same(try command(#"{"id":2,"do":"allow","display":true}"#).ask, .allow(.display))
    same(try command(#"{"id":3,"do":"look","window":"12"}"#).ask, .look(window: "12"))
    same(try command(#"{"id":3,"do":"unlock","code":"041"}"#).ask, .unlock(code: "041", hands: false))
    same(try command(#"{"id":3,"do":"unlock-hands","code":"041"}"#).ask, .unlock(code: "041", hands: true))
    for unknown in [#"{"id":4,"do":"unlock"}"#, #"{"id":4,"do":"unlock","code":"41"}"#, #"{"id":4,"do":"unlock","code":"4177"}"#, #"{"id":4,"do":"unlock","code":"4 \u2028"}"#, #"{"id":4,"do":"unlock","code":"٤١٧"}"#, #"{"id":4,"do":"press","key":"a"}"#, #"{"id":4,"do":"allow"}"#, #"{"id":4,"do":"look"}"#, #"{"id":4,"do":"begin"}"#, #"{"id":4,"do":"unlock-hands"}"#, #"{"id":4}"#] { same(try command(unknown).ask, .unknown) }
    same(try? command(#"{"do":"windows"}"#).id, nil)
}

await test("an answer has only what it is about") {
    same(String(decoding: Answer(id: 4, why: .often).head, as: UTF8.self), #"{"id":4,"ok":false,"why":"often"}"#)
    same(String(decoding: Answer(id: 5).head, as: UTF8.self), #"{"id":5,"ok":true}"#)
}

await test("nothing is answered before the two agree on a version") {
    let world = World()
    same(await world.why(#"{"id":1,"do":"windows"}"#), .version)
    same(await world.why(#"{"id":1,"do":"hello","version":2}"#), .version)
    let hello = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    same(hello.version, 1)
    same(hello.can, ["see", "act", "sign"])
    same(await world.why(#"{"id":1,"do":"press"}"#), .unknown)
}

await test("a title is told only of what the user let, and never one of a password manager") {
    let world = World()
    let titles = { () async -> [String?] in await world.ask(#"{"id":2,"do":"windows"}"#).windows?.map(\.title) ?? [] }
    world.sight.shown.append(window("4", "Safari", title: "Google Password Manager"))
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    same(await titles(), [nil, nil, nil, nil])
    _ = await world.ask(#"{"id":2,"do":"unlock","code":"417"}"#)
    same(await titles(), [nil, nil, nil, nil])
    _ = await world.ask(#"{"id":3,"do":"allow","app":"Firefox"}"#)
    same(await titles(), ["A page", nil, nil, nil])
    _ = await world.ask(#"{"id":3,"do":"allow","display":true}"#)
    same(await titles(), ["A page", "A page", "A page", nil])
    world.now += 601
    same(await titles(), [nil, nil, nil, nil])
}

await test("which window keeps passwords is told once the user unlocked it, and whose each is always") {
    let world = World()
    world.sight.shown.append(window("4", "Safari", title: "Google Password Manager"))
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    let before = await world.ask(#"{"id":2,"do":"windows"}"#).windows ?? []
    same(before.map(\.isOurs), [false, false, true, false])
    same(before.map(\.isPrivate), [nil, nil, nil, nil])
    _ = await world.ask(#"{"id":2,"do":"unlock","code":"417"}"#)
    same(await world.ask(#"{"id":3,"do":"windows"}"#).windows?.map(\.isPrivate), [nil, nil, nil, true])
}

await test("the question of the system shows the code it was asked with") {
    let world = World()
    await world.open()
    same(world.key.codes, ["417"])
}

await test("a yes to a program without a name is none: it would be one to every other") {
    let world = World()
    await world.open()
    for name in ["", " ", "…"] { same(await world.why(#"{"id":3,"do":"allow","app":"\#(name)"}"#), .unknown) }
}

await test("a lock that nobody told of is found out, once") {
    let world = World()
    world.sight.isScreenLocked = true
    same(world.desk.lockIfAway(), false)
    world.sight.isScreenLocked = false
    await world.open()
    same(world.desk.isUnlocked, true)
    same(world.desk.lockIfAway(), false)
    world.sight.isScreenLocked = true
    same(world.desk.lockIfAway(), true)
    same(world.desk.isUnlocked, false)
    same(world.desk.lockIfAway(), false)
    world.sight.isScreenLocked = false
    same(await world.why(look), .notUnlocked)
    same(world.shown, [["Firefox"], []])
}

await test("one look needs the user's password, a permission of the system's and a yes to that app") {
    let world = World()
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    same(await world.why(look), .notUnlocked)
    same(await world.why(#"{"id":3,"do":"allow","app":"Firefox"}"#), .notUnlocked)
    _ = await world.ask(#"{"id":2,"do":"unlock","code":"417"}"#)
    same(await world.why(look), .notAllowed)
    _ = await world.ask(#"{"id":3,"do":"allow","app":"Notes"}"#)
    same(await world.why(look), .notAllowed)
    _ = await world.ask(#"{"id":3,"do":"allow","app":"Firefox"}"#)
    world.sight.mayRecord = false
    same(await world.why(look), .noPermission)
    same(world.sight.looked, [])
    world.sight.mayRecord = true
    let seen = await world.ask(look)
    same([seen.width, seen.height, seen.body.count], [2, 1, 8])
    same(world.sight.looked, ["1"])
}

await test("the password is asked once, and not again and again after a no") {
    let world = World()
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    world.key.says = false
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), .notUnlocked)
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), .often)
    world.now += 31
    world.key.says = true
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), nil)
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), nil)
    same(world.key.asked, 2)
}

await test("without the permission the password is not asked: it would be of no use") {
    let world = World()
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    world.sight.mayRecord = false
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), .noPermission)
    same(await world.why(#"{"id":2,"do":"ask-permission"}"#), nil)
    same([world.key.asked, world.sight.asked], [0, 1])
}

await test("a yes lasts ten minutes, and asking again does not make it longer") {
    let world = World()
    await world.open()
    world.now += 599
    _ = await world.ask(#"{"id":3,"do":"allow","app":"Firefox"}"#)
    same(await world.why(look), nil)
    world.now += 2
    same(await world.why(look), .notAllowed)
    same(world.shown, [["Firefox"]])
    world.desk.forgetOld()
    same(world.shown, [["Firefox"], []])
}

await test("a yes to an app is none to the display, which has a yes of its own and holds for each app") {
    let world = World()
    await world.open()
    same(await world.why(lookAtDisplay), .notAllowed)
    _ = await world.ask(#"{"id":3,"do":"allow","display":true}"#)
    same(await world.why(lookAtDisplay), nil)
    same(await world.why(#"{"id":9,"do":"look","window":"2"}"#), nil)
}

await test("nothing is looked at with a password manager on the screen, a locked screen, or in Axiboard") {
    let world = World()
    await world.open()
    _ = await world.ask(#"{"id":3,"do":"allow","display":true}"#)
    same(await world.why(#"{"id":9,"do":"look","window":"3"}"#), .ours)
    same(await world.why(#"{"id":9,"do":"look","window":"8"}"#), .gone)
    world.sight.shown.append(window("4", "Accesso Portachiavi", bundle: "com.apple.keychainaccess"))
    same(await world.why(look), .isPrivate)
    same(await world.why(lookAtDisplay), .isPrivate)
    world.sight.shown.removeLast()
    world.sight.isScreenLocked = true
    same(await world.why(look), .screenLocked)
    same(world.sight.looked, [])
}

await test("a picture is thrown away when something changed while it was taken") {
    let world = World()
    await world.open()
    world.sight.meanwhile = { world.sight.shown.append(window("4", "1Password")) }
    same(await world.why(look), .isPrivate)
    world.sight.shown.removeLast()
    world.sight.meanwhile = { world.desk.stop() }
    let stopped = await world.ask(look)
    same(stopped.why, .notAllowed)
    same(stopped.body.count, 0)
}

await test("thirty pictures a minute, and no more") {
    let world = World()
    await world.open()
    for _ in 1...30 { same(await world.why(look), nil) }
    same(await world.why(look), .often)
    world.now += 61
    same(await world.why(look), nil)
}

await test("a stop takes back every yes, and the lock of the screen the password too") {
    let world = World()
    await world.open()
    world.desk.stop()
    same(await world.why(look), .notAllowed)
    same(world.key.cancelled, 1)
    world.desk.lock()
    same(await world.why(look), .notUnlocked)
    same(world.shown, [["Firefox"], []])
}

await test("a password that comes after a stop unlocks nothing") {
    let world = World()
    _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
    world.key.meanwhile = { world.desk.stop() }
    same(await world.why(#"{"id":2,"do":"unlock","code":"417"}"#), .notUnlocked)
    same(await world.why(look), .notUnlocked)
}

await test("a password manager is known by its name, by its id, which no language changes, or by its page") {
    let isPrivate = { (app: String, title: String?, bundle: String?) in lists.has(window("1", app, title: title, bundle: bundle)) }
    same(isPrivate("1Password 7", nil, nil), true)
    same(isPrivate("Password", nil, "com.apple.Passwords"), true)
    same(isPrivate("Safari", "Google Password Manager", nil), true)
    same(isPrivate("Safari", nil, "com.apple.Safari"), false)
    same(isPrivate("Safari", "Contraseñas — Navegador", nil), true)
    same(isPrivate("Safari", "Passwords and other stories", nil), false)
    same(isPrivate("", "Passwords", nil), true)
    same(isPrivate("", "Notes", nil), false)
    same(isPrivate("Notes", "Google Password Manager", nil), false)
    same(isPrivate("My passwords list", nil, nil), false)
}

await test("the letters of a name are those the app keeps of it, which the list is written in") {
    same(letters(of: "Google Adgangs\u{ad}ko\u{ad}de-administrator"), "googleadgangskodeadministrator")
    same(letters(of: "เครื่องมือจัดการรหัสผ่าน"), "เครองมอจดการรหสผาน")
    same(letters(of: "Şifre Yöneticisi"), "şifreyöneticisi")
}

await testHands()
await testPhones()

print(failed == 0 ? "all passed" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
