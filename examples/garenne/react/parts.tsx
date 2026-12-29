// 見本の部品。中身を渡さなければ、SwiftUI の画面と同じ作り物のデータで描く
import type { ReactNode } from "react";
import { Say, useSay } from "../../../adapters/react/index.tsx";
import inbox from "../scenes/inbox.json" with { type: "json" };
import switcher from "../scenes/switcher.json" with { type: "json" };
import tickets from "../scenes/tickets.json" with { type: "json" };

export type Notice = (typeof inbox.notices)[number];
export const notices = inbox.notices;

export function Inbox({ list = notices, dot, tip }: { list?: Notice[]; /** 前に開いたあとに届いたものに、青い点を付ける */ dot?: boolean; tip?: ReactNode }) {
  return (
    <>
      <header><h2><Say k="inbox.title" /></h2><button><Say k="inbox.groupByTask" /></button></header>
      {!list.length && <p className="empty dim"><Say k="inbox.empty" /></p>}
      <div className="list">
        {list.map((n, i) => (
          <div className="card" key={n.seq}>
            <div className="row">
              {dot && n.seq >= inbox.fresh_from && <i className="dot has-tip" data-gera-hidden="inbox.fresh">{i === 0 && tip}</i>}
              <b className="dim" style={{ whiteSpace: "nowrap" }}><Say k={`notice.${n.kind}`} /></b>
              <b className="one"><Say k="inbox.from" args={{ task: n.title, who: <Say k={`role.${n.role}`} /> }} /></b>
            </div>
            <p>{n.body}</p>
            <div className="row">
              <button><Say k="action.goToPane" /></button>
              <span className="push dim"><Say k={n.read ? "inbox.read" : "inbox.unread"} /></span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function Switcher({ find, at, badge }: { find?: string; /** この行の下に出すもの(右クリックのメニュー) */ at?: { id: string; menu: ReactNode }; badge?: ReactNode }) {
  const { sessions, tasks, asks } = switcher;
  const row = (id: string) => {
    const s = sessions.find((x) => x.id === id)!;
    return (
      <div key={id} className={at?.id === id ? "line picked" : "line"}>
        <Say k={`role.${s.role}`} /> · {s.agent === "claude" ? "Claude" : "Codex"} <span className="dim">{s.cwd}</span>
        {s.status.arrived > 0 && badge && <span className="badge has-tip" data-gera-hidden="session.unread">{s.status.arrived}{badge}</span>}
        {at?.id === id && at.menu}
      </div>
    );
  };
  return (
    <div className="panel">
      <input placeholder={useSay("switcher.search")} data-gera-attr={find ? undefined : "switcher.search"} value={find ?? ""} readOnly />
      <div className="tree">
        {find ? <p className="empty dim"><Say k="switcher.noMatch" /></p> : <>
          <b className="dim"><Say k="switcher.group.desk" /></b>
          {row("claude-a")}
          {tasks.map((t) => (
            <div key={t.id}>
              <b>{t.title}</b>
              <div className="in dim"><Say k={asks.find((a) => a.task === t.id)?.human ? "flow.waitsYou" : "flow.waitsLead"} /></div>
              <div className="in">{t.sessions.map(row)}</div>
            </div>
          ))}
          <b className="dim"><Say k="switcher.group.outside" /></b>
          <div><Say k="switcher.shell" /></div>
        </>}
      </div>
      <footer className="dim"><Say k="switcher.hint" /></footer>
    </div>
  );
}

export interface Ticket {
  id: string;
  state: string;
  title: string;
  by: string;
  waiting: string[];
  task_title?: string;
}
export const board: Ticket[] = tickets.board.tickets;

export function Board({ list = board, cancelling = tickets.cancelling, tip, closed }: {
  list?: Ticket[];
  cancelling?: string;
  /** ボタンに触ったときの説明 */
  tip?: { id: string; body: ReactNode };
  /** 終わったもの */
  closed?: { list: Ticket[]; open: boolean };
}) {
  const card = (t: Ticket) => {
    const over = t.state === "done" || t.state === "cancelled";
    return (
      <div className="card" key={t.id}>
        <b className="dim"><Say k={`ticket.state.${t.state}`} /></b>
        <h3>{t.title}</h3>
        {t.task_title && <span className="dim"><Say k={over ? "ticket.assigneeDone" : "ticket.assignee"} args={{ task: t.task_title }} /></span>}
        {t.waiting.length > 0 && <span className="dim"><Say k="ticket.needs" args={{ tickets: t.waiting.map((w) => `「${w}」`).join("、") }} /></span>}
        <span className="dim"><Say k="ticket.by" args={{ who: <Say k={t.by.replace("copy:", "")} /> }} /></span>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          {t.id === cancelling ? (
            <><span className="one"><Say k={t.task_title ? "ticket.cancelAskAssigned" : "ticket.cancelAsk"} /></span><button><Say k="ticket.cancelYes" /></button><button><Say k="ticket.cancelNo" /></button></>
          ) : over ? (
            <><button><Say k="ticket.reopen" /></button><button className="has-tip" data-gera-hidden="ticket.openHelp"><Say k="ticket.open" />{tip?.id === t.id && tip.body}</button></>
          ) : (
            <><button><Say k="ticket.cancel" /></button>{t.state === "candidate" && <button className="main has-tip" data-gera-hidden="ticket.pickHelp"><Say k="ticket.pick" />{tip?.id === t.id && tip.body}</button>}</>
          )}
        </div>
      </div>
    );
  };
  return (
    <>
      <header>
        <span className="row"><button><Say k="board.tab.tickets" /></button><Say k="board.tab.routines" /></span>
        <button><Say k="board.write" /></button>
      </header>
      {!list.length && !closed && <div className="empty dim"><p><Say k="board.empty" /></p><p><Say k="board.emptyHint" /></p></div>}
      <div className="list">
        {list.map(card)}
        {closed && (
          <>
            <div className="row dim"><b><Say k="board.closed" args={{ count: closed.list.length }} /></b><button className="push"><Say k={closed.open ? "action.collapse" : "action.showAll"} /></button></div>
            {closed.open && closed.list.map(card)}
          </>
        )}
      </div>
    </>
  );
}
