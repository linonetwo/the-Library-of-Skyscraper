import { useEffect, useRef, type ReactNode } from "react";

/** Keep the inspector separate from the map's keyboard and command controls. */
export default function CharacterDialog({ children, onClose }: {
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      // The HUD becomes visible in the same React commit; restore afterwards.
      requestAnimationFrame(() => {
        if (!element.open) document.querySelector<HTMLElement>(
          '[data-character-inspector-trigger]',
        )?.focus();
      });
    };
  }, []);
  return (
    <dialog ref={dialog} className="character-drawer" aria-label="角色详情"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        )].filter(element => element.getClientRects().length > 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }}
      onCancel={(event) => { event.preventDefault(); close.current(); }}>
      <button className="drawer-close" aria-label="关闭角色面板" autoFocus
        onClick={onClose}>关闭 ×</button>
      {children}
    </dialog>
  );
}
