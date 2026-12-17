// デモ画面で共通に使う部品
import { trackGlow } from "../lib/motion";

export function DemoHeader({ title, children, apis }: { title: string; children: React.ReactNode; apis: string[] }) {
  return (
    <div className="border-b border-white/10 pb-6" data-anim="group">
      <h1 className="font-display text-3xl font-semibold tracking-wide text-mist">{title}</h1>
      <p className="mt-2 leading-relaxed text-mist/70">{children}</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {apis.map((a) => (
          <code key={a} className="rounded-md bg-brand-50 px-2 py-0.5 font-mono text-xs text-brand-700">
            {a}
          </code>
        ))}
      </div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div onMouseMove={trackGlow} className={`glow-card rounded-2xl border border-white/10 bg-white/[0.03] p-5 shadow-lg shadow-black/20 ${className}`}>
      {children}
    </div>
  );
}

export function Button({ className = "", variant = "primary", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" }) {
  const styles =
    variant === "primary"
      ? "bg-brand-600 text-white hover:bg-brand-500 disabled:bg-brand-600/50"
      : "border border-white/15 bg-white/[0.03] text-mist/80 hover:bg-white/[0.06] disabled:opacity-50";
  return <button {...props} className={`rounded-lg px-3.5 py-2 text-sm font-medium shadow-lg shadow-black/20 transition ${styles} ${className}`} />;
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 text-sm shadow-lg shadow-black/20 outline-none placeholder:text-mist/55 focus:border-brand-500 focus:ring-2 focus:ring-brand-100 ${props.className ?? ""}`}
    />
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-white/10 ${className}`} />;
}
