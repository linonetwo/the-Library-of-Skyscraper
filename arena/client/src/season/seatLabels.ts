import type { Season } from "./api";
import { isEnglish, seasonLanguage } from "./language.ts";

const labels = {
  zh: {
    player: "玩家席",
    players: "玩家席",
    fill: "补位",
    fills: "补位",
    seats: "席",
    self: "（我）",
    own: "己方",
    note: "玩家席含 TS 脚本控制的席位，不代表在线人数。补位由系统控制。",
  },
  en: {
    player: "Player seat",
    players: "Player seats",
    fill: "System fill",
    fills: "System fills",
    seats: "seats",
    self: " (you)",
    own: "Your team",
    note: "Player seats include TS-controlled teams. These counts show occupied seats, not players online.",
  },
};

export function seatLabels(language = seasonLanguage) {
  const text = isEnglish(language) ? labels.en : labels.zh;
  return {
    ...text,
    counts({ players, bots }: Pick<Season, "players" | "bots">) {
      // The server counts occupied seats, not connected clients.
      return bots == null
        ? ""
        : `${text.players} ${players - bots} · ${text.fills} ${bots}`;
    },
    team(id: string, bot?: boolean) {
      if (bot == null) return id;
      return bot
        ? `${text.fill} ${id.replace(/^bot-/, "")}`
        : `${text.player} ${id}`;
    },
  };
}

export const seatText = seatLabels();
