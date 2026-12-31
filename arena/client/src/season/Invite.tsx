import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { english } from "./reports/language";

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
  const label = english ? "Copy invite link" : "复制邀请链接";
  return (
    <>
      <button
        className="sc-copy"
        aria-label={label}
        title={label}
        onClick={copy}
      >
        {copied ? <Check /> : <Link2 />}
        <span aria-live="polite">
          {copied
            ? english
              ? "Copied"
              : "已复制"
            : compact
              ? english
                ? "Invite"
                : "邀请"
              : label}
        </span>
      </button>
      {status === "manual" && (
        <label className="sc-manual">
          {english ? "Copy the link manually" : "请手动复制邀请链接"}
          <input
            aria-label={english ? "Invite link" : "邀请链接"}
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
