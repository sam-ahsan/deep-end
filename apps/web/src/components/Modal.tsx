import { useEffect, useRef, type ReactNode } from 'react';

/** Accessible dialog on top of <dialog>: bottom sheet on phones, centred card on desktop. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-label={title}
      className="m-0 mt-auto w-full max-w-none bg-transparent p-0 text-ink backdrop:bg-black/60 backdrop:backdrop-blur-sm md:m-auto md:max-w-md"
    >
      <div
        className="glass rise-in rounded-t-3xl p-5 md:rounded-3xl"
        style={{ paddingBottom: 'calc(max(var(--safe-bottom), 16px) + var(--kb))', background: 'rgba(6, 30, 50, 0.96)' }}
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/20 md:hidden" aria-hidden="true" />
        <h2 className="display mb-3 text-2xl">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
