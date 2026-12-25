// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program, put together: what the app asks waits its turn at the desk, and
// the lock of the screen, the sleep of the computer, another user at the screen
// and Stop in the menu bar end what the user unlocked. The system may keep the
// news of the lock from a program that is not in front, so this one asks for it
// at once, and also looks by itself every second while it is unlocked.

import AppKit

@MainActor final class Program: NSObject {
    /// What waits its turn: only who asks without end has more.
    private static let mostWaiting = 64
    private static let lookEvery: TimeInterval = 1

    private let channel = Channel()
    private let sign = Sign()
    private let desk: Desk
    private var looking: Timer?

    init(commander: Int32, privateApps: PrivateApps) {
        desk = Desk(sight: Screen(commander: commander), key: Password(), privateApps: privateApps, commander: commander, changed: { [sign] in sign.show($0) })
        super.init()
        sign.stop = { [weak self] in self?.end() }
        sign.check = { [desk] in desk.forgetOld() }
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
        channel.read { [desk, channel] command in
            // A stop does not wait: it also ends the question for the password. At its turn it ends what came before it.
            if command.ask == .stop { Task { @MainActor in desk.stop() } }
            if case .dropped = line.yield(command) { channel.send(Answer(id: command.id, why: .often)) }
        }
        Task { [self] in
            for await command in waiting {
                channel.send(await desk.answer(command))
                lookIfUnlocked()
            }
        }
    }

    private func lookIfUnlocked() {
        guard desk.isUnlocked else {
            looking?.invalidate()
            looking = nil
            return
        }
        looking = looking ?? Timer.scheduledTimer(withTimeInterval: Self.lookEvery, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.look() } }
    }

    private func look() {
        if desk.lockIfAway() { tellEnd() }
        lookIfUnlocked()
    }

    @objc private func end() {
        desk.lock()
        tellEnd()
    }

    /// It was not the app that ended it, so the app is told.
    private func tellEnd() {
        var stopped = Answer(id: 0)
        stopped.event = "stopped"
        channel.send(stopped)
    }
}
