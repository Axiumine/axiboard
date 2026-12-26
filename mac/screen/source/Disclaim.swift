// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// macOS counts a permission for the program that is responsible for a process,
// and a program answers for all it starts. Started by Axiboard, this one would
// ask in Axiboard's name, and what the user gives would go to every session. So
// it starts itself again, in the same process and with the same channel, as
// responsible for itself: the permission is then its own.

import Foundation

@_silgen_name("responsibility_spawnattrs_setdisclaim")
private func setDisclaim(_ attributes: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

@_silgen_name("responsibility_get_pid_responsible_for_pid")
private func responsible(for pid: pid_t) -> pid_t

enum Disclaim {
    /// Says that it was started again: once is enough, or it would never end.
    private static let again = "--responsible-for-itself"

    static var isResponsibleForItself: Bool { responsible(for: getpid()) == getpid() }

    /// Comes back only when it cannot be done.
    static func startAgain() {
        guard !CommandLine.arguments.contains(again), let program = Bundle.main.executablePath else { return }
        var attributes: posix_spawnattr_t?
        guard posix_spawnattr_init(&attributes) == 0 else { return }
        defer { posix_spawnattr_destroy(&attributes) }
        guard setDisclaim(&attributes, 1) == 0, posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETEXEC)) == 0 else { return }
        var arguments: [UnsafeMutablePointer<CChar>?] = [strdup(program), strdup(again), nil]
        defer { arguments.forEach { free($0) } }
        posix_spawn(nil, program, nil, &attributes, &arguments, environ)
    }
}
