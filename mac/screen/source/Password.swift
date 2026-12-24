// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Touch ID, or the password of the Mac: the one thing a program cannot do in
// the user's place. It is asked once for each start of Axiboard.

import LocalAuthentication

@MainActor final class Password: Key {
    /// After "Axiboard Screen is trying to".
    private static let reason = "let the sessions you say yes to look at your screen, until you close Axiboard or lock the screen"

    private var asking: LAContext?

    func unlock() async -> Bool {
        let context = LAContext()
        asking = context
        defer { asking = nil }
        // Without a password on this Mac there is nothing to ask, and nothing is unlocked.
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: Self.reason)) ?? false
    }

    func cancel() { asking?.invalidate() }
}
