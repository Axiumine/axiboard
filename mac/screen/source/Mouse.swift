// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse and the keyboard of this Mac. Each click says where it is, and each
// key what is held under it, so that nothing the user moves or holds at that
// moment goes with it. A text goes as letters, never as keys. What may be done,
// and when, is decided before (Hands.swift).

import AppKit
import Carbon

@MainActor final class Mouse: Touch {
    /// Keys that a real keyboard sends with these marks: programs look for them.
    private static let marks: [Int: CGEventFlags] = Dictionary(uniqueKeysWithValues:
        [kVK_UpArrow, kVK_DownArrow, kVK_LeftArrow, kVK_RightArrow].map { ($0, [.maskNumericPad, .maskSecondaryFn]) }
            + [kVK_Home, kVK_End, kVK_PageUp, kVK_PageDown, kVK_ForwardDelete].map { ($0, .maskSecondaryFn) })
    private static let held: [Modifier: CGEventFlags] = [.main: .maskCommand, .shift: .maskShift, .alt: .maskAlternate]
    private static let holding: CGEventFlags = [.maskCommand, .maskShift, .maskAlternate, .maskControl]

    private static let mostDragged = 5

    private let windows: () -> [ScreenWindow]
    private let forget: () -> Void
    private let watcher = Watch()
    private let source: CGEventSource?
    private var runCommands: [Int32: Bool] = [:]
    /// Those that were asked to tell what their windows hold.
    private var told: Set<Int32> = []
    /// What has the keys, as `front` found it: whether it is a field for a password, and whether it said so.
    private var isPasswordInFront = false
    private(set) var isSilent = false
    /// What one of them needs to have it ready, in seconds.
    private static let telling = 0.3

    /// `forget`: which program each process is.
    init(windows: @escaping () -> [ScreenWindow], forget: @escaping () -> Void) {
        (self.windows, self.forget) = (windows, forget)
        source = CGEventSource(stateID: .privateState)
        source?.userData = Watch.mark
        // Without it the system would not hear the user for a moment after each thing done here.
        source?.localEventsSuppressionInterval = 0
    }

    var mayAct: Bool { AXIsProcessTrusted() }

    func askToAct() { AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary) }

    // --- What is where ---

    func under(_ at: Place) -> ScreenWindow? { under(at, among: windows()) }

    /// Of what is dragged, what is under it: it would fall there.
    private func under(_ at: Place, among all: [ScreenWindow]) -> ScreenWindow? {
        // AppKit counts from the bottom of the first display.
        let place = NSPoint(x: at.x, y: CGDisplayBounds(CGMainDisplayID()).height - at.y)
        var number = 0
        for _ in 0...Self.mostDragged {
            number = NSWindow.windowNumber(at: place, belowWindowWithWindowNumber: number)
            guard let window = all.first(where: { $0.id == String(number) }) else { return nil }
            if !window.isDragged { return window.isPlain ? window : menu(window, at, among: all) }
        }
        return nil
    }

    /// The bar of the menus is a window of the system's, and each menu in it is of the program that has the bar now.
    private func menu(_ window: ScreenWindow, _ at: Place, among all: [ScreenWindow]) -> ScreenWindow {
        if window.bundle != nil { return Element.program(window.pid).maySystemMenuBeOpen ? Self.systemMenu(window) : window }
        guard let item = Element.system.at(at), item.text(kAXRoleAttribute) == kAXMenuBarItemRole, let pid = item.pid, pid == NSWorkspace.shared.menuBarOwningApplication?.processIdentifier,
              let program = all.first(where: { $0.pid == pid }) else { return window }
        let own = ScreenWindow(id: window.id, app: program.app, bundle: program.bundle, title: nil, pid: pid, area: window.area, isPlain: false)
        // One that does not say which is its first may have it there.
        let first = Element.program(pid).systemMenu
        return first == nil || first == item ? Self.systemMenu(own) : own
    }

    /// The first menu of every program is not its own: it restarts the Mac, ends other programs and opens the settings.
    private static func systemMenu(_ of: ScreenWindow) -> ScreenWindow { ScreenWindow(id: of.id, app: "System Settings", bundle: "com.apple.systempreferences", title: nil, pid: of.pid, area: of.area, isPlain: false) }

    /// None is an answer; no answer is not.
    private func keys(of program: Element) -> Element? {
        do {
            let focused = try program.answered(kAXFocusedUIElementAttribute)
            isPasswordInFront = try focused.map(Things.saysItIsForPassword) ?? false
            return focused
        } catch {
            isSilent = true
            return nil
        }
    }

    /// What lies over the middle of it and is no window of a program, such as what opens programs, may take the keys first. An open menu has them too.
    func front() -> ScreenWindow? {
        (isPasswordInFront, isSilent) = (false, false)
        let all = windows()
        guard let program = Element.system.other(kAXFocusedApplicationAttribute), let pid = program.pid else { return nil }
        let focused = keys(of: program)
        guard let number = focused?.window ?? program.other(kAXFocusedWindowAttribute)?.window, let window = all.first(where: { $0.id == number && $0.pid == pid }) else { return nil }
        if all.contains(where: { $0.pid == pid && $0.isMenu }), program.maySystemMenuBeOpen { return Self.systemMenu(window) }
        let over = under(Place(x: window.area.x + window.area.width / 2, y: window.area.y + window.area.height / 2), among: all)
        return over.flatMap { $0.isPlain || $0.pid == pid ? nil : $0 } ?? window
    }

    /// One whose files cannot be read may.
    func canRunCommands(_ window: ScreenWindow) -> Bool {
        if let known = runCommands[window.pid] { return known }
        let info = NSRunningApplication(processIdentifier: window.pid)?.bundleURL.flatMap(Bundle.init)?.infoDictionary
        let can = info.map(AxiboardScreen.canRunCommands) ?? true
        runCommands[window.pid] = can
        return can
    }

    func raise(_ window: ScreenWindow) {
        let program = Element.program(window.pid)
        program.others(kAXWindowsAttribute).first { $0.window == window.id }?.press(kAXRaiseAction)
        program.turnOn(kAXFrontmostAttribute)
    }

    func isOnDisplay(_ at: Place) -> Bool {
        var count: UInt32 = 0
        return CGGetDisplaysWithPoint(CGPoint(at), 0, nil, &count) == .success && count > 0
    }

    var pointer: Place {
        let at = CGEvent(source: nil)?.location ?? .zero
        return Place(x: at.x, y: at.y)
    }

    /// A password that is being typed is one, whatever the program says of its field.
    func thing(at place: Place?) async -> Found? {
        guard let pid = (place.map(under) ?? front())?.pid else { return nil }
        // One made with Electron says what is in its windows only when it is asked to.
        if told.insert(pid).inserted, Element.program(pid).turnOn("AXManualAccessibility") { try? await Task.sleep(for: .seconds(Self.telling)) }
        // Away from the main thread: a program that is slow to answer holds no stop up.
        let isTyped = place == nil && isSecret
        return await Task.detached {
            guard let element = place.map({ Element.system.at($0) }) ?? Element.system.other(kAXFocusedUIElementAttribute), let thing = Things.thing(of: element) else { return nil }
            return Found(thing: isTyped ? Thing(name: thing.name, role: thing.role, isPassword: true, isFolder: thing.isFolder) : thing, window: element.window, pid: element.pid)
        }.value
    }

    var copies: Int { NSPasteboard.general.changeCount }

    // --- Whoever else is there ---

    func watch() -> Bool {
        // A number a program had may be another's by now.
        (runCommands, told) = ([:], [])
        forget()
        return source != nil && watcher.start()
    }

    func unwatch() { watcher.stop() }
    func touches() -> Int { watcher.take() }

    var isHeld: Bool {
        let isButtonDown = [CGMouseButton.left, .right, .center].contains { CGEventSource.buttonState(.hidSystemState, button: $0) }
        return isButtonDown || !CGEventSource.flagsState(.hidSystemState).isDisjoint(with: Self.holding)
    }

    var isSecret: Bool { IsSecureEventInputEnabled() || isPasswordInFront }
    var isComposing: Bool { Keyboard.isComposing }

    // --- What it does ---

    func move(to at: Place, holding button: Button?) {
        let kind: CGEventType = switch button {
        case .left: .leftMouseDragged
        case .right: .rightMouseDragged
        case nil: .mouseMoved
        }
        post(CGEvent(mouseEventSource: source, mouseType: kind, mouseCursorPosition: CGPoint(at), mouseButton: button == .right ? .right : .left))
    }

    func press(_ button: Button, _ isDown: Bool, at: Place, time: Int) {
        let kind: CGEventType = button == .left ? (isDown ? .leftMouseDown : .leftMouseUp) : (isDown ? .rightMouseDown : .rightMouseUp)
        let event = CGEvent(mouseEventSource: source, mouseType: kind, mouseCursorPosition: CGPoint(at), mouseButton: button == .right ? .right : .left)
        event?.setIntegerValueField(.mouseEventClickState, value: Int64(time))
        post(event)
    }

    func turn(down: Bool, at: Place) {
        let event = CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1, wheel1: down ? -1 : 1, wheel2: 0, wheel3: 0)
        event?.location = CGPoint(at)
        post(event)
    }

    func code(of key: String, with held: [Modifier]) -> UInt16? { Keyboard.code(of: key, with: held) }

    func key(_ code: UInt16, _ isDown: Bool, with held: [Modifier]) {
        post(CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: isDown), held.reduce(Self.marks[Int(code)] ?? []) { $0.union(Self.held[$1] ?? []) })
    }

    func letter(_ letter: Character) {
        let units = Array(String(letter).utf16)
        for isDown in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: isDown)
            event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            post(event)
        }
    }

    func letGoOfAll() -> Bool {
        let buttons = [Button.left, .right].filter { isDown(.button($0)) }
        let codes = (UInt16(0)...127).filter { isDown(.key($0)) }
        for button in buttons { press(button, false, at: pointer, time: 1) }
        for code in codes { key(code, false, with: []) }
        return buttons.isEmpty && codes.isEmpty
    }

    /// Down for the programs, and not on the user's own mouse and keyboard.
    func isDown(_ what: Pressed) -> Bool {
        let isDown = { (state: CGEventSourceStateID) in
            switch what {
            case .button(let button): CGEventSource.buttonState(state, button: button == .left ? .left : .right)
            case .key(let code): CGEventSource.keyState(state, key: code)
            }
        }
        return isDown(.combinedSessionState) && !isDown(.hidSystemState)
    }

    /// Nothing is under it but what it says, whatever the user holds.
    private func post(_ event: CGEvent?, _ flags: CGEventFlags = []) {
        event?.flags = flags
        event?.post(tap: .cghidEventTap)
    }
}

private extension CGPoint {
    init(_ at: Place) { self.init(x: at.x, y: at.y) }
}
