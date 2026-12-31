// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
package expo.modules.axiboardshare

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID

private const val TAKEN = "axiboard.shareTaken"
private const val KEEP_MS = 24L * 60 * 60 * 1000

/**
 * What other apps share with Axiboard (ACTION_SEND): a text, a link or one image. It comes from another app, so it is
 * only data: a text is cut off past a length, an image is taken from a content provider that is not this app's own,
 * copied into the cache under a name of ours up to a size, and must decode as a picture.
 */
class AxiboardShareModule : Module() {
  private var arrived: Intent? = null

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("UNAVAILABLE", "The app is not ready", null)

  override fun definition() = ModuleDefinition {
    Name("AxiboardShare")
    Events("onShare")

    OnNewIntent { intent ->
      if (isShare(intent)) {
        synchronized(this@AxiboardShareModule) { arrived = intent }
        sendEvent("onShare", emptyMap<String, Any>())
      }
    }

    AsyncFunction("take") { maxBytes: Int, maxChars: Int ->
      claim()?.let { read(it, maxBytes, maxChars) }
    }
  }

  private fun isShare(intent: Intent) = intent.action == Intent.ACTION_SEND && intent.type != null

  /** The share that waits, marked so that it is read once: also when Android hands the activity its old intent again. */
  @Synchronized
  private fun claim(): Intent? {
    val intent = arrived ?: appContext.currentActivity?.intent ?: return null
    arrived = null
    if (!isShare(intent) || intent.getBooleanExtra(TAKEN, false)) return null
    intent.putExtra(TAKEN, true)
    return if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) null else intent
  }

  private fun read(intent: Intent, maxBytes: Int, maxChars: Int): Map<String, Any> {
    val stream = streamOf(intent)
    val type = intent.type ?: ""
    if (stream != null && type.startsWith("image/")) {
      // A caption or a link that comes with the image goes with it.
      val caption = textOf(intent, maxChars) ?: subjectOf(intent, maxChars)
      return image(stream, maxBytes) + (if (caption == null) emptyMap() else mapOf("text" to caption))
    }
    val text = textOf(intent, maxChars) ?: throw CodedException("UNSUPPORTED", "Axiboard takes a text, a link or an image", null)
    return mapOf("kind" to "text", "text" to text)
  }

  /** The shared text, with the subject over a link; null when there is none. */
  private fun textOf(intent: Intent, maxChars: Int): String? {
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()
    if (text.isNullOrEmpty()) return null
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim()
    val isLink = android.util.Patterns.WEB_URL.matcher(text).matches()
    return within(if (isLink && !subject.isNullOrEmpty()) "$subject\n$text" else text, maxChars)
  }

  private fun subjectOf(intent: Intent, maxChars: Int): String? {
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim()
    return if (subject.isNullOrEmpty()) null else within(subject, maxChars)
  }

  private fun within(text: String, maxChars: Int): String {
    if (text.length > maxChars) throw CodedException("TOO_LARGE", "The shared text is too long", null)
    return text
  }

  private fun streamOf(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(Intent.EXTRA_STREAM)
    }

  private fun image(uri: Uri, maxBytes: Int): Map<String, Any> {
    // A file:// path, or a provider of this app, would let another app make Axiboard send its own private files.
    if (uri.scheme != "content" || uri.authority?.contains(context.packageName) != false) {
      throw CodedException("UNSUPPORTED", "Axiboard cannot take this image", null)
    }
    val mimeType = context.contentResolver.getType(uri)
    if (mimeType == null || !mimeType.startsWith("image/")) throw CodedException("UNSUPPORTED", "This is not an image", null)
    val file = copy(uri, maxBytes)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      file.delete()
      throw CodedException("UNSUPPORTED", "This image cannot be read", null)
    }
    return mapOf(
      "kind" to "image",
      "uri" to Uri.fromFile(file).toString(),
      "mimeType" to mimeType,
      "width" to bounds.outWidth,
      "height" to bounds.outHeight,
      "size" to file.length().toInt(),
    )
  }

  private fun copy(uri: Uri, maxBytes: Int): File {
    val folder = File(context.cacheDir, "shared").apply { mkdirs() }
    val old = System.currentTimeMillis() - KEEP_MS
    folder.listFiles()?.filter { it.lastModified() < old }?.forEach { it.delete() }
    val file = File(folder, UUID.randomUUID().toString())
    try {
      val input = context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException()
      input.use { from ->
        file.outputStream().use { to ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = from.read(buffer)
            if (count < 0) break
            total += count
            if (total > maxBytes) throw CodedException("TOO_LARGE", "The image is larger than ${maxBytes / (1024 * 1024)} MB", null)
            to.write(buffer, 0, count)
          }
        }
      }
    } catch (err: CodedException) {
      file.delete()
      throw err
    } catch (err: Exception) {
      file.delete()
      throw CodedException("NOT_FOUND", "The shared image could not be read", err)
    }
    return file
  }
}
