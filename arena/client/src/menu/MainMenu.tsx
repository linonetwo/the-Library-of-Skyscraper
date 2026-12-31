import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Compass,
  Network,
  ScrollText,
  Swords,
  Trophy,
} from "lucide-react";
import { useArena } from "../ArenaWorkspace";
import "./menu.css";

// The book and compass echo the inlay on the library floor.
function Crest() {
  return (
    <svg
      className="title-crest"
      viewBox="0 0 144 58"
      fill="none"
      stroke="currentColor"
      aria-hidden
    >
      <path d="M0 36h44m56 0h44M72 4v48M42 36a30 20 0 1 1 60 0" />
      <path d="m72 0 2 10 7 3-7 2-2 11-2-11-7-2 7-3Z" fill="currentColor" />
      <path d="M72 45Q64 31 43 31l7-10q13 1 22 19 9-18 22-19l7 10q-21 0-29 14Z" />
      <path d="M43 35q20-1 29 11 9-12 29-11-18 3-29 15-11-12-29-15Z" fill="currentColor" />
      <path d="m72 49 3 4-3 4-3-4Z M24 36l4-2 4 2-4 2Zm88 0 4-2 4 2-4 2Z" fill="currentColor" />
    </svg>
  );
}

export default function MainMenu() {
  const { busy, start, openAiEditor, resume, expeditions, setLobby, zoom } = useArena();
  return (
    <div className="title-screen">
      <img
        className="title-art"
        alt=""
        fetchPriority="high"
        draggable={false}
        src={new URL("./night.webp", import.meta.url).href}
        style={{ transform: `scale(${1 + (zoom - 0.6) * 0.25})` }}
      />
      <div className="title-wrap">
        <header>
          <Crest />
          <h1 aria-label="通天书苑：竞技场">
            通天书苑<span>竞技场</span>
          </h1>
        </header>
        <nav aria-label="主菜单">
          <button
            className="title-action title-season"
            onClick={() => location.assign("/?view=season")}
          >
            <Trophy aria-hidden />
            持续多人赛季
            <ChevronRight aria-hidden />
          </button>
          <button
            className="title-action"
            disabled={busy}
            aria-describedby="ai-entry-description"
            onClick={() => void openAiEditor()}
          >
            <ScrollText aria-hidden />
            AI 模块编辑
            <ChevronRight aria-hidden />
          </button>
          <span hidden id="ai-entry-description">
            编排行为模块与状态图，试跑后发布
          </span>
          <div className="title-training">
            <button disabled={busy} onClick={() => void start("training")}>
              <Compass aria-hidden />
              {busy ? "正在准备书库…" : "开启训练远征"}
            </button>
            <button
              disabled={busy}
              onClick={() => void start("training", false, "map", "seal-contest")}
            >
              <Swords aria-hidden />
              开启战术演练
            </button>
          </div>
          {expeditions[0] && (
            <button
              className="title-resume"
              disabled={busy}
              onClick={() => void resume(expeditions[0].session)}
            >
              <BookOpen aria-hidden />
              继续上次远征
            </button>
          )}
          <div className="title-links">
            <button onClick={() => setLobby(true)}>
              <Network aria-hidden />
              或加入联机赛局
            </button>
            <a href="?view=rules">
              编辑器直达链接
              <ArrowUpRight aria-hidden />
            </a>
          </div>
        </nav>
      </div>
    </div>
  );
}
