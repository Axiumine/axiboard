// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen of this Mac: which windows there are, and pictures of them. A
// picture goes to the app and nowhere else: never to the disk or to a log.

import AppKit
import ScreenCaptureKit

@MainActor final class Screen: Sight {
    /// The longest side of a picture, in pixels: a larger display is made smaller.
    private static let mostSide = 5120.0

    private let commander: Int32
    /// The ids of the programs, by their process: they are asked for at each thing the hands do.
    private var bundles: [Int32: String?] = [:]

    init(commander: Int32) { self.commander = commander }

    /// Locked, or another user is at the screen.
    var isScreenLocked: Bool {
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any] else { return true }
        return session["CGSSessionScreenIsLocked"] as? Bool == true || session[kCGSessionOnConsoleKey] as? Bool != true
    }

    var mayRecord: Bool { CGPreflightScreenCaptureAccess() }

    func askToRecord() { CGRequestScreenCaptureAccess() }

    /// A process that is gone may have left its number to another.
    func forgetPrograms() { bundles = [:] }

    func windows() -> [ScreenWindow] {
        let all = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[CFString: Any]] ?? []
        return all.compactMap { about in
            guard let id = about[kCGWindowNumber] as? Int, let pid = about[kCGWindowOwnerPID] as? Int32, about[kCGWindowAlpha] as? Double != 0,
                  let bounds = about[kCGWindowBounds] as? NSDictionary, let place = CGRect(dictionaryRepresentation: bounds) else { return nil }
            let layer = about[kCGWindowLayer] as? Int
            // One that does not say where it is counts as behind, which is no menu.
            return ScreenWindow(
                id: String(id), app: about[kCGWindowOwnerName] as? String ?? "", bundle: bundle(of: pid), title: about[kCGWindowName] as? String, pid: pid, area: Area(place), isPlain: layer == 0,
                isBehind: (layer ?? -1) < 0, isDragged: layer == Int(CGWindowLevelForKey(.draggingWindow)))
        }
    }

    private func bundle(of pid: Int32) -> String? {
        if let known = bundles[pid] { return known }
        let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
        bundles[pid] = .some(bundle)
        return bundle
    }

    func look(at window: ScreenWindow) async -> Picture? {
        guard let found = await shareable()?.windows.first(where: { String($0.windowID) == window.id }) else { return nil }
        return await picture(of: SCContentFilter(desktopIndependentWindow: found), area: window.area)
    }

    func lookAtDisplay() async -> Picture? {
        guard let content = await shareable(), let pointer = CGEvent(source: nil)?.location,
              let display = content.displays.first(where: { $0.frame.contains(pointer) }) ?? content.displays.first else { return nil }
        let ours = content.applications.filter { isOurs(app: $0.applicationName, pid: $0.processID, commander: commander) }
        return await picture(of: SCContentFilter(display: display, excludingApplications: ours, exceptingWindows: []), area: Area(display.frame))
    }

    private func shareable() async -> SCShareableContent? {
        // Asked without the permission, the system would show its question by itself.
        guard mayRecord else { return nil }
        return try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    }

    private func picture(of what: SCContentFilter, area: Area) async -> Picture? {
        let size = what.contentRect.size
        let scale = min(Double(what.pointPixelScale), Self.mostSide / max(size.width, size.height, 1))
        let how = SCStreamConfiguration()
        (how.width, how.height) = (Int((size.width * scale).rounded()), Int((size.height * scale).rounded()))
        how.showsCursor = false
        how.ignoreShadowsSingleWindow = true
        how.captureResolution = .best
        guard how.width > 0, how.height > 0, let image = try? await SCScreenshotManager.captureImage(contentFilter: what, configuration: how) else { return nil }
        return Self.pixels(of: image).map { Picture(width: image.width, height: image.height, pixels: $0, area: area) }
    }

    private static func pixels(of image: CGImage) -> Data? {
        var pixels = Data(count: image.width * image.height * 4)
        let isDrawn = pixels.withUnsafeMutableBytes { bytes in
            guard let colors = CGColorSpace(name: CGColorSpace.sRGB),
                  let context = CGContext(
                    data: bytes.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4, space: colors,
                    bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return true
        }
        return isDrawn ? pixels : nil
    }
}

private extension Area {
    init(_ rect: CGRect) { self.init(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height) }
}
