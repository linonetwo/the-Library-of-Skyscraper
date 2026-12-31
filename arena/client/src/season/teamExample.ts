import type { Project } from "./api";
import main from "../../../script-sdk/examples/season-team/main.ts?raw";
import shared from "../../../script-sdk/examples/season-team/shared.ts?raw";
import gatherer from "../../../script-sdk/examples/season-team/gatherer.ts?raw";
import guard from "../../../script-sdk/examples/season-team/guard.ts?raw";
import scout from "../../../script-sdk/examples/season-team/scout.ts?raw";

// Load the SDK sources as text; the browser never runs the player's rule.
export const teamExample: Project = {
  entry: "main.ts",
  files: {
    "main.ts": main,
    "shared.ts": shared,
    "gatherer.ts": gatherer,
    "guard.ts": guard,
    "scout.ts": scout,
  },
};
