// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
package expo.modules.axiboardsigning

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

private const val STORE = "AndroidKeyStore"
private const val COORDINATE_BYTES = 32

/**
 * The key a phone signs a yes to the screen of a Mac with, one for each computer.
 * It is made in the phone's chip and never leaves it, each signature takes the
 * user's fingerprint or face, and it ends when those of the phone change.
 */
class AxiboardSigningModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("UNAVAILABLE", "The app is not ready", null)

  private val store: KeyStore by lazy { KeyStore.getInstance(STORE).apply { load(null) } }

  override fun definition() = ModuleDefinition {
    Name("AxiboardSigning")

    Function("state") { state() }

    AsyncFunction("publicKey") { name: String -> store.getCertificate(name)?.publicKey?.let(::pointOf) }

    AsyncFunction("makeKey") { name: String -> pointOf(makeKey(name)) }

    AsyncFunction("removeKey") { name: String -> store.deleteEntry(name) }

    AsyncFunction("sign") { name: String, text: String, title: String, words: String, promise: Promise ->
      sign(name, Base64.decode(text, Base64.NO_WRAP), prompt(title, words), promise)
    }.runOnQueue(Queues.MAIN)
  }

  private fun state(): String = when (BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG)) {
    BiometricManager.BIOMETRIC_SUCCESS -> "ready"
    BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "not-set"
    else -> "none"
  }

  /** In the chip of its own (StrongBox) where the phone has one, else in the processor's protected part. */
  private fun makeKey(name: String): PublicKey {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        return generate(specOf(name).setIsStrongBoxBacked(true).build())
      } catch (_: StrongBoxUnavailableException) {
        // This phone has none.
      }
    }
    return generate(specOf(name).build())
  }

  private fun specOf(name: String): KeyGenParameterSpec.Builder {
    val spec = KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_SIGN)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
      .setUserAuthenticationRequired(true)
      .setInvalidatedByBiometricEnrollment(true)
    // Before Android 11 a key with no duration already asks at each use, for the same kind of biometrics.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
    }
    return spec
  }

  private fun generate(spec: KeyGenParameterSpec): PublicKey {
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE)
    generator.initialize(spec)
    return generator.generateKeyPair().public
  }

  /** The key as the Mac reads it: 4, then the two coordinates (X9.63). */
  private fun pointOf(key: PublicKey): String {
    val point = (key as ECPublicKey).w
    val bytes = byteArrayOf(4) + coordinate(point.affineX) + coordinate(point.affineY)
    return Base64.encodeToString(bytes, Base64.NO_WRAP)
  }

  private fun coordinate(value: BigInteger): ByteArray {
    val bytes = value.toByteArray().takeLast(COORDINATE_BYTES).toByteArray()
    return ByteArray(COORDINATE_BYTES - bytes.size) + bytes
  }

  private fun prompt(title: String, words: String) = BiometricPrompt.PromptInfo.Builder()
    .setTitle(title)
    .setDescription(words)
    .setNegativeButtonText("Cancel")
    .setAllowedAuthenticators(BIOMETRIC_STRONG)
    .setConfirmationRequired(true)
    .build()

  private fun sign(name: String, text: ByteArray, prompt: BiometricPrompt.PromptInfo, promise: Promise) {
    val activity = appContext.currentActivity as? FragmentActivity
      ?: return promise.reject("UNAVAILABLE", "The app is not in front", null)
    val signature = try {
      val key = store.getKey(name, null) as? PrivateKey ?: return promise.reject("NO_KEY", "This phone has no key for that computer", null)
      Signature.getInstance("SHA256withECDSA").apply { initSign(key) }
    } catch (err: KeyPermanentlyInvalidatedException) {
      store.deleteEntry(name)
      return promise.reject("CHANGED", "The fingerprints or the face of this phone changed", err)
    } catch (err: Exception) {
      return promise.reject("FAILED", "The phone could not use its key", err)
    }
    BiometricPrompt(activity, ContextCompat.getMainExecutor(context), Answer(text, promise))
      .authenticate(prompt, BiometricPrompt.CryptoObject(signature))
  }

  /** What the user did at the prompt. A finger that is not known is not an end: the prompt stays. */
  private class Answer(private val text: ByteArray, private val promise: Promise) : BiometricPrompt.AuthenticationCallback() {
    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
      try {
        val signature = result.cryptoObject?.signature ?: throw IllegalStateException("No signature")
        signature.update(text)
        promise.resolve(Base64.encodeToString(signature.sign(), Base64.NO_WRAP))
      } catch (err: Exception) {
        promise.reject("FAILED", "The phone could not sign", err)
      }
    }

    override fun onAuthenticationError(code: Int, message: CharSequence) {
      val isCancelled = code == BiometricPrompt.ERROR_USER_CANCELED || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON || code == BiometricPrompt.ERROR_CANCELED
      promise.reject(if (isCancelled) "CANCELLED" else "FAILED", message.toString(), null)
    }
  }
}
