// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse and the keyboard, and their limits, whoever asks. To see the screen
// is no yes to use it: the user unlocks the hands by themselves, with a question
// that says so (Password.swift), and even then nothing is done without a permit,
// which is for some programs and some minutes and ends with each stop.
//
// Before each thing it does it asks the system again whose the window is, there
// and then. It ends at the first sign of somebody else at the mouse or the
// keyboard, and however it ends nothing it pressed stays down. The same is done
// elsewhere by src/main/hands/performer.ts.

import Foundation

/// The mouse and the keyboard, as the system gives them.
@MainActor protocol Touch: AnyObject {
    /// The user let this program use them.
    var mayAct: Bool { get }
    func askToAct()
    /// The window that a click there goes to; nil when the system tells of none.
    func under(_ at: Place) -> ScreenWindow?
    /// The window that the keys go to; nil when nobody can say.
    func front() -> ScreenWindow?
    /// Whether it can run commands, by what it says of itself.
    func canRunCommands(_ window: ScreenWindow) -> Bool
    func raise(_ window: ScreenWindow)
    func isOnDisplay(_ at: Place) -> Bool
    var pointer: Place { get }
    /// From now on it notices whoever else is at the mouse or the keyboard; false when the system does not let it.
    func watch() -> Bool
    func unwatch()
    /// How much they did since the last call.
    func touches() -> Int
    /// Somebody holds a button, or a key that changes the others.
    var isHeld: Bool { get }
    /// A password is being typed, somewhere, or `front` found the keys in a field for one.
    var isSecret: Bool { get }
    /// What is typed goes to an input method first, which makes another text of it.
    var isComposing: Bool { get }
    /// With a button down it drags.
    func move(to at: Place, holding button: Button?)
    /// `time`: 2 for the second click of a double one.
    func press(_ button: Button, _ isDown: Bool, at: Place, time: Int)
    /// One notch of the wheel.
    func turn(down: Bool, at: Place)
    /// The key in the keyboard in use; nil when it has none.
    func code(of key: String, with held: [Modifier]) -> UInt16?
    func key(_ code: UInt16, _ isDown: Bool, with held: [Modifier])
    func letter(_ letter: Character)
    func thing(at place: Place?) async -> Found?
    /// How often something was copied: never what.
    var copies: Int { get }
    /// Lets go of what a program like this one left down as it died.
    func letGoOfAll()
}

/// What was read, and where: nil for a window that the system does not tell, as of a menu.
struct Found {
    let thing: Thing
    let window: String?
    let pid: Int32?
}

/// What no act passes, however it is asked for.
struct Limits {
    let never: NeverApps
    let privateApps: PrivateApps
    let keys: AllowedKeys
}

@MainActor final class Hands {
    static let mostSeconds: TimeInterval = 15 * 60
    /// Longer than this no act takes, whatever holds it up.
    static let mostTime: TimeInterval = 30
    /// It says that somebody is there once in this time, however much the mouse moves.
    static let tellEvery: TimeInterval = 0.1
    private static let heldFor: TimeInterval = 1
    private static let dragSteps = 14

    /// What a program needs to see where the mouse is, how long a click lasts, and how long before the second, in seconds.
    private enum Wait {
        static let seen = 0.03, down = 0.02, again = 0.06, step = 0.014, letter = 0.004, held = 0.02
    }

    private struct Permit {
        let apps: [String]
        let until: TimeInterval
    }
    private struct Cut: Error {
        let why: Why
        var app: String?
        var never: WhyNever?
    }

    struct Deps {
        let touch: Touch
        let limits: Limits
        let commander: Int32
        /// The screen is locked, or another user is at it.
        let isAway: () -> Bool
        let now: () -> TimeInterval
        let pause: (TimeInterval) async -> Void
        /// The programs it may use now are others: for the sign in the menu bar.
        let changed: ([String]) -> Void
        /// Somebody else is at the mouse or the keyboard.
        let touched: () -> Void
    }

    private let deps: Deps
    private(set) var isUnlocked = false
    private var permit: Permit?
    /// Raised by each end: an act that was going on then is over.
    private var ends = 0
    /// The last act that was asked for, until it is over, and the count of ends as it was.
    private var going: (task: Task<Outcome, Never>, ends: Int)?
    /// Only the first thing that is asked may be to let go of what was left down: it is for a program like this one that died.
    private var mayLetGo = true
    private var toldAt = -TimeInterval.infinity
    /// What lets go of what is down now, at a place when it is a button.
    private var down: ((Place?) -> Void)?
    /// Where a button that is down may be let go of, the best first.
    private var safe: [Place] = []
    /// The act that is being done: how much of it is, until when it may go on, and the count of ends as it was asked for.
    private var act = (on: On(id: "", app: ""), did: 0, until: 0.0, ends: 0)

    init(_ deps: Deps) { self.deps = deps }

    var hasPermit: Bool { permit != nil }
    var mayAct: Bool { deps.touch.mayAct }

    /// The user said yes to that very question.
    func unlock() { isUnlocked = true }

    func begin(apps: [String], seconds: TimeInterval) throws {
        guard deps.touch.mayAct else { throw Refusal.noAccessibility }
        guard isUnlocked else { throw Refusal.notUnlocked }
        if deps.isAway() { throw Refusal.screenLocked }
        // One that has ended already only has to come to its end.
        if let going, going.ends == ends { throw Refusal.failed }
        guard !apps.isEmpty, apps.allSatisfy({ !letters(of: $0).isEmpty }), seconds > 0 else { throw Refusal.unknown }
        let isNever = { (app: String) in self.why(ScreenWindow(id: "", app: app, bundle: nil, title: nil, pid: 0, area: Area(x: 0, y: 0, width: 0, height: 0), isPlain: true)) != nil }
        if apps.contains(where: isNever) { throw Refusal.notAllowed }
        guard deps.touch.watch() else { throw Refusal.failed }
        // What came before nobody asked for.
        _ = deps.touch.touches()
        permit = Permit(apps: apps, until: deps.now() + min(seconds, Self.mostSeconds))
        deps.changed(apps)
    }

    /// Nothing is down, nobody is watched, and nothing is done without another `begin`.
    func end() {
        ends += 1
        dropBack()
        guard permit != nil else { return }
        permit = nil
        deps.touch.unwatch()
        deps.changed([])
    }

    func lock() {
        end()
        isUnlocked = false
    }

    /// Looked at now and then while there is a permit: its time, and whoever is at the mouse. An act looks for itself.
    func look() {
        guard let permit else { return }
        if deps.now() > permit.until { end() }
        guard going == nil, deps.touch.touches() > 0, deps.now() >= toldAt + Self.tellEvery else { return }
        toldAt = deps.now()
        deps.touched()
    }

    // --- What is where ---

    func askToAct() { if !deps.touch.mayAct { deps.touch.askToAct() } }
    func under(_ at: Place) -> ScreenWindow? { deps.touch.under(at) }
    func front() -> ScreenWindow? { deps.touch.front() }
    var copies: Int { deps.touch.copies }

    func letGoOfAll() throws {
        guard mayLetGo else { throw Refusal.notAllowed }
        // Without the permission it could do nothing but have the system ask for it.
        if mayAct { deps.touch.letGoOfAll() }
    }

    /// Something was asked of the hands.
    func wereAsked() { mayLetGo = false }

    func raise(_ id: String, among windows: [ScreenWindow]) throws {
        guard let window = windows.first(where: { $0.id == id }) else { throw Refusal.gone }
        guard mayUse(window) else { throw Refusal.notAllowed }
        deps.touch.raise(window)
    }

    /// Of a program it may use, and of no other.
    func thing(at place: Place?) async -> Thing? {
        let there = { [touch = deps.touch] in place.map(touch.under) ?? touch.front() }
        guard let window = there(), mayUse(window), let found = await deps.touch.thing(at: place) else { return nil }
        // Another window may have come there meanwhile, and what was read be of that one.
        guard let now = there(), now.id == window.id, mayUse(now), found.pid == window.pid, found.window == nil || found.window == window.id else { return nil }
        return found.thing
    }

    private func mayUse(_ window: ScreenWindow) -> Bool {
        guard let permit, deps.now() <= permit.until, !deps.isAway() else { return false }
        return permit.apps.contains(window.app) && why(window) == nil
    }

    private func why(_ window: ScreenWindow) -> WhyNever? {
        if isOurs(app: window.app, pid: window.pid, commander: deps.commander) || window.pid == getpid() { return .ours }
        let limits = deps.limits
        return limits.never.why(window) ?? (limits.privateApps.has(window) ? .passwords : nil) ?? (deps.touch.canRunCommands(window) ? .commands : nil)
    }

    // --- One act ---

    /// Its turn is now, however much later it gets to it: an end that comes in between is for it too. One at a time, but after one that has ended it only waits until that is over.
    func start(_ what: Act, on: On) -> Task<Outcome, Never> {
        if let going, going.ends == ends { return Task { Outcome(done: false, why: .failed, did: 0) } }
        let (before, asked, until) = (going?.task, ends, deps.now() + Self.mostTime)
        let task = Task {
            _ = await before?.value
            act = (on, 0, until, asked)
            let outcome = await perform(what)
            if going?.ends == asked { going = nil }
            return outcome
        }
        going = (task, asked)
        return task
    }

    private func perform(_ what: Act) async -> Outcome {
        do {
            try await mayStart(what)
            try await go(what)
            letGo()
            return Outcome()
        } catch {
            dropBack()
            let cut = error as? Cut ?? Cut(why: .failed)
            return Outcome(done: false, why: cut.why, did: act.did, app: cut.app, never: cut.never)
        }
    }

    private func mayStart(_ what: Act) async throws {
        try checkUser()
        guard what.isAllowed(by: deps.limits.keys) else { throw Cut(why: .failed) }
        guard permit?.apps.contains(act.on.app) == true else { throw Cut(why: .other, app: act.on.app) }
        // What the user holds down would change what this does.
        let since = deps.now()
        while deps.touch.isHeld {
            if deps.now() >= since + Self.heldFor { throw Cut(why: .user) }
            try await pause(Wait.held)
        }
        if case .type = what, deps.touch.isComposing { throw Cut(why: .composing) }
    }

    private func go(_ what: Act) async throws {
        switch what {
        case .click(let at, let button, let times): try await click(at, button, times)
        case .drag(let from, let to): try await drag(from, to)
        case .scroll(let at, let by): try await scroll(at, by)
        case .type(let text): try await type(text)
        case .keys(let held, let key): try await keys(held, key)
        }
    }

    private func click(_ at: Place, _ button: Button, _ times: Int) async throws {
        try await move(to: at)
        for time in 1...times {
            if time > 1 { try await pause(Wait.again) }
            try aim(at)
            hold(button, at: at, time: time)
            try await pause(Wait.down)
            letGo(at: at)
        }
    }

    private func drag(_ from: Place, _ to: Place) async throws {
        try await move(to: from)
        try aim(from)
        hold(.left, at: from, time: 1)
        for step in 1...Self.dragSteps {
            try await pause(Wait.step)
            let part = Double(step) / Double(Self.dragSteps)
            let at = Place(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part)
            try aim(at)
            deps.touch.move(to: at, holding: .left)
            safe = [from, at]
        }
        try await pause(Wait.seen)
        try aim(to)
        letGo(at: to)
    }

    /// Where the mouse is now nothing may be dropped, whoever took it there: it is let go of where it was taken, or else at the last place that is still that window's. With none, what is dragged is first given up with Escape, when it is that window that would hear it: in a question of the system it would be an answer. The mouse then is again where they have it.
    private func dropBack() {
        guard down != nil else { return }
        let theirs = deps.touch.pointer
        let back = safe.first { deps.touch.under($0).map(isMeant) == true }
        if back == nil, safe.count > 1, deps.touch.front().map(isMeant) == true, !deps.touch.isSecret, !deps.isAway(), let escape = deps.touch.code(of: "escape", with: []) {
            for isDown in [true, false] { deps.touch.key(escape, isDown, with: []) }
        }
        letGo(at: back)
        if let back, back != theirs { deps.touch.move(to: theirs, holding: nil) }
    }

    private func scroll(_ at: Place, _ by: Int) async throws {
        try await move(to: at)
        for _ in 0..<abs(by) {
            try aim(at)
            // It turns what is under the mouse, whatever place it says.
            let pointer = deps.touch.pointer
            guard abs(pointer.x - at.x) <= 1, abs(pointer.y - at.y) <= 1 else { throw Cut(why: .other) }
            deps.touch.turn(down: by > 0, at: at)
            act.did += 1
            try await pause(Wait.down)
        }
    }

    private func type(_ text: String) async throws {
        for letter in text {
            try checkKeys()
            deps.touch.letter(letter)
            act.did += 1
            try await pause(Wait.letter)
        }
    }

    /// What is held under a key goes with it, as a mark on it: only the key itself is ever down.
    private func keys(_ held: [Modifier], _ key: String) async throws {
        try checkKeys()
        guard let code = deps.touch.code(of: key, with: held) else { throw Cut(why: .failed) }
        (down, safe) = ({ [touch = deps.touch] _ in touch.key(code, false, with: held) }, [])
        deps.touch.key(code, true, with: held)
        act.did += 1
        try await pause(Wait.down)
    }

    private func move(to at: Place) async throws {
        try aim(at)
        deps.touch.move(to: at, holding: nil)
        try await pause(Wait.seen)
    }

    private func hold(_ button: Button, at: Place, time: Int) {
        (down, safe) = ({ [touch = deps.touch] back in touch.press(button, false, at: back ?? touch.pointer, time: time) }, [at])
        deps.touch.press(button, true, at: at, time: time)
        act.did += 1
    }

    private func letGo(at place: Place? = nil) {
        let up = down
        down = nil
        up?(place)
    }

    // --- The checks, before each thing ---

    /// A place outside every display would be moved to the edge of one.
    private func aim(_ at: Place) throws {
        try check(deps.touch.under(at))
        guard deps.touch.isOnDisplay(at) else { throw Cut(why: .other) }
    }

    private func checkKeys() throws {
        try check(deps.touch.front())
        if deps.touch.isSecret { throw Cut(why: .never, app: act.on.app, never: .asks) }
    }

    private func check(_ window: ScreenWindow?) throws {
        try checkUser()
        guard let window else { throw Cut(why: .other) }
        if let never = why(window) { throw Cut(why: .never, app: window.app, never: never) }
        guard isMeant(window) else { throw Cut(why: .other, app: window.app) }
    }

    /// The window itself, or a menu, a list that opens and the like, which are windows of their own: of those the program counts.
    private func isMeant(_ window: ScreenWindow) -> Bool { window.app == act.on.app && (window.id == act.on.id || !window.isPlain) }

    private func pause(_ seconds: TimeInterval) async throws {
        await deps.pause(seconds)
        try checkUser()
    }

    private func checkUser() throws {
        guard act.ends == ends, let permit, deps.now() <= permit.until, !deps.isAway() else { throw Cut(why: .stopped) }
        if deps.touch.touches() > 0 { throw Cut(why: .user) }
        if deps.now() > act.until { throw Cut(why: .failed) }
    }
}
