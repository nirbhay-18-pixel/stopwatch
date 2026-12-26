/* ---------------------------------------------------------------------------
   Portal-backed Modal & Confirm dialogs for the Entertainment Tracker.
   Renders into document.body so parent transforms (e.g. .animate-view) can
   never trap fixed positioning, clip the footer, or block the Save button.
--------------------------------------------------------------------------- */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Btn, I } from "../../components/ui";

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!wasOpen.current) {
      wasOpen.current = true;
      requestAnimationFrame(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const ae = document.activeElement;
        if (!ae || !panel.contains(ae)) panel.focus();
      });
    }
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-6 bg-[#06110c]/55 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`card w-full ${
          wide ? "max-w-xl" : "max-w-md"
        } animate-pop max-h-[90dvh] flex flex-col overflow-hidden outline-none shadow-2xl`}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-line bg-surface shrink-0">
          <h2 id={titleId} className="font-display font-bold text-[17px] tracking-tight">
            {title}
          </h2>
          <button type="button" className="icon-btn -mr-1.5" onClick={onClose} aria-label="Close dialog">
            <I n="x" />
          </button>
        </div>
        <div className="px-5 py-4 flex-1 min-h-0 overflow-y-auto overscroll-contain">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-line bg-surface flex items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel = "Delete",
  tone = "danger",
  requireText,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  requireText?: string;
}) {
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (open) setTyped("");
  }, [open]);
  const blocked = Boolean(requireText) && typed !== requireText;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            Keep it
          </Btn>
          <Btn
            variant={tone === "danger" ? "danger" : "primary"}
            disabled={blocked}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Btn>
        </>
      }
    >
      <div className="flex gap-3">
        <span
          className={`shrink-0 h-10 w-10 rounded-lg grid place-items-center ${
            tone === "danger" ? "bg-danger/12 text-danger" : "bg-pine/12 text-pine"
          }`}
        >
          <I n={tone === "danger" ? "alert" : "info"} />
        </span>
        <div className="text-sm text-mut leading-relaxed">{body}</div>
      </div>
      {requireText && (
        <div className="mt-4">
          <label className="label" htmlFor="ent-confirm-typed">
            Type <span className="text-danger normal-case tracking-normal font-mono">{requireText}</span> to confirm
          </label>
          <input
            id="ent-confirm-typed"
            className="input font-mono"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            placeholder={requireText}
          />
        </div>
      )}
    </Modal>
  );
}
