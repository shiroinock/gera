import SwiftUI

// garenne の、名前を組み立てるところ(元のソースでは String を返す)の、文言の JSON を引く版

extension RoleName {
    @MainActor static func copy(_ role: Role) -> CopyText { say("role.\(role.rawValue)") }
}

extension SessionsModel {
    /// セッションの名前(「リード · Claude」)
    func copyName(of id: String) -> CopyText {
        guard let s = sessions.first(where: { $0.id == id }) else { return CopyText(name(of: id)) }
        let agent = CopyText(SessionView.label(s.agent))
        return s.shownRole.map { RoleName.copy($0) + CopyText(" · ") + agent } ?? agent
    }
}

extension RecentNotice {
    @MainActor func copySender(_ model: SessionsModel) -> CopyText {
        let who = role.map(RoleName.copy) ?? model.copyName(of: from)
        return title.map { say("inbox.from", ["task": CopyText($0), "who": who]) } ?? who
    }

    @MainActor var copyKind: CopyText {
        switch kind {
        case .report: say("notice.report")
        case .question: say("notice.question")
        case .info: say("notice.info")
        }
    }
}

extension TicketState {
    @MainActor var copy: CopyText { say("ticket.state.\(rawValue)") }
}

extension TicketPriority {
    @MainActor var copy: CopyText { say("ticket.priority.\(rawValue)") }
}

extension ActivityBadge {
    /// 文言の JSON に入れたものだけを引く(ほかは、元の説明のまま)
    @MainActor var copyHelp: CopyText {
        let key: String? = switch (state, kind) {
        case ("working", _): "activity.working"
        case ("blocked", "permission"): "activity.permission"
        case ("blocked", "question"): "activity.question"
        case ("done", _): "activity.done"
        default: nil
        }
        guard let key else { return CopyText(help) }
        return msg.map { say(key) + CopyText(":\($0)") } ?? say(key)
    }
}

/// 本体が作って送ってくる文。`copy:<キー>` なら引く(本体も同じ JSON を引くようになったときの代わり)
@MainActor func fromCore(_ s: String) -> CopyText { s.hasPrefix("copy:") ? say(String(s.dropFirst(5))) : CopyText(s) }
