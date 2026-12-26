// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Touch ID, or the password of the Mac: the one thing a program cannot do in
// the user's place. It is asked once for each start of Axiboard.
//
// It says what it lets happen, not what the app promises: who started this
// program can then have it look at anything. The code is how the user knows
// that who started it is the app they just said yes in.

import LocalAuthentication

@MainActor final class Password: Key {
    /// After "Axiboard Screen is trying to".
    private static func reason(_ code: String, _ hands: Bool) -> String {
        "let what started it look at all of your screen\(hands ? ", and use the mouse and the keyboard" : ""), until you lock the screen.\n\nCode \(code). If Axiboard does not show you this same code now, cancel"
    }

    private var asking: LAContext?

    func unlock(code: String, hands: Bool) async -> Bool {
        let context = LAContext()
        asking = context
        defer { asking = nil }
        // Without a password on this Mac there is nothing to ask, and nothing is unlocked.
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: Self.reason(code, hands))) ?? false
    }

    func cancel() { asking?.invalidate() }
}
