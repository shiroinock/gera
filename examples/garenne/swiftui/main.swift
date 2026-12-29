import AppKit
import SwiftUI

// gera のレンダラー(やり取りの形は docs/renderer.md)。garenne の本物の部品を、窓を1度も画面に出さずに描き、
// 画像と「どのキーの文が、どこに出たか、切れていないか」を返す。
// 使い方:garenne-renderer <シーンのフォルダ>

struct Request: Decodable {
    let id: Int, scene: String, width: Double, height: Double, copy: [String: String], out: String
}

/// 全部は見えていないか。見切れ(途中で途切れた)は true、省略(「…」で省かれた)は "ellipsis" と答える
enum Cut: Encodable, Equatable {
    case no, ellipsis, clipped
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        if self == .ellipsis { try c.encode("ellipsis") } else { try c.encode(self == .clipped) }
    }
}
struct Box: Encodable, Equatable { let x, y, w, h: Double; let cut: Cut }
struct Use: Encodable, Equatable { let key: String; var boxes: [Box] = []; var cut = Cut.no }
struct Done: Encodable { let id: Int, width, height: Double, uses: [Use], ms: [String: Double] }
struct Failed: Encodable { let id: Int, error: String }
struct Ready: Encodable { let gera = 1; let scenes: [String] }

/// 作り物のシーンのデータ。型は、画面が本体から受け取るものと同じ
struct SceneData: Decodable {
    var sessions: [SessionView] = []
    var tasks: [TaskView] = []
    var asks: [Ask]?
    var notices: [RecentNotice]?
    var fresh_from: UInt64?
    var board: Board?
    var cancelling: String?
}

/// 描いた文の配置。いちばん外で集める
@MainActor
final class Collector {
    /// 画面に渡されたキー
    static var given: Set<String> = []
    /// 配置から分かった場所。配置は、変わるたびに全体が届くので、入れ替える
    static var placed: [String: Use] = [:]
    /// `Text` でない部品に渡した文 → キー
    static var plain: [String: Set<String>] = [:]

    static func reset() { (given, placed, plain) = ([], [:], [:]) }

    static var uses: [Use] { given.union(placed.keys).sorted().map { placed[$0] ?? Use(key: $0) } }

    static func used(_ c: CopyText) {
        given.formUnion(c.keys)
        if !c.keys.isEmpty { plain[c.string, default: []].formUnion(c.keys) }
    }

    static func add(_ keys: Set<String>, _ boxes: [CGRect], cut: Cut) {
        for k in keys {
            placed[k, default: Use(key: k)].boxes += boxes.map { Box(x: $0.minX, y: $0.minY, w: $0.width, h: $0.height, cut: cut) }
            if cut == .clipped || (cut == .ellipsis && placed[k]?.cut == .no) { placed[k]?.cut = cut }
        }
    }

    static func take(_ found: Text.LayoutKey.Value, _ geo: GeometryProxy) {
        placed = [:]
        for f in found {
            let at = geo[f.origin]
            for line in f.layout {
                // 同じ行で続く、同じキーのところを1つにまとめる
                var last: (key: String, rect: CGRect)?
                func flush() { if let l = last { add([l.key], [l.rect], cut: f.layout.isTruncated ? .ellipsis : .no) }; last = nil }
                for run in line {
                    guard let mark = run[CopyMark.self] else { flush(); continue }
                    if f.layout.isTruncated { add(mark.all, [], cut: .ellipsis) }
                    guard let k = mark.key else { flush(); continue }
                    let r = run.typographicBounds.rect.offsetBy(dx: at.x, dy: at.y)
                    if let l = last, l.key == k { last = (k, l.rect.union(r)) } else { flush(); last = (k, r) }
                }
                flush()
            }
        }
    }

    /// AppKit の部品が描くもの(入力欄の薄い字・切り替えの札)は、部品の場所で答える
    static func controls(in root: NSView) {
        func walk(_ v: NSView) {
            guard !v.isHidden else { return }
            let r = v.convert(v.bounds, to: root)
            let rect = root.isFlipped ? r : CGRect(x: r.minX, y: root.bounds.height - r.maxY, width: r.width, height: r.height)
            if let f = v as? NSTextField, f.stringValue.isEmpty, let s = f.placeholderString, let keys = plain[s], let font = f.font {
                let need = (s as NSString).size(withAttributes: [.font: font]).width
                add(keys, [rect], cut: need > rect.width ? .clipped : .no)
            } else if let c = v as? NSSegmentedControl {
                // 札ごとの幅は公開されていないので、字の幅に、余りを同じだけ足したものとみなす
                let labels = (0..<c.segmentCount).map { c.label(forSegment: $0) ?? "" }
                let font = c.font ?? .systemFont(ofSize: NSFont.systemFontSize)
                let widths = labels.map { ($0 as NSString).size(withAttributes: [.font: font]).width }
                let spare = (rect.width - widths.reduce(0, +)) / CGFloat(max(1, labels.count))
                var x = rect.minX
                for (s, w) in zip(labels, widths) {
                    if let keys = plain[s] { add(keys, [CGRect(x: x, y: rect.minY, width: w + spare, height: rect.height)], cut: spare < 0 ? .clipped : .no) }
                    x += w + spare
                }
            }
            v.subviews.forEach(walk)
        }
        walk(root)
    }
}

/// 中身の配置を集めて、窓の地の色を敷く
struct Stage<C: View>: View {
    let size: CGSize
    @ViewBuilder let content: C

    var body: some View {
        content
            .frame(width: size.width, height: size.height, alignment: .top)
            .background(Color(nsColor: .windowBackgroundColor))
            .overlayPreferenceValue(Text.LayoutKey.self) { found in
                GeometryReader { geo in
                    let _ = Collector.take(found, geo)
                    Color.clear
                }
            }
            .environment(\.controlActiveState, .key)
            // 終わったあとの形だけを撮る
            .transaction { $0.disablesAnimations = true }
    }
}

@MainActor
struct Renderer {
    let scenes: [String: SceneData]

    struct Problem: Error { let why: String }

    func prepare(_ name: String) throws -> AnyView {
        guard let d = scenes[name] else { throw Problem(why: "シーン「\(name)」が無い") }
        let model = SessionsModel.shared
        (model.sessions, model.tasks, model.asks) = (d.sessions, d.tasks, d.asks ?? [])
        SwitcherState.shared.isOpen = name == "switcher"
        switch name {
        case "inbox":
            let s = InboxState.shared
            (s.items, s.freshFrom, s.isWaiting) = (d.notices ?? [], d.fresh_from ?? .max, false)
            return AnyView(InboxPanel(model: model))
        case "tickets":
            let s = BoardState.shared
            s.board = d.board
            s.cancelling = d.board?.tickets.first { $0.id == d.cancelling }
            return AnyView(BoardPanel(model: model))
        case "switcher":
            return AnyView(SwitcherOverlay(model: model))
        default:
            throw Problem(why: "シーン「\(name)」の描き方が無い")
        }
    }

    func render(_ q: Request) throws -> Done {
        let t0 = Date()
        CopyBook.texts = q.copy
        let content = try prepare(q.scene)
        Collector.reset()
        let size = NSSize(width: q.width, height: q.height)
        let view = NSHostingView(rootView: Stage(size: size) { content })
        // 画面に出さない窓に載せる(載せないと、部品の見た目が決まらない)。手前にも出さず、フォーカスも取らない
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless], backing: .buffered, defer: true)
        window.isReleasedWhenClosed = false
        window.appearance = NSAppearance(named: .darkAqua)
        view.frame = NSRect(origin: .zero, size: size)
        window.contentView = view
        defer { window.contentView = nil; window.close() }
        // 出てから決まるもの(読みやすく直した本文など)が落ち着くまで回す
        var before: [Use] = []
        for _ in 0..<20 {
            view.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date() + 0.004)
            view.layoutSubtreeIfNeeded()
            let now = Collector.uses
            if now == before, !now.isEmpty { break }
            before = now
        }
        Collector.controls(in: view)
        let t1 = Date()
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width) * 2, pixelsHigh: Int(size.height) * 2, bitsPerSample: 8,
                                         samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
        else { throw Problem(why: "画像の置き場を作れない") }
        rep.size = size
        view.cacheDisplay(in: view.bounds, to: rep)
        let t2 = Date()
        guard let png = rep.representation(using: .png, properties: [:]) else { throw Problem(why: "PNG にできない") }
        try png.write(to: URL(fileURLWithPath: q.out))
        let ms = { (a: Date, b: Date) in b.timeIntervalSince(a) * 1000 }
        return Done(id: q.id, width: q.width, height: q.height, uses: Collector.uses,
                    ms: ["組み立て": ms(t0, t1), "描く": ms(t1, t2), "PNG": ms(t2, Date())])
    }
}

func reply(_ v: some Encodable) throws {
    FileHandle.standardOutput.write(try JSONEncoder().encode(v) + Data("\n".utf8))
}

MainActor.assumeIsolated {
    // 人の garenne の状態の置き場を、読みも書きもしない
    let state = FileManager.default.temporaryDirectory.appendingPathComponent("gera-garenne-\(ProcessInfo.processInfo.processIdentifier)").path
    setenv("XDG_STATE_HOME", state, 1)
    for k in ProcessInfo.processInfo.environment.keys where k.hasPrefix("GARENNE_") { unsetenv(k) }
    // Dock にも出さず、手前にも出られないようにする
    NSApplication.shared.setActivationPolicy(.prohibited)
    CopyBook.onUse = Collector.used

    var scenes: [String: SceneData] = [:]
    let dir = CommandLine.arguments[1]
    for name in ["inbox", "switcher", "tickets"] {
        do {
            scenes[name] = try JSONDecoder().decode(SceneData.self, from: Data(contentsOf: URL(fileURLWithPath: "\(dir)/\(name).json")))
        } catch {
            FileHandle.standardError.write(Data("シーン「\(name)」を読めない:\(error)\n".utf8))
            exit(1)
        }
    }
    let renderer = Renderer(scenes: scenes)
    try! reply(Ready(scenes: scenes.keys.sorted()))
    while let line = readLine() {
        autoreleasepool {
            guard let q = try? JSONDecoder().decode(Request.self, from: Data(line.utf8)) else {
                return FileHandle.standardError.write(Data("読めない頼み\n".utf8))
            }
            do { try reply(try renderer.render(q)) } catch { try? reply(Failed(id: q.id, error: (error as? Renderer.Problem)?.why ?? "\(error)")) }
        }
    }
    try? FileManager.default.removeItem(atPath: state)
}
