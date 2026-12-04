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
    const trigger = document.activeElement as HTMLElement | null;
    element.showModal();
    return () => {
      element.close();
      trigger?.focus();
    };
  }, []);
  return (
    <dialog ref={dialog} className="character-drawer" aria-label="角色详情"
      onCancel={(event) => { event.preventDefault(); close.current(); }}>
      <button className="drawer-close" aria-label="关闭角色面板" autoFocus
        onClick={onClose}>关闭 ×</button>
      {children}
    </dialog>
  );
}
