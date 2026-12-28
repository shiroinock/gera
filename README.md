# gera

UI の文言を、**使われている画面を見ながら**校正するアプリ。翻訳ではなく、元の言葉を直すためのもの。名前は、校正に使う試し刷り(ゲラ)から。

文か呼び名を選ぶと、それが出ている画面だけが並ぶ。打ち替えると、並んでいる画面が全部変わる。狭い幅で切れた文には印が付く。

![「窓口」を打ち替え、前と並べたところ](docs/images/gera.png)

いまは試作。何を解くか・やらないことは [docs/plan.md](docs/plan.md)。

## 試す

Nix があれば、取ってこなくても見本を開ける(Nix の置き場は書き込めないので、保存はできない)。

```sh
nix build github:shiroinock/gera -o gera
./gera/bin/gera serve ./gera/lib/gera/examples/garenne   # http://127.0.0.1:4372/
```

保存まで試すときや、手を入れるときは、リポジトリを取ってくる。Node 22.18 以上が要る(`nix develop` で入る)。

```sh
nix develop                                   # Nix を使わないなら、Node を自分で入れる
npm ci && npm run build
node dist/gera.js serve examples/garenne      # http://127.0.0.1:4372/
```

例の [garenne](https://github.com/shiroinock/garenne) は、同じ文言を2つの型のレンダラーで見せる。

- `react`:小さな React の見本。どこでも動く。打つそばから変わる。
- `swiftui`:garenne の本物の画面を、窓を出さずに撮る。macOS と Xcode と、画面を組み立てられる garenne のチェックアウトが要る(`GARENNE_REPO`。既定は `~/git/garenne`)。初めは組み立てに数分かかる。無いときは、撮れない理由が画面に出る。

自分のプロジェクトで使うときは、`gera.json` のあるフォルダを渡す。

```sh
nix run github:shiroinock/gera -- serve <フォルダ>
```

## コマンド

| コマンド | すること |
|---|---|
| `gera serve [フォルダ]` | 校正の画面を立てる。手元(127.0.0.1)からだけ開ける |
| `gera shoot [フォルダ] --out <置き場>` | 全部のシーンを、窓を出さずに撮る。画像・一覧(`index.html`)・記録(`report.json`)を書く。`--strict` なら、切れた文があると失敗で終わる |
| `gera check [フォルダ]` | 文言の JSON の食い違い(無い呼び名・使っていない呼び名・差し込む値の過不足)を調べる |
| `gera bench [フォルダ]` | 打ち替えてから撮り終わるまでの速さを測る |

`gera.json` に書いた `command` は、そのまま実行される。知らない人のプロジェクトを開くときは、先に中を見る。

## 文書

- [企画](docs/plan.md):何を解くか、使い方の流れ、作り、似たもの、やらないこと
- [文言の JSON](docs/copy-json.md)
- [レンダラー](docs/renderer.md):アプリとのやり取りと、2つの型
- [garenne につなぐ](docs/garenne.md):文言を JSON に出すときの形の案と、要る変更
- [速さの記録](docs/speed.md)

## 手を入れる

```sh
npm run build && npm run check       # 型・試験・例の文言の検査
node scripts/e2e.ts                  # ヘッドレスの Chrome で、校正の画面を本当に動かす(macOS)
nix flake check
```
