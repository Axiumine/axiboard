// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whoever else is at the mouse or the keyboard, noticed as it happens. What this
// program does carries a mark, new at each start, and is not counted; all else
// is: the user, and any other program. It only listens, and keeps no more than a
// number: never which key it was.

import CoreGraphics
import Foundation

final class Watch: @unchecked Sendable {
    /// The mark on what is made here.
    static let mark = Int64.random(in: 1...Int64.max)
    private static let kinds: [CGEventType] = [
        .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp, .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .scrollWheel, .keyDown, .keyUp,
        .flagsChanged,
    ]

    private let lock = NSLock()
    private var count = 0
    private var tap: CFMachPort?
    private var loop: CFRunLoop?

    /// Counts from now on; false when the system does not let it. On a thread of its own, so that what the main one does delays nothing.
    func start() -> Bool {
        if tap.map(CGEvent.tapIsEnabled) == true { return true }
        stop()
        let mask = Self.kinds.reduce(CGEventMask(0)) { $0 | 1 << CGEventMask($1.rawValue) }
        let heard: CGEventTapCallBack = { _, type, event, watch in
            if let watch { Unmanaged<Watch>.fromOpaque(watch).takeUnretainedValue().hear(type, event) }
            return Unmanaged.passUnretained(event)
        }
        guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: heard, userInfo: Unmanaged.passUnretained(self).toOpaque()),
              let source = CFMachPortCreateRunLoopSource(nil, tap, 0) else { return false }
        self.tap = tap
        let isRunning = DispatchSemaphore(value: 0)
        let thread = Thread { [self] in
            loop = CFRunLoopGetCurrent()
            CFRunLoopAddSource(loop, source, .commonModes)
            isRunning.signal()
            CFRunLoopRun()
        }
        thread.qualityOfService = .userInteractive
        thread.start()
        isRunning.wait()
        return CGEvent.tapIsEnabled(tap: tap)
    }

    func stop() {
        guard let tap else { return }
        CGEvent.tapEnable(tap: tap, enable: false)
        CFMachPortInvalidate(tap)
        if let loop { CFRunLoopStop(loop) }
        (self.tap, loop) = (nil, nil)
    }

    /// How much there was since the last call.
    func take() -> Int {
        lock.withLock {
            defer { count = 0 }
            return count
        }
    }

    private func hear(_ type: CGEventType, _ event: CGEvent) {
        // The system turns it off when it is slow: what happened then nobody knows, so it counts as somebody.
        let isOff = type == .tapDisabledByTimeout || type == .tapDisabledByUserInput
        if isOff, let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        if isOff || event.getIntegerValueField(.eventSourceUserData) != Self.mark { lock.withLock { count += 1 } }
    }
}
