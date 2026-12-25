// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The limits of the hands, tried with a mouse and a keyboard that are made up:
// nothing here moves anything.

import Foundation

/// The lists of the app itself: src/main/hands, whose place the test is started with.
func list<List: Decodable>(_ name: String) -> List {
    try! JSONDecoder().decode(List.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(name)))
}
@MainActor let limits = Limits(never: list("never-apps.json"), privateApps: list("../screen/private-apps.json"), keys: list("allowed-keys.json"))

func part(_ id: String, _ app: String, title: String? = nil, bundle: String? = nil, pid: Int32 = 50, isPlain: Bool = true) -> ScreenWindow {
    ScreenWindow(id: id, app: app, bundle: bundle, title: title, pid: pid, area: place, isPlain: isPlain)
}
let numbers = part("1", "Numbers")
let mail = part("2", "Mail")

@MainActor final class FakeTouch: Touch {
    var mayAct = true
    var asked = 0
    /// All that was done, in words.
    var log: [String] = []
    var at: (Place) -> ScreenWindow? = { _ in numbers }
    var inFront: ScreenWindow? = numbers
    var developers: Set<String> = []
    var pointer = Place(x: 0, y: 0)
    var mayWatch = true
    var isWatching = false
    var theirs = 0
    var isHeld = false
    var isSecret = false
    var isSilent = false
    var isComposing = false
    var codes: [String: UInt16] = ["c": 8, "enter": 36, "escape": 53]
    var found: Found? = Found(thing: Thing(name: "Send", role: "button", isPassword: false), window: "1", pid: 50)
    /// What is at each place, when it is not the same everywhere.
    var foundAt: ((Place?) -> Found?)?
    var copies = 5
    /// What is down, and how many times the system does not hear that it goes up.
    var pressed: Pressed?
    var loses = 0
    /// How many times something is still down of a program that died.
    var lefts = 0
    /// What happens after something was done, and as time goes by.
    var onDo: (String) -> Void = { _ in }
    var waits: (TimeInterval) -> Void = { _ in }

    private func did(_ what: String) { log.append(what); onDo(what) }
    private func text(_ at: Place) -> String { "\(Int(at.x)),\(Int(at.y))" }

    func askToAct() { asked += 1 }
    func under(_ at: Place) -> ScreenWindow? { self.at(at) }
    func front() -> ScreenWindow? { inFront }
    func canRunCommands(_ window: ScreenWindow) -> Bool { developers.contains(window.app) }
    func raise(_ window: ScreenWindow) { did("raise \(window.id)") }
    func isOnDisplay(_ at: Place) -> Bool { (0..<2000).contains(at.x) && (0..<1000).contains(at.y) }
    func watch() -> Bool { isWatching = mayWatch; return mayWatch }
    func unwatch() { isWatching = false }
    func touches() -> Int { defer { theirs = 0 }; return theirs }
    func move(to at: Place, holding button: Button?) { pointer = at; did("\(button == nil ? "to" : "drag to") \(text(at))") }
    private func goes(_ what: Pressed, _ isDown: Bool) {
        if isDown { pressed = what } else if loses > 0 { loses -= 1 } else { pressed = nil }
    }
    func isDown(_ what: Pressed) -> Bool { pressed == what }
    func press(_ button: Button, _ isDown: Bool, at: Place, time: Int) { goes(.button(button), isDown); pointer = at; did("\(button.rawValue) \(isDown ? "down" : "up") \(text(at))\(time > 1 ? " again" : "")") }
    func turn(down: Bool, at: Place) { did("wheel \(down ? "down" : "up") \(text(at))") }
    func code(of key: String, with held: [Modifier]) -> UInt16? { codes[key] }
    func key(_ code: UInt16, _ isDown: Bool, with held: [Modifier]) { goes(.key(code), isDown); did("\((held.map(\.rawValue) + [String(code)]).joined(separator: "+")) \(isDown ? "down" : "up")") }
    func letter(_ letter: Character) { did("\"\(letter)\"") }
    func thing(at place: Place?) async -> Found? { onDo("look"); return foundAt.map { $0(place) } ?? found }
    func letGoOfAll() -> Bool { did("let go"); defer { lefts -= 1 }; return lefts <= 0 }
}

extension World {
    /// Unlocked for the hands, which may use Numbers.
    func begin(_ apps: String = #"["Numbers"]"#, seconds: Int = 60) async {
        _ = await ask(#"{"id":1,"do":"hello","version":1}"#)
        _ = await ask(#"{"id":2,"do":"unlock-hands","code":"417"}"#)
        same(await why(#"{"id":3,"do":"begin","apps":\#(apps),"seconds":\#(seconds)}"#), nil)
    }
    func act(_ act: String, id: String = "1", app: String = "Numbers") async -> Outcome? {
        await ask(#"{"id":4,"do":"act","act":\#(act),"on":{"id":"\#(id)","app":"\#(app)"}}"#).act
    }
}

/// A window of the one program that has keys of its own.
func finder(_ bundle: String? = "com.apple.finder") -> ScreenWindow { part("1", "Finder", bundle: bundle) }
let moving = pressing("v", #""main","alt""#)

func ended(_ why: Why, _ did: Int = 0, app: String? = nil, never: WhyNever? = nil) -> Outcome { Outcome(done: false, why: why, did: did, app: app, never: never) }

let click = #"{"act":"click","at":{"x":10,"y":20},"button":"left","times":1}"#
let drag = #"{"act":"drag","from":{"x":0,"y":0},"to":{"x":140,"y":0}}"#
func typing(_ text: String) -> String { #"{"act":"type","text":"\#(text)"}"# }
func pressing(_ key: String, _ held: String = "") -> String { #"{"act":"keys","keys":{"with":[\#(held)],"key":"\#(key)"}}"# }

@MainActor func testHands() async {
    await testWhoHasHands()
    await testWhoMayBegin()
    await testActs()
    await testKeysOfOneProgram()
    await testTheDesktop()
    await testWhatEndsAnAct()
    await testLettingGo()
    await testWhatIsNeverTouched()
    await testWhatIsTold()
}

/// Once they were tried on a real Mac, every one of these has them.
@MainActor private func testWhoHasHands() async {
    await test("only a test package has hands, until they were tried on a real Mac") {
        same(["com.axiumine.axiboard.test.screen", "com.axiumine.axiboard.screen", "com.axiumine.axiboard.contest.screen", "test.screen", "", nil].map(hasHands), [true, false, false, false, false, false])
    }

    await test("without hands nothing asks for the permission, opens the question or begins, and the screen is seen as before") {
        let world = World()
        world.hasHands = false
        world.touch.mayAct = false
        same(await world.ask(#"{"id":1,"do":"hello","version":1}"#).can, ["see"])
        let begin = #"{"id":3,"do":"begin","apps":["Numbers"],"seconds":60}"#
        for ask in [#"{"id":2,"do":"ask-to-act"}"#, #"{"id":2,"do":"unlock-hands","code":"417"}"#, begin, #"{"id":2,"do":"let-go"}"#] { same(await world.why(ask), .unknown) }
        same([world.touch.asked, world.key.asked], [0, 0])
        // Not even where macOS lets it, and the user unlocked the rest.
        world.touch.mayAct = true
        await world.open()
        for ask in [#"{"id":2,"do":"unlock-hands","code":"417"}"#, begin] { same(await world.why(ask), .unknown) }
        same(await world.act(click), nil)
        same(world.touch.log, [])
        same(world.key.forHands, [false])
        same(await world.why(look), nil)
    }
}

@MainActor private func testWhoMayBegin() async {
    await test("to see the screen is no yes to use it: the hands are unlocked by a question that says so") {
        let world = World()
        await world.open()
        let begin = #"{"id":3,"do":"begin","apps":["Numbers"],"seconds":60}"#
        same(await world.why(begin), .notUnlocked)
        same(await world.why(#"{"id":2,"do":"unlock-hands","code":"418"}"#), nil)
        same(await world.why(#"{"id":2,"do":"unlock-hands","code":"419"}"#), nil)
        same(world.key.forHands, [false, true])
        same(await world.why(begin), nil)
        // And the one of the hands is enough to see.
        let other = World()
        await other.begin()
        same(await other.why(#"{"id":2,"do":"unlock","code":"418"}"#), nil)
        same(other.key.asked, 1)
    }

    await test("a no, a stop meanwhile, or a Mac that does not let it, unlock nothing") {
        for spoil in [{ $0.key.says = false }, { world in world.key.meanwhile = { world.desk.stop() } }, { $0.touch.mayAct = false }] as [(World) -> Void] {
            let world = World()
            _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
            spoil(world)
            same(await world.ask(#"{"id":2,"do":"unlock-hands","code":"417"}"#).ok, false)
            world.touch.mayAct = true
            same(await world.why(#"{"id":3,"do":"begin","apps":["Numbers"],"seconds":60}"#), .notUnlocked)
        }
    }

    await test("the system is asked for the permission only when it is not there, and never by itself") {
        let world = World()
        world.touch.mayAct = false
        _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
        same(await world.why(#"{"id":2,"do":"unlock-hands","code":"417"}"#), .noAccessibility)
        same(world.touch.asked, 0)
        same(await world.why(#"{"id":2,"do":"ask-to-act"}"#), nil)
        world.touch.mayAct = true
        _ = await world.ask(#"{"id":2,"do":"ask-to-act"}"#)
        same(world.touch.asked, 1)
    }

    await test("a permit is for programs that have a name and may be used, and is of no use without one who watches") {
        let world = World()
        await world.begin()
        for (apps, why) in [("[]", .unknown), (#"["Numbers",""]"#, .unknown), (#"["Numbers","Terminal"]"#, .notAllowed), (#"["Axiboard"]"#, .notAllowed), (#"["1Password"]"#, .notAllowed)] as [(String, Refusal)] {
            same(await world.why(#"{"id":3,"do":"begin","apps":\#(apps),"seconds":60}"#), why)
        }
        same(await world.why(#"{"id":3,"do":"begin","apps":["Numbers"],"seconds":0}"#), .unknown)
        world.touch.mayWatch = false
        same(await world.why(#"{"id":3,"do":"begin","apps":["Mail"],"seconds":60}"#), .failed)
        world.sight.isScreenLocked = true
        same(await world.why(#"{"id":3,"do":"begin","apps":["Mail"],"seconds":60}"#), .screenLocked)
        same(await World().why(#"{"id":3,"do":"begin","apps":["Mail"],"seconds":60}"#), .version)
    }

    await test("a permit lasts as long as it says, and never longer than fifteen minutes; the sign says so") {
        for (seconds, most) in [(60, 60.0), (100_000, 900.0)] {
            let world = World()
            await world.begin(seconds: seconds)
            same(world.used, [["Numbers"]])
            world.now += most - 1
            same(await world.act(click), Outcome())
            world.now += 1
            same(await world.act(click), ended(.stopped))
            world.hands.look()
            same(world.used, [["Numbers"], []])
            same(world.touch.isWatching, false)
        }
    }

    await test("an end takes the permit back, and the lock the yes of the user too") {
        let world = World()
        await world.begin()
        _ = await world.ask(#"{"id":5,"do":"end"}"#)
        same(await world.act(click), ended(.stopped))
        same(world.touch.isWatching, false)
        same(await world.why(#"{"id":3,"do":"begin","apps":["Numbers"],"seconds":60}"#), nil)
        // A stop that waits for its turn is not for a permit that came after it.
        _ = await world.ask(#"{"id":5,"do":"stop"}"#)
        same(await world.act(click), Outcome())
        world.desk.lock()
        same(await world.why(#"{"id":3,"do":"begin","apps":["Numbers"],"seconds":60}"#), .notUnlocked)
        same(world.touch.log.count, 3)
    }

    await test("while the hands have a permit more pictures may be taken") {
        let world = World()
        await world.open()
        await world.begin()
        for _ in 0..<Desk.mostPicturesForHands { same(await world.why(look), nil) }
        same(await world.why(look), .often)
        world.now += 61
        world.hands.end()
        for _ in 0..<Desk.mostPictures { same(await world.why(look), nil) }
        same(await world.why(look), .often)
    }
}

@MainActor private func testActs() async {
    await test("a click goes to its place, and a double one says that it is") {
        let world = World()
        await world.begin()
        same(await world.act(click), Outcome())
        same(world.touch.log, ["to 10,20", "left down 10,20", "left up 10,20"])
        world.touch.log = []
        same(await world.act(#"{"act":"click","at":{"x":1,"y":2},"button":"right","times":2}"#), Outcome())
        same(world.touch.log, ["to 1,2", "right down 1,2", "right up 1,2", "right down 1,2 again", "right up 1,2 again"])
    }

    await test("a drag goes there step by step, and the wheel turns a notch at a time") {
        let world = World()
        await world.begin()
        same(await world.act(drag), Outcome())
        same(world.touch.log.count, 17)
        same(Array(world.touch.log.prefix(3)), ["to 0,0", "left down 0,0", "drag to 10,0"])
        same(Array(world.touch.log.suffix(2)), ["drag to 140,0", "left up 140,0"])
        world.touch.log = []
        same(await world.act(#"{"act":"scroll","at":{"x":5,"y":5},"by":-2}"#), Outcome())
        same(world.touch.log, ["to 5,5", "wheel up 5,5", "wheel up 5,5"])
    }

    await test("a text goes letter by letter, and a key with what is held under it") {
        let world = World()
        await world.begin()
        same(await world.act(typing("Perché 👩‍👧")), Outcome())
        same(world.touch.log, ["\"P\"", "\"e\"", "\"r\"", "\"c\"", "\"h\"", "\"é\"", "\" \"", "\"👩‍👧\""])
        world.touch.log = []
        same(await world.act(pressing("c", #""main""#)), Outcome())
        same(await world.act(pressing("enter")), Outcome())
        same(world.touch.log, ["main+8 down", "main+8 up", "36 down", "36 up"])
        same(await world.act(pressing("v", #""main""#)), ended(.failed))
        for seen in ["👩‍❤️‍💋‍👨", "👍🏽", "1️⃣", "❤️", "🇮🇹", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "©️ x", "日本語 العربية"] { same(await world.act(typing(seen)), Outcome()) }
    }

    await test("what may not be pressed or typed is refused here too, whoever asks") {
        let world = World()
        await world.begin()
        let acts = [
            pressing("space", #""main""#), pressing("tab", #""main""#), pressing("q", #""main""#), pressing("c"), pressing("c", #""main","main""#), pressing("escape", #""main","alt""#),
            typing("a\u{200b}b"), typing("a\u{ad}b"), typing("a\u{fe0f}"), typing("1\u{fe0f}"), typing("👩\u{200d}"), typing("\u{200d}👩"), typing("🏴\u{e0067}\u{e0062}\u{e007f}"), typing("a\u{3164}"),
            typing(""), typing(#"a\n"#), typing(#"a\u001b"#), typing(#"a\u202eb"#), typing(#"a\u2028"#), typing(String(repeating: "a", count: 501)),
            #"{"act":"scroll","at":{"x":5,"y":5},"by":0}"#, #"{"act":"scroll","at":{"x":5,"y":5},"by":11}"#, #"{"act":"click","at":{"x":5,"y":5},"button":"left","times":3}"#,
        ]
        for act in acts { same(await world.act(act), ended(.failed)) }
        for act in [#"{"act":"run"}"#, #"{"act":"click"}"#, pressing("c", #""ctrl""#)] { same(await world.act(act), nil) }
        same(world.touch.log, [])
    }
}

@MainActor private func testKeysOfOneProgram() async {
    await test("what moves the files that were copied is pressed in Finder alone, by the id of its program") {
        let world = World()
        world.touch.codes["v"] = 9
        world.touch.inFront = finder()
        await world.begin(#"["Finder","Numbers"]"#)
        same(await world.act(moving, app: "Finder"), Outcome())
        same(world.touch.log, ["main+alt+9 down", "main+alt+9 up"])
        world.touch.log = []
        for (window, app) in [(part("1", "Numbers", bundle: "com.apple.Numbers"), "Numbers"), (numbers, "Numbers"), (finder("com.example.finder"), "Finder"), (finder("Finder"), "Finder"), (finder(nil), "Finder")] {
            world.touch.inFront = window
            same(await world.act(moving, app: app), ended(.failed))
        }
        same(world.touch.log, [])
        // Of the others it has no more than any program.
        world.touch.inFront = finder()
        world.touch.codes["delete"] = 117
        for act in [pressing("c", #""main","alt""#), pressing("v", #""alt""#), pressing("v", #""main","shift","alt""#), pressing("delete", #""main""#)] { same(await world.act(act, app: "Finder"), ended(.failed)) }
        same(world.touch.log, [])
        same(await world.act(pressing("c", #""main""#), app: "Finder"), Outcome())
    }

    await test("it is asked of the window that has the keys right before they are pressed") {
        let world = World()
        world.touch.codes["v"] = 9
        world.touch.inFront = finder()
        await world.begin(#"["Finder"]"#)
        world.touch.isHeld = true
        // Another one comes to the front while it waits.
        world.touch.waits = { _ in
            world.touch.isHeld = false
            world.touch.inFront = finder("com.example.finder")
        }
        same(await world.act(moving, app: "Finder"), ended(.failed))
        same(world.touch.log, [])
    }

    await test("the keys of a program of another system are none of a Mac") {
        let lists = #"{"anywhere":{"main":["c"]},"only":[{"system":"win32","program":"com.apple.finder","keys":{"main+alt":["v"]}}]}"#
        let keys = try JSONDecoder().decode(AllowedKeys.self, from: Data(lists.utf8))
        same(keys.has("v", with: [.main, .alt], in: "com.apple.finder"), false)
        same(keys.has("c", with: [.main], in: nil), true)
    }
}

@MainActor private func testTheDesktop() async {
    /// Where the icons are: the Finder has it behind every window.
    let desktop = ScreenWindow(id: "9", app: "Finder", bundle: "com.apple.finder", title: nil, pid: 50, area: place, isPlain: false, isBehind: true)

    await test("the desktop of the Finder is no menu of its windows: only who looked at it itself may use it") {
        let world = World()
        world.touch.at = { _ in desktop }
        world.touch.inFront = desktop
        await world.begin(#"["Finder"]"#)
        for act in [click, drag, typing("a"), pressing("enter")] { same(await world.act(act, app: "Finder"), ended(.other, app: "Finder")) }
        same(world.touch.log, [])
        same(await world.act(click, id: "9", app: "Finder"), Outcome())
    }

    await test("what is dragged out of a window of the Finder is not dropped on its desktop") {
        let world = World()
        world.touch.at = { $0.x < 70 ? finder() : desktop }
        world.touch.inFront = finder()
        await world.begin(#"["Finder"]"#)
        same(await world.act(drag, app: "Finder")?.why, .other)
        same(world.touch.log.last { $0.contains("up") }, "left up 0,0")
    }

    await test("the app is told that it is no menu") {
        let world = World()
        world.touch.at = { _ in desktop }
        await world.begin(#"["Finder"]"#)
        same(String(decoding: await world.ask(#"{"id":2,"do":"under","at":{"x":1,"y":2}}"#).head, as: UTF8.self), #"{"id":2,"ok":true,"target":{"app":"Finder","bundle":"com.apple.finder","id":"9","isMenu":false,"pid":50}}"#)
    }
}

@MainActor private func testWhatEndsAnAct() async {
    await test("whose the window is is asked before each thing") {
        for (act, did) in [(click, 0), (drag, 0), (#"{"act":"scroll","at":{"x":5,"y":5},"by":2}"#, 0), (typing("ab"), 0), (pressing("enter"), 0)] {
            let world = World()
            await world.begin()
            (world.touch.at, world.touch.inFront) = ({ _ in mail }, mail)
            same(await world.act(act), ended(.other, did, app: "Mail"))
            (world.touch.at, world.touch.inFront) = ({ _ in nil }, nil)
            same(await world.act(act), ended(.other, did))
            (world.touch.at, world.touch.inFront) = ({ _ in part("9", "Numbers") }, part("9", "Numbers"))
            same(await world.act(act), ended(.other, did, app: "Numbers"))
            same(world.touch.log, [])
            let menu = part("9", "Numbers", isPlain: false)
            (world.touch.at, world.touch.inFront) = ({ _ in menu }, menu)
            same(await world.act(act), Outcome())
        }
    }

    await test("a window that comes in the way in the middle of it ends it there") {
        let world = World()
        await world.begin()
        world.touch.onDo = { if $0 == "\"b\"" { world.touch.inFront = mail } }
        same(await world.act(typing("abc")), ended(.other, 2, app: "Mail"))
        world.touch.onDo = { if $0.hasPrefix("to") { world.touch.at = { _ in mail } } }
        same(await world.act(click), ended(.other, 0, app: "Mail"))
        same(await world.act(click, id: "2", app: "Mail"), ended(.other, 0, app: "Mail"))
    }

    await test("a place outside every display is refused, and not moved to an edge") {
        let world = World()
        await world.begin()
        same(await world.act(#"{"act":"click","at":{"x":-1,"y":20},"button":"left","times":1}"#), ended(.other))
        same(world.touch.log, [])
    }

    await test("nothing is typed or pressed while a password is, nor typed through an input method") {
        let world = World()
        await world.begin()
        world.touch.isSecret = true
        same(await world.act(typing("a")), ended(.never, app: "Numbers", never: .asks))
        same(await world.act(pressing("enter")), ended(.never, app: "Numbers", never: .asks))
        same(world.touch.log, [])
        world.touch.isSecret = false
        world.touch.isComposing = true
        same(await world.act(typing("a")), ended(.composing))
        same(await world.act(pressing("enter")), Outcome())
    }

    await test("nothing is typed or pressed while what has the keys does not say what it is: it may be a field for a password") {
        let world = World()
        await world.begin()
        world.touch.isSilent = true
        same(await world.act(typing("a")), ended(.silent, app: "Numbers"))
        same(await world.act(pressing("enter")), ended(.silent, app: "Numbers"))
        same(world.touch.log, [])
        same(await world.act(click), Outcome())
        world.touch.isSilent = false
        same(await world.act(typing("a")), Outcome())
    }

    await test("a field for a password is one, whether or not something else is silent") {
        let world = World()
        await world.begin()
        (world.touch.isSilent, world.touch.isSecret) = (true, true)
        same(await world.act(typing("a")), ended(.never, app: "Numbers", never: .asks))
    }

    await test("a place where a password is written is not clicked, nor dragged from or to, but the wheel turns over it") {
        let password = Found(thing: Thing(name: "Password", role: "textfield", isPassword: true), window: "1", pid: 50)
        for isThere in [{ $0?.x == 0 }, { $0?.x == 140 }] as [(Place?) -> Bool] {
            let world = World()
            await world.begin()
            world.touch.foundAt = { isThere($0) ? password : nil }
            same(await world.act(drag), ended(.never, app: "Numbers", never: .asks))
            same(world.touch.log, ["to 0,0"])
            same(await world.act(click), Outcome())
        }
        let world = World()
        await world.begin()
        world.touch.found = password
        same(await world.act(click), ended(.never, app: "Numbers", never: .asks))
        same(world.touch.log, ["to 10,20"])
        same(await world.act(#"{"act":"scroll","at":{"x":5,"y":5},"by":1}"#), Outcome())
    }

    await test("an act that was on its way when somebody came to the mouse is not begun, and a moment later it is") {
        let world = World()
        await world.begin()
        world.touch.theirs = 1
        world.hands.look()
        same(await world.act(click), ended(.user))
        // Also when that was too soon after the last time to be told.
        world.now += 0.05
        world.touch.theirs = 1
        world.hands.look()
        same(world.touched, 1)
        world.now += 0.28
        same(await world.act(click), ended(.user))
        same(world.touch.log, [])
        world.now += 0.03
        same(await world.act(click), Outcome())
        // What came before a permit nobody asked for.
        world.now += 1
        world.touch.theirs = 1
        world.hands.look()
        await world.begin()
        same(await world.act(click), Outcome())
    }

    await test("somebody at the mouse, a stop, the lock, the time: each ends it, and says how far it came") {
        let ends: [((World) -> Void, Why)] = [
            ({ $0.touch.theirs = 1 }, .user), ({ $0.hands.end() }, .stopped), ({ $0.sight.isScreenLocked = true }, .stopped), ({ $0.now += 61 }, .stopped), ({ $0.now += 31 }, .failed),
        ]
        for (end, why) in ends {
            let world = World()
            await world.begin()
            world.touch.onDo = { if $0 == "\"b\"" { end(world) } }
            same(await world.act(typing("abcd")), ended(why, 2))
        }
    }

    await test("an act that is asked for before an end does not begin after it, also when a new permit is there by then") {
        let world = World()
        await world.begin()
        let going = world.hands.start(.type("abc"), on: On(id: "1", app: "Numbers"))
        world.hands.end()
        try world.hands.begin(apps: ["Numbers"], seconds: 60)
        same(await going.value, ended(.stopped))
        let first = world.hands.start(.type("abc"), on: On(id: "1", app: "Numbers"))
        do {
            try world.hands.begin(apps: ["Numbers"], seconds: 60)
            same("begun", "refused")
        } catch { same(error as? Refusal, .failed) }
        same(await world.act(click), ended(.failed))
        same(await first.value, Outcome())
    }

    await test("after an end the next act waits until the one before is over, and does not take its place") {
        let world = World()
        await world.begin()
        var next: Task<Outcome, Never>?
        world.touch.onDo = { what in
            guard what == "left down 0,0" else { return }
            world.hands.end()
            same((try? world.hands.begin(apps: ["Numbers"], seconds: 60)) != nil, true)
            next = world.hands.start(.type("a"), on: On(id: "1", app: "Numbers"))
        }
        same(await world.act(drag), ended(.stopped, 1))
        same(await next?.value, Outcome())
        same(world.touch.log, ["to 0,0", "left down 0,0", "left up 0,0", "\"a\""])
        world.touch.theirs = 1
        world.hands.look()
        same(world.touched, 1)
    }

    await test("an act that waits as it is ended comes to its end before the next one, which is one at a time too") {
        let world = World()
        await world.begin()
        var next: Task<Outcome, Never>?
        var third: Task<Outcome, Never>?
        world.touch.waits = { _ in
            guard next == nil, world.touch.log.last == "left down 0,0" else { return }
            world.hands.end()
            try? world.hands.begin(apps: ["Numbers"], seconds: 60)
            next = world.hands.start(.type("ab"), on: On(id: "1", app: "Numbers"))
        }
        // As the one before is over the next has not begun, or has only begun: it is still the one that is going.
        world.touch.onDo = { if $0 == "\"a\"" { third = world.hands.start(.type("c"), on: On(id: "1", app: "Numbers")) } }
        same(await world.act(drag), ended(.stopped, 1))
        same(await next?.value, Outcome())
        same(await third?.value, ended(.failed))
        same(world.touch.log, ["to 0,0", "left down 0,0", "left up 0,0", "\"a\"", "\"b\""])
    }

    await test("the wheel turns what is under the mouse, so the mouse has to be there") {
        let world = World()
        await world.begin()
        world.touch.onDo = { if $0 == "wheel down 5,5" { world.touch.pointer = Place(x: 900, y: 5) } }
        same(await world.act(#"{"act":"scroll","at":{"x":5,"y":5},"by":3}"#), ended(.other, 1))
    }

    await test("what the user holds down is waited for, and then it is theirs") {
        let world = World()
        await world.begin()
        world.touch.isHeld = true
        same(await world.act(click), ended(.user))
        world.touch.waits = { _ in world.touch.isHeld = false }
        world.touch.isHeld = true
        same(await world.act(click), Outcome())
    }
}

@MainActor private func testLettingGo() async {
    await test("however it ends nothing stays down, and nothing is dropped where the user took the mouse") {
        let ends: [((World) -> Void, Why)] = [
            ({ $0.touch.theirs = 1 }, .user), ({ $0.hands.end() }, .stopped), ({ $0.desk.lock() }, .stopped), ({ $0.touch.isWatching = false; $0.now += 31 }, .failed),
        ]
        for (end, why) in ends {
            let world = World()
            await world.begin()
            let take = { (what: String) in
                guard what == "drag to 50,0" else { return }
                world.touch.pointer = Place(x: 900, y: 900)
                end(world)
            }
            world.touch.onDo = take
            same(await world.act(drag), ended(why, 1))
            same(Array(world.touch.log.suffix(3)), ["drag to 50,0", "left up 0,0", "to 900,900"])
        }
    }

    await test("where it was taken another window may be now: then it is the last place that is still that window's, or where the mouse is, given up with Escape first") {
        for (isIts, last) in [({ $0 == 40 }, ["left up 40,0", "to 900,900"]), ({ _ in false }, ["53 down", "53 up", "left up 900,900"])] as [((Double) -> Bool, [String])] {
            let world = World()
            await world.begin()
            world.touch.onDo = { what in
                guard what == "drag to 40,0" else { return }
                world.touch.pointer = Place(x: 900, y: 900)
                world.touch.at = { isIts($0.x) ? numbers : mail }
            }
            same(await world.act(drag), ended(.other, 1, app: "Mail"))
            same(Array(world.touch.log.suffix(last.count)), last)
        }
    }

    await test("Escape is pressed only when that window would hear it") {
        for spoil in [{ $0.touch.inFront = mail }, { $0.touch.inFront = nil }, { $0.touch.isSecret = true }, { $0.touch.isSilent = true }, { $0.sight.isScreenLocked = true }] as [(World) -> Void] {
            let world = World()
            await world.begin()
            world.touch.onDo = { what in
                guard what == "drag to 40,0" else { return }
                world.touch.at = { _ in mail }
                spoil(world)
            }
            same(await world.act(drag)?.done, false)
            same(Array(world.touch.log.suffix(2)), ["drag to 40,0", "left up 40,0"])
        }
    }

    await test("a click and a key that are cut short go up too, once") {
        let world = World()
        await world.begin()
        world.touch.onDo = { if $0 == "left down 10,20" || $0 == "36 down" { world.touch.theirs = 1 } }
        same(await world.act(click), ended(.user, 1))
        world.now += 1
        same(await world.act(pressing("enter")), ended(.user, 1))
        same(world.touch.log, ["to 10,20", "left down 10,20", "left up 10,20", "36 down", "36 up"])
    }

    await test("what a program that died left down is let go of without a permit, once, and as the first thing") {
        let world = World()
        _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
        same(await world.why(#"{"id":2,"do":"let-go"}"#), nil)
        same(await world.why(#"{"id":2,"do":"let-go"}"#), .notAllowed)
        same(world.touch.log, ["let go"])
        let other = World()
        _ = await other.ask(#"{"id":1,"do":"hello","version":1}"#)
        same(await other.why(#"{"id":2,"do":"copies"}"#), nil)
        same(await other.why(#"{"id":2,"do":"let-go"}"#), .notAllowed)
        // Greeted by the one that answers at once, before the other has its turn.
        let prompt = World()
        prompt.desk.greet(2)
        same(await prompt.why(#"{"id":2,"do":"let-go"}"#), .version)
        prompt.desk.greet(1)
        same(await prompt.why(#"{"id":2,"do":"let-go"}"#), nil)
        // The app has to know when it could not: something is down that the user has to press themselves.
        let without = World()
        without.touch.mayAct = false
        _ = await without.ask(#"{"id":1,"do":"hello","version":1}"#)
        same(await without.why(#"{"id":2,"do":"let-go"}"#), .noAccessibility)
        same(other.touch.log + without.touch.log, [])
        for (lefts, why) in [(3, nil), (1000, .failed)] as [(Int, Refusal?)] {
            let slow = World()
            slow.touch.lefts = lefts
            _ = await slow.ask(#"{"id":1,"do":"hello","version":1}"#)
            same(await slow.why(#"{"id":2,"do":"let-go"}"#), why)
        }
    }

    await test("what the system did not hear go up is let go of again, and an act is done only then") {
        for act in [click, pressing("enter")] {
            let world = World()
            await world.begin()
            world.touch.loses = 1
            same(await world.act(act), Outcome())
            same(world.touch.pressed, nil)
            world.touch.loses = 1000
            same(await world.act(act), ended(.failed, 1))
            // Nothing else is done with it down, and it is let go of as soon as it can be, also without a permit.
            let before = world.touch.log.filter { !$0.contains("up") }
            same(await world.act(typing("a")), ended(.failed))
            same(world.touch.log.filter { !$0.contains("up") }, before)
            world.hands.end()
            same(world.hands.isHolding, true)
            world.touch.loses = 0
            world.hands.look()
            same(world.hands.isHolding, false)
            same(world.touch.pressed, nil)
            await world.begin()
            same(await world.act(typing("a")), Outcome())
        }
    }

    await test("a button that goes up late drops nothing in another window: it waits for its own") {
        let world = World()
        await world.begin()
        world.touch.loses = 1
        world.touch.onDo = { if $0 == "left up 140,0" { world.touch.at = { _ in mail } } }
        same(await world.act(drag), ended(.failed, 1))
        world.hands.look()
        same(world.touch.log.last, "left up 140,0")
        same(world.touch.log.filter { $0.contains("up") }.count, 1)
        world.touch.at = { _ in numbers }
        world.hands.look()
        same(world.touch.log.filter { $0.contains("up") }.count, 2)
        same(world.touch.pressed, nil)
    }

    await test("what was cut short is told as it was, also when it goes up late") {
        let world = World()
        await world.begin()
        world.touch.loses = 1
        world.touch.onDo = { if $0 == "drag to 50,0" { world.touch.theirs = 1 } }
        same(await world.act(drag), ended(.user, 1))
        same(world.touch.pressed, nil)
    }
}

@MainActor private func testWhatIsNeverTouched() async {
    await test("no permit is enough for what is never touched") {
        let windows: [(ScreenWindow, WhyNever)] = [
            (part("1", "Numbers", pid: 7), .ours), (part("1", "Numbers", bundle: "com.apple.Terminal"), .commands), (part("1", "Numbers", bundle: "com.agilebits.onepassword7"), .passwords),
            (part("1", "Numbers", title: "DevTools - example.com"), .commands), (part("1", "Numbers", bundle: "com.apple.systempreferences"), .settings),
        ]
        for (window, why) in windows {
            let world = World()
            await world.begin()
            (world.touch.at, world.touch.inFront) = ({ _ in window }, window)
            for act in [click, typing("a")] { same(await world.act(act), ended(.never, app: "Numbers", never: why)) }
            same(world.touch.log, [])
        }
        let world = World()
        await world.begin()
        world.touch.developers = ["Numbers"]
        same(await world.act(click), ended(.never, app: "Numbers", never: .commands))
    }

    await test("a program is known by its name in any of the languages, with the accents written either way, or by its id") {
        let why = { (app: String, bundle: String?) in limits.never.why(part("1", app, bundle: bundle)) }
        for (app, wanted) in [
            ("Terminal", .commands), ("Terminale", .commands), ("iTerm2", .commands), ("Impostazioni di Sistema", .settings), ("Réglages Système", .settings), ("Re\u{301}glages Syste\u{300}me", .settings),
            ("Accesso Portachiavi", .passwords), ("Passwords", .passwords), ("SecurityAgent", .asks), ("CoreServicesUIAgent", .asks), ("Spotlight", .opens), ("Dock", .opens), ("TeamViewer", .elsewhere), ("", .unknown), ("…", .unknown),
        ] as [(String, WhyNever)] { same(why(app, nil), wanted) }
        same(why("Qualcosa", "com.googlecode.iterm2"), .commands)
        same(why("Qualcosa", "com.apple.dock"), .opens)
        same(why("App", "com.apple.apps.launcher"), .opens)
        same(why("Qualcosa", "com.apple.coreservices.uiagent"), .asks)
        for app in ["Numbers", "Mail", "Safari", "Promemoria", "Cinema"] { same(why(app, "com.example.app"), nil) }
    }

    await test("a program that is for developers, or that opens files to run them, can run commands") {
        same(canRunCommands(["LSApplicationCategoryType": "public.app-category.developer-tools"]), true)
        same(canRunCommands(["CFBundleDocumentTypes": [["CFBundleTypeRole": "Editor"], ["CFBundleTypeRole": "Shell"]]]), true)
        same(canRunCommands(["LSApplicationCategoryType": "public.app-category.productivity", "CFBundleDocumentTypes": [["CFBundleTypeRole": "Editor"]]]), false)
    }
}

/// Whether the system can say which folders are packages, asked of one of its own: it knows a program by itself, and the other kinds from a service, which
/// may not answer where nobody is logged in.
private func knowsPackages() -> Bool {
    let own = URL(fileURLWithPath: "/System/Library/CoreServices/SystemVersion.bundle")
    return (try? own.resourceValues(forKeys: [.isPackageKey]))?.isPackage == true
}

@MainActor private func testWhatIsTold() async {
    await test("a folder is surely one only when it is there, and opens nothing but itself") {
        let files = FileManager.default
        let base = files.temporaryDirectory.appendingPathComponent("axiboard-folders-\(getpid())")
        defer { try? files.removeItem(at: base) }
        for name in ["plain", "with.dot", "Program.app", "Some.bundle"] { try files.createDirectory(at: base.appendingPathComponent(name), withIntermediateDirectories: true) }
        try Data().write(to: base.appendingPathComponent("file"))
        try files.createSymbolicLink(at: base.appendingPathComponent("link"), withDestinationURL: base.appendingPathComponent("plain"))
        let alias = try base.appendingPathComponent("plain").bookmarkData(options: .suitableForBookmarkFile, includingResourceValuesForKeys: nil, relativeTo: nil)
        try URL.writeBookmarkData(alias, to: base.appendingPathComponent("alias"))
        if knowsPackages() { same(isSurelyFolder(base.appendingPathComponent("Some.bundle")), false) } else { skip("a package that is no program is not told as a folder: this Mac does not say which folders are packages") }
        for (name, isFolder) in [("plain", true), ("with.dot", true), ("Program.app", false), ("file", false), ("link", false), ("alias", false), ("gone", false)] {
            same(isSurelyFolder(base.appendingPathComponent(name)), isFolder)
        }
        same(isSurelyFolder(URL(string: "https://example.com/plain/")!), false)
    }

    await test("only what is surely a folder is told as one, and never where it is") {
        let world = World()
        await world.begin()
        for (isFolder, told) in [(true, #"{"id":2,"ok":true,"thing":{"isFolder":true,"isPassword":false,"name":"Bills","role":"image"}}"#), (nil, #"{"id":2,"ok":true,"thing":{"isPassword":false,"name":"Bills","role":"image"}}"#)] as [(Bool?, String)] {
            world.touch.found = Found(thing: Thing(name: "Bills", role: "image", isPassword: false, isFolder: isFolder), window: "1", pid: 50)
            same(String(decoding: await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).head, as: UTF8.self), told)
        }
    }

    await test("whose a window is is told without its title, and what is there only of what may be used") {
        let world = World()
        _ = await world.ask(#"{"id":1,"do":"hello","version":1}"#)
        world.touch.at = { _ in part("4", "Numbers", title: "Salaries", bundle: "com.apple.Numbers", isPlain: false) }
        let head = String(decoding: await world.ask(#"{"id":2,"do":"under","at":{"x":1,"y":2}}"#).head, as: UTF8.self)
        same(head, #"{"id":2,"ok":true,"target":{"app":"Numbers","bundle":"com.apple.Numbers","id":"4","isMenu":true,"pid":50}}"#)
        same(await world.ask(#"{"id":2,"do":"front"}"#).target, ToldTarget(numbers))
        same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, nil)
        await world.begin()
        // The menu that is over it is told of a window of its own, and what is in it of none.
        let send = Thing(name: "Send", role: "button", isPassword: false)
        same(await world.ask(#"{"id":2,"do":"what-is"}"#).thing, send)
        same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, nil)
        world.touch.found = Found(thing: send, window: nil, pid: 50)
        same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, send)
        world.touch.inFront = mail
        same(await world.ask(#"{"id":2,"do":"what-is"}"#).thing, nil)
        // Another window came there while it was read, or what was read is of another.
        world.touch.at = { _ in numbers }
        for spoil in [{ world.touch.at = { _ in mail } }, { world.touch.at = { _ in part("9", "Numbers") } }, { world.hands.end() }] {
            await world.begin()
            world.touch.at = { _ in numbers }
            world.touch.onDo = { if $0 == "look" { spoil() } }
            same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, nil)
        }
        world.touch.onDo = { _ in }
        await world.begin()
        world.touch.at = { _ in numbers }
        for (window, pid) in [("1", 51), ("2", 50)] {
            world.touch.found = Found(thing: send, window: window, pid: Int32(pid))
            same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, nil)
        }
        world.touch.found = Found(thing: send, window: "1", pid: 50)
        same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, send)
        world.touch.onDo = { if $0 == "look" { world.hands.end() } }
        same(await world.ask(#"{"id":2,"do":"what-is","at":{"x":1,"y":2}}"#).thing, nil)
        same(await world.ask(#"{"id":2,"do":"copies"}"#).copies, 5)
    }

    await test("only a window it may use is brought to the front") {
        let world = World()
        world.sight.shown = [numbers, mail]
        await world.begin()
        same(await world.why(#"{"id":2,"do":"raise","window":"1"}"#), nil)
        same(await world.why(#"{"id":2,"do":"raise","window":"2"}"#), .notAllowed)
        same(await world.why(#"{"id":2,"do":"raise","window":"3"}"#), .gone)
        same(world.touch.log, ["raise 1"])
    }

    await test("somebody at the mouse between two acts is told of, once in a while, and what came before the permit is not") {
        let world = World()
        world.touch.theirs = 1
        await world.begin()
        world.hands.look()
        same(world.touched, 0)
        for _ in 0..<5 { world.touch.theirs = 1; world.hands.look(); world.now += 0.03 }
        same(world.touched, 2)
        world.hands.end()
        world.touch.theirs = 1
        world.now += 1
        world.hands.look()
        same(world.touched, 2)
    }
}
