// Holds the one Display session to Meta Ray-Ban Display glasses and redraws the latest card on it.
// The phone is the source of truth: the glasses keep nothing, so every send is the whole card.
import Foundation
import MWDATCore
import MWDATDisplay

struct GlassesHudError: LocalizedError {
  let message: String
  var errorDescription: String? { message }
}

// The callbacks are set once from the module and read on the main actor; every other field is main-actor only.
final class GlassesHudController: @unchecked Sendable {
  static let shared = GlassesHudController()

  var onState: (([String: Any]) -> Void)?
  var onAction: ((String) -> Void)?

  private var configured = false
  private var registration: RegistrationState = .unavailable
  private var displayState = "off" // off, connecting, on
  private var lastError: String?
  private var needsGlassesAppUpdate = false

  private var selector: AutoDeviceSelector?
  private var session: DeviceSession?
  private var display: Display?
  private var displayToken: AnyListenerToken?
  private var registrationTask: Task<Void, Never>?
  private var sessionTasks: [Task<Void, Never>] = []
  private var timeoutTask: Task<Void, Never>?
  private var latestCard: HudCard?
  private var sending = false
  private var resend = false

  @MainActor
  func prepare() async throws -> [String: Any] {
    if !configured {
      do {
        try Wearables.configure()
      } catch {
        throw GlassesHudError(message: "Could not start the glasses toolkit: \(error.localizedDescription)")
      }
      configured = true
      registration = Wearables.shared.registrationState
      // The selector follows the device list, so it is made early and reused.
      selector = AutoDeviceSelector(wearables: Wearables.shared, filter: { $0.supportsDisplay() })
      registrationTask = Task { @MainActor [weak self] in
        for await state in Wearables.shared.registrationStateStream() {
          guard let self else { return }
          self.registration = state
          if state != .registered { self.teardown() }
          self.emit()
        }
      }
    }
    return state()
  }

  @MainActor
  func snapshot() -> [String: Any] {
    state()
  }

  @MainActor
  func register() async throws {
    _ = try await prepare()
    if registration == .registered { return }
    do {
      try await Wearables.shared.startRegistration()
    } catch {
      throw GlassesHudError(message: "Meta AI could not connect NutriJournal: \(error.localizedDescription)")
    }
  }

  @MainActor
  func unregister() async throws {
    _ = try await prepare()
    teardown()
    try await Wearables.shared.startUnregistration()
  }

  // Meta AI opens NutriJournal with this URL to finish registration.
  @MainActor
  func handle(_ url: URL) async {
    do {
      _ = try await prepare()
      _ = try await Wearables.shared.handleUrl(url)
    } catch {
      lastError = error.localizedDescription
      emit()
    }
  }

  @MainActor
  func show(_ payload: [String: Any]) async throws {
    _ = try await prepare()
    latestCard = HudCard(payload)
    if display != nil, displayState == "on" {
      await sendLatest()
      return
    }
    if session == nil {
      try connect()
    }
  }

  @MainActor
  func stop() async {
    if let display {
      try? await display.clearDisplay()
    }
    latestCard = nil
    teardown()
    emit()
  }

  @MainActor
  func openGlassesAppUpdate() async throws {
    _ = try await prepare()
    try await Wearables.shared.openDATGlassesAppUpdate()
  }

  // MARK: - Session

  @MainActor
  private func connect() throws {
    guard registration == .registered else {
      throw GlassesHudError(message: "Connect NutriJournal in Meta AI first.")
    }
    guard let selector else { throw GlassesHudError(message: "The glasses toolkit is not ready.") }
    lastError = nil
    needsGlassesAppUpdate = false
    let newSession: DeviceSession
    do {
      newSession = try Wearables.shared.createSession(deviceSelector: selector)
    } catch DeviceSessionError.datAppOnTheGlassesUpdateRequired {
      needsGlassesAppUpdate = true
      throw GlassesHudError(message: "Update the Meta app on your glasses, then try again.")
    } catch DeviceSessionError.noEligibleDevice {
      throw GlassesHudError(message: "No Meta Ray-Ban Display glasses are connected. Wear them and open Meta AI, then try again.")
    } catch {
      throw GlassesHudError(message: "Could not reach your glasses: \(error.localizedDescription)")
    }
    session = newSession
    displayState = "connecting"
    emit()

    let states = newSession.stateStream()
    let errors = newSession.errorStream()
    sessionTasks.append(Task { @MainActor [weak self] in
      for await state in states {
        guard let self, self.session === newSession else { return }
        switch state {
        case .started:
          self.attachDisplay(to: newSession)
        case .stopped:
          self.teardown()
          self.emit()
          return
        default:
          break
        }
      }
    })
    sessionTasks.append(Task { @MainActor [weak self] in
      for await error in errors {
        guard let self, self.session === newSession else { return }
        if case .datAppOnTheGlassesUpdateRequired = error { self.needsGlassesAppUpdate = true }
        self.lastError = error.localizedDescription
        self.emit()
      }
    })
    timeoutTask = Task { @MainActor [weak self] in
      try? await Task.sleep(nanoseconds: 25_000_000_000)
      guard let self, !Task.isCancelled, self.session === newSession, self.displayState != "on" else { return }
      self.teardown()
      self.lastError = "Your glasses did not answer. Check that they are on, connected in Meta AI, and in Developer Mode."
      self.emit()
    }

    do {
      try newSession.start()
    } catch {
      teardown()
      throw GlassesHudError(message: "Could not start the glasses session: \(error.localizedDescription)")
    }
  }

  @MainActor
  private func attachDisplay(to activeSession: DeviceSession) {
    guard display == nil else { return }
    do {
      let capability = try activeSession.addDisplay()
      display = capability
      displayToken = capability.statePublisher.listen { [weak self] state in
        Task { @MainActor in self?.displayChanged(state, capability) }
      }
      capability.start()
    } catch {
      lastError = "Could not open the glasses display: \(error.localizedDescription)"
      teardown()
      emit()
    }
  }

  @MainActor
  private func displayChanged(_ state: DisplayState, _ capability: Display) {
    guard display === capability else { return }
    switch state {
    case .started:
      timeoutTask?.cancel()
      displayState = "on"
      emit()
      Task { @MainActor in await self.sendLatest() }
    case .stopped:
      // Swiping back on the glasses ends the card.
      teardown()
      emit()
    default:
      break
    }
  }

  @MainActor
  private func sendLatest() async {
    guard let display, let card = latestCard else { return }
    // A newer card that arrives mid-send is drawn right after, so the glasses always end on the latest one.
    if sending { resend = true; return }
    sending = true
    defer { sending = false }
    do {
      try await display.send(render(card))
      lastError = nil
    } catch {
      lastError = (error as? DisplayError)?.description ?? error.localizedDescription
      emit()
    }
    if resend {
      resend = false
      sending = false
      await sendLatest()
    }
  }

  @MainActor
  private func teardown() {
    timeoutTask?.cancel()
    timeoutTask = nil
    sessionTasks.forEach { $0.cancel() }
    sessionTasks = []
    displayToken = nil
    display?.stop()
    display = nil
    session?.stop()
    session = nil
    displayState = "off"
  }

  // MARK: - State

  @MainActor
  private func state() -> [String: Any] {
    var value: [String: Any] = [
      "registration": registrationName(registration),
      "display": displayState,
      "needsGlassesAppUpdate": needsGlassesAppUpdate,
    ]
    if let lastError { value["error"] = lastError }
    return value
  }

  @MainActor
  private func emit() {
    onState?(state())
  }

  private func registrationName(_ state: RegistrationState) -> String {
    switch state {
    case .registered: return "registered"
    case .registering: return "registering"
    case .available: return "available"
    default: return "unavailable"
    }
  }

  // MARK: - Card

  private func render(_ card: HudCard) -> FlexBox {
    FlexBox(direction: .column, spacing: 10) {
      FlexBox(direction: .row, spacing: 8, crossAlignment: .center) {
        Text(card.title, style: .meta, color: .secondary).flexGrow(1)
        if let subtitle = card.subtitle {
          Text(subtitle, style: .meta, color: .secondary)
        }
      }
      if let hero = card.hero {
        FlexBox(direction: .column, spacing: 2) {
          Text(hero.value, style: .heading)
          if let detail = hero.detail {
            Text(detail, style: .body, color: .secondary)
          }
        }
        .padding(16)
        .background(.card)
      }
      for row in card.rows {
        FlexBox(direction: .row, spacing: 8, crossAlignment: .center) {
          Text(row.label, style: .body, color: .secondary).flexGrow(1)
          Text(row.value, style: .body)
          if let detail = row.detail {
            Text(detail, style: .meta, color: .secondary)
          }
        }
      }
      if !card.buttons.isEmpty {
        ButtonGroup {
          for button in card.buttons {
            if button.primary {
              makeButton(button).actionRole(.primary)
            } else {
              makeButton(button)
            }
          }
        }
      }
    }
    .padding(20)
  }

  private func makeButton(_ button: HudButton) -> MWDATDisplay.Button {
    let id = button.id
    return MWDATDisplay.Button(
      label: button.label,
      style: button.primary ? .primary : .secondary,
      iconName: iconName(button.icon),
      onClick: { [weak self] in
        Task { @MainActor in self?.onAction?(id) }
      }
    )
  }

  private func iconName(_ name: String?) -> IconName? {
    switch name {
    case "plus": return .plus
    case "refresh": return .twoArrowsClockwise
    case "water": return .cocktailGlass
    case "food": return .forkKnife
    case "check": return .checkmark
    case "heart": return .heart
    case "clock": return .clock
    default: return nil
    }
  }
}

struct HudRow {
  let label: String
  let value: String
  let detail: String?
}

struct HudButton {
  let id: String
  let label: String
  let icon: String?
  let primary: Bool
}

// The card JavaScript sends: a title line, one large figure, label/value rows and up to three buttons.
struct HudCard {
  let title: String
  let subtitle: String?
  let hero: HudRow?
  let rows: [HudRow]
  let buttons: [HudButton]

  init(_ payload: [String: Any]) {
    func text(_ value: Any?) -> String? {
      guard let value = value as? String, !value.isEmpty else { return nil }
      return value
    }
    func row(_ value: Any?) -> HudRow? {
      guard let value = value as? [String: Any], let shown = text(value["value"]) else { return nil }
      return HudRow(label: text(value["label"]) ?? "", value: shown, detail: text(value["detail"]))
    }
    title = text(payload["title"]) ?? "NutriJournal"
    subtitle = text(payload["subtitle"])
    hero = row(payload["hero"])
    rows = ((payload["rows"] as? [Any]) ?? []).compactMap(row).prefix(5).map { $0 }
    buttons = ((payload["buttons"] as? [Any]) ?? []).compactMap { item -> HudButton? in
      guard let item = item as? [String: Any], let id = text(item["id"]), let label = text(item["label"]) else { return nil }
      return HudButton(id: id, label: label, icon: text(item["icon"]), primary: (item["primary"] as? Bool) ?? false)
    }.prefix(3).map { $0 }
  }
}
