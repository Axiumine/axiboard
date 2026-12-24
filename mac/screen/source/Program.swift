// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program, put together: what the app asks waits its turn at the desk, and
// the lock of the screen, the sleep of the computer, another user at the screen
// and Stop in the menu bar end what the user unlocked.

import AppKit

@MainActor final class Program {
    /// What waits its turn: only who asks without end has more.
    private static let mostWaiting = 64
    private static let tidyEvery: TimeInterval = 10

    private let channel = Channel()
    private let sign = Sign()
    private let desk: Desk

    init(commander: Int32, privateApps: PrivateApps) {
        desk = Desk(sight: Screen(commander: commander), key: Password(), privateApps: privateApps, commander: commander, changed: { [sign] in sign.show($0) })
        sign.stop = { [weak self] in self?.end() }
    }

    func start() {
        let workspace = NSWorkspace.shared.notificationCenter
        listen(DistributedNotificationCenter.default(), Notification.Name("com.apple.screenIsLocked"))
        listen(workspace, NSWorkspace.willSleepNotification)
        listen(workspace, NSWorkspace.sessionDidResignActiveNotification)
        Timer.scheduledTimer(withTimeInterval: Self.tidyEvery, repeats: true) { [desk] _ in MainActor.assumeIsolated { desk.forgetOld() } }
        answerCommands()
    }

    private func answerCommands() {
        let (waiting, line) = AsyncStream.makeStream(of: Command.self, bufferingPolicy: .bufferingOldest(Self.mostWaiting))
        channel.read { [desk, channel] command in
            // A stop does not wait: it also ends the question for the password. At its turn it ends what came before it.
            if command.ask == .stop { Task { @MainActor in desk.stop() } }
            if case .dropped = line.yield(command) { channel.send(Answer(id: command.id, why: .often)) }
        }
        Task { [desk, channel] in
            for await command in waiting { channel.send(await desk.answer(command)) }
        }
    }

    private func listen(_ center: NotificationCenter, _ name: Notification.Name) {
        center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.end() } }
    }

    /// It was not the app that ended it, so the app is told.
    private func end() {
        desk.lock()
        var stopped = Answer(id: 0)
        stopped.event = "stopped"
        channel.send(stopped)
    }
}
