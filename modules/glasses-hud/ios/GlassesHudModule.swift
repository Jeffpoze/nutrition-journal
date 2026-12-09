// Exposes the glasses HUD to JavaScript: register with Meta AI, then show and update one card on the display.
import ExpoModulesCore

public class GlassesHudModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GlassesHud")

    Events("onStateChange", "onAction")

    OnCreate {
      let controller = GlassesHudController.shared
      controller.onState = { [weak self] state in self?.sendEvent("onStateChange", state.mapValues { $0 as Any? }) }
      controller.onAction = { [weak self] id in self?.sendEvent("onAction", ["id": id]) }
    }

    OnDestroy {
      GlassesHudController.shared.onState = nil
      GlassesHudController.shared.onAction = nil
    }

    // Starts the SDK on first use, so phones that never use glasses never load it.
    AsyncFunction("prepare") { () async throws -> [String: Any] in
      try await GlassesHudController.shared.prepare()
    }

    AsyncFunction("getState") { () async -> [String: Any] in
      await GlassesHudController.shared.snapshot()
    }

    AsyncFunction("register") { () async throws in
      try await GlassesHudController.shared.register()
    }

    AsyncFunction("unregister") { () async throws in
      try await GlassesHudController.shared.unregister()
    }

    AsyncFunction("show") { (card: [String: Any]) async throws in
      try await GlassesHudController.shared.show(card)
    }

    AsyncFunction("stop") { () async in
      await GlassesHudController.shared.stop()
    }

    AsyncFunction("openGlassesAppUpdate") { () async throws in
      try await GlassesHudController.shared.openGlassesAppUpdate()
    }
  }
}
