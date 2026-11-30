// 第一次來的導覽（#122）：首頁頁首右側的入口按鈕（#217，headerActions 插槽），與逐步切換畫面、標出區塊的導覽對話框。
// 步驟與判斷在 tour-steps.ts；文字在 client/i18n/crew/tour.<語言>.json。不自動彈出：只有按「第一次來？看導覽」才開始（線上 demo 也一樣）。
// 第三方套件不用；標出區塊是蓋在目標上的外框（不擋點擊），對話框不是 modal，可以隨時以「結束」或 Esc 結束。
import { useEffect, useRef, useState } from "react";
import { fill } from "../../client/i18n";
import type { LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { crewStrings } from "../i18n";
import type { CrewTarget } from "./sections";
import { dialogPlace, inView, phoneTargetTop, pickTarget, readTourFlowback, readTourSeen, scrollBlock, TARGET_WAIT_MS, TOUR_STEPS, writeTourSeen } from "./tour-steps";
import "./Tour.css";

/** 導覽的狀態：看過了沒（沒看過時首頁有入口按鈕）、目前第幾步（沒有在導覽時是 null） */
export function useCrewTour() {
  const [seen, setSeen] = useState(() => readTourSeen());
  const [step, setStep] = useState<number | null>(null);
  const markSeen = () => (writeTourSeen(), setSeen(true));
  return {
    seen,
    step,
    start: () => setStep(0),
    next: () => setStep((s) => (s === null || s + 1 >= TOUR_STEPS.length ? null : s + 1)),
    // 結束後入口按鈕不再顯示（#217），焦點移到首頁的主標題（在其他頁結束時沒有，焦點留在原處）
    end: () => (markSeen(), setStep(null), requestAnimationFrame(() => document.querySelector<HTMLElement>("#home-title")?.focus())),
  };
}

interface ButtonProps {
  /** 有 AI 員工頁籤時才顯示（沒有 AI 員工的客戶不讀 crew 的文字） */
  enabled: boolean;
  seen: boolean;
  language: LanguageCode;
  onStart(): void;
}

// 資訊圖示（01-home.html 的「第一次來？看導覽」）
const INFO_ICON = "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M12 11v6 M12 7.5v.01";

/** 首頁頁首右側的入口（#217）：小按鈕＋圖示；看過或結束導覽後不再顯示 */
export function CrewTourButton({ enabled, seen, language, onStart }: ButtonProps) {
  if (!enabled || seen) return null;
  return (
    <button type="button" className="ui-btn ui-btn--sm crew-tour-button" onClick={onStart}>
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d={INFO_ICON} />
      </svg>
      {crewStrings("tour", language).homeButton}
    </button>
  );
}

type Go = { kind: "home" } | { kind: "crew"; target: CrewTarget };

interface TourProps {
  db: Database;
  identity: string;
  language: LanguageCode;
  step: number;
  /** 切到首頁或 crew 頁的某個位置（App 提供） */
  go(to: Go): void;
  onNext(): void;
  onEnd(): void;
}

type Rect = { top: number; left: number; width: number; height: number };

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};
const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

/** 導覽對話框與標出的外框；每一步先切畫面，再等目標出現（最多 TARGET_WAIT_MS），捲進畫面並跟著目標移動 */
export function CrewTour({ db, identity, language, step, go, onNext, onEnd }: TourProps) {
  const t = crewStrings("tour", language);
  const current = TOUR_STEPS[step];
  const last = step === TOUR_STEPS.length - 1;
  const [target, setTarget] = useState<string | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  // 手機上目標捲到對話框上方時固定放下方（phoneScroll）；null 時依目標的位置決定（dialogPlace）
  const [place, setPlace] = useState<"top" | "bottom" | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);

  // 切畫面：回流那一步先找最近一件已回流的工作（找不到時是「工作與驗收」的預設選取）
  useEffect(() => {
    let alive = true;
    setTarget(null);
    setRect(null);
    setPlace(null);
    const dest = current.go;
    if (dest.kind === "home") go(dest);
    else if (dest.kind === "crew") go(dest);
    else
      readTourFlowback(db, identity).then(
        (assignmentId) => alive && go({ kind: "crew", target: assignmentId === null ? { section: "works" } : { section: "works", assignmentId } }),
        () => alive && go({ kind: "crew", target: { section: "works" } }),
      );
    // 等目標出現：找到後捲進畫面（已在畫面上時不捲動）
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      const found = pickTarget(current.targets, (selector) => document.querySelector(selector) !== null, elapsed);
      if (found !== null) {
        window.clearInterval(timer);
        const el = document.querySelector<HTMLElement>(found)!;
        const box = rectOf(el);
        if (phoneScroll(el, dialog.current)) setPlace("bottom");
        else if (!inView(box, window.innerHeight)) el.scrollIntoView?.({ block: scrollBlock(box, window.innerHeight) });
        setTarget(found);
      } else if (elapsed >= TARGET_WAIT_MS) window.clearInterval(timer);
    }, 100);
    primary.current?.focus();
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // go 每次 render 都是新的函式；只在換步驟、身分或語言時重新切換
  }, [step, identity, language]);

  // 外框跟著目標（捲動、版面改變）；目標消失時拿掉外框
  useEffect(() => {
    if (target === null) return;
    let frame = 0;
    const tick = () => {
      const el = document.querySelector(target);
      const next = el ? rectOf(el) : null;
      setRect((prev) => (sameRect(prev, next) ? prev : next));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [target]);

  // Esc 在任何地方都結束導覽（onEnd 每次 render 都是新的函式，以 ref 取最新的）
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") endRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const progress = { current: step + 1, total: TOUR_STEPS.length };
  const placed = place ?? dialogPlace(rect, typeof window === "undefined" ? 0 : window.innerHeight);
  const titleId = "crew-tour-title";
  const bodyId = "crew-tour-body";
  return (
    <>
      {rect !== null && (
        <div
          className="crew-tour__spot"
          data-step={current.id}
          aria-hidden="true"
          style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 }}
        />
      )}
      <section ref={dialog} className="crew-tour" role="dialog" aria-modal="false" aria-labelledby={titleId} aria-describedby={bodyId} data-place={placed} data-step={current.id}>
        {/* 畫面上只寫「2 / 5」；輔助技術讀「導覽，第 2 步，共 5 步」（#220） */}
        <p className="muted crew-tour__progress">
          <span aria-hidden="true">{fill(t.progress, progress, language)}</span>
          <span className="visually-hidden">{fill(t.progressLabel, progress, language)}</span>
        </p>
        <h2 id={titleId} className="crew-tour__title">
          {t[current.title]}
        </h2>
        <p id={bodyId} className="crew-tour__body">
          {t[current.body]}
        </p>
        {/* 左邊「結束」（ghost）、右邊「下一步」或最後一步的「完成」（primary）；Esc 照舊可以結束，不另寫提示（#220） */}
        <div className="crew-tour__buttons">
          <button type="button" className="ui-btn ui-btn--ghost crew-tour__end" onClick={onEnd}>
            {t.end}
          </button>
          <button ref={primary} type="button" className="ui-btn ui-btn--primary crew-tour__next" onClick={last ? onEnd : onNext}>
            {last ? t.finish : t.next}
          </button>
        </div>
      </section>
    </>
  );
}

/**
 * 手機（App 加上 .app--phone）：對話框橫跨整個寬度、放在下方，目標捲到頂端列與對話框之間（phoneTargetTop，#131）。
 * 固定在畫面上的目標（例如 sticky 的決定列）捲不動，回傳 false，改用原本的位置判斷。
 */
function phoneScroll(el: HTMLElement, dialog: HTMLElement | null): boolean {
  if (dialog === null || document.querySelector(".app--phone") === null) return false;
  const position = getComputedStyle(el).position;
  if (position === "sticky" || position === "fixed") return false;
  const top = document.querySelector(".mobile-topbar")?.getBoundingClientRect().bottom ?? 0;
  const bottom = document.querySelector(".mobile-tabbar")?.getBoundingClientRect().top ?? window.innerHeight;
  const want = phoneTargetTop(el.getBoundingClientRect().height, { top, bottom }, dialog.getBoundingClientRect().height);
  // scroll-margin-top 讓 scrollIntoView 停在 want（頁面本身捲動），之後還原
  const saved = el.style.scrollMarginTop;
  el.style.scrollMarginTop = `${want}px`;
  el.scrollIntoView?.({ block: "start" });
  el.style.scrollMarginTop = saved;
  return true;
}
