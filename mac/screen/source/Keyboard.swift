// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which key writes what, in the keyboard the user has now: in another one the
// same letter is another key, and that one might close the window.

import Carbon

@MainActor enum Keyboard {
    /// The keys that write nothing are the same on every keyboard.
    private static let named: [String: Int] = [
        "enter": kVK_Return, "tab": kVK_Tab, "escape": kVK_Escape, "backspace": kVK_Delete, "delete": kVK_ForwardDelete, "space": kVK_Space, "up": kVK_UpArrow, "down": kVK_DownArrow, "left": kVK_LeftArrow,
        "right": kVK_RightArrow, "home": kVK_Home, "end": kVK_End, "pageup": kVK_PageUp, "pagedown": kVK_PageDown,
    ]
    private static let keys: ClosedRange<UInt16> = 0...127

    /// The key that writes this letter with what is held under it, which is what a program looks for; nil when there is none.
    static func code(of key: String, with held: [Modifier]) -> UInt16? {
        if let code = named[key] { return UInt16(code) }
        // Some keyboards write other letters while ⌘ is down: those are the ones a shortcut goes by.
        let state = held.contains(.main) ? UInt32(cmdKey >> 8) : 0
        return layout().flatMap { layout in keys.first { letter(of: $0, state, in: layout) == key } }
    }

    /// Whether what is typed goes to an input method first, such as Pinyin.
    static var isComposing: Bool {
        guard let source = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue(), let type = TISGetInputSourceProperty(source, kTISPropertyInputSourceType) else { return true }
        return !CFEqual(Unmanaged<CFString>.fromOpaque(type).takeUnretainedValue(), kTISTypeKeyboardLayout)
    }

    private static func layout() -> Data? {
        guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(), let data = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
        return Unmanaged<CFData>.fromOpaque(data).takeUnretainedValue() as Data
    }

    private static func letter(of key: UInt16, _ state: UInt32, in layout: Data) -> String? {
        var (dead, count, letters) = (UInt32(0), 0, [UniChar](repeating: 0, count: 4))
        let isKnown = layout.withUnsafeBytes { bytes in
            guard let table = bytes.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return false }
            return UCKeyTranslate(table, key, UInt16(kUCKeyActionDown), state, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, letters.count, &count, &letters) == noErr
        }
        return isKnown && count > 0 ? String(utf16CodeUnits: letters, count: count) : nil
    }
}
