// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An eye in the menu bar while something may be looked at: it says what, and
// takes it back. It is this program's own, so it is there whoever asked.

import AppKit

@MainActor final class Sign: NSObject {
    private static let checkEvery: TimeInterval = 10

    /// What Stop does.
    var stop: () -> Void = {}
    /// Asked now and then while the sign is there, to take away what has lasted its time.
    var check: () -> Void = {}
    private var item: NSStatusItem?
    private var checking: Timer?

    func show(_ names: [String]) {
        guard !names.isEmpty else {
            item.map(NSStatusBar.system.removeStatusItem)
            checking?.invalidate()
            (item, checking) = (nil, nil)
            return
        }
        let shown = item ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item = shown
        checking = checking ?? Timer.scheduledTimer(withTimeInterval: Self.checkEvery, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.check() } }
        let title = "Axiboard may look at your screen"
        shown.button?.image = NSImage(systemSymbolName: "eye", accessibilityDescription: title)
        shown.button?.toolTip = title
        shown.menu = menu(title, names)
    }

    private func menu(_ title: String, _ names: [String]) -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for (name, indent) in [(title, 0)] + names.map({ ($0, 1) }) {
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
