import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function ReportScroll({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState("");
  useLayoutEffect(() => {
    const el = viewport.current!;
    function update() {
      const { scrollTop, clientHeight, scrollHeight } = el;
      setEdges(
        `${scrollTop > 1 ? "above" : ""} ${scrollHeight - clientHeight - scrollTop > 1 ? "below" : ""}`,
      );
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    el.addEventListener("scroll", update);
    update();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);
  return (
    <div className={`sr-window ${edges}`}>
      <div
        className="sr-scroll"
        ref={viewport}
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <div className="sr-content">{children}</div>
      </div>
    </div>
  );
}
