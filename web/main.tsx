import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Copy, type Edits, type Message, parse, resolve, termsOf, withEdits } from "../src/copy.ts";
import { type LiveMessage, type LiveShow, type Shot, settle, type Use } from "../src/protocol.ts";
import type { ProjectView } from "../src/server.ts";
import { type Taken, type Texts, useShots, uses } from "./shots.ts";

type Pick = { kind: "terms" | "messages"; key: string };

/** 差し込む値を例で埋めた、読むための文 */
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
  const [failure, setFailure] = useState<string>();
  const [live, setLive] = useState<Record<string, Shot>>({});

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
  const { frames, busy, error, speed } = useShots(project, texts, keys, () => Object.values(before).flatMap((f) => f.image ?? []));
  const untouched = !Object.keys(edits.terms).length && !Object.keys(edits.messages).length;
  useEffect(() => {
    if (untouched && !busy) setBefore(frames);
  }, [untouched, busy, frames]);

  const all = useMemo(() => [...Object.values(frames), ...Object.values(live)], [frames, live]);
  const count = (k: ReadonlySet<string>) => all.filter((s) => uses(s, k)).length;
  const cut = useMemo(() => new Set(all.flatMap((s) => s.uses.filter((u) => u.cut).map((u) => u.key))), [all]);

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

  const onLive = useCallback((id: string, s: Shot) => setLive((l) => ({ ...l, [id]: s })), []);

  const q = query.trim().toLowerCase();
  const hit = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q));
  // 直している途中のものは、絞り込みから外れても残す(書く欄が消えないように)
  const isPicked = (kind: Pick["kind"], key: string) => pick?.kind === kind && pick.key === key;
  const terms = Object.entries(copy.terms).filter(([k, t]) => isPicked("terms", k) || (!onlyCut && hit(k, t.text, t.note)));
  const messages = Object.entries(copy.messages).filter(([k, m]) => isPicked("messages", k) || ((!onlyCut || cut.has(k)) && hit(k, texts[k], m.where, m.when)));
  const edited = Object.keys(edits.terms).length + Object.keys(edits.messages).length;

  const item = (p: Pick, text: string, note: string) => {
    const on = pick?.kind === p.kind && pick.key === p.key;
    const mine = p.kind === "messages" ? new Set([p.key]) : new Set(Object.entries(copy.messages).filter(([, m]) => termsOf(m).includes(p.key)).map(([k]) => k));
    const n = count(mine);
    return (
      <li key={`${p.kind}/${p.key}`} className={on ? "on" : ""}>
        <button className="pick" aria-expanded={on} onClick={() => setPick(on ? undefined : p)}>
          <span className={Object.hasOwn(edits[p.kind], p.key) ? "text edited" : "text"}>{text || "(空)"}</span>
          <span className="meta">
            {[...mine].some((k) => cut.has(k)) && <b className="cut">切れた</b>}
            <span>{n ? `${n} 画面` : "どの画面にも出ていない"}</span>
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
          <label><input type="checkbox" checked={onlyCut} onChange={(e) => setOnlyCut(e.target.checked)} />切れた文だけ({cut.size})</label>
        </div>
        {terms.length > 0 && <h2>呼び名</h2>}
        <ul>{terms.map(([key, t]) => item({ kind: "terms", key }, t.text, t.note ?? ""))}</ul>
        {messages.length > 0 && <h2>文</h2>}
        <ul>{messages.map(([key, m]) => item({ kind: "messages", key }, sample(texts[key], m), ""))}</ul>
        {!terms.length && !messages.length && <p className="none">当てはまる文が無い</p>}
      </nav>
      <main>
        {pick && !count(keys) && !busy && <p className="none">この文は、用意したどのシーンにも出ていない。出る場面のシーンを足すと、ここに並ぶ</p>}
        {project.scenes.map((s) => {
          const shown = [
            ...project.headless.flatMap((r) => s.sizes.map((z) => ({ renderer: r, size: z, live: undefined }))),
            ...project.live.flatMap((l) => s.sizes.map((z) => ({ renderer: l.name, size: z, live: l }))),
          ].map((x) => {
            const id = `${x.renderer}/${s.name}/${x.size.name}`;
            const shot: Shot | undefined = x.live ? live[id] : frames[id];
            // はじめから撮れていないものは、どの文が出るか分からないので隠さない
            const unknown = !x.live && !!frames[id]?.error && !frames[id].uses.length;
            return { ...x, id, shot, hidden: !!pick && !uses(shot, keys) && !unknown };
          });
          return (
            <section key={s.name} hidden={shown.every((x) => x.hidden)}>
              <h2>{s.title}</h2>
              <div className="frames">
                {shown.map((x) => {
                  const taken = frames[x.id];
                  const old = before[x.id];
                  return (
                    <figure key={x.id} hidden={x.hidden}>
                      <figcaption>{x.size.name}<span>{x.size.width} 点 · {x.renderer}{x.live ? "(動いている画面)" : ""}</span></figcaption>
                      <div className="pair">
                        {compare && !x.live && old?.image && old !== taken && (
                          <div className="paper old" style={{ width: x.size.width }}><img src={old.image} alt="打ち替える前" /></div>
                        )}
                        <div className="paper" style={{ width: x.size.width, aspectRatio: `${x.size.width} / ${x.size.height}` }}>
                          {x.live ? (
                            <Live id={x.id} live={x.live} scene={s.name} texts={texts} onShown={onLive} />
                          ) : taken?.error ? (
                            <pre>{taken.error}</pre>
                          ) : taken?.image ? (
                            <img src={taken.image} alt={`${s.title}(${x.size.name})`} />
                          ) : (
                            <p className="wait">撮っている…</p>
                          )}
                          {x.shot && !taken?.error && <Marks shot={x.shot} keys={keys} copy={copy} onPick={(key) => setPick({ kind: "messages", key })} />}
                        </div>
                      </div>
                      {x.shot && <Notes shot={x.shot} keys={keys} />}
                    </figure>
                  );
                })}
              </div>
            </section>
          );
        })}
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

/** 画像の上に重ねる、文の場所。押すと、その文を選ぶ */
function Marks({ shot, keys, copy, onPick }: { shot: Shot; keys: ReadonlySet<string>; copy: Copy; onPick: (key: string) => void }) {
  const place = (b: Use["boxes"][number]): CSSProperties => ({
    left: `${(b.x / shot.width) * 100}%`,
    top: `${(b.y / shot.height) * 100}%`,
    width: `${(b.w / shot.width) * 100}%`,
    height: `${(b.h / shot.height) * 100}%`,
  });
  return shot.uses.flatMap((u) =>
    u.boxes.map((b, i) => (
      <button
        key={`${u.key}/${i}`}
        className={`mark${keys.has(u.key) ? " hit" : ""}${b.cut ? " bad" : ""}`}
        style={place(b)}
        title={copy.messages[u.key]?.text ?? u.key}
        aria-label={`「${copy.messages[u.key]?.text ?? u.key}」を直す`}
        tabIndex={-1}
        onClick={() => onPick(u.key)}
      />
    )),
  );
}

function Notes({ shot, keys }: { shot: Shot; keys: ReadonlySet<string> }) {
  const cuts = shot.uses.filter((u) => u.cut && (!keys.size || keys.has(u.key))).length;
  const mine = shot.uses.filter((u) => keys.has(u.key));
  return (
    <>
      {cuts > 0 && <p className="cut">切れた文が {cuts} つある</p>}
      {mine.length > 0 && mine.every((u) => !u.boxes.length) && <p>この絵には写っていない(ポインタを置いたときの説明か、スクロールした先に出る)</p>}
    </>
  );
}

/** 動いている画面。文を送ると、その場で描き替わる */
function Live(p: { id: string; live: ProjectView["live"][number]; scene: string; texts: Texts; onShown: (id: string, s: Shot) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(0);
  const sent = useRef(0);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as LiveMessage;
      if (m?.type === "gera:ready") setReady((n) => n + 1);
      if (m?.type === "gera:shown" && m.id === sent.current && m.width > 0) p.onShown(p.id, settle({ width: m.width, height: m.height, uses: m.uses }));
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [p.id, p.onShown]);
  useLayoutEffect(() => {
    if (!ready) return;
    const m: LiveShow = { type: "gera:show", id: ++sent.current, scene: p.scene, copy: p.texts };
    frame.current?.contentWindow?.postMessage(m, "*");
  }, [ready, p.scene, p.texts]);
  // gera が出すものは、gera の画面には触れない別の場所として動かす
  return <iframe ref={frame} src={p.live.src} title={p.id} sandbox={p.live.sandboxed ? "allow-scripts" : undefined} />;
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
