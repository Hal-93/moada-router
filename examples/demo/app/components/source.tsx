import { useState } from "react";
import { CodeBlock } from "./code";
import { DEMO_SOURCES } from "../demo-sources";

/** デモのコードを開閉できるパネル */
export function SourcePanel({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const src = DEMO_SOURCES[id];
  if (!src) return null;
  return (
    <section className="mt-10 overflow-hidden rounded-2xl border border-white/10 bg-ink-900/60">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-5 py-4 text-left transition hover:bg-white/[0.02]" aria-expanded={open}>
        <span className="grid size-8 place-items-center rounded-lg bg-brand-50 font-mono text-xs text-brand-300">{"</>"}</span>
        <span>
          <span className="block text-sm font-semibold text-mist">このデモのコード</span>
          <span className="block font-mono text-xs text-mist/55">{src.file}</span>
        </span>
        <span className={`ml-auto text-mist/60 transition ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open ? (
        <div className="border-t border-white/8 p-4">
          <CodeBlock code={src.code} file={src.file} />
        </div>
      ) : null}
    </section>
  );
}
