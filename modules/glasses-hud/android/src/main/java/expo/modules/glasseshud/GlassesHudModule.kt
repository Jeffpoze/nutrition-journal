// Exposes the glasses HUD to JavaScript: register with Meta AI, then show and update one card on the display.
package expo.modules.glasseshud

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GlassesHudException(message: String) : CodedException("ERR_GLASSES_HUD", message, null)

class GlassesHudModule : Module() {
  private val activity
    get() = appContext.currentActivity ?: throw GlassesHudException("Open NutriJournal and try again.")

  override fun definition() = ModuleDefinition {
    Name("GlassesHud")

    Events("onStateChange", "onAction")

    OnCreate {
      GlassesHudController.onState = { state -> sendEvent("onStateChange", state) }
      GlassesHudController.onAction = { id -> sendEvent("onAction", mapOf("id" to id)) }
    }

    OnDestroy {
      GlassesHudController.onState = null
      GlassesHudController.onAction = null
    }

    // Starts the SDK on first use, after JavaScript has asked for the Bluetooth permission.
    AsyncFunction("prepare") Coroutine { ->
      val context = appContext.reactContext?.applicationContext ?: throw GlassesHudException("NutriJournal is not ready yet.")
      GlassesHudController.prepare(context)
    }

    AsyncFunction("getState") Coroutine { ->
      GlassesHudController.snapshot()
    }

    AsyncFunction("register") Coroutine { ->
      GlassesHudController.register(activity)
    }

    AsyncFunction("unregister") Coroutine { ->
      GlassesHudController.unregister(activity)
    }

    AsyncFunction("show") Coroutine { card: Map<String, Any?> ->
      GlassesHudController.show(card)
    }

    AsyncFunction("stop") Coroutine { ->
      GlassesHudController.stop()
    }

    AsyncFunction("openGlassesAppUpdate") Coroutine { ->
      GlassesHudController.openGlassesAppUpdate(activity)
    }
  }
}
