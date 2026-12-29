// リアルタイムの型の見本。SwiftUI の画面と同じ文言の JSON・同じ作り物のデータで、小さく描く
// (garenne の画面そのものではない。窓まるごとの場面は、キャンバスを試すために想像で組んだもの)
import { createRoot } from "react-dom/client";
import { GeraStage } from "../../../adapters/react/index.tsx";
import { Board, Inbox, Switcher } from "./parts.tsx";
import { windows } from "./windows.tsx";

createRoot(document.getElementById("root")!).render(
  <GeraStage scenes={{ inbox: <Inbox />, switcher: <Switcher />, tickets: <Board />, ...windows }} />,
);
