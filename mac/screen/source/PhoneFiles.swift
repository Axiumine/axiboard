// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phones that may say yes to the screen, each in a file of its own, in a
// folder of the system's where only an administrator writes: the other programs
// of the user can read it, and can put no phone of theirs in it. A file or a
// folder that others could have written counts for nothing.
//
// The password is asked by the system, in its own question, which shows the code
// that the phone shows too. Not the name of the phone: whoever asks chooses it,
// and it could hold another code.

import Foundation

@MainActor final class PhoneFiles: PhoneList {
    private static let mostSize = 4096
    /// The user looks at the phone, and types a password.
    private static let askedFor: TimeInterval = 120

    private let folder: String
    private let owner: uid_t
    private let user: uid_t
    private let run: (_ command: String, _ words: String) -> Process
    private var asking: Process?

    /// `id`: of this program, so that a test package has phones of its own. Nil when it could not stand in a path.
    convenience init?(id: String) {
        guard id.range(of: "^[A-Za-z0-9][A-Za-z0-9.-]*$", options: .regularExpression) != nil else { return nil }
        self.init(folder: "/Library/Application Support/\(id)", owner: 0, user: getuid(), run: Self.asAdministrator)
    }

    init(folder: String, owner: uid_t, user: uid_t, run: @escaping (String, String) -> Process) {
        (self.folder, self.owner, self.user, self.run) = (folder, owner, user, run)
    }

    // --- Who may ---

    func all() -> [Phone] {
        guard isTheirs(folder, S_IFDIR), let names = try? FileManager.default.contentsOfDirectory(atPath: folder) else { return [] }
        return names.sorted().compactMap(phone)
    }

    /// What is in a file is believed only when it is what the file is called, and when its id is that of its key.
    private func phone(in name: String) -> Phone? {
        let file = "\(folder)/\(name)"
        guard isTheirs(file, S_IFREG), let bytes = FileManager.default.contents(atPath: file), bytes.count <= Self.mostSize, let told = try? JSONDecoder().decode(Phone.self, from: bytes),
              let key = Data(base64Encoded: told.key), let phone = Phone(name: told.name, key: key, user: told.user), phone == told, phone.user == user, name == Self.file(of: phone) else { return nil }
        return phone
    }

    /// Of the administrator, and nobody else may write in it. A link is neither a file nor a folder.
    private func isTheirs(_ path: String, _ kind: mode_t) -> Bool {
        var about = stat()
        return lstat(path, &about) == 0 && about.st_mode & S_IFMT == kind && about.st_uid == owner && about.st_mode & (S_IWGRP | S_IWOTH) == 0
    }

    private static func file(of phone: Phone) -> String { "\(phone.user)-\(phone.id).json" }

    // --- What the administrator is asked ---

    func add(_ phone: Phone, code: String) async -> Bool {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let bytes = try? encoder.encode(phone) else { return false }
        return await ask(
            Self.toAdd(bytes, as: Self.file(of: phone), in: folder, owner: owner),
            "Axiboard Screen wants to let a phone say yes, with a finger or a face, to what Axiboard may see and do on this Mac.\n\n\(code)\n\nCompare this whole code with the one your phone shows now. If a single letter is different, or there is none, cancel.")
    }

    func remove(_ phone: Phone) async -> Bool {
        await ask("/bin/rm -f '\(folder)/\(Self.file(of: phone))'", "Axiboard Screen wants to take away from the phone “\(phone.name)” the right to say yes to what Axiboard may see and do on this Mac.")
    }

    /// Nothing in it is anybody's words: the folder is this program's, the file is called by digits, and the rest is in base64.
    static func toAdd(_ bytes: Data, as name: String, in folder: String, owner: uid_t) -> String {
        let (file, new) = ("\(folder)/\(name)", "\(folder)/\(name).new")
        return [
            "set -e", "umask 022", "test ! -L '\(folder)'", "/bin/mkdir -p '\(folder)'", "/usr/sbin/chown \(owner) '\(folder)'", "/bin/chmod 755 '\(folder)'", "/bin/rm -f '\(new)'",
            "/bin/echo '\(bytes.base64EncodedString())' | /usr/bin/base64 -D > '\(new)'", "/bin/chmod 644 '\(new)'", "/bin/mv -f '\(new)' '\(file)'",
        ].joined(separator: "; ")
    }

    private static func asAdministrator(_ command: String, _ words: String) -> Process {
        let asks = Process()
        asks.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        asks.arguments = ["-e", "on run argv", "-e", "do shell script (item 1 of argv) with prompt (item 2 of argv) with administrator privileges", "-e", "end run", command, words]
        asks.environment = [:]
        return asks
    }

    func cancel() { asking?.terminate() }

    private func ask(_ command: String, _ words: String) async -> Bool {
        guard asking == nil else { return false }
        let asks = run(command, words)
        for pipe in [\Process.standardInput, \.standardOutput, \.standardError] { asks[keyPath: pipe] = FileHandle.nullDevice }
        asking = asks
        defer { asking = nil }
        let late = Task { [weak asks] in
            try await Task.sleep(for: .seconds(Self.askedFor))
            asks?.terminate()
        }
        defer { late.cancel() }
        return await withCheckedContinuation { answer in
            asks.terminationHandler = { answer.resume(returning: $0.terminationReason == .exit && $0.terminationStatus == 0) }
            do { try asks.run() } catch {
                asks.terminationHandler = nil
                answer.resume(returning: false)
            }
        }
    }
}
