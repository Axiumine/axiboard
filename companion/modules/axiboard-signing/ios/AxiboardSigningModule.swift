// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import ExpoModulesCore
import LocalAuthentication
import Security

final class SigningException: Exception {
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

/// The key a phone signs a yes to the screen of a Mac with, one for each computer.
/// It is made in the Secure Enclave and never leaves it, each signature takes the
/// user's face or finger, and it ends when those of the phone change.
public class AxiboardSigningModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AxiboardSigning")

    Function("state") { () -> String in
      var error: NSError?
      if LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) { return "ready" }
      return error?.code == LAError.biometryNotEnrolled.rawValue ? "not-set" : "none"
    }

    AsyncFunction("publicKey") { (name: String) -> String? in
      guard let key = self.find(name, LAContext()) else { return nil }
      return try self.pointOf(key)
    }

    AsyncFunction("makeKey") { (name: String) throws -> String in
      self.remove(name)
      return try self.pointOf(try self.make(name))
    }

    AsyncFunction("removeKey") { (name: String) in
      self.remove(name)
    }

    // On a queue of its own: the system's question holds it until the user answers.
    AsyncFunction("sign") { (name: String, text: String, _: String, words: String) throws -> String in
      try self.sign(name, text, words)
    }.runOnQueue(DispatchQueue(label: "com.axiumine.axiboard.signing"))
  }

  private func query(_ name: String) -> [CFString: Any] {
    [kSecClass: kSecClassKey, kSecAttrApplicationTag: Data(name.utf8), kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom]
  }

  private func find(_ name: String, _ context: LAContext) -> SecKey? {
    var wanted = query(name)
    wanted[kSecReturnRef] = true
    wanted[kSecUseAuthenticationContext] = context
    var found: CFTypeRef?
    guard SecItemCopyMatching(wanted as CFDictionary, &found) == errSecSuccess, let found else { return nil }
    return (found as! SecKey)
  }

  private func remove(_ name: String) {
    SecItemDelete(query(name) as CFDictionary)
  }

  private func make(_ name: String) throws -> SecKey {
    var error: Unmanaged<CFError>?
    guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &error) else {
      throw SigningException("FAILED", "The phone could not make a key")
    }
    let attributes: [CFString: Any] = [
      kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits: 256,
      kSecAttrTokenID: kSecAttrTokenIDSecureEnclave,
      kSecPrivateKeyAttrs: [
        kSecAttrIsPermanent: true,
        kSecAttrApplicationTag: Data(name.utf8),
        kSecAttrAccessControl: access,
      ] as [CFString: Any],
    ]
    guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
      throw SigningException("FAILED", "The phone could not make a key")
    }
    return key
  }

  /// The key as the Mac reads it: 4, then the two coordinates (X9.63).
  private func pointOf(_ key: SecKey) throws -> String {
    guard let shared = SecKeyCopyPublicKey(key), let bytes = SecKeyCopyExternalRepresentation(shared, nil) else {
      throw SigningException("FAILED", "The phone could not read its key")
    }
    return (bytes as Data).base64EncodedString()
  }

  private func sign(_ name: String, _ text: String, _ words: String) throws -> String {
    guard let data = Data(base64Encoded: text) else { throw SigningException("FAILED", "This is no text to sign") }
    let context = LAContext()
    context.localizedReason = words
    guard let key = find(name, context) else {
      throw SigningException("NO_KEY", "This phone has no key for that computer")
    }
    var error: Unmanaged<CFError>?
    guard let signature = SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, data as CFData, &error) else {
      throw refusal(error?.takeRetainedValue())
    }
    return (signature as Data).base64EncodedString()
  }

  private func refusal(_ error: CFError?) -> SigningException {
    guard let error = error as Error? as NSError? else { return SigningException("FAILED", "The phone could not sign") }
    let cancelled = [LAError.userCancel.rawValue, LAError.systemCancel.rawValue, LAError.appCancel.rawValue, LAError.userFallback.rawValue]
    if error.domain == LAErrorDomain && cancelled.contains(error.code) { return SigningException("CANCELLED", "It was cancelled") }
    // A key made for other faces or fingers than those the phone has now.
    if error.domain == NSOSStatusErrorDomain && error.code == Int(errSecAuthFailed) {
      return SigningException("CHANGED", "The face or the fingerprints of this phone changed")
    }
    return SigningException("FAILED", "The phone could not sign")
  }
}
