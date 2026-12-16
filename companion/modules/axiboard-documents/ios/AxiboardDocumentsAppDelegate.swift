// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import ExpoModulesCore

/// The documents other apps opened Axiboard with, by path: the security-scoped
/// URL the system handed over (the file itself when `inPlace`, a copy in the
/// app's Inbox otherwise), kept while the app runs.
final class OpenedDocuments {
  static let shared = OpenedDocuments()

  struct Opened {
    let url: URL
    let inPlace: Bool
  }

  // The app delegate (main thread) and the module's async functions (another queue) both use it.
  private let lock = NSLock()
  private var byPath: [String: Opened] = [:]
  private var launch: URL?
  private var launchTaken = false

  /// Keeps the URL, once per path: its security-scoped access starts the first time only.
  func add(_ url: URL, inPlace: Bool) {
    lock.lock()
    defer { lock.unlock() }
    let path = url.standardizedFileURL.path
    if byPath[path] == nil {
      if inPlace {
        _ = url.startAccessingSecurityScopedResource()
      }
      byPath[path] = Opened(url: url, inPlace: inPlace)
    }
    if !launchTaken && launch == nil {
      launch = url
    }
  }

  func opened(_ url: URL) -> Opened? {
    lock.lock()
    defer { lock.unlock() }
    return byPath[url.standardizedFileURL.path]
  }

  /// The first document of a cold start, once.
  func takeLaunch() -> URL? {
    lock.lock()
    defer { lock.unlock() }
    launchTaken = true
    let url = launch
    launch = nil
    return url
  }
}

/// Every URL the app is opened with goes through here (Expo forwards the scene's
/// URL contexts too, with `.openInPlace`). A file is kept, then left to the router.
public class AxiboardDocumentsAppDelegate: ExpoAppDelegateSubscriber {
  public func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    if url.isFileURL {
      OpenedDocuments.shared.add(url, inPlace: (options[.openInPlace] as? Bool) ?? false)
    }
    return false
  }
}
