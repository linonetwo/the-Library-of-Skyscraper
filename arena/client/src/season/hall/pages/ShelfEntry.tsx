import { useState, type RefObject } from "react";
import { BookOpen, LocateFixed } from "lucide-react";
import { Sheet } from "./Sheet";
import type { ShelfInfo } from "./shelf";
import "./shelf.css";

type Props = {
  info: ShelfInfo;
  pin: RefObject<HTMLButtonElement | null>;
  locate: () => void;
  following?: string;
};

export function ShelfEntry({ info, pin, locate, following }: Props) {
  const [open, setOpen] = useState(false);
  const phase = info.blink ? "步法" : info.recipe ? "已鉴定" : info.page ? "待鉴定" : "待查阅";
  return (
    <>
      <button
        className="sh-page-pin"
        ref={pin}
        hidden
        aria-label={`查看西侧书架 · ${phase}`}
        aria-haspopup="dialog"
        title={`西侧书架 · ${phase}`}
        data-known={!!(info.recipe || info.blink)}
        onClick={() => {
          locate();
          setOpen(true);
        }}
      >
        <BookOpen aria-hidden />
        <span>{phase}</span>
      </button>
      <button
        className="sh-page-find"
        onClick={locate}
        title="定位二层西侧书架"
      >
        <LocateFixed aria-hidden />
        二层 · 西侧书架
      </button>
      {open && (
        <Sheet info={info} following={following} close={() => setOpen(false)} />
      )}
    </>
  );
}
