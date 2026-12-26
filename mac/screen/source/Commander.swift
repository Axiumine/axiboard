// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who is at the other end of the channel. Only Axiboard may be: the app this
// program is in, signed by the same team.
//
// This stops a program that is not Axiboard. It is no barrier against one that
// acts as Axiboard: anyone on this computer may start the app itself as plain
// Node, with a script of theirs, and it is still Axiboard to the system. What
// holds then is that the user has to unlock this program (Password.swift), that
// it says in the menu bar what may be looked at, and its limits (Desk.swift).

import Foundation
import Security

struct Commander {
    let pid: pid_t
    private let token: audit_token_t

    /// The process that made the channel; nil when it is not a channel between two processes.
    init?(channel: Int32) {
        var token = audit_token_t()
        var size = socklen_t(MemoryLayout<audit_token_t>.size)
        guard getsockopt(channel, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) == 0 else { return nil }
        self.token = token
        pid = pid_t(token.val.5)
    }

    /// The app this program is in: its id is that app's with ".screen" after it.
    var isTheApp: Bool {
        guard let own = Signature.own, own.id.hasSuffix(".screen") else { return false }
        let app = own.id.dropLast(".screen".count)
        // Built from the sources, without a certificate, neither has a team.
        let team = own.team.map { " and anchor apple generic and certificate leaf[subject.OU] = \"\($0)\"" } ?? ""
        var requirement: SecRequirement?
        guard SecRequirementCreateWithString("identifier \"\(app)\"\(team)" as CFString, [], &requirement) == errSecSuccess, let requirement else { return false }
        let which = [kSecGuestAttributeAudit: withUnsafeBytes(of: token) { Data($0) }] as CFDictionary
        var code: SecCode?
        guard SecCodeCopyGuestWithAttributes(nil, which, [], &code) == errSecSuccess, let code else { return false }
        return SecCodeCheckValidity(code, [], requirement) == errSecSuccess
    }
}

private struct Signature {
    let id: String
    let team: String?

    static var own: Signature? {
        var code: SecCode?
        var file: SecStaticCode?
        var found: CFDictionary?
        guard SecCodeCopySelf([], &code) == errSecSuccess, let code,
              SecCodeCopyStaticCode(code, [], &file) == errSecSuccess, let file,
              SecCodeCopySigningInformation(file, SecCSFlags(rawValue: kSecCSSigningInformation), &found) == errSecSuccess,
              let about = found as? [CFString: Any], let id = about[kSecCodeInfoIdentifier] as? String else { return nil }
        return Signature(id: id, team: about[kSecCodeInfoTeamIdentifier] as? String)
    }
}
