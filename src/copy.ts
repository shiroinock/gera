// 文言の JSON。形は docs/copy-json.md

/** 何度も出る呼び名。文からは `{@名前}` で引く */
export interface Term {
  text: string;
  /** 何を指すか */
  note?: string;
}

export interface Arg {
  /** 何が入るか */
  note: string;
  example?: string;
}

export interface Message {
  /** `{@呼び名}` と `{差し込む値}` を含む文。波かっこそのものは `{{` と `}}` */
  text: string;
  /** 出る場所 */
  where: string;
  /** どんなときに、誰が読むか */
  when: string;
  args?: Record<string, Arg>;
}

export interface Copy {
  gera: 1;
  terms: Record<string, Term>;
  messages: Record<string, Message>;
}

/** 打ち替え(まだ保存していない分)。文だけを変えられる */
export interface Edits {
  terms?: Record<string, string>;
  messages?: Record<string, string>;
}

export type Part = { text: string } | { term: string } | { arg: string };

const NAME = /^@?[A-Za-z_][A-Za-z0-9_.-]*$/;

/** 文を、地の文・呼び名・差し込む値に分ける。書き方が壊れていれば投げる */
export function parse(text: string): Part[] {
  const out: Part[] = [];
  let plain = "";
  const flush = () => {
    if (plain) out.push({ text: plain });
    plain = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c !== "{" && c !== "}") {
      plain += c;
      continue;
    }
    if (text[i + 1] === c) {
      plain += c;
      i++;
      continue;
    }
    if (c === "}") throw new Error("「}」が余っている(そのまま出すなら「}}」)");
    const end = text.indexOf("}", i);
    if (end < 0) throw new Error("「{」が閉じていない(そのまま出すなら「{{」)");
    const name = text.slice(i + 1, end);
    if (!NAME.test(name)) throw new Error(`「{${name}}」の名前が正しくない`);
    flush();
    out.push(name.startsWith("@") ? { term: name.slice(1) } : { arg: name });
    i = end;
  }
  flush();
  return out;
}

const escape = (s: string) => s.replace(/[{}]/g, "$&$&");

/** 打ち替えを重ねる */
export function withEdits(copy: Copy, edits: Edits = {}): Copy {
  const lay = <T extends { text: string }>(base: Record<string, T>, over: Record<string, string> = {}) =>
    Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Object.hasOwn(over, k) ? { ...v, text: over[k]! } : v]));
  return { ...copy, terms: lay(copy.terms, edits.terms), messages: lay(copy.messages, edits.messages) };
}

/** レンダラーに渡す形:呼び名を埋めた文(差し込む値は `{値}` のまま残す) */
export function resolve(copy: Copy): Record<string, string> {
  return Object.fromEntries(
    Object.entries(copy.messages).map(([key, m]) => {
      try {
        const text = parse(m.text).map((p) => {
          if ("text" in p) return escape(p.text);
          if ("arg" in p) return `{${p.arg}}`;
          const term = copy.terms[p.term];
          if (!term) throw new Error(`呼び名「${p.term}」が無い`);
          return escape(term.text);
        });
        return [key, text.join("")];
      } catch (e) {
        throw new Error(`${key}:${(e as Error).message}`);
      }
    }),
  );
}

/** その文が引いている呼び名(書き方が壊れていれば空) */
export function termsOf(m: Message): string[] {
  try {
    return [...new Set(parse(m.text).flatMap((p) => ("term" in p ? [p.term] : [])))];
  } catch {
    return [];
  }
}

const argsOf = (text: string) => new Set(parse(text).flatMap((p) => ("arg" in p ? [p.arg] : [])));

/** 打ち替えで中身が変わるキー */
export function changedKeys(before: Copy, after: Copy): string[] {
  const a = resolve(before);
  const b = resolve(after);
  return Object.keys(b).filter((k) => a[k] !== b[k]);
}

/** 読んだ JSON が、文言の JSON の形をしているか。違えば投げる */
export function asCopy(v: unknown): Copy {
  const bad = (why: string): never => {
    throw new Error(`文言の JSON:${why}`);
  };
  const obj = (x: unknown, name: string): Record<string, unknown> =>
    x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : bad(`${name} がオブジェクトでない`);
  const str = (x: Record<string, unknown>, k: string, name: string, need = true) => {
    if (typeof x[k] !== "string" && (need || x[k] !== undefined)) bad(`${name} の ${k} が文字列でない`);
  };
  const root = obj(v, "いちばん外");
  if (root.gera !== 1) bad("版(gera)が 1 でない");
  for (const [k, t] of Object.entries(obj(root.terms, "terms"))) {
    const o = obj(t, `terms.${k}`);
    str(o, "text", k);
    str(o, "note", k, false);
  }
  for (const [k, m] of Object.entries(obj(root.messages, "messages"))) {
    const o = obj(m, `messages.${k}`);
    for (const f of ["text", "where", "when"]) str(o, f, k);
    if (o.args === undefined) continue;
    for (const [n, a] of Object.entries(obj(o.args, `${k}.args`))) {
      str(obj(a, `${k}.args.${n}`), "note", `${k}.args.${n}`);
      str(a as Record<string, unknown>, "example", `${k}.args.${n}`, false);
    }
  }
  return v as Copy;
}

/** 文言の JSON の食い違い(無い呼び名・使っていない呼び名・差し込む値の過不足) */
export function check(copy: Copy): string[] {
  const out: string[] = [];
  const used = new Set<string>();
  for (const [key, m] of Object.entries(copy.messages)) {
    try {
      for (const p of parse(m.text)) {
        if (!("term" in p)) continue;
        used.add(p.term);
        if (!Object.hasOwn(copy.terms, p.term)) out.push(`${key}:呼び名「${p.term}」が無い`);
      }
      const inText = argsOf(m.text);
      const told = new Set(Object.keys(m.args ?? {}));
      for (const a of inText) if (!told.has(a)) out.push(`${key}:差し込む値「${a}」の説明が無い`);
      for (const a of told) if (!inText.has(a)) out.push(`${key}:差し込む値「${a}」が文に無い`);
    } catch (e) {
      out.push(`${key}:${(e as Error).message}`);
    }
  }
  for (const [k, t] of Object.entries(copy.terms)) {
    if (!used.has(k)) out.push(`呼び名「${k}」は、どの文からも引かれていない`);
    if (!t.text.trim()) out.push(`呼び名「${k}」が空`);
  }
  return out;
}

export const format = (copy: Copy) => `${JSON.stringify(copy, null, 2)}\n`;
