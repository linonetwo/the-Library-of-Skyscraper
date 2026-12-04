import { useEffect } from "react";
import { usePanelFocus } from "./usePanelFocus";
import { Check, X } from "lucide-react";
import { ArenaContext, useArenaWorkspace } from "./ArenaWorkspace";
import GameHUD from "./GameHUD";
import Battlefield from "./Battlefield";
import CharacterInspector from "./CharacterInspector";
import LobbyDialog from "./LobbyDialog";
import HelpDialog from "./HelpDialog";
import CharacterDialog from "./CharacterDialog";

export default function App() {
  const workspace = useArenaWorkspace();
  const { lobby, help, error, setError, notice, inspecting, setInspecting } =
    workspace;
  const settled = Boolean(workspace.snapshot?.result);
  const characterOpen = inspecting && !settled;
  useEffect(() => {
    if (settled && inspecting) setInspecting(false);
  }, [settled, inspecting, setInspecting]);
  usePanelFocus(
    workspace.view !== "map",
    () => workspace.setView("map"),
    ".game-top .menu-trigger",
  );
  return (
    <ArenaContext.Provider value={workspace}>
      <div className="app-shell">
        <div className="main-shell" inert={lobby || help}>
          <GameHUD />
          <main className="workspace">
            <div className="battlefield-background" inert={characterOpen}>
              <Battlefield />
            </div>
            {characterOpen && (
              <CharacterDialog onClose={() => setInspecting(false)}>
                <CharacterInspector />
              </CharacterDialog>
            )}
          </main>
        </div>
        {error && (
          <div className="toast error" role="alert">
            <span>{error}</span>
            <button aria-label="关闭错误消息" onClick={() => setError("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div className="toast notice" role="status">
            <Check size={16} />
            {notice}
          </div>
        )}
        {lobby && <LobbyDialog />}
        {help && <HelpDialog />}
      </div>
    </ArenaContext.Provider>
  );
}
