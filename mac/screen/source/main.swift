// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Screen: the one program of Axiboard's that the user lets see the
// screen of a Mac. The app starts it at the first look and speaks to it alone.
//
// What it ends with says why it did not start: src/main/screen/mac-program.ts.

import AppKit

guard Disclaim.isResponsibleForItself else {
    Disclaim.startAgain()
    exit(3)
}
guard let commander = Commander(channel: 0), commander.isTheApp else { exit(4) }
guard let file = Bundle.main.url(forResource: "private-apps", withExtension: "json"),
      let list = try? Data(contentsOf: file), let privateApps = try? JSONDecoder().decode(PrivateApps.self, from: list) else { exit(5) }

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let program = Program(commander: commander.pid, privateApps: privateApps)
    program.start()
    withExtendedLifetime(program) { app.run() }
}
