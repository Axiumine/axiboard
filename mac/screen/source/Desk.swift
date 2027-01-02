// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What may be done, and when: the limits are here, whoever asks. The app asks
// the user which program a session may look at; this program cannot see that
// answer, so it has the user unlock it once with Touch ID or the password of
// the Mac, and holds each yes to one program and to ten minutes. From afar they
// unlock nothing: they sign on a phone for one program and some minutes, which
// this program then holds by itself (Phones.swift).
//
// It cannot tell the app from a program that acts as the app (Commander.swift),
// and whoever has it unlocked says the yes by itself. So the question for the
// password shows a code: the one the app showed the user first, or another's.

import Foundation

/// The screen, as the system shows it.
@MainActor protocol Sight: AnyObject {
    var isScreenLocked: Bool { get }
    /// The user let this program record the screen.
    var mayRecord: Bool { get }
    func askToRecord()
    /// From the front to the back.
    func windows() -> [ScreenWindow]
    func look(at window: ScreenWindow) async -> Picture?
    /// The display the pointer is on, without Axiboard's windows.
    func lookAtDisplay() async -> Picture?
}

/// What only the user of this Mac can do.
@MainActor protocol Key: AnyObject {
    /// `hands`: also for the mouse and the keyboard.
    func unlock(code: String, hands: Bool) async -> Bool
    func cancel()
}

/// A window of Axiboard's: of the app that asks, or of another of its programs.
func isOurs(app: String, pid: Int32, commander: Int32) -> Bool { pid == commander || letters(of: app).hasPrefix("axiboard") }

/// Whether this program may have the mouse and the keyboard, by its own id: only as a part of Axiboard, or of a test package of it.
/// The app keeps the same rule (src/main/hands/tried.ts).
func hasHands(_ id: String?) -> Bool { id?.hasSuffix(".screen") ?? false }

@MainActor final class Desk {
    static let allowedFor: TimeInterval = 10 * 60
    static let mostPictures = 30
    /// While the hands have a permit: there is one before each act, and more while the window comes to look as the user saw it.
    static let mostPicturesForHands = 120
    static let picturesIn: TimeInterval = 60
    /// After a no, before the password may be asked again.
    static let restAfterNo: TimeInterval = 30

    private let sight: Sight
    private let key: Key
    private let hands: Hands
    private let phones: Phones
    /// Without them nothing of theirs is done, asked of macOS or of the user.
    private let hasHands: Bool
    private let privateApps: PrivateApps
    private let commander: Int32
    /// In seconds, by a clock that nobody can set back, and that goes on while the Mac sleeps.
    private let now: () -> TimeInterval
    /// What may be looked at is another: the names of the programs, for the sign in the menu bar.
    private let changed: ([String]) -> Void

    private var isGreeted = false
    private(set) var isUnlocked = false
    private var refusedAt: TimeInterval?
    private var allowed: [Allowed: TimeInterval] = [:]
    /// The same, for what a phone signed: it needs nothing unlocked.
    private var signed: [Allowed: TimeInterval] = [:]
    private var pictures: [TimeInterval] = []
    /// Raised by each stop: what was going on then no longer counts.
    private var stops = 0

    init(sight: Sight, key: Key, hands: Hands, phones: Phones, hasHands: Bool, privateApps: PrivateApps, commander: Int32, now: @escaping () -> TimeInterval, changed: @escaping ([String]) -> Void) {
        self.sight = sight
        self.key = key
        self.hands = hands
        self.phones = phones
        self.hasHands = hasHands
        self.privateApps = privateApps
        self.commander = commander
        self.now = now
        self.changed = changed
    }

    func answer(_ command: Command) async -> Answer {
        do { return try await done(command) } catch { return Answer(id: command.id, why: error as? Refusal ?? .failed) }
    }

    /// The app that speaks as this does may ask for more.
    func greet(_ version: Int) { if version == Protocol.version { isGreeted = true } }

    /// What the hands are asked does not wait for a picture, nor for the question of the password. It begins here, and what it answers comes later.
    func use(_ id: Int, _ ask: HandsAsk) -> Task<Answer, Never> {
        guard isGreeted else { return Task { Answer(id: id, why: .version) } }
        guard hasHands else { return Task { Answer(id: id, why: .unknown) } }
        return hands.answer(id, ask, among: sight.windows)
    }

    /// Nothing may be looked at any more without a new yes. The hands end by themselves, as it is asked for: by its turn they may have a new permit.
    func stop() {
        stops += 1
        key.cancel()
        phones.stop()
        hands.forgetSigned()
        guard !allowed.isEmpty || !signed.isEmpty else { return }
        (allowed, signed) = ([:], [:])
        tell()
    }

    /// The same, and the password is asked again.
    func lock() {
        stop()
        hands.lock()
        isUnlocked = false
    }

    /// The same when the screen is locked, or another user is at it, and nobody told; answers whether it was so.
    func lockIfAway() -> Bool {
        guard isOpen, sight.isScreenLocked else { return false }
        lock()
        return true
    }

    /// Something may be looked at, or could be after a yes that only the app hears.
    var isOpen: Bool { isUnlocked || isSigned }
    private var isSigned: Bool { signed.values.contains { $0 > now() } }

    /// Takes away what has lasted its time, for the sign in the menu bar.
    func forgetOld() {
        let count = allowed.count + signed.count
        allowed = allowed.filter { $0.value > now() }
        signed = signed.filter { $0.value > now() }
        if allowed.count + signed.count != count { tell() }
    }

    // --- Each thing that is asked ---

    private func done(_ command: Command) async throws -> Answer {
        var answer = Answer(id: command.id)
        if case .hello(let version) = command.ask {
            greet(version)
            guard version == Protocol.version else { throw Refusal.version }
            (answer.version, answer.can) = (Protocol.version, hasHands ? Protocol.can : Protocol.canWithoutHands)
            return answer
        }
        guard isGreeted else { throw Refusal.version }
        switch command.ask {
        case .windows: answer.windows = sight.windows().map(told)
        case .askPermission: sight.askToRecord()
        case .unlock(let code, let hands): try await unlock(code, forHands: hands)
        case .allow(let what): try allow(what)
        case .look(let id): show(try await look(at: id), in: &answer)
        case .lookAtDisplay: show(try await lookAtDisplay(), in: &answer)
        case .stop: stop()
        case .hands(let ask): return await use(command.id, ask).value
        case .phones(let ask): try await tell(ask, in: &answer)
        case .hello, .unknown: throw Refusal.unknown
        }
        return answer
    }

    /// Whose windows there are, the system tells everyone. What is written on them is part of what is seen: only with a yes to it.
    private func told(_ window: ScreenWindow) -> ToldWindow {
        let isPrivate = isUnlocked && privateApps.has(window)
        let mayRead = !isPrivate && (isAllowed(.app(window.app)) || isAllowed(.display))
        return ToldWindow(
            id: window.id, app: window.app, bundle: window.bundle, title: mayRead ? window.title : nil, area: window.area, isPlain: window.isPlain,
            isOurs: isOurs(window), isPrivate: isPrivate ? true : nil)
    }

    private func unlock(_ code: String, forHands: Bool) async throws {
        guard hasHands || !forHands else { throw Refusal.unknown }
        if isUnlocked, hands.isUnlocked || !forHands { return }
        guard sight.mayRecord else { throw Refusal.noPermission }
        guard hands.mayAct || !forHands else { throw Refusal.noAccessibility }
        if let refusedAt, now() - refusedAt < Self.restAfterNo { throw Refusal.often }
        let before = stops
        let isTheirs = await key.unlock(code: code, hands: forHands)
        guard isTheirs, stops == before, !sight.isScreenLocked else {
            refusedAt = now()
            throw Refusal.notUnlocked
        }
        isUnlocked = true
        if forHands { hands.unlock() }
    }

    private func allow(_ what: Allowed) throws {
        guard isUnlocked else { throw Refusal.notUnlocked }
        // Every program without a name would be that one.
        if case .app(let name) = what, letters(of: name).isEmpty { throw Refusal.unknown }
        forgetOld()
        guard allowed[what] == nil else { return }
        allowed[what] = now() + Self.allowedFor
        tell()
    }

    // --- The phones ---

    private func tell(_ ask: PhonesAsk, in answer: inout Answer) async throws {
        switch ask {
        case .all: answer.phones = phones.all.map(ToldPhone.init)
        case .meet(let name, let promise): answer.number = try phones.meet(name, promise: promise)
        case .add(let key, let number):
            guard let (phone, code) = phones.met(key, number, user: getuid()) else { throw Refusal.notSigned }
            try await change { await self.phones.add(phone, code: code) }
            answer.phones = [ToldPhone(phone)]
        case .remove(let id): try await change { try await self.phones.remove(id) }
        case .text(let wish):
            try check(wish)
            answer.text = try phones.text(for: wish)
        case .signed(let text, let signature, let id):
            guard let wish = phones.taken(text, signature, by: id) else { throw Refusal.notSigned }
            try check(wish)
            sign(wish)
        case .unsign(let what):
            signed[what] = nil
            if case .app(let name) = what { hands.unsign(name) }
            tell()
        }
    }

    /// The administrator is asked, and not again and again after a no.
    private func change(_ ask: () async throws -> Bool) async throws {
        if let refusedAt, now() - refusedAt < Self.restAfterNo { throw Refusal.often }
        guard try await ask() else {
            refusedAt = now()
            throw Refusal.notUnlocked
        }
    }

    /// What would be refused after the yes is refused before it.
    private func check(_ wish: Wish) throws {
        if sight.isScreenLocked { throw Refusal.screenLocked }
        guard sight.mayRecord else { throw Refusal.noPermission }
        let most = wish.hands ? Hands.mostSeconds : Self.allowedFor
        guard (1...Int(most / 60)).contains(wish.minutes), hasHands || !wish.hands else { throw Refusal.unknown }
        guard case .app(let name) = wish.what else { return }
        if letters(of: name).isEmpty { throw Refusal.unknown }
        guard wish.hands else { return }
        guard hands.mayAct else { throw Refusal.noAccessibility }
        if hands.isNever(name) { throw Refusal.notAllowed }
    }

    private func sign(_ wish: Wish) {
        forgetOld()
        let until = now() + TimeInterval(wish.minutes * 60)
        signed[wish.what] = max(signed[wish.what] ?? until, until)
        if wish.hands, case .app(let name) = wish.what { hands.sign(name, until: until) }
        tell()
    }

    private func look(at id: String) async throws -> Picture {
        let check = { [self] () throws -> ScreenWindow in
            try checkScreen()
            guard let window = sight.windows().first(where: { $0.id == id }) else { throw Refusal.gone }
            if isOurs(window) { throw Refusal.ours }
            guard isAllowed(.app(window.app)) || isAllowed(.display) else { throw Refusal.notAllowed }
            return window
        }
        let window = try check()
        return try await picture(by: { await self.sight.look(at: window) }, check: { _ = try check() })
    }

    private func lookAtDisplay() async throws -> Picture {
        try await picture(by: { await self.sight.lookAtDisplay() }, check: { [self] in
            try checkScreen()
            guard isAllowed(.display) else { throw Refusal.notAllowed }
        })
    }

    // --- The limits ---

    /// Checked before the picture, and again after it: it is thrown away when something changed meanwhile.
    private func picture(by take: () async -> Picture?, check: () throws -> Void) async throws -> Picture {
        try check()
        pictures = pictures.filter { now() - $0 < Self.picturesIn }
        guard pictures.count < (hands.hasPermit ? Self.mostPicturesForHands : Self.mostPictures) else { throw Refusal.often }
        pictures.append(now())
        guard let picture = await take() else { throw Refusal.failed }
        try check()
        return picture
    }

    private func checkScreen() throws {
        if sight.isScreenLocked { throw Refusal.screenLocked }
        guard isOpen else { throw Refusal.notUnlocked }
        guard sight.mayRecord else { throw Refusal.noPermission }
        if sight.windows().contains(where: { !isOurs($0) && privateApps.has($0) }) { throw Refusal.isPrivate }
    }

    private func isAllowed(_ what: Allowed) -> Bool { [allowed[what], signed[what]].contains { $0.map { $0 > now() } ?? false } }
    private func isOurs(_ window: ScreenWindow) -> Bool { AxiboardScreen.isOurs(app: window.app, pid: window.pid, commander: commander) }

    private func show(_ picture: Picture, in answer: inout Answer) {
        (answer.width, answer.height, answer.area, answer.body) = (picture.width, picture.height, picture.area, picture.pixels)
    }

    private func tell() {
        changed(Set(allowed.keys).union(signed.keys).map { what in
            switch what {
            case .app(let name): return name
            case .display: return "The whole screen"
            }
        }.sorted())
    }
}
