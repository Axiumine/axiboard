// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An eye in the menu bar while something may be looked at: it says what, and
// takes it back. It is this program's own, so it is there whoever asked.

import AppKit

@MainActor final class Sign: NSObject {
    /// What Stop does.
    var stop: () -> Void = {}
    private var item: NSStatusItem?

    func show(_ names: [String]) {
        guard !names.isEmpty else {
            item.map(NSStatusBar.system.removeStatusItem)
            item = nil
            return
        }
        let shown = item ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item = shown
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
