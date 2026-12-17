// ロゴ：記号（SVG）と「MoadaRouter」の文字。記号は部品ごとに動かせる

const FRONT = "M152 96H528a38 38 0 0 1 38 38V345a38 38 0 0 1-38 38H346a30 30 0 0 1-15-4L133 262a38 38 0 0 1-19-33V134a38 38 0 0 1 38-38Z";

/** 記号と文字を並べたロゴ。高さは className の h-* で決める */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.32em] select-none ${className}`} role="img" aria-label="MoadaRouter">
      <svg viewBox="0 96 566 288" className="h-[0.78em] w-auto shrink-0" aria-hidden="true">
        <rect x="0" y="96" width="226" height="288" rx="38" fill="#4f8287" />
        <path d={FRONT} fill="#f0f2f6" />
      </svg>
      <span aria-hidden="true" className="font-display leading-none font-semibold tracking-[0.01em] text-mist">
        MoadaRouter
      </span>
    </span>
  );
}

/** 青緑の四角（data-part="back"）と、手前の明るい形（data-part="front"） */
export function LogoMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="-20 76 606 328" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="mark-shine" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset="0.5" stopColor="white" stopOpacity="0.9" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <clipPath id="mark-front-clip">
          <path d={FRONT} />
        </clipPath>
      </defs>
      <rect data-part="back" x="0" y="96" width="226" height="288" rx="38" fill="#4f8287" />
      <path data-part="front" d={FRONT} fill="#f0f2f6" />
      <g clipPath="url(#mark-front-clip)">
        <rect data-part="shine" x="-260" y="60" width="160" height="380" fill="url(#mark-shine)" opacity="0.55" transform="skewX(-18)" />
      </g>
    </svg>
  );
}
