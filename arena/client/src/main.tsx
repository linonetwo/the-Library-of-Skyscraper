import React from "react";
import ReactDOM from "react-dom/client";
import CameraSample from "./CameraSample";
import App from "./App";
import AnimationLab from "./AnimationLab";
import "./style.css";
import "./styles/game-hud.css";
import "./styles/character-dialog.css";
const Season = React.lazy(() => import("./season/Season"));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.pathname === "/camera-sample" ? (
      <CameraSample />
    ) : window.location.pathname === "/animation-lab" ? (
      <AnimationLab />
    ) : new URLSearchParams(location.search).get("view") === "season" ? (
      <React.Suspense fallback="正在展开战区…"><Season /></React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
