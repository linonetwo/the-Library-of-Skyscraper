import React from "react";
import ReactDOM from "react-dom/client";
import CameraSample from "./CameraSample";
import App from "./App";
import TowerStudy from "./tower/TowerStudy";
import TowerTrial from "./tower/TowerTrial";
import AnimationLab from "./AnimationLab";
import "./style.css";
import "./styles/game-hud.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.pathname === "/tower-trial" ? (<TowerTrial />) : window.location.pathname === "/tower-study" ? (<TowerStudy />) : window.location.pathname === "/camera-sample" ? (
      <CameraSample />
    ) : window.location.pathname === "/animation-lab" ? (
      <AnimationLab />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
