import Foundation
import Capacitor
import GameKit
import UIKit

@objc(GameCenterPlugin)
public class GameCenterPlugin: CAPPlugin, CAPBridgedPlugin, GKGameCenterControllerDelegate {
    public let identifier = "GameCenterPlugin"
    public let jsName = "GameCenter"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "submitScore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showLeaderboard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reportAchievement", returnType: CAPPluginReturnPromise),
    ]

    private var authCall: CAPPluginCall?

    @objc func authenticate(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let localPlayer = GKLocalPlayer.local
            if localPlayer.isAuthenticated {
                call.resolve([
                    "authenticated": true,
                    "displayName": localPlayer.displayName,
                ])
                return
            }

            self.authCall = call
            localPlayer.authenticateHandler = { [weak self] viewController, error in
                guard let self = self else { return }
                if let vc = viewController {
                    self.bridge?.viewController?.present(vc, animated: true)
                    return
                }
                if let pending = self.authCall {
                    self.authCall = nil
                    if localPlayer.isAuthenticated {
                        pending.resolve([
                            "authenticated": true,
                            "displayName": localPlayer.displayName,
                        ])
                    } else {
                        pending.resolve([
                            "authenticated": false,
                            "error": error?.localizedDescription ?? "Not signed in to Game Center",
                        ])
                    }
                }
            }
        }
    }

    @objc func submitScore(_ call: CAPPluginCall) {
        let leaderboardId = call.getString("leaderboardId") ?? "pl.tparfien.smashywarszawa.best_score"
        let score = call.getInt("score") ?? 0
        guard score > 0 else {
            call.resolve(["submitted": false])
            return
        }
        guard GKLocalPlayer.local.isAuthenticated else {
            call.resolve(["submitted": false, "reason": "not_authenticated"])
            return
        }

        GKLeaderboard.submitScore(score, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [leaderboardId]) { error in
            if let error = error {
                call.resolve(["submitted": false, "error": error.localizedDescription])
            } else {
                call.resolve(["submitted": true])
            }
        }
    }

    @objc func showLeaderboard(_ call: CAPPluginCall) {
        let leaderboardId = call.getString("leaderboardId") ?? "pl.tparfien.smashywarszawa.best_score"
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let presenter = self.bridge?.viewController else {
                call.resolve(["shown": false])
                return
            }
            guard GKLocalPlayer.local.isAuthenticated else {
                call.resolve(["shown": false, "reason": "not_authenticated"])
                return
            }
            let gcVC = GKGameCenterViewController(
                leaderboardID: leaderboardId,
                playerScope: .global,
                timeScope: .allTime
            )
            gcVC.gameCenterDelegate = self
            presenter.present(gcVC, animated: true)
            call.resolve(["shown": true])
        }
    }

    @objc func reportAchievement(_ call: CAPPluginCall) {
        guard let achievementId = call.getString("achievementId"), !achievementId.isEmpty else {
            call.resolve(["reported": false])
            return
        }
        let percent = call.getDouble("percent") ?? 100.0
        guard GKLocalPlayer.local.isAuthenticated else {
            call.resolve(["reported": false, "reason": "not_authenticated"])
            return
        }

        let achievement = GKAchievement(identifier: achievementId)
        achievement.percentComplete = min(100.0, max(0.0, percent))
        achievement.showsCompletionBanner = true
        GKAchievement.report([achievement]) { error in
            if let error = error {
                call.resolve(["reported": false, "error": error.localizedDescription])
            } else {
                call.resolve(["reported": true])
            }
        }
    }

    public func gameCenterViewControllerDidFinish(_ gameCenterViewController: GKGameCenterViewController) {
        gameCenterViewController.dismiss(animated: true)
    }
}
