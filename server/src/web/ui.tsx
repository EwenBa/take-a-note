"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./icons";

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Take a NOTE">
      <rect width="120" height="120" rx="28" fill="#E5553A" />
      <rect x="30" y="22" width="60" height="76" rx="9" fill="#FFFFFF" />
      <path d="M66 22V54L75 47L84 54V22Z" fill="#1C1B22" />
      <rect x="40" y="62" width="40" height="6" rx="3" fill="#F6C6B9" />
      <rect x="40" y="75" width="30" height="6" rx="3" fill="#F6C6B9" />
      <rect x="40" y="88" width="20" height="6" rx="3" fill="#F6C6B9" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      Take a <strong>NOTE</strong>
    </span>
  );
}

/** Fenêtre modale : Échap ou clic à l'extérieur pour fermer. */
export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="dialog-head">
          <h3>{title}</h3>
          <button className="btn ghost icon" onClick={onClose} aria-label="Fermer">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type ToastFn = (msg: string) => void;
export const ToastContext = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastContext);
