// APNs for the Tenzi app on iOS: asks for permission, registers for remote notifications, and hands the app the device
// token and the push the person tapped. The app delegate belongs to Tauri, so the token callbacks are added to its
// class at load time, and the notification centre's delegate forwards everything that isn't a push to the one it
// replaced (tauri-plugin-notification's, for notifications the app shows itself).
//
// Not built on CI yet (needs a Mac and the Apple account); see apps/native/README for the iOS path.

import ObjectiveC
import Tauri
import UIKit
import UserNotifications
import WebKit

struct RegisterArgs: Decodable {
  let vapid: String?
}

final class TokenWaiter {
  static let shared = TokenWaiter()
  var token: String?
  var error: String?
  var waiting: [(String?, String?) -> Void] = []

  func finish(token: String?, error: String?) {
    self.token = token ?? self.token
    self.error = error
    let callbacks = waiting
    waiting = []
    for callback in callbacks { callback(token, error) }
  }
}

// Added to Tauri's app delegate class (see `installTokenCallbacks`).
private let didRegister: @convention(block) (AnyObject, UIApplication, Data) -> Void = { _, _, data in
  let token = data.map { String(format: "%02x", $0) }.joined()
  TokenWaiter.shared.finish(token: token, error: nil)
}
private let didFail: @convention(block) (AnyObject, UIApplication, NSError) -> Void = { _, _, error in
  TokenWaiter.shared.finish(token: nil, error: error.localizedDescription)
}

private func installTokenCallbacks() {
  guard let delegate = UIApplication.shared.delegate else { return }
  let cls: AnyClass = type(of: delegate)
  let registered = #selector(UIApplicationDelegate.application(_:didRegisterForRemoteNotificationsWithDeviceToken:))
  let failed = #selector(UIApplicationDelegate.application(_:didFailToRegisterForRemoteNotificationsWithError:))
  // v@:@@ — void, self, _cmd, application, data/error.
  class_addMethod(cls, registered, imp_implementationWithBlock(didRegister), "v@:@@")
  class_addMethod(cls, failed, imp_implementationWithBlock(didFail), "v@:@@")
}

class PushPlugin: Plugin, UNUserNotificationCenterDelegate {
  private var opened: [String: String]?
  private weak var previous: UNUserNotificationCenterDelegate?

  @objc public override func load(webview: WKWebView) {
    installTokenCallbacks()
    let center = UNUserNotificationCenter.current()
    previous = center.delegate
    center.delegate = self
  }

  private static func isPush(_ notification: UNNotification) -> Bool {
    notification.request.trigger?.isKind(of: UNPushNotificationTrigger.self) == true
  }

  // While the app is open, its realtime connection already shows the notification.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if PushPlugin.isPush(notification) {
      completionHandler([])
    } else if let previous = previous,
      previous.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:)))
    {
      previous.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
    } else {
      completionHandler([.banner, .sound])
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    if PushPlugin.isPush(response.notification) {
      let info = response.notification.request.content.userInfo
      if let link = info["link"] as? String, link.hasPrefix("/") {
        var value = ["link": link]
        if let server = info["server"] as? String { value["server"] = server }
        opened = value
      }
      completionHandler()
    } else if let previous = previous,
      previous.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:)))
    {
      previous.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
    } else {
      completionHandler()
    }
  }

  @objc public func takeOpened(_ invoke: Invoke) {
    let value = opened
    opened = nil
    if let value = value { invoke.resolve(value) } else { invoke.resolve() }
  }

  @objc public func register(_ invoke: Invoke) {
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
      guard granted else {
        invoke.resolve()
        return
      }
      DispatchQueue.main.async {
        let waiter = TokenWaiter.shared
        waiter.waiting.append { token, error in
          if let token = token {
            invoke.resolve(["provider": "apns", "token": token])
          } else {
            invoke.reject(error ?? "APNs registration failed")
          }
        }
        UIApplication.shared.registerForRemoteNotifications()
      }
    }
  }

  @objc public func unregister(_ invoke: Invoke) {
    DispatchQueue.main.async {
      UIApplication.shared.unregisterForRemoteNotifications()
      invoke.resolve()
    }
  }
}

@_cdecl("init_plugin_tenzi_push")
public func initPlugin() -> Plugin {
  return PushPlugin()
}
