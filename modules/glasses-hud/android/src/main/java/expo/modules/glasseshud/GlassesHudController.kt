// Holds the one Display session to Meta Ray-Ban Display glasses and redraws the latest card on it.
// The phone is the source of truth: the glasses keep nothing, so every send is the whole card.
package expo.modules.glasseshud

import android.app.Activity
import android.content.Context
import com.meta.wearable.dat.core.Wearables
import com.meta.wearable.dat.core.selectors.AutoDeviceSelector
import com.meta.wearable.dat.core.session.DeviceSession
import com.meta.wearable.dat.core.session.DeviceSessionState
import com.meta.wearable.dat.core.types.DeviceSessionError
import com.meta.wearable.dat.core.types.RegistrationState
import com.meta.wearable.dat.core.types.WearablesError
import com.meta.wearable.dat.display.Display
import com.meta.wearable.dat.display.addDisplay
import com.meta.wearable.dat.display.removeDisplay
import com.meta.wearable.dat.display.types.DisplayState
import com.meta.wearable.dat.display.views.ActionRole
import com.meta.wearable.dat.display.views.Alignment
import com.meta.wearable.dat.display.views.ButtonStyle
import com.meta.wearable.dat.display.views.ContentScope
import com.meta.wearable.dat.display.views.Direction
import com.meta.wearable.dat.display.views.FlexBoxBackground
import com.meta.wearable.dat.display.views.IconName
import com.meta.wearable.dat.display.views.TextColor
import com.meta.wearable.dat.display.views.TextStyle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

// Every field is touched on the main thread only.
object GlassesHudController {
  var onState: ((Map<String, Any?>) -> Unit)? = null
  var onAction: ((String) -> Unit)? = null

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private val sendLock = Mutex()

  private var initialized = false
  private var registration = RegistrationState.UNAVAILABLE
  private var displayState = "off" // off, connecting, on
  private var lastError: String? = null
  private var needsGlassesAppUpdate = false

  private var session: DeviceSession? = null
  private var display: Display? = null
  private val sessionJobs = mutableListOf<Job>()
  private var timeoutJob: Job? = null
  private var latestCard: HudCard? = null

  suspend fun prepare(context: Context): Map<String, Any?> = withContext(Dispatchers.Main) {
    if (!initialized) {
      val failure = Wearables.initialize(context).fold(
        onSuccess = { null },
        onFailure = { error, _ -> if (error == WearablesError.ALREADY_INITIALIZED) null else error.description },
      )
      if (failure != null) throw GlassesHudException("Could not start the glasses toolkit: $failure")
      initialized = true
      scope.launch {
        Wearables.registrationState.collect { state ->
          registration = state
          if (state != RegistrationState.REGISTERED) teardown()
          emit()
        }
      }
      scope.launch {
        Wearables.registrationErrorStream.collect { error ->
          lastError = error.description
          emit()
        }
      }
    }
    state()
  }

  suspend fun snapshot(): Map<String, Any?> = withContext(Dispatchers.Main) { state() }

  suspend fun register(activity: Activity) = withContext(Dispatchers.Main) {
    requireInitialized()
    if (registration != RegistrationState.REGISTERED) Wearables.startRegistration(activity)
    Unit
  }

  suspend fun unregister(activity: Activity) = withContext(Dispatchers.Main) {
    requireInitialized()
    teardown()
    Wearables.startUnregistration(activity)
  }

  suspend fun show(payload: Map<String, Any?>) = withContext(Dispatchers.Main) {
    requireInitialized()
    latestCard = HudCard.from(payload)
    if (display != null && displayState == "on") {
      sendLatest()
    } else if (session == null) {
      connect()
    }
    Unit
  }

  suspend fun stop() = withContext(Dispatchers.Main) {
    display?.clearDisplay()
    latestCard = null
    teardown()
    emit()
  }

  suspend fun openGlassesAppUpdate(activity: Activity) = withContext(Dispatchers.Main) {
    requireInitialized()
    Wearables.openDATGlassesAppUpdate(activity).onFailure { error, _ ->
      throw GlassesHudException(error.description)
    }
    Unit
  }

  private fun requireInitialized() {
    if (!initialized) throw GlassesHudException("The glasses toolkit is not ready.")
  }

  // Session

  private fun connect() {
    if (registration != RegistrationState.REGISTERED) throw GlassesHudException("Connect NutriJournal in Meta AI first.")
    lastError = null
    needsGlassesAppUpdate = false
    val (newSession, failure) = Wearables.createSession(AutoDeviceSelector(filter = { it.isDisplayCapable() })).fold(
      onSuccess = { it to null },
      onFailure = { error, _ -> null to error },
    )
    if (newSession == null) {
      if (failure == DeviceSessionError.DAT_APP_ON_THE_GLASSES_UPDATE_REQUIRED) {
        needsGlassesAppUpdate = true
        emit()
        throw GlassesHudException("Update the Meta app on your glasses, then try again.")
      }
      if (failure == DeviceSessionError.NO_ELIGIBLE_DEVICE) {
        throw GlassesHudException("No Meta Ray-Ban Display glasses are connected. Wear them and open Meta AI, then try again.")
      }
      throw GlassesHudException("Could not reach your glasses: ${failure?.description ?: "unknown error"}")
    }
    session = newSession
    displayState = "connecting"
    emit()

    sessionJobs += scope.launch {
      newSession.state.collect { state ->
        if (session !== newSession) return@collect
        when (state) {
          DeviceSessionState.STARTED -> attachDisplay(newSession)
          DeviceSessionState.STOPPED -> {
            teardown()
            emit()
          }
          else -> Unit
        }
      }
    }
    sessionJobs += scope.launch {
      newSession.errors.collect { error ->
        if (session !== newSession) return@collect
        if (error == DeviceSessionError.DAT_APP_ON_THE_GLASSES_UPDATE_REQUIRED) needsGlassesAppUpdate = true
        lastError = error.description
        emit()
      }
    }
    timeoutJob = scope.launch {
      delay(25_000)
      if (session === newSession && displayState != "on") {
        teardown()
        lastError = "Your glasses did not answer. Check that they are on, connected in Meta AI, and in Developer Mode."
        emit()
      }
    }
    // Reports failures through session.errors.
    newSession.start()
  }

  private fun attachDisplay(activeSession: DeviceSession) {
    if (display != null) return
    activeSession.addDisplay().fold(
      onSuccess = { capability ->
        display = capability
        sessionJobs += scope.launch {
          capability.state.collect { state ->
            if (display !== capability) return@collect
            when (state) {
              DisplayState.STARTED -> {
                timeoutJob?.cancel()
                displayState = "on"
                emit()
                sendLatest()
              }
              // Swiping back on the glasses ends the card.
              DisplayState.STOPPED, DisplayState.CLOSED -> {
                teardown()
                emit()
              }
              else -> Unit
            }
          }
        }
      },
      onFailure = { error, _ ->
        lastError = "Could not open the glasses display: ${error.description}"
        teardown()
        emit()
      },
    )
  }

  // Sends run one at a time and always draw the newest card, so the glasses end on the latest numbers.
  private fun sendLatest() {
    scope.launch {
      sendLock.withLock {
        val target = display ?: return@withLock
        val card = latestCard ?: return@withLock
        target.sendContent { render(card) }.fold(
          onSuccess = { lastError = null },
          onFailure = { error, _ ->
            lastError = error.description
            emit()
          },
        )
      }
    }
  }

  private fun teardown() {
    timeoutJob?.cancel()
    timeoutJob = null
    sessionJobs.forEach { it.cancel() }
    sessionJobs.clear()
    val oldSession = session
    display = null
    session = null
    if (oldSession != null) {
      oldSession.removeDisplay()
      oldSession.stop()
    }
    displayState = "off"
  }

  // State

  private fun state(): Map<String, Any?> = mapOf(
    "registration" to when (registration) {
      RegistrationState.REGISTERED -> "registered"
      RegistrationState.REGISTERING -> "registering"
      RegistrationState.AVAILABLE -> "available"
      else -> "unavailable"
    },
    "display" to displayState,
    "needsGlassesAppUpdate" to needsGlassesAppUpdate,
    "error" to lastError,
  )

  private fun emit() {
    onState?.invoke(state())
  }

  // Card

  private fun ContentScope.render(card: HudCard) {
    flexBox(direction = Direction.COLUMN, gap = 10, padding = 20) {
      flexBox(direction = Direction.ROW, gap = 8, crossAlignment = Alignment.CENTER) {
        text(card.title, TextStyle.META, TextColor.SECONDARY, 1f)
        card.subtitle?.let { text(it, style = TextStyle.META, color = TextColor.SECONDARY) }
      }
      card.hero?.let { hero ->
        flexBox(direction = Direction.COLUMN, gap = 2, padding = 16, background = FlexBoxBackground.CARD) {
          text(hero.value, style = TextStyle.HEADING)
          hero.detail?.let { text(it, style = TextStyle.BODY, color = TextColor.SECONDARY) }
        }
      }
      card.rows.forEach { row ->
        flexBox(direction = Direction.ROW, gap = 8, crossAlignment = Alignment.CENTER) {
          text(row.label, TextStyle.BODY, TextColor.SECONDARY, 1f)
          text(row.value, style = TextStyle.BODY)
          row.detail?.let { text(it, style = TextStyle.META, color = TextColor.SECONDARY) }
        }
      }
      if (card.buttons.isNotEmpty()) {
        buttonGroup {
          card.buttons.forEach { item ->
            val id = item.id
            val click = { scope.launch { onAction?.invoke(id) }; Unit }
            if (item.primary) {
              button(item.label, style = ButtonStyle.PRIMARY, iconName = iconName(item.icon), onClick = click,
                actionRole = ActionRole.PRIMARY)
            } else {
              button(item.label, style = ButtonStyle.SECONDARY, iconName = iconName(item.icon), onClick = click)
            }
          }
        }
      }
    }
  }

  private fun iconName(name: String?): IconName? = when (name) {
    "plus" -> IconName.PLUS
    "refresh" -> IconName.TWO_ARROWS_CLOCKWISE
    "water" -> IconName.COCKTAIL_GLASS
    "food" -> IconName.FORK_KNIFE
    "check" -> IconName.CHECKMARK
    "heart" -> IconName.HEART
    "clock" -> IconName.CLOCK
    else -> null
  }
}

data class HudRow(val label: String, val value: String, val detail: String?)

data class HudButton(val id: String, val label: String, val icon: String?, val primary: Boolean)

// The card JavaScript sends: a title line, one large figure, label/value rows and up to three buttons.
data class HudCard(
  val title: String,
  val subtitle: String?,
  val hero: HudRow?,
  val rows: List<HudRow>,
  val buttons: List<HudButton>,
) {
  companion object {
    private fun text(value: Any?): String? = (value as? String)?.takeIf { it.isNotEmpty() }

    private fun row(value: Any?): HudRow? {
      val map = value as? Map<*, *> ?: return null
      val shown = text(map["value"]) ?: return null
      return HudRow(text(map["label"]) ?: "", shown, text(map["detail"]))
    }

    fun from(payload: Map<String, Any?>): HudCard = HudCard(
      title = text(payload["title"]) ?: "NutriJournal",
      subtitle = text(payload["subtitle"]),
      hero = row(payload["hero"]),
      rows = (payload["rows"] as? List<*>).orEmpty().mapNotNull(::row).take(5),
      buttons = (payload["buttons"] as? List<*>).orEmpty().mapNotNull { item ->
        val map = item as? Map<*, *> ?: return@mapNotNull null
        val id = text(map["id"]) ?: return@mapNotNull null
        val label = text(map["label"]) ?: return@mapNotNull null
        HudButton(id, label, text(map["icon"]), map["primary"] as? Boolean ?: false)
      }.take(3),
    )
  }
}
