// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
package expo.modules.axiboardwindow

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.view.KeyEvent
import android.view.View
import java.lang.ref.WeakReference
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Opens a tab in a window of its own (WindowActivity), and hears the command palette's keys. */
class AxiboardWindowModule : Module() {
  /** The view listened to: one listener for each, however often it is asked. */
  private var watched: WeakReference<View>? = null

  override fun definition() = ModuleDefinition {
    Name("AxiboardWindow")

    Events("onPaletteKey")

    // Ctrl+Shift+P (or Meta) that no view of the current window took.
    Function("watchPaletteKey") {
      val activity = appContext.currentActivity
      if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        activity.runOnUiThread {
          val view = activity.window.decorView
          if (watched?.get() !== view) {
            watched = WeakReference(view)
            view.addOnUnhandledKeyEventListener(
              View.OnUnhandledKeyEventListener { _, event ->
                val palette = event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 &&
                  event.keyCode == KeyEvent.KEYCODE_P && event.isShiftPressed && (event.isCtrlPressed || event.isMetaPressed)
                if (palette) sendEvent("onPaletteKey", emptyMap<String, Any?>())
                palette
              },
            )
          }
        }
      }
    }

    Function("isOnDesktop") { appContext.currentActivity?.let(::isOnDesktop) ?: false }

    Function("close") { window: String ->
      val context = appContext.reactContext
      val tasks = (context?.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager)?.appTasks.orEmpty()
      tasks.filter { it.taskInfo?.baseIntent?.getStringExtra(WindowActivity.EXTRA_WINDOW) == window }.forEach { it.finishAndRemoveTask() }
    }

    Function("open") { window: String, title: String ->
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@Function false
      val intent = Intent(context, WindowActivity::class.java).apply {
        putExtra(WindowActivity.EXTRA_WINDOW, window)
        putExtra(WindowActivity.EXTRA_TITLE, title)
        // A task of its own every time: in DeX and free windows a window of its own,
        // on a tablet the other half of a split screen.
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NEW_DOCUMENT or
            Intent.FLAG_ACTIVITY_MULTIPLE_TASK or Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT,
        )
      }
      context.startActivity(intent)
      true
    }
  }
}
