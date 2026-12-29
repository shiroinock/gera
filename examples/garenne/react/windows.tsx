// 窓まるごとの場面。名前は gera.json の scenes と同じ。中身は全部、作り物
import type { ReactNode } from "react";
import { Say } from "../../../adapters/react/index.tsx";
import { Board, board, Inbox, notices, Switcher, type Ticket } from "./parts.tsx";

const SEARCH = "お店の検索で、並び順を選べるようにする";
const NOTES = "メモの書き出しを速くする";

/** 1つのペイン。行の頭の「>」は人が打ったもの、「$」はコマンド */
function Pane({ role, agent = "Claude", cwd, state, lines, on }: { role: string; agent?: string; cwd: string; state?: string; lines: string[]; on?: boolean }) {
  return (
    <section className={on ? "pane on" : "pane"}>
      <header>
        <span className="one"><b><Say k={`role.${role}`} /></b> · {agent} <span className="dim">{cwd}</span></span>
        {state && <span className={`state ${state}`}><Say k={`activity.${state}`} /></span>}
      </header>
      <div className="log">{lines.map((l, i) => <p key={i} className={l.startsWith(">") ? "me" : l.startsWith("$") ? "dim" : ""}>{l || "\u00a0"}</p>)}</div>
    </section>
  );
}

function Win({ title = "garenne", panes, side, children }: { title?: string; panes: ReactNode[]; side?: ReactNode; children?: ReactNode }) {
  return (
    <div className="win">
      <div className="bar"><i /><i /><i /><span className="one">{title}</span></div>
      <div className="work">
        <div className="panes">{panes}</div>
        {side && <aside>{side}</aside>}
      </div>
      {children}
    </div>
  );
}

const Tip = ({ k }: { k: string }) => <span className="tip"><Say k={k} /></span>;

const hello = ["こんにちは。頼みたいことを書いてください。", ""];
const ask = "> お店の検索で、並び順を選べるようにしたい";
const Desk = ({ lines = [], state, on = true }: { lines?: string[]; state?: string; on?: boolean }) =>
  <Pane key="desk" role="desk" cwd="~/work" on={on} state={state} lines={[...hello, ...lines]} />;
const Lead = ({ lines, state, on }: { lines?: string[]; state?: string; on?: boolean }) => (
  <Pane key="lead" role="lead" cwd="~/work/shop" on={on} state={state} lines={lines ?? ["検索の画面を読んでいます。", "", "並び順の初めの値を決めたいです。", "  1. 新しい順", "  2. 安い順"]} />
);
const Worker = () => <Pane key="implement" role="implement" agent="Codex" cwd="~/work/shop" state="working" lines={["検索の並び順を直しています。", "", "$ npm test", "42 件が通りました"]} />;
const Reviewer = () => <Pane key="review" role="review" cwd="~/work/shop" state="permission" lines={["変更を読みました。", "", "$ git diff --stat", "3 個のファイル", "", "テストを流してよいですか。"]} />;

const written: Ticket = { id: "n-1", state: "candidate", title: SEARCH, by: "copy:writer.desk", waiting: [] };
const rest = board.slice(0, 2);
const taken: Ticket = { ...written, state: "assigned", task_title: SEARCH };
const ended: Ticket[] = [
  { ...written, state: "done", task_title: SEARCH },
  { id: "n-2", state: "done", title: NOTES, by: "copy:writer.desk", waiting: [], task_title: NOTES },
  { id: "n-3", state: "cancelled", title: "古い一覧の画面を残す", by: "copy:writer.desk", waiting: [] },
];
const replied = ["頼みを受け取りました。", "", "チケットを1件、候補に書きました。", "始めてよければ、選んでください。"];
const question = notices.slice(0, 1);
const read = notices.map((n) => ({ ...n, read: true }));

export const windows: Record<string, ReactNode> = {
  // 窓口に頼む
  "ask-open": <Win panes={[<Desk key="d" />]} side={<Inbox list={[]} />} />,
  "ask-write": <Win panes={[<Desk key="d" lines={[ask]} state="working" />]} side={<Board list={[]} cancelling="" />} />,
  "ask-written": <Win panes={[<Desk key="d" lines={[ask, "", ...replied]} state="done" />]} side={<Board list={[written]} cancelling="" />} />,

  // 看板で着手を伝える
  "board-list": <Win panes={[<Desk key="d" lines={[ask, "", ...replied]} />]} side={<Board list={[written, ...rest]} cancelling="" />} />,
  "board-pick-help": <Win panes={[<Desk key="d" lines={[ask, "", ...replied]} />]} side={<Board list={[written, ...rest]} cancelling="" tip={{ id: "n-1", body: <Tip k="ticket.pickHelp" /> }} />} />,
  "board-picked": <Win panes={[<Desk key="d" lines={[ask, "", ...replied, "", "担当を決めています。"]} state="working" />]} side={<Board list={[{ ...written, state: "todo" }, ...rest]} cancelling="" />} />,
  "board-taken": <Win panes={[<Desk key="d" />, <Lead key="l" state="working" lines={["チケットを読みました。", "検索の画面を調べます。"]} />]} side={<Board list={[taken, ...rest]} cancelling="" />} />,
  "board-cancel": <Win panes={[<Desk key="d" />, <Lead key="l" state="working" lines={["チケットを読みました。", "検索の画面を調べます。"]} />]} side={<Board list={[taken, ...rest]} cancelling="n-1" />} />,

  // 質問に答えてリードと話す
  "talk-notice": (
    <Win panes={[<Desk key="d" />]}>
      <div className="toast">
        <b><Say k="notice.question" /></b>
        <span><Say k="inbox.from" args={{ task: SEARCH, who: <Say k="role.lead" /> }} /></span>
        <p>{question[0]!.body}</p>
      </div>
    </Win>
  ),
  "talk-inbox": <Win panes={[<Desk key="d" />]} side={<Inbox dot />} />,
  "talk-fresh": <Win panes={[<Desk key="d" />]} side={<Inbox dot tip={<Tip k="inbox.fresh" />} />} />,
  "talk-lead": <Win title={SEARCH} panes={[<Lead key="l" on state="question" />]} side={<Inbox />} />,
  "talk-answered": <Win title={SEARCH} panes={[<Lead key="l" on state="working" lines={["並び順の初めの値を決めたいです。", "  1. 新しい順", "  2. 安い順", "", "> 新しい順で", "", "新しい順で進めます。"]} />]} side={<Inbox list={read} />} />,

  // ペインを分けて並べる
  "split-two": <Win title={SEARCH} panes={[<Lead key="l" on state="working" />, <Worker key="w" />]} />,
  "split-three": <Win title={SEARCH} panes={[<Lead key="l" on state="working" />, <Worker key="w" />, <Reviewer key="r" />]} />,
  "split-side": <Win title={SEARCH} panes={[<Lead key="l" on state="working" />, <Worker key="w" />, <Reviewer key="r" />]} side={<Inbox />} />,

  // 切り替える
  "switch-open": <Win panes={[<Desk key="d" />]}><div className="veil"><Switcher badge=" " /></div></Win>,
  "switch-unread": <Win panes={[<Desk key="d" />]}><div className="veil"><Switcher badge={<Tip k="session.unread" />} /></div></Win>,
  "switch-role": (
    <Win panes={[<Desk key="d" />]}>
      <div className="veil"><Switcher at={{ id: "codex-c", menu: <div className="menu">{["lead", "implement", "review"].map((r) => <div key={r}><Say k={`role.${r}`} /></div>)}</div> }} /></div>
    </Win>
  ),
  "switch-none": <Win panes={[<Desk key="d" />]}><div className="veil"><Switcher find="在庫" /></div></Win>,
  "switch-moved": <Win title={NOTES} panes={[<Pane key="n" role="lead" cwd="~/work/notes" on state="done" lines={["書き出しが 8 秒から 2 秒になりました。", "", "書き出しの形を変えてよいですか。"]} />]} />,

  // 終わったものを見る
  "done-folded": <Win panes={[<Desk key="d" lines={["検索の並び順が終わりました。"]} state="done" />]} side={<Board list={rest} cancelling="" closed={{ list: ended, open: false }} />} />,
  "done-open": <Win panes={[<Desk key="d" lines={["検索の並び順が終わりました。"]} state="done" />]} side={<Board list={[]} cancelling="" closed={{ list: ended, open: true }} />} />,
  "done-help": <Win panes={[<Desk key="d" lines={["検索の並び順が終わりました。"]} state="done" />]} side={<Board list={[]} cancelling="" closed={{ list: ended, open: true }} tip={{ id: "n-1", body: <Tip k="ticket.openHelp" /> }} />} />,
};
