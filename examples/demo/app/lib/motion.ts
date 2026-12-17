// anime.js を React から使うための小さな道具
import { animate, createScope, stagger, type Scope } from "animejs";
import { useEffect, useRef } from "react";

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * root の中だけを対象に anime.js のアニメーションを組み立てる。
 * アンマウント時（ページを移ったとき）に、作ったアニメーションをすべて止めて元に戻す
 */
export function useAnime<T extends HTMLElement = HTMLDivElement>(setup: (root: T, scope: Scope) => void | (() => void), deps: unknown[] = []) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion()) return;
    let cleanup: void | (() => void);
    const scope = createScope({ root }).add((s) => {
      cleanup = setup(root, s!);
    });
    return () => {
      cleanup?.();
      scope.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/** 要素が画面に入ったら一度だけ fn を呼ぶ */
export function onView(el: Element, fn: () => void, rootMargin = "0px 0px -12% 0px") {
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        fn();
      }
    },
    { rootMargin },
  );
  io.observe(el);
  return () => io.disconnect();
}

/**
 * data-anim を付けた要素を、画面に入ったときにふわっと出す。
 * data-anim="group" の子要素は順番に出す。data-anim="manual" はページ側で動かす（ここでは触らない）。ルート（root.tsx）がページを移るたびに呼ぶ
 */
export function revealAll(container: ParentNode = document) {
  const els = [...container.querySelectorAll<HTMLElement>('[data-anim]:not([data-anim-done]):not([data-anim="manual"])')];
  if (prefersReducedMotion()) {
    for (const el of els) el.style.opacity = "1";
    return () => {};
  }
  const stops = els.map((el) => {
    el.setAttribute("data-anim-done", "");
    const kind = el.dataset.anim;
    let shown = false;
    const stop = onView(el, () => {
      shown = true;
      if (kind === "group") {
        el.style.opacity = "1";
        animate(el.children, {
          opacity: { from: 0 },
          translateY: { from: 28 },
          filter: { from: "blur(6px)", to: "blur(0px)" },
          delay: stagger(70),
          duration: 750,
          ease: "outExpo",
        });
      } else {
        animate(el, {
          opacity: { from: 0, to: 1 },
          translateY: { from: kind === "fade" ? 0 : 32, to: 0 },
          duration: 900,
          ease: "outExpo",
        });
      }
    });
    // まだ出していないもの（レイアウトに残る要素など）は、次のページでもう一度見張る
    return () => {
      stop();
      if (!shown) el.removeAttribute("data-anim-done");
    };
  });
  return () => stops.forEach((s) => s());
}

/** 数字を 0 から数え上げる。整形した文字列を el に書く */
export function countUp(el: HTMLElement, to: number, { duration = 1800, decimals = 0, suffix = "", delay = 0 } = {}) {
  const state = { v: 0 };
  return animate(state, {
    v: to,
    duration,
    delay,
    ease: "outExpo",
    onUpdate: () => {
      el.textContent =
        state.v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
    },
  });
}

/** カードの上でマウスを追いかける光（.glow-card） */
export function trackGlow(e: React.MouseEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}
