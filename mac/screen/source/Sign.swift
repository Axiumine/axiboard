// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An eye in the menu bar while something may be looked at, and an arrow while the
// mouse and the keyboard may be used: it says of what, and takes it back. It is
// this program's own, so it is there whoever asked.

import AppKit

@MainActor final class Sign: NSObject {
    private static let checkEvery: TimeInterval = 10

    /// What Stop does.
    var stop: () -> Void = {}
    /// Asked now and then while the sign is there, to take away what has lasted its time.
    var check: () -> Void = {}
    /// The programs that may be looked at, and those that may be used.
    var seen: [String] = [] { didSet { show() } }
    var used: [String] = [] { didSet { show() } }
    private var item: NSStatusItem?
    private var checking: Timer?

    private func show() {
        guard !seen.isEmpty || !used.isEmpty else {
            item.map(NSStatusBar.system.removeStatusItem)
            checking?.invalidate()
            (item, checking) = (nil, nil)
            return
        }
        let shown = item ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item = shown
        checking = checking ?? Timer.scheduledTimer(withTimeInterval: Self.checkEvery, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.check() } }
        let says = [("Axiboard may use the mouse and the keyboard", used), ("Axiboard may look at your screen", seen)].filter { !$0.1.isEmpty }
        let title = says[0].0
        shown.button?.image = NSImage(systemSymbolName: used.isEmpty ? "eye" : "cursorarrow.rays", accessibilityDescription: title)
        shown.button?.toolTip = title
        shown.menu = menu(says)
    }

    private func menu(_ says: [(title: String, names: [String])]) -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for (name, indent) in says.flatMap({ says in [(says.title, 0)] + says.names.map { ($0, 1) } }) {
            let line = NSMenuItem(title: name, action: nil, keyEquivalent: "")
            line.isEnabled = false
            line.indentationLevel = indent
            menu.addItem(line)
        }
        menu.addItem(.separator())
        let end = NSMenuItem(title: "Stop", action: #selector(end(_:)), keyEquivalent: "")
        end.target = self
        menu.addItem(end)
        return menu
    }

    @objc private func end(_ sender: Any?) { stop() }
}
