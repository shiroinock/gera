// garenne のソースの写しに当てる書き換え。ファイル → [前の文字列, 後の文字列, 出てくる回数(既定は 1)]
// 「文言を JSON から引く」分は、garenne に入れるときの見本にもなる(docs/garenne.md)

/** 画面を窓なしで描くために、写しだけで要るもの */
const harness = {
  "GarenneApp.swift": [["@main\nstruct GarenneApp", "struct GarenneApp"]],
  // 本体につながない・持ち手にも聞かない
  "Sessions.swift": [["        screen.start()\n", ""]],
  "Inbox.swift": [["@Published private(set) var", "@Published var", 6]],
  "Board.swift": [["@Published private(set) var board: Board?", "@Published var board: Board?"]],
  // ガラスは、画面に出ていない窓では描かれない
  "Switcher.swift": [
    [".glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))",
     ".background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color(nsColor: .controlBackgroundColor)))\n        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))"],
  ],
};

/** 文言を JSON から引く */
const copy = {
  "Sessions.swift": [
    ["    let session: SessionView\n    let name: String\n", "    let session: SessionView\n    let name: CopyText\n"],
    ["Text(a.help).font(.subheadline)", "Text(a.copyHelp).font(.subheadline)"],
    ['.help("済んでいない知らせ")', '.help(say("session.unread"))'],
    ['.help("\\(name)\\n\\(session.id)\\n\\(session.cwd)")', '.help("\\(name.string)\\n\\(session.id)\\n\\(session.cwd)")'],
  ],
  "Asks.swift": [["name: model.name(of: s.id), task:", "name: model.copyName(of: s.id), task:"]],
  "Switcher.swift": [
    ['placeholder: "セッションを探す(タスク・ID・役・エージェント・場所)"', 'placeholder: say("switcher.search").shown'],
    ['Text("当てはまるものが無い")', 'Text(say("switcher.noMatch"))'],
    ['Text("↑↓ で選ぶ · ⏎ で出す · esc で閉じる · 右クリックで役を付ける · ⌘0 で窓口に戻る")', 'Text(say("switcher.hint"))'],
    ['.header("窓口")', '.header("switcher.group.desk")'],
    ['.header("タスクの外")', '.header("switcher.group.outside")'],
    ["Text(title).font(.caption.bold())", "Text(say(title)).font(.caption.bold())"],
    ['Text("シェル")', 'Text(say("switcher.shell"))', 2],
    ['Text("出ている")', 'Text(say("switcher.shown"))', 2],
    ["SessionRow(session: s, name: model.name(of: s.id))", "SessionRow(session: s, name: model.copyName(of: s.id))"],
  ],
  "FlowStrip.swift": [
    ["private var note: String? {", "private var note: CopyText? {"],
    ['return "あなたの答え待ち"', 'return say("flow.waitsYou")'],
    ['leadRuns ? "リードが対応中" : "窓口の答え待ち"', 'leadRuns ? say("flow.waitsLead") : say("flow.waitsDesk")'],
    ['case .judging: "指摘の判定待ち"', 'case .judging: CopyText("指摘の判定待ち")'],
    ['case .asking: "止まっている"', 'case .asking: CopyText("止まっている")'],
    ['task.flow?.waiting.map { "\\($0)を待っている" }', 'task.flow?.waiting.map { CopyText("\\($0)を待っている") }'],
    ["if let note { out.append(note) }", "if let note { out.append(note.string) }"],
  ],
  "Inbox.swift": [
    ["Label(notice.kindName, systemImage:", "Label(notice.copyKind, systemImage:"],
    ["Text(notice.sender(model)).font(.headline)", "Text(notice.copySender(model)).font(.headline)"],
    ['Text("窓口に届いた知らせ").font(.headline)', 'Text(say("inbox.title")).font(.headline)'],
    ['Toggle("タスクごと", isOn:', 'Toggle(say("inbox.groupByTask"), isOn:'],
    ['ContentUnavailableView("まだ届いていない", systemImage: "tray")', 'ContentUnavailableView { Label(say("inbox.empty"), systemImage: "tray") }'],
    ['.help("前に開いたあとに届いた")', '.help(say("inbox.fresh"))'],
    ['Button(open ? "たたむ" : "全部を出す")', 'Button(say(open ? "action.collapse" : "action.showAll"))'],
    ['Button("ペインに移る")', 'Button(say("action.goToPane"))'],
    ['Text(notice.read ? "窓口が読んだ" : "窓口はまだ読んでいない")', 'Text(say(notice.read ? "inbox.read" : "inbox.unread"))'],
  ],
  "Board.swift": [
    ['Picker("出すもの", selection: $state.tab) {\n                    Text("チケット").tag(BoardState.Tab.tickets)\n                    Text("routine").tag(BoardState.Tab.routines)\n                }',
     'Picker(selection: $state.tab) {\n                    Text(say("board.tab.tickets")).tag(BoardState.Tab.tickets)\n                    Text(say("board.tab.routines")).tag(BoardState.Tab.routines)\n                } label: { Text(say("board.tabs")) }'],
    ['Label("チケットを書く", systemImage: "plus")', 'Label(say("board.write"), systemImage: "plus")'],
    ['ContentUnavailableView("チケットはまだ無い", systemImage: "checklist", description: Text("「チケットを書く」で足すか、リードが候補を書くと、ここに出る"))',
     'ContentUnavailableView { Label(say("board.empty"), systemImage: "checklist") } description: { Text(say("board.emptyHint")) }'],
    ['header(s == .candidate ? "候補 · \\(list.count) 件(選ぶまで、始まらない)" : "\\(s.label) · \\(list.count) 件")',
     'header(s == .candidate ? say("board.groupCandidate", ["count": CopyText("\\(list.count)")]) : say("board.group", ["state": s.copy, "count": CopyText("\\(list.count)")]))'],
    ['DisclosureGroup("最近終わったもの · \\(closed.count) 件", isExpanded: $state.showsClosed) {', 'DisclosureGroup(isExpanded: $state.showsClosed) {'],
    ["                .padding(.top, 6)\n            }\n            .font(.headline).padding(.top, 6)",
     '                .padding(.top, 6)\n            } label: { Text(say("board.closed", ["count": CopyText("\\(closed.count)")])) }\n            .font(.headline).padding(.top, 6)'],
    ["private func header(_ s: String) -> some View", "private func header(_ s: CopyText) -> some View"],
    ["Text(t.state.label).font(.callout.bold())", "Text(t.state.copy).font(.callout.bold())"],
    ['Text("優先度 \\(t.priority.label)")', 'Text(say("ticket.priority", ["level": t.priority.copy]))'],
    ['.help("今の状態になった時刻")', '.help(say("ticket.moved"))'],
    ['line("person.fill", "\\(t.state == .done ? "担当した仕事" : "担当"):「\\(who)」")', 'line("person.fill", say(t.state == .done ? "ticket.assigneeDone" : "ticket.assignee", ["task": CopyText(who)]))'],
    ['line("hourglass", "先に要るもの:" + t.waiting.map { "「\\($0)」" }.joined(separator: "、"))',
     'line("hourglass", say("ticket.needs", ["tickets": CopyText(t.waiting.map { "「\\($0)」" }.joined(separator: "、"))]))'],
    ["private func line(_ symbol: String, _ s: String) -> some View", "private func line(_ symbol: String, _ s: CopyText) -> some View"],
    ['Button(open ? "たたむ" : "全部を出す")', 'Button(say(open ? "action.collapse" : "action.showAll"))'],
    ['Text("\\(t.by)が書いた")', 'Text(say("ticket.by", ["who": fromCore(t.by)]))'],
    ['Text(t.state == .assigned ? "リードに伝えて取りやめる?" : "取りやめる?")', 'Text(say(t.state == .assigned ? "ticket.cancelAskAssigned" : "ticket.cancelAsk"))'],
    ['Button("取りやめる", role: .destructive)', 'Button(say("ticket.cancelYes"), role: .destructive)'],
    ['Button("残す")', 'Button(say("ticket.cancelNo"))'],
    ['Button("ペインに移る")', 'Button(say("action.goToPane"))'],
    ['Button("仕事を見る") { TaskPageState.shared.toggle(id) }.help("頼んだこと・PR・工程・決めたこと・画像をまとめて見る")',
     'Button(say("ticket.open")) { TaskPageState.shared.toggle(id) }.help(say("ticket.openHelp"))'],
    ['Button("未着手に戻す")', 'Button(say("ticket.reopen"))'],
    ['Button("取りやめる…")', 'Button(say("ticket.cancel"))'],
    ['Button("選ぶ") { state.pick(t) }.buttonStyle(.borderedProminent).help("未着手にする。窓口がリードに渡せるようになる")',
     'Button(say("ticket.pick")) { state.pick(t) }.buttonStyle(.borderedProminent).help(say("ticket.pickHelp"))'],
  ],
};

/** 当てる。合わないところは、まとめて投げる(garenne が進んで、書き換えが古くなったとき) */
export function rewrite(read, write) {
  const problems = [];
  for (const table of [harness, copy]) {
    for (const [file, list] of Object.entries(table)) {
      let s = read(file);
      for (const [from, to, times = 1] of list) {
        const n = s.split(from).length - 1;
        if (n !== times) problems.push(`${file}:${times} か所のはずが ${n} か所:${from}`);
        s = s.replaceAll(from, () => to);
      }
      write(file, s);
    }
  }
  if (problems.length) throw new Error(`garenne のソースに、書き換えが合わない\n${problems.join("\n")}`);
}
