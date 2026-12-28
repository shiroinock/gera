import AppKit
import SwiftUI

// 文言を引くところ。garenne に入れるときの案でもある(docs/garenne.md)。
// `say("inbox.read")` で引いた文を `Text(...)` などに渡すと、どのキーの文かの印が付く。印は描き方を変えない。

/// 引いた文。差し込んだ文(役の名前など)のキーも覚えている
struct CopyText: Equatable {
    struct Run: Equatable {
        let key: String?
        let text: String
    }

    var runs: [Run]
    /// 埋めた文のキー(差し込まれたものも含む)
    var keys: Set<String>

    init(runs: [Run], keys: Set<String>) { (self.runs, self.keys) = (runs, keys) }
    /// キーの無い、そのままの文(人の書いた題など)
    init(_ s: String) { self.init(runs: [Run(key: nil, text: s)], keys: []) }

    var string: String { runs.map(\.text).joined() }

    static func + (a: CopyText, b: CopyText) -> CopyText { CopyText(runs: a.runs + b.runs, keys: a.keys.union(b.keys)) }
}

@MainActor
enum CopyBook {
    /// キー → 呼び名を埋めた文。`{値}` は差し込むところ、`{{` と `}}` は波かっこそのもの
    static var texts: [String: String] = [:]
    /// 画面に渡された文を知らせる先(校正のときだけ付ける)
    static var onUse: ((CopyText) -> Void)?

    static func fill(_ key: String, _ args: [String: CopyText]) -> CopyText {
        guard let text = texts[key] else { return CopyText(runs: [.init(key: key, text: "⟨\(key)⟩")], keys: [key]) }
        var out = CopyText(runs: [], keys: [key]), plain = "", rest = Substring(text)
        func flush() {
            if !plain.isEmpty { out.runs.append(.init(key: key, text: plain)) }
            plain = ""
        }
        while let c = rest.popFirst() {
            if (c == "{" || c == "}"), rest.first == c {
                plain.append(c)
                rest.removeFirst()
            } else if c == "{", let end = rest.firstIndex(of: "}") {
                let name = String(rest[..<end])
                rest = rest[rest.index(after: end)...]
                flush()
                let v = args[name] ?? CopyText("{\(name)}")
                // 差し込んだ値も、この文の一部として数える(キーのあるものは、そのキーのまま)
                out.runs += v.runs.map { .init(key: $0.key ?? key, text: $0.text) }
                out.keys.formUnion(v.keys)
            } else {
                plain.append(c)
            }
        }
        flush()
        return out
    }
}

@MainActor func say(_ key: String, _ args: [String: CopyText] = [:]) -> CopyText { CopyBook.fill(key, args) }

/// `Text` に付ける印。`all` は、同じ文に入っているキーの全部(「…」で省かれて、描かれなかったものも分かるように)
struct CopyMark: TextAttribute {
    let key: String?
    let all: Set<String>
}

extension Text {
    @MainActor init(_ c: CopyText) {
        CopyBook.onUse?(c)
        self = c.runs.reduce(Text(verbatim: "")) { t, r in
            Text("\(t)\(Text(verbatim: r.text).customAttribute(CopyMark(key: r.key, all: c.keys)))")
        }
    }
}

extension CopyText {
    /// `Text` でない部品(入力欄の薄い字など)に渡す文字列
    @MainActor var shown: String {
        CopyBook.onUse?(self)
        return string
    }
}

extension View {
    func help(_ c: CopyText) -> some View { help(c.shown) }
}

extension Button where Label == Text {
    @MainActor init(_ c: CopyText, role: ButtonRole? = nil, action: @escaping @MainActor () -> Void) {
        self.init(role: role, action: action) { Text(c) }
    }
}

extension Label where Title == Text, Icon == Image {
    @MainActor init(_ c: CopyText, systemImage: String) { self.init { Text(c) } icon: { Image(systemName: systemImage) } }
}

extension Toggle where Label == Text {
    @MainActor init(_ c: CopyText, isOn: Binding<Bool>) { self.init(isOn: isOn) { Text(c) } }
}
