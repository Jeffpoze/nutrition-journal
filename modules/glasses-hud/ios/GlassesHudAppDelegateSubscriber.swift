// Meta AI returns to NutriJournal with a metaWearablesAction URL after registration; only those go to the toolkit.
import ExpoModulesCore
import UIKit

public class GlassesHudAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    guard URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
      .contains(where: { $0.name == "metaWearablesAction" }) == true else {
      return false
    }
    Task { @MainActor in
      await GlassesHudController.shared.handle(url)
    }
    return true
  }
}
