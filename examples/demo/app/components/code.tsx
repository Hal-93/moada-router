import { useState } from "react";

// TSX / シェル向けの、ごく簡単な色付け（正確な構文解析はしない）
const RULES: [RegExp, string][] = [
  [/^\/\/[^\n]*/, "c"],
  [/^#[^\n]*/, "c"],
  [/^("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/, "s"],
  [/^<\/?[A-Za-z][\w.]*/, "t"],
  [/^\b(?:import|export|from|async|await|function|return|const|let|if|else|throw|new|default|type|typeof|switch|case|true|false|null|undefined)\b/, "k"],
  [/^\b\d[\d_.]*\b/, "n"],
  [/^\b[A-Za-z_$][\w$]*(?=\()/, "f"],
];

function highlight(code: string, lang: string) {
  if (lang === "text") return [code];
  const out: React.ReactNode[] = [];
  let rest = code;
  let plain = "";
  let key = 0;
  const flush = () => {
    if (plain) out.push(plain);
    plain = "";
  };
  while (rest) {
    let matched = false;
    // シェルでは # をコメント、// は使わない
    for (const [re, cls] of RULES) {
      if (lang === "bash" ? cls === "c" && re.source.startsWith("^\\/\\/") : cls === "c" && re.source.startsWith("^#")) continue;
      // 単語の途中から始まる一致は避ける
      if (/^\w/.test(rest) && /\w$/.test(plain) && cls !== "c") continue;
      const m = rest.match(re);
      if (m) {
        flush();
        out.push(
          <span key={key++} className={`tok-${cls}`}>
            {m[0]}
          </span>,
        );
        rest = rest.slice(m[0].length);
        matched = true;
        break;
      }
    }
    if (!matched) {
      plain += rest[0];
      rest = rest.slice(1);
    }
  }
  flush();
  return out;
}

export function CodeBlock({ code, file, lang = "tsx", className = "" }: { code: string; file?: string; lang?: "tsx" | "bash" | "json" | "css" | "text"; className?: string }) {
  const [copied, setCopied] = useState(false);
  const lines = code.replace(/\n$/, "").split("\n");
  return (
    <div className={`overflow-hidden rounded-xl border border-white/10 bg-ink-900/90 shadow-2xl shadow-black/40 ${className}`}>
      <div className="flex items-center gap-2 border-b border-white/5 bg-white/[0.02] px-4 py-2">
        <span className="size-2.5 rounded-full bg-white/10" />
        <span className="size-2.5 rounded-full bg-white/10" />
        <span className="size-2.5 rounded-full bg-white/10" />
        {file ? <span className="ml-2 font-mono text-xs text-mist/65">{file}</span> : null}
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code.trim()).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            });
          }}
          className="ml-auto rounded-md px-2 py-0.5 text-xs text-mist/55 transition hover:bg-white/5 hover:text-mist/80"
        >
          {copied ? "コピーしました" : "コピー"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-mist/85">
        <code>
          {lines.map((l, i) => (
            <span key={i} data-line className="block min-h-[1lh]">
              {lang === "bash" && l && !l.startsWith("#") ? <span className="select-none text-brand-400">$ </span> : null}
              {highlight(l, lang)}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
