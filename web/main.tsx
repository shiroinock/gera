import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Copy, type Edits, type Message, parse, resolve, termsOf, withEdits } from "../src/copy.ts";
import type { ProjectView } from "../src/server.ts";
import { Board, type BoardHandle } from "./board.tsx";
import { layout } from "./layout.ts";
import { find, placesOf } from "./places.ts";
import { type Taken, type Texts, useShots, uses } from "./shots.ts";

type Pick = { kind: "terms" | "messages"; key: string };

/** 差し込む値を例で埋めた、読むための文 */
/** 印の説明 */
const CLIPPED = "枠からはみ出し、途中で途切れて見えている";
const SHORT = "場所が足りず、「…」で省かれている。わざとでなければ直す";

function sample(text: string | undefined, m: Message): string {
  if (text === undefined) return m.text;
  return parse(text).map((p) => ("text" in p ? p.text : "arg" in p ? (m.args?.[p.arg]?.example ?? `{${p.arg}}`) : "")).join("");
}

function App({ initial }: { initial: ProjectView }) {
  const [project, setProject] = useState(initial);
  const [edits, setEdits] = useState<Required<Edits>>({ terms: {}, messages: {} });
  const [pick, setPick] = useState<Pick>();
  const [compare, setCompare] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyCut, setOnlyCut] = useState(false);
  const [onlyShort, setOnlyShort] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [onlyLost, setOnlyLost] = useState(false);
  const board = useRef<BoardHandle>(null);

  const copy = useMemo(() => withEdits(project.copy, edits), [project, edits]);
  // 書きかけで文が壊れているあいだは、最後に読めた文のまま見せる
  const good = useRef<Texts>({});
  const { texts, broken } = useMemo(() => {
    try {
      const next = resolve(copy);
      const same = Object.keys(next).every((k) => next[k] === good.current[k]) && Object.keys(next).length === Object.keys(good.current).length;
      return { texts: same ? good.current : (good.current = next), broken: undefined };
    } catch (e) {
      return { texts: good.current, broken: (e as Error).message };
    }
  }, [copy]);

  const keys = useMemo(() => {
    if (!pick) return new Set<string>();
    if (pick.kind === "messages") return new Set([pick.key]);
    return new Set(Object.entries(copy.messages).filter(([, m]) => termsOf(m).includes(pick.key)).map(([k]) => k));
  }, [pick, copy]);

  // 見比べるための、打ち替える前の画面
  const [before, setBefore] = useState<Record<string, Taken>>({});
  const { frames, busy, error, speed } = useShots(
    project,
    texts,
    // 見えている場面・選んでいる文の場面から先に
    (id, f) => (board.current?.seen().has(id) ? 0 : 2) + (uses(f, keys) ? 0 : 1),
    () => Object.values(before).flatMap((f) => f.image ?? []),
  );
  const untouched = !Object.keys(edits.terms).length && !Object.keys(edits.messages).length;
  useEffect(() => {
    if (untouched && !busy) setBefore(frames);
  }, [untouched, busy, frames]);

  const plan = useMemo(() => layout(project, compare), [project.scenes, compare]);
  const shot = useMemo(() => Object.fromEntries(Object.entries(frames).filter(([, f]) => !f.error)), [frames]);
  const found = useMemo(() => find(shot), [shot]);
  const places = useMemo(() => (keys.size ? plan.frames.flatMap((f) => placesOf(f.id, shot[f.id]).filter((q) => keys.has(q.key))) : []), [plan, shot, keys]);
  const clipped = useMemo(() => new Set([...found].filter(([, f]) => f.clipped).map(([k]) => k)), [found]);
  const short = useMemo(() => new Set([...found].filter(([, f]) => f.short).map(([k]) => k)), [found]);
  /** どの場面にも出ていない文(使ってはいるが、写っていないものも) */
  const lost = useMemo(() => new Set(Object.keys(copy.messages).filter((k) => !found.get(k)?.places)), [found, copy]);

  const reset = () => {
    setFailure(undefined);
    setEdits({ terms: {}, messages: {} });
  };

  const edit = (p: Pick, text: string) => {
    setFailure(undefined);
    setEdits((e) => {
      const next = { ...e[p.kind], [p.key]: text };
      if (project.copy[p.kind][p.key]?.text === text) delete next[p.key];
      return { ...e, [p.kind]: next };
    });
  };

  const save = async () => {
    setFailure(undefined);
    try {
      const res = await fetch("/api/save", { method: "POST", body: JSON.stringify({ edits, version: project.version }) });
      const got = (await res.json()) as ProjectView & { error?: string };
      if (res.status === 409) {
        // 打ち替えは残したまま、ほかの変更を読み込む
        setProject((await (await fetch("/api/project")).json()) as ProjectView);
        return setFailure("文言の JSON が、ほかで書き換えられていたので読み直した。確かめて、もう一度保存する");
      }
      if (!res.ok) return setFailure(got.error);
      setProject(got);
      // 保存を待つあいだに打った分は残す
      const rest = (now: Record<string, string>, sent: Record<string, string>) => Object.fromEntries(Object.entries(now).filter(([k, v]) => sent[k] !== v));
      setEdits((now) => ({ terms: rest(now.terms, edits.terms), messages: rest(now.messages, edits.messages) }));
    } catch (e) {
      setFailure(`保存できなかった:${(e as Error).message}`);
    }
  };

  useEffect(() => {
    if (untouched) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [untouched]);

  const q = query.trim().toLowerCase();
  const hit = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q));
  // 直している途中のものは、絞り込みから外れても残す(書く欄が消えないように)
  const isPicked = (kind: Pick["kind"], key: string) => pick?.kind === kind && pick.key === key;
  const terms = Object.entries(copy.terms).filter(([k, t]) => isPicked("terms", k) || (!onlyCut && !onlyShort && !onlyLost && hit(k, t.text, t.note)));
  const messages = Object.entries(copy.messages).filter(([k, m]) => isPicked("messages", k) || (((!onlyCut && !onlyShort) || (onlyCut && clipped.has(k)) || (onlyShort && short.has(k))) && (!onlyLost || lost.has(k)) && hit(k, texts[k], m.where, m.when)));
  const edited = Object.keys(edits.terms).length + Object.keys(edits.messages).length;

  // 画面の中の文を押して選んだら、一覧のほうを送って見せる
  const here = useRef<HTMLLIElement>(null);
  useEffect(() => void here.current?.scrollIntoView({ block: "nearest" }), [pick]);

  const item = (p: Pick, text: string, note: string) => {
    const on = pick?.kind === p.kind && pick.key === p.key;
    const mine = p.kind === "messages" ? new Set([p.key]) : new Set(Object.entries(copy.messages).filter(([, m]) => termsOf(m).includes(p.key)).map(([k]) => k));
    const got = [...mine].flatMap((k) => found.get(k) ?? []);
    const n = got.reduce((a, f) => a + f.places, 0);
    const where = n ? `${n} か所・${new Set(got.flatMap((f) => [...f.frames])).size} 場面` : got.length ? "使っているが、写っていない" : busy ? "" : "どの場面にも出ていない";
    return (
      <li key={`${p.kind}/${p.key}`} ref={on ? here : undefined} className={on ? "on" : ""}>
        <button className="pick" aria-expanded={on} onClick={() => setPick(on ? undefined : p)}>
          <span className={Object.hasOwn(edits[p.kind], p.key) ? "text edited" : "text"}>{text || "(空)"}</span>
          <span className="meta">
            {[...mine].some((k) => clipped.has(k)) && <b className="cut" title={CLIPPED}>見切れ</b>}
            {[...mine].some((k) => short.has(k)) && <b className="short" title={SHORT}>省略</b>}
            <span>{where}</span>
            {p.kind === "messages" && <span className="where">{copy.messages[p.key]!.where}</span>}
          </span>
        </button>
        {on && <Editor pick={p} copy={copy} saved={project.copy} note={note} broken={broken} onEdit={(t) => edit(p, t)} onPick={setPick} />}
      </li>
    );
  };

  return (
    <div className="app">
      <header>
        <h1>{project.name}</h1>
        <p className="status" role="status">
          {failure ?? error ?? broken ?? (busy ? "撮り直している…" : speed ? `${speed.count} 枚が ${(speed.ms / 1000).toFixed(2)} 秒で変わった${speed.failed ? `。${speed.failed} 枚は撮れなかった` : ""}` : "")}
        </p>
        <label><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />打ち替える前と並べる</label>
        <button disabled={untouched} onClick={reset}>元に戻す</button>
        <button className="main" disabled={untouched || !!broken} onClick={() => void save()}>{edited ? `${edited} 件を保存` : "保存"}</button>
      </header>
      <nav aria-label="文言">
        <div className="find">
          <input type="search" placeholder="文・キー・出る場所で探す" aria-label="文言を探す" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label title={CLIPPED}><input type="checkbox" checked={onlyCut} onChange={(e) => setOnlyCut(e.target.checked)} />見切れ({clipped.size})</label>
          <label title={SHORT}><input type="checkbox" checked={onlyShort} onChange={(e) => setOnlyShort(e.target.checked)} />省略({short.size})</label>
          <label><input type="checkbox" checked={onlyLost} onChange={(e) => setOnlyLost(e.target.checked)} />どの場面にも出ていない文だけ({lost.size})</label>
        </div>
        {terms.length > 0 && <h2>呼び名</h2>}
        <ul>{terms.map(([key, t]) => item({ kind: "terms", key }, t.text, t.note ?? ""))}</ul>
        {messages.length > 0 && <h2>文</h2>}
        <ul>{messages.map(([key, m]) => item({ kind: "messages", key }, sample(texts[key], m), ""))}</ul>
        {!terms.length && !messages.length && <p className="none">当てはまる文が無い</p>}
      </nav>
      <main>
        {pick && !places.length && !busy && (
          <p className="none">{[...keys].some((k) => found.has(k)) ? "この文は、使っている場面はあるが、どの絵にも写っていない(触ると出る説明など)。開いた状態の場面を足すと、出る" : "この文は、どの場面にも出ていない。出る場面を足すと、光る"}</p>
        )}
        <Board
          ref={board}
          plan={plan}
          project={project}
          frames={frames}
          before={before}
          copy={copy}
          texts={texts}
          keys={keys}
          picked={pick && `${pick.kind}/${pick.key}`}
          places={places}
          onPick={(key) => setPick({ kind: "messages", key })}
          onClear={() => setPick(undefined)}
        />
      </main>
    </div>
  );
}

function Editor(p: { pick: Pick; copy: Copy; saved: Copy; note: string; broken?: string; onEdit: (t: string) => void; onPick: (p: Pick) => void }) {
  const { kind, key } = p.pick;
  const text = p.copy[kind][key]!.text;
  const was = p.saved[kind][key]!.text;
  const m = kind === "messages" ? p.copy.messages[key]! : undefined;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), [key]);
  return (
    <div className="editor">
      <textarea ref={field} aria-label="文" rows={m ? 3 : 1} value={text} onChange={(e) => p.onEdit(e.target.value)} />
      {p.broken && <p className="cut">{p.broken}</p>}
      {text !== was && <p>元の文:{was} <button onClick={() => p.onEdit(was)}>戻す</button></p>}
      <dl>
        {p.note && <><dt>指すもの</dt><dd>{p.note}</dd></>}
        {m && <><dt>出る場所</dt><dd>{m.where}</dd><dt>いつ、誰が</dt><dd>{m.when}</dd></>}
        {m && Object.entries(m.args ?? {}).map(([k, a]) => (
          <div key={k}><dt><code>{`{${k}}`}</code></dt><dd>{a.note}{a.example && `(例:${a.example})`}</dd></div>
        ))}
        {m && termsOf(m).map((t) => (
          <div key={t}><dt><code>{`{@${t}}`}</code></dt><dd><button onClick={() => p.onPick({ kind: "terms", key: t })}>呼び名「{p.copy.terms[t]?.text}」を直す</button></dd></div>
        ))}
        <dt>キー</dt><dd><code>{key}</code></dd>
      </dl>
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
fetch("/api/project")
  .then(async (r) => {
    const v = (await r.json()) as ProjectView & { error?: string };
    if (!r.ok) throw new Error(v.error);
    document.title = `${v.name} — gera`;
    root.render(<App initial={v} />);
  })
  .catch((e: Error) => root.render(<p className="none">読めない:{e.message}</p>));
