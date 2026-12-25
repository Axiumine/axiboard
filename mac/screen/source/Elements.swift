// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the system says is on the screen, as a screen reader hears it: whose
// window has the keys, which one is to come to the front, and what a place is
// called. What is read is told to the app and kept nowhere.

import AppKit
import ApplicationServices

/// The number of the window an element is in, by which all else here knows it.
@_silgen_name("_AXUIElementGetWindow")
private func windowNumber(of element: AXUIElement, _ number: UnsafeMutablePointer<CGWindowID>) -> AXError

struct Element: @unchecked Sendable, Equatable {
    /// A program that does not answer holds nobody up for longer, in seconds.
    private static let patience: Float = 0.25

    private let element: AXUIElement

    private init(_ element: AXUIElement) {
        self.element = element
        AXUIElementSetMessagingTimeout(element, Self.patience)
    }

    static var system: Element { Element(AXUIElementCreateSystemWide()) }
    static func program(_ pid: Int32) -> Element { Element(AXUIElementCreateApplication(pid)) }

    func at(_ place: Place) -> Element? {
        var found: AXUIElement?
        return AXUIElementCopyElementAtPosition(element, Float(place.x), Float(place.y), &found) == .success ? found.map(Element.init) : nil
    }

    var pid: Int32? {
        var pid: pid_t = 0
        return AXUIElementGetPid(element, &pid) == .success ? pid : nil
    }

    var window: String? {
        var number: CGWindowID = 0
        return windowNumber(of: element, &number) == .success && number != 0 ? String(number) : nil
    }

    private struct Silent: Error {}

    /// Nil when it has none; throws when it does not say.
    private func told(_ name: String) throws -> CFTypeRef? {
        var value: CFTypeRef?
        switch AXUIElementCopyAttributeValue(element, name as CFString, &value) {
        case .success: return value
        case .noValue, .attributeUnsupported: return nil
        default: throw Silent()
        }
    }

    subscript(_ name: String) -> CFTypeRef? { (try? told(name)) ?? nil }

    /// The menu with the sign of the Mac, which every program has as its first.
    var systemMenu: Element? { other(kAXMenuBarAttribute)?.others(kAXChildrenAttribute).first }

    /// Of a program: only one that says it has no menus, or that the first is closed, does not have it open.
    var maySystemMenuBeOpen: Bool {
        do {
            guard try told(kAXMenuBarAttribute) != nil else { return false }
            return try systemMenu?.told(kAXSelectedAttribute) as? Bool ?? true
        } catch { return true }
    }

    static func == (one: Element, other: Element) -> Bool { CFEqual(one.element, other.element) }

    func text(_ name: String) -> String? {
        let text = (self[name] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return text.isEmpty ? nil : text
    }

    func other(_ name: String) -> Element? { (try? answered(name)) ?? nil }

    /// Throws when it does not say.
    func answered(_ name: String) throws -> Element? {
        guard let value = try told(name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return Element(unsafeDowncast(value, to: AXUIElement.self))
    }

    /// Throws when it does not say.
    func isOfKind(_ subrole: String) throws -> Bool { try told(kAXSubroleAttribute) as? String == subrole }

    func others(_ name: String) -> [Element] { (self[name] as? [AXUIElement] ?? []).map(Element.init) }

    /// Whether it has such a thing to turn on.
    @discardableResult func turnOn(_ name: String) -> Bool { AXUIElementSetAttributeValue(element, name as CFString, kCFBooleanTrue) == .success }
    func press(_ name: String) { AXUIElementPerformAction(element, name as CFString) }
}

/// What a place is, for the user to know it by.
enum Things {
    /// What can be pressed or written in: what it holds, such as its own text, is not what is asked for.
    private static let whole: Set<String> = [
        kAXButtonRole, kAXCheckBoxRole, kAXRadioButtonRole, kAXPopUpButtonRole, kAXMenuButtonRole, kAXMenuItemRole, kAXMenuBarItemRole, kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole, kAXSliderRole,
        kAXDisclosureTriangleRole, kAXIncrementorRole, "AXLink", "AXSwitch", "AXCell",
    ]
    /// What the Finder shows a file with. What holds them all is not among these: its address is that of the folder that is open, whatever is in it.
    private static let ofOneFile: Set<String> = [kAXImageRole, kAXStaticTextRole, kAXTextFieldRole, kAXCellRole, kAXRowRole]
    private static let mostUp = 6
    private static let mostDown = 12

    static func isForPassword(_ element: Element) -> Bool { (try? saysItIsForPassword(element)) == true }
    /// Throws when it does not say.
    static func saysItIsForPassword(_ element: Element) throws -> Bool { try element.isOfKind(kAXSecureTextFieldSubrole) }

    static func thing(of found: Element) -> Thing? {
        var (at, up): (Element?, Int) = (found, 0)
        while let element = at, up < mostUp {
            if let role = element.text(kAXRoleAttribute), whole.contains(role) { return told(element, role, found) }
            (at, up) = (element.other(kAXParentAttribute), up + 1)
        }
        return found.text(kAXRoleAttribute).flatMap { told(found, $0, found) }
    }

    /// Where the file is stays here: the app is told only that it is a folder.
    private static func isFolder(_ found: Element) -> Bool {
        guard let pid = found.pid, NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.finder" else { return false }
        var at: Element? = found
        while let element = at, let role = element.text(kAXRoleAttribute), ofOneFile.contains(role) {
            if let url = element[kAXURLAttribute] as? URL { return isSurelyFolder(url) }
            at = element.other(kAXParentAttribute)
        }
        return false
    }

    private static func told(_ element: Element, _ role: String, _ found: Element) -> Thing {
        Thing(name: name(of: element, role) ?? "", role: (role.hasPrefix("AX") ? String(role.dropFirst(2)) : role).lowercased(), isPassword: isForPassword(element), isFolder: isFolder(found) ? true : nil)
    }

    /// Never what is written in a field, which is the user's.
    private static func name(of element: Element, _ role: String) -> String? {
        let own = [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute, kAXHelpAttribute]
        for name in own { if let text = element.text(name) { return text } }
        if let label = element.other(kAXTitleUIElementAttribute) { return label.text(kAXValueAttribute) ?? label.text(kAXTitleAttribute) }
        if [kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole].contains(role) { return nil }
        if role == kAXStaticTextRole { return element.text(kAXValueAttribute) }
        return written(in: element)
    }

    /// The first text inside, of one that has no name of its own.
    private static func written(in element: Element) -> String? {
        var (waiting, seen) = (element.others(kAXChildrenAttribute), 0)
        while !waiting.isEmpty, seen < mostDown {
            let next = waiting.removeFirst()
            seen += 1
            if next.text(kAXRoleAttribute) == kAXStaticTextRole, let text = next.text(kAXValueAttribute) { return text }
            waiting += next.others(kAXChildrenAttribute)
        }
        return nil
    }
}
