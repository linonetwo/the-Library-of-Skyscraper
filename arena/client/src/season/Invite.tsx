import { useState } from "react";
import { Check, Link2 } from "lucide-react";

export function invitation(id: string) {
  const url = new URL("/?view=season", location.origin);
  url.searchParams.set("seasonId", id);
  return url.href;
}

export function CopyInvite({
  id,
  compact = false,
}: {
  id: string;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<"copied" | "manual">();
  const link = invitation(id);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  const copied = status === "copied";
  return (
    <>
      <button
        className="sc-copy"
        aria-label="复制邀请链接"
        title="复制邀请链接"
        onClick={copy}
      >
        {copied ? <Check /> : <Link2 />}
        <span aria-live="polite">
          {copied ? "已复制" : compact ? "邀请" : "复制邀请链接"}
        </span>
      </button>
      {status === "manual" && (
        <label className="sc-manual">
          请手动复制邀请链接
          <input
            aria-label="邀请链接"
            readOnly
            value={link}
            autoFocus
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
    </>
  );
}
