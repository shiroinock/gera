// リアルタイムの型の見本。SwiftUI の画面と同じ文言の JSON・同じシーンの名前・同じ作り物のデータで、小さく描く
// (garenne の画面そのものではない)
import { createRoot } from "react-dom/client";
import { GeraStage, Say, useSay } from "../../../adapters/react/index.tsx";
import inbox from "../scenes/inbox.json" with { type: "json" };
import switcher from "../scenes/switcher.json" with { type: "json" };
import tickets from "../scenes/tickets.json" with { type: "json" };

function Inbox() {
  return (
    <>
      <header><h2><Say k="inbox.title" /></h2><button><Say k="inbox.groupByTask" /></button></header>
      <div className="list">
        {inbox.notices.map((n) => (
          <div className="card" key={n.seq}>
            <div className="row">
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

function Switcher() {
  const { sessions, tasks, asks } = switcher;
  const row = (id: string) => {
    const s = sessions.find((x) => x.id === id)!;
    return <div key={id}><Say k={`role.${s.role}`} /> · {s.agent === "claude" ? "Claude" : "Codex"} <span className="dim">{s.cwd}</span></div>;
  };
  return (
    <div className="panel">
      <input placeholder={useSay("switcher.search")} data-gera-attr="switcher.search" readOnly />
      <div className="tree">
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
      </div>
      <footer className="dim"><Say k="switcher.hint" /></footer>
    </div>
  );
}

function Tickets() {
  return (
    <>
      <header>
        <span className="row"><button><Say k="board.tab.tickets" /></button><Say k="board.tab.routines" /></span>
        <button><Say k="board.write" /></button>
      </header>
      <div className="list">
        {tickets.board.tickets.map((t) => (
          <div className="card" key={t.id}>
            <b className="dim"><Say k={`ticket.state.${t.state}`} /></b>
            <h3>{t.title}</h3>
            {t.task_title && <span className="dim"><Say k="ticket.assignee" args={{ task: t.task_title }} /></span>}
            {t.waiting.length > 0 && <span className="dim"><Say k="ticket.needs" args={{ tickets: t.waiting.map((w) => `「${w}」`).join("、") }} /></span>}
            <span className="dim"><Say k="ticket.by" args={{ who: <Say k={t.by.replace("copy:", "")} /> }} /></span>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              {t.id === tickets.cancelling ? (
                <><span className="one"><Say k="ticket.cancelAskAssigned" /></span><button><Say k="ticket.cancelYes" /></button><button><Say k="ticket.cancelNo" /></button></>
              ) : (
                <><button><Say k="ticket.cancel" /></button>{t.state === "candidate" && <button className="main"><Say k="ticket.pick" /></button>}</>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <GeraStage scenes={{ inbox: <Inbox />, switcher: <Switcher />, tickets: <Tickets /> }} />,
);
