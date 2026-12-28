# garenne につなぐ

[garenne](https://github.com/shiroinock/garenne) は gera の1人目の利用者。gera は garenne を知らず、つなぐところは全部 [examples/garenne](../examples/garenne) にある。

## いまのつなぎ方(試作)

garenne のコードは変えていない。レンダラーを立てるとき、次のことをする([run.mjs](../examples/garenne/swiftui/run.mjs))。

1. garenne のチェックアウトから、決めた版のソースを `git archive` で写す(チェックアウトは読むだけ)。
2. 写しに書き換えを当てる([rewrite.mjs](../examples/garenne/swiftui/rewrite.mjs))。文言を JSON から引くようにする分と、窓なしで描くための分に分けてある。garenne が進んで合わなくなったら、どこが合わないかを出して止まる。
3. 文言を引くところ([Copy.swift](../examples/garenne/swiftui/Copy.swift))・名前を組み立てるところ([Names.swift](../examples/garenne/swiftui/Names.swift))・レンダラーの本体([main.swift](../examples/garenne/swiftui/main.swift))を足して、組み立てる。

描くのは garenne の本物の部品(`InboxPanel`・`SwitcherOverlay`・`BoardPanel`)。本体にはつながず、状態の置き場は一時フォルダに替えるので、使っている garenne には触れない。

**写しの版とライセンス**

- 版は [`68331ed`](https://github.com/shiroinock/garenne/tree/68331ed02b28c4d49a126657f29afaaa57cf7be8)。公開されている `main` にあるもの。`GARENNE_REV` で替えるときも、公開されている版だけにする。
- garenne には、いまライセンスのファイルが無い(使ってよい範囲が書かれていない)。gera と作者が同じなので、ここで使っている。
- 写しは手元のキャッシュにだけ作り、gera のリポジトリにも配るものにも入れない。このリポジトリに入っているのは、書き換え表の中の、前の文字列の断片だけ。

本物と違うところ:

- ガラスの地は、画面に出ていない窓では描かれないので、ふつうの塗りに替えた。
- ボタンの色などが、手前の窓と少し違うことがある。
- 出しているのは3つのシーンだけ。文言も、この3つに出るものだけを JSON にした。

## 文言を JSON に出すときの案

形は [文言の JSON](copy-json.md) のとおり。[examples/garenne/copy.json](../examples/garenne/copy.json) を、そのまま始めの一部にできる。

**引き方**:`say("キー", ["値": …])` が返すのは `String` でなく `CopyText`(文と、使ったキー)。`Text`・`Button`・`Label`・`Toggle`・`help` は、これをそのまま受け取れる。

```swift
Text(say(notice.read ? "inbox.read" : "inbox.unread"))
Label(say("ticket.assignee", ["task": CopyText(title)]), systemImage: "person.fill")
```

`String` にしてしまうと、どのキーの文かが失われ、場所が取れない。役の名前のように、文に差し込む文も `CopyText` のまま渡す。

**キーの名前**:`<場所>.<中身>`。いくつもの画面で使うものは `action.`・`role.` などにまとめる。

**呼び名**:`terms` に1度だけ書く。本体(Rust)も同じ JSON を読み、使う前に呼び名を埋める。

**手元の上書き**:同じ形の JSON を重ねればよい。読めないもの・足りないキーは、同梱の文に戻す。

## garenne に要る変更

gera から直に(写しも書き換えも無しで)描けるようにするには、次が要る。

1. 画面の文を JSON から引く。`CopyText` を通し、`String` で組み立てているところを直す(`RoleName.label`・`SessionsModel.name(of:)`・`RecentNotice.sender`・`TicketState.label` など)。
2. 本体が作って画面に出す文も、同じ JSON から引く。いまは、チケットの「窓口が書いた」の「窓口」が、本体から文字列で届くので、画面の側の呼び名を変えても変わらない(試作では、作り物のデータの側で合わせた)。
3. 部品を、中身を外から渡して描けるようにする。いまは `InboxState.shared` などの共有の状態を読むので、写しでは `private(set)` を外して入れている。デバッグのときだけ使える、中身を入れる口があればよい。
4. 本体につなぐのを、`SessionsModel` を作ったときでなく、アプリが立ち上がったときにする。
5. レンダラーを、アプリとは別の実行の口として持つ(Swift のパッケージで、部品をライブラリに分ける)。`GhosttyKit` が無くても、ターミナルの出ない画面を組み立てられるとなおよい。
