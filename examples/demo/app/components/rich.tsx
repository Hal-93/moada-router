// `…` で囲んだ部分をコードとして表示する
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") ? (
          <code key={i} className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.86em] text-brand-300">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}
