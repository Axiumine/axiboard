// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import ExpoModulesCore
import UniformTypeIdentifiers

final class DocumentException: Exception {
  private let errorCode: String
  private let text: String

  init(_ code: String, _ text: String) {
    self.errorCode = code
    self.text = text
    super.init()
  }

  override var code: String { errorCode }
  override var reason: String { text }
}

/// The Markdown files other apps open Axiboard with: what each one is, its text,
/// and saving it back to the original when the system opened it in place.
public class AxiboardDocumentsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AxiboardDocuments")

    Function("takeLaunchDocument") { () -> [String: Any?]? in
      guard let url = OpenedDocuments.shared.takeLaunch() else { return nil }
      return try? self.describe(url)
    }

    AsyncFunction("describe") { (uri: String) throws -> [String: Any?] in
      try self.describe(try self.fileURL(uri))
    }

    AsyncFunction("readText") { (uri: String, maxBytes: Int) throws -> String in
      let url = try self.fileURL(uri)
      let data = try self.coordinatedRead(url)
      if data.count > maxBytes {
        throw DocumentException("TOO_LARGE", "The file is larger than \(maxBytes / (1024 * 1024)) MB")
      }
      return String(decoding: data, as: UTF8.self)
    }

    AsyncFunction("writeText") { (uri: String, text: String) throws in
      let url = try self.fileURL(uri)
      guard self.canWrite(url) else {
        throw DocumentException("READ_ONLY", "iOS gave Axiboard a copy of this file: save a copy instead")
      }
      try self.coordinatedWrite(url, Data(text.utf8))
    }

    AsyncFunction("resolve") { (uri: String, bookmark: String?) -> String? in
      if let url = URL(string: uri), FileManager.default.isReadableFile(atPath: url.path) {
        return uri
      }
      guard let bookmark, let data = Data(base64Encoded: bookmark) else { return nil }
      var stale = false
      guard let url = try? URL(resolvingBookmarkData: data, bookmarkDataIsStale: &stale) else { return nil }
      OpenedDocuments.shared.add(url, inPlace: true)
      return FileManager.default.isReadableFile(atPath: url.path) ? url.absoluteString : nil
    }
  }

  /// The URL kept for that path (security-scoped), else the URL itself.
  private func fileURL(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL else {
      throw DocumentException("NOT_FOUND", "Not a file")
    }
    return OpenedDocuments.shared.opened(url)?.url ?? url
  }

  private func canWrite(_ url: URL) -> Bool {
    (OpenedDocuments.shared.opened(url)?.inPlace ?? false) && FileManager.default.isWritableFile(atPath: url.path)
  }

  private func describe(_ url: URL) throws -> [String: Any?] {
    let values = try? url.resourceValues(forKeys: [.fileSizeKey])
    let inPlace = OpenedDocuments.shared.opened(url)?.inPlace ?? false
    let bookmark = inPlace ? (try? url.bookmarkData())?.base64EncodedString() : nil
    return [
      "uri": url.absoluteString,
      "name": url.lastPathComponent,
      "size": values?.fileSize,
      "mimeType": UTType(filenameExtension: url.pathExtension)?.preferredMIMEType,
      "canWrite": canWrite(url),
      "persisted": bookmark != nil,
      "bookmark": bookmark,
    ]
  }

  private func coordinatedRead(_ url: URL) throws -> Data {
    var coordinationError: NSError?
    var result: Result<Data, Error> = .failure(DocumentException("NOT_FOUND", "The file is not there any more"))
    NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinationError) { readURL in
      result = Result { try Data(contentsOf: readURL) }
    }
    if coordinationError != nil {
      throw DocumentException("NO_PERMISSION", "Axiboard may not read this file any more")
    }
    do {
      return try result.get()
    } catch {
      throw DocumentException("NOT_FOUND", "The file is not there any more")
    }
  }

  private func coordinatedWrite(_ url: URL, _ data: Data) throws {
    var coordinationError: NSError?
    var failure: Error?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &coordinationError) { writeURL in
      do {
        // In place, not atomic: an atomic write makes a file beside the original, and the access
        // iOS granted covers the file only, not its folder.
        try data.write(to: writeURL)
      } catch {
        failure = error
      }
    }
    if coordinationError != nil || failure != nil {
      throw DocumentException("NO_PERMISSION", "Axiboard may not save this file")
    }
  }
}
