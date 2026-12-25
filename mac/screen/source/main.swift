// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Screen: the one program of Axiboard's that the user lets see the
// screen of a Mac, and use its mouse and keyboard. The app starts it at the
// first look and speaks to it alone.
//
// What it ends with says why it did not start: src/main/screen/mac-program.ts.

import AppKit

guard Disclaim.isResponsibleForItself else {
    Disclaim.startAgain()
    exit(3)
}
guard let commander = Commander(channel: 0), commander.isTheApp else { exit(4) }
func list<List: Decodable>(_ name: String) -> List {
    guard let file = Bundle.main.url(forResource: name, withExtension: "json"), let bytes = try? Data(contentsOf: file), let list = try? JSONDecoder().decode(List.self, from: bytes) else { exit(5) }
    return list
}
let limits = Limits(never: list("never-apps"), privateApps: list("private-apps"), keys: list("allowed-keys"))

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let program = Program(commander: commander.pid, limits: limits)
    program.start()
    withExtendedLifetime(program) { app.run() }
}
