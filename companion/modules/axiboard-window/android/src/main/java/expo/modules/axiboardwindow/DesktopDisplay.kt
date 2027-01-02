// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
package expo.modules.axiboardwindow

import android.app.Activity
import android.content.res.Configuration
import android.util.DisplayMetrics
import android.view.Display

/** The least side of a monitor, in dp: a foldable's outer screen is a display apart too, and is smaller. */
private const val MONITOR_DP = 600

/** Whether the activity is where windows sit side by side, whatever the size of its own: Samsung DeX, or a monitor. */
internal fun isOnDesktop(activity: Activity): Boolean = isDex(activity.resources.configuration) || isOnMonitor(activity)

/** DeX as Samsung says to ask for it: two fields of the configuration that Android's own class does not have. */
private fun isDex(config: Configuration): Boolean =
  try {
    val kind = config.javaClass
    kind.getField("semDesktopModeEnabled").getInt(config) == kind.getField("SEM_DESKTOP_MODE_ENABLED").getInt(kind)
  } catch (notSamsung: ReflectiveOperationException) {
    false
  }

private fun isOnMonitor(activity: Activity): Boolean {
  @Suppress("DEPRECATION")
  val display = activity.windowManager.defaultDisplay
  if (display.displayId == Display.DEFAULT_DISPLAY) return false
  val size = DisplayMetrics()
  @Suppress("DEPRECATION")
  display.getRealMetrics(size)
  return minOf(size.widthPixels, size.heightPixels) / size.density >= MONITOR_DP
}
