// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
package expo.modules.axiboarddocuments

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException

/**
 * The Markdown files other apps open Axiboard with (an ACTION_VIEW intent with a
 * content:// or file:// URI): what each one is, its text, and saving it back
 * when the other app granted writing. A grant that can outlive this run is
 * taken, so the Files tab's history can open the file again later.
 */
class AxiboardDocumentsModule : Module() {
  private var launchTaken = false

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("UNAVAILABLE", "The app is not ready", null)

  override fun definition() = ModuleDefinition {
    Name("AxiboardDocuments")

    // The intent the app was started with: expo-router can give up on it at a cold start.
    Function("takeLaunchDocument") {
      if (launchTaken) return@Function null
      launchTaken = true
      val intent = appContext.currentActivity?.intent ?: return@Function null
      // Back from Recents after the process ended, Android hands over the old intent again:
      // that file was opened already (React Native's initial URL skips it too).
      if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return@Function null
      val uri = viewedUri(intent) ?: return@Function null
      keepGrant(intent, uri)
      describe(uri)
    }

    // A file opened while the app runs: the router gets its URI; the grant is kept here.
    OnNewIntent { intent ->
      viewedUri(intent)?.let { keepGrant(intent, it) }
    }

    AsyncFunction("describe") { uri: String -> describe(Uri.parse(uri)) }

    AsyncFunction("readText") { uri: String, maxBytes: Int -> readText(Uri.parse(uri), maxBytes) }

    AsyncFunction("writeText") { uri: String, text: String -> writeText(Uri.parse(uri), text) }

    AsyncFunction("resolve") { uri: String, _: String? ->
      val parsed = Uri.parse(uri)
      try {
        open(parsed).close()
        uri
      } catch (_: Exception) {
        null
      }
    }
  }

  private fun viewedUri(intent: Intent): Uri? {
    if (intent.action != Intent.ACTION_VIEW) return null
    val uri = intent.data ?: return null
    return if (uri.scheme == "content" || uri.scheme == "file") uri else null
  }

  private fun keepGrant(intent: Intent, uri: Uri) {
    if (uri.scheme != "content" || intent.flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION == 0) return
    val modes = intent.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    try {
      context.contentResolver.takePersistableUriPermission(uri, modes)
    } catch (_: SecurityException) {
      // Not persistable after all: the file opens for this run only.
    }
  }

  private fun describe(uri: Uri): Map<String, Any?> {
    var name: String? = null
    var size: Long? = null
    if (uri.scheme == "file") {
      val file = File(uri.path ?: "")
      name = file.name
      size = if (file.exists()) file.length() else null
    } else {
      try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
          if (cursor.moveToFirst()) {
            val nameColumn = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeColumn = cursor.getColumnIndex(OpenableColumns.SIZE)
            if (nameColumn >= 0 && !cursor.isNull(nameColumn)) name = cursor.getString(nameColumn)
            if (sizeColumn >= 0 && !cursor.isNull(sizeColumn)) size = cursor.getLong(sizeColumn)
          }
        }
      } catch (_: Exception) {
        // A provider that does not answer: the name comes from the URI.
      }
    }
    return mapOf(
      "uri" to uri.toString(),
      "name" to (name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file.md"),
      "size" to size,
      "mimeType" to (if (uri.scheme == "content") context.contentResolver.getType(uri) else null),
      "canWrite" to canWrite(uri),
      "persisted" to context.contentResolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission },
      "bookmark" to null,
    )
  }

  private fun canWrite(uri: Uri): Boolean {
    if (uri.scheme == "file") return File(uri.path ?: "").canWrite()
    return context.checkCallingOrSelfUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
  }

  private fun open(uri: Uri) = try {
    context.contentResolver.openInputStream(uri) ?: throw CodedException("NOT_FOUND", "The file is not there any more", null)
  } catch (err: FileNotFoundException) {
    throw CodedException("NOT_FOUND", "The file is not there any more", err)
  } catch (err: SecurityException) {
    throw CodedException("NO_PERMISSION", "Axiboard may not read this file any more", err)
  }

  private fun readText(uri: Uri, maxBytes: Int): String {
    open(uri).use { input ->
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        out.write(buffer, 0, read)
        if (out.size() > maxBytes) throw CodedException("TOO_LARGE", "The file is larger than ${maxBytes / (1024 * 1024)} MB", null)
      }
      return out.toString(Charsets.UTF_8.name())
    }
  }

  private fun writeText(uri: Uri, text: String) {
    if (!canWrite(uri)) throw CodedException("READ_ONLY", "The app that opened this file does not let Axiboard save it", null)
    try {
      // "wt": truncate first, so a shorter text leaves nothing of the old one behind.
      val output = context.contentResolver.openOutputStream(uri, "wt") ?: throw CodedException("NOT_FOUND", "The file is not there any more", null)
      output.use { it.write(text.toByteArray(Charsets.UTF_8)) }
    } catch (err: FileNotFoundException) {
      throw CodedException("NOT_FOUND", "The file is not there any more", err)
    } catch (err: SecurityException) {
      throw CodedException("NO_PERMISSION", "Axiboard may not save this file", err)
    }
  }
}
