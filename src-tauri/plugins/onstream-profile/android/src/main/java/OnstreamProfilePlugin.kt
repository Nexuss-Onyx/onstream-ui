package com.nexuss.onstream.profile

import android.app.Activity
import android.os.Build
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class OnstreamProfilePlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun getRuntimeProfile(invoke: Invoke) {
        val profile = JSObject()
        profile.put("manufacturer", Build.MANUFACTURER.orEmpty().trim())
        profile.put("model", Build.MODEL.orEmpty().trim())
        profile.put("osVersion", Build.VERSION.RELEASE.orEmpty().trim())
        profile.put("sdkInt", Build.VERSION.SDK_INT)
        invoke.resolve(profile)
    }
}
