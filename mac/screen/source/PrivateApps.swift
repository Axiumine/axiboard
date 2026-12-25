// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which windows keep the user's passwords, as src/main/screen/private-apps.ts
// knows them: the build puts its list, private-apps.json, in this program.

import Foundation

/// The letters and digits of a name, in lower case.
func letters(of name: String) -> String {
    String(String.UnicodeScalarView(name.lowercased().unicodeScalars.filter { scalar in
        switch scalar.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber, .letterNumber, .otherNumber: return true
        default: return false
        }
    }))
}

struct PrivateApps: Decodable {
    /// The letters that nothing else has: they may be anywhere in a name.
    let brands: [String]
    /// Everyday words: only as the whole name, or the last part of an id.
    let words: [String]
    let browsers: [String]
    /// In the title of a browser's page, beside the brands.
    let inBrowser: [String]
    /// The whole title of such a page.
    let pages: [String]

    func has(_ window: ScreenWindow) -> Bool {
        let names = [window.app, window.bundle].compactMap { $0 }
        if names.contains(where: isOne) { return true }
        guard let title = window.title else { return false }
        // One whose program the system does not name is known by its title alone.
        let isNameless = letters(of: window.app).isEmpty
        if isNameless && isOne(title) { return true }
        return (isNameless || names.contains { holds(letters(of: $0), browsers) }) && isPage(title)
    }

    private func isPage(_ title: String) -> Bool {
        // What follows is the name of the browser.
        let end = [" - ", " – ", " — ", " | "].compactMap { title.range(of: $0)?.lowerBound }.min() ?? title.endIndex
        return holds(letters(of: title), brands) || holds(letters(of: title), inBrowser) || pages.contains(letters(of: String(title[..<end])))
    }

    private func isOne(_ name: String) -> Bool {
        let last = name.split(separator: ".").last.map(String.init) ?? ""
        return holds(letters(of: name), brands) || words.contains(letters(of: name)) || words.contains(letters(of: last))
    }

    private func holds(_ name: String, _ some: [String]) -> Bool { some.contains { name.contains($0) } }
}
