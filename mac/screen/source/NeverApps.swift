// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs that no mouse and no key of Axiboard's ever touches, as
// src/main/hands/never.ts knows them: the build puts its list, never-apps.json,
// in this program. A Mac tells one thing more, which needs no list: what a
// program says it is, in its own files.

import Foundation

/// In the order they are looked for: src/main/hands/never.ts has the words of each for the user.
enum WhyNever: String, Encodable, CaseIterable { case ours, passwords, commands, settings, asks, opens, elsewhere, unknown }

struct NeverApps: Decodable {
    private struct Names: Decodable {
        let brands: [String]
        let words: [String]
    }
    private let lists: [(why: WhyNever, names: Names)]

    init(from decoder: Decoder) throws {
        let all = try decoder.singleValueContainer().decode([String: Names].self)
        lists = WhyNever.allCases.compactMap { why in
            all[why.rawValue].map { (why, Names(brands: $0.brands.map(Self.bare), words: $0.words.map(Self.bare))) }
        }
        guard lists.count == all.count else { throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "A list that nobody knows")) }
    }

    func why(_ window: ScreenWindow) -> WhyNever? {
        let names = [window.app, window.bundle ?? ""]
        if names.allSatisfy({ letters(of: $0).isEmpty }) { return .unknown }
        if Self.isForDevelopers(window.title ?? "") { return .commands }
        return lists.first { _, list in names.contains { Self.isOne($0, list) } }?.why
    }

    /// The tools of a browser's page run what is typed in them.
    private static func isForDevelopers(_ title: String) -> Bool {
        title.range(of: #"^(devtools|developer tools)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    private static func isOne(_ name: String, _ list: Names) -> Bool {
        let last = name.split(separator: ".").last.map(String.init) ?? ""
        return list.brands.contains { bare(name).contains($0) } || list.words.contains(bare(name)) || list.words.contains(bare(last))
    }

    /// Without the accents, which each system writes its own way.
    private static func bare(_ name: String) -> String { letters(of: name.decomposedStringWithCompatibilityMapping) }
}

/// What a program says it is, in its Info.plist: one for developers, or one that opens files to run them, can run commands.
func canRunCommands(_ info: [String: Any]) -> Bool {
    let types = info["CFBundleDocumentTypes"] as? [[String: Any]] ?? []
    return info["LSApplicationCategoryType"] as? String == "public.app-category.developer-tools" || types.contains { $0["CFBundleTypeRole"] as? String == "Shell" }
}

/// It is there, and opens nothing but itself: no program or other package, which is a folder too. What leads elsewhere, such as an alias, is none for the system.
func isSurelyFolder(_ url: URL) -> Bool {
    let about = try? url.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey])
    return about?.isDirectory == true && about?.isPackage == false
}
