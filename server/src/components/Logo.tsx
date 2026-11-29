type LogoProps = { size?: number; title?: string };

/** Logo « Signet corail » validé (cahier des charges v1.0). */
export function Logo({ size = 48, title = "Take a NOTE" }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title}>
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
