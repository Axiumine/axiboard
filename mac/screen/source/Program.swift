// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program, put together: what the app asks waits its turn at the desk, and
// the lock of the screen, the sleep of the computer, another user at the screen
// and Stop in the menu bar end what the user unlocked. The system may keep the
// news of the lock from a program that is not in front, so this one asks for it
// at once, and also looks by itself every second while it is unlocked.
//
// What is asked of the hands waits for nothing but what was asked of them
// before. However this program ends, but by force, it lets go of what is down.

import AppKit

@MainActor final class Program: NSObject {
    /// What waits its turn: only who asks without end has more.
    private static let mostWaiting = 64
    private static let lookEvery: TimeInterval = 1
    /// While the hands have a permit, or something they let go of is still down.
    private static let feelEvery: TimeInterval = 0.02
    /// As it ends, and in microseconds.
    private static let looksAtEnd = 20
    private static let lookAtEndEvery: UInt32 = 10_000
    /// It ends by then, whatever holds it up.
    private nonisolated static let endWithin: TimeInterval = 1

    private let channel: Channel
    private let sign = Sign()
    private let hands: Hands
    private let desk: Desk
    private var looking: Timer?
    private var feeling: Timer?
    private var signals: [DispatchSourceSignal] = []

    init(commander: Int32, limits: Limits) {
        let ending = Ending()
        let channel = Channel(ended: { ending.now() })
        let screen = Screen(commander: commander)
        /// In seconds, by a clock that nobody can set back, and that goes on while the Mac sleeps.
        let now = { TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1e9 }
        let hands = Hands(Hands.Deps(
            touch: Mouse(windows: { screen.windows() }, forget: { screen.forgetPrograms() }), limits: limits, commander: commander, isAway: { screen.isScreenLocked }, now: now,
            pause: { try? await Task.sleep(for: .seconds($0)) }, changed: { [sign] in sign.used = $0 }, touched: { channel.tell("touched") }))
        let id = Bundle.main.bundleIdentifier ?? ""
        let phones = Phones(list: PhoneFiles(id: id) ?? PhoneFiles(folder: "", owner: 0, user: getuid(), run: { _, _ in Process() }), computer: { Host.current().localizedName ?? "This Mac" }, now: now)
        desk = Desk(sight: screen, key: Password(), hands: hands, phones: phones, hasHands: hasHands(id), privateApps: limits.privateApps, commander: commander, now: now, changed: { [sign] in sign.seen = $0 })
        (self.channel, self.hands) = (channel, hands)
        super.init()
        ending.letGo = {
            hands.end()
            // The system may say a moment later that it is up.
            for _ in 0..<Self.looksAtEnd where hands.isHolding { usleep(Self.lookAtEndEvery) }
            return !hands.isHolding
        }
        sign.stop = { [weak self] in self?.end() }
        sign.check = { [desk] in desk.forgetOld() }
        for name in [SIGTERM, SIGINT, SIGHUP] {
            signal(name, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: name, queue: .global())
            source.setEventHandler { ending.now() }
            source.resume()
            signals.append(source)
        }
    }

    func start() {
        let workspace = NSWorkspace.shared.notificationCenter
        DistributedNotificationCenter.default().addObserver(
            self, selector: #selector(end), name: Notification.Name("com.apple.screenIsLocked"), object: nil, suspensionBehavior: .deliverImmediately)
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
            workspace.addObserver(self, selector: #selector(end), name: name, object: nil)
        }
        answerCommands()
    }

    private func answerCommands() {
        let (waiting, line) = AsyncStream.makeStream(of: Command.self, bufferingPolicy: .bufferingOldest(Self.mostWaiting))
        let (prompt, now) = AsyncStream.makeStream(of: Command.self, bufferingPolicy: .bufferingOldest(Self.mostWaiting))
        channel.read { [channel] command in
            var isKept = true
            // A stop does not wait: it also ends the question for the password. At its turn it ends what came before it.
            switch command.ask {
            case .hands: if case .dropped = now.yield(command) { isKept = false }
            // The hands have to know of it before what they are asked right after.
            case .stop, .hello:
                now.yield(command)
                fallthrough
            default: if case .dropped = line.yield(command) { isKept = false }
            }
            if !isKept { channel.send(Answer(id: command.id, why: .often)) }
        }
        Task { [self] in
            for await command in waiting {
                channel.send(await desk.answer(command))
                lookIfUnlocked()
            }
        }
        Task { [self] in for await command in prompt { useHands(command) } }
    }

    private func useHands(_ command: Command) {
        switch command.ask {
        case .hands(let ask):
            let answer = desk.use(command.id, ask)
            Task { [channel] in channel.send(await answer.value) }
        case .hello(let version): desk.greet(version)
        default:
            desk.stop()
            hands.end()
        }
        feelIfAllowed()
    }

    private func lookIfUnlocked() { looking = timer(looking, every: Self.lookEvery, while: desk.isOpen) { [weak self] in self?.look() } }
    private func feelIfAllowed() { feeling = timer(feeling, every: Self.feelEvery, while: hands.hasPermit || hands.isHolding) { [weak self] in self?.feel() } }

    private func timer(_ now: Timer?, every seconds: TimeInterval, while isNeeded: Bool, _ look: @escaping @MainActor () -> Void) -> Timer? {
        guard isNeeded else {
            now?.invalidate()
            return nil
        }
        return now ?? Timer.scheduledTimer(withTimeInterval: seconds, repeats: true) { _ in MainActor.assumeIsolated(look) }
    }

    private func look() {
        if desk.lockIfAway() { channel.tell("stopped") }
        lookIfUnlocked()
    }

    private func feel() {
        hands.look()
        feelIfAllowed()
    }

    /// It was not the app that ended it, so the app is told.
    @objc private func end() {
        desk.lock()
        channel.tell("stopped")
    }

    /// The end of the program, wherever it comes from: first what is down is let go of.
    private final class Ending: @unchecked Sendable {
        /// Something may still be down: the app then has another one let go of it.
        private static let held: Int32 = 6

        /// Answers whether all is up.
        var letGo: @MainActor () -> Bool = { true }

        func now() {
            DispatchQueue.main.async { [self] in
                exit(MainActor.assumeIsolated(letGo) ? 0 : Self.held)
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + Program.endWithin) { exit(Self.held) }
        }
    }
}

private extension Channel {
    /// What nobody asked for.
    func tell(_ event: String) {
        var told = Answer(id: 0)
        told.event = event
        send(told)
    }
}
