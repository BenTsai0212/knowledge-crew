// 「工作」子頁的「清單」（#39；#191 起在 WorksView.tsx；#202 設計規格 v5 的少字版）：左側是待驗收的清單，選一筆後顯示驗收面板。
// 窄螢幕（≤719px，#202 取代 #50 的面板在上）先只顯示清單，點一件後只顯示面板，面板上方的「← 待驗收」回到清單。
// 資料整理在 review.ts；面板（review/ReviewPanel.tsx）只依 readReviewPanel() 的結果呈現。「通過」「退回」只給能驗收的身分，寫入後重新讀取。
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import type { LanguageCode } from "../../client/types";
import { createCorrection, createReview } from "../db/store";
import { crewStrings, type CrewTexts } from "../i18n";
import { EmployeeName, relativeDueText } from "./components";
import { checkLabel } from "./glossary";
import { initialSelection, readReviewPanel, readWorkList, rowStatus, type ReviewPanel as PanelData, type RowStatus, type WorkList, type WorkListItem } from "./review";
import { ReviewPanel } from "./review/ReviewPanel";
import type { CrewScreenProps } from "./sections";
import { canReviewOf } from "./today";
import "./ReviewView.css";

type Texts = CrewTexts<"review">;
type Data = { list: WorkList; selected: string | null; panel: PanelData | null };
type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; data: Data };

/** 窄螢幕（手機）：只顯示清單或面板其中之一（ReviewView.css 的同一個斷點） */
const NARROW = "(max-width: 719px)";
const isNarrow = () => typeof window !== "undefined" && (window.matchMedia?.(NARROW).matches ?? false);

/** `viewSwitch` 是 WorksView 的「清單｜看板」切換，放在清單卡的標題列（#202） */
export function ReviewView({ db, identity, language, assignmentId, navigate, onOpenSource, onChanged, viewSwitch }: CrewScreenProps & { viewSwitch?: ReactNode }) {
  const t = crewStrings("review", language);
  const canReview = canReviewOf(clientConfig.access, identity);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // 剛才的「通過」因為沒有上傳權限而沒有收進知識庫（#92 的 `## 決定` 4）；只在這次畫面中註明，換一筆時清除
  const [noUpload, setNoUpload] = useState(false);
  // 剛才的退回已記成守則（#145）；同樣只在這次畫面中註明
  const [savedGuideline, setSavedGuideline] = useState(false);
  // 目前的選取只存在元件 state；重新讀取時保留（還看得到時），否則桌機選待驗收的第一筆、窄螢幕不選。
  // 從原文的來源（#92）、首頁的今天的工作（#96）或其他地方切過來時先選那一件；已驗收的也照常打開面板，清單沒有選取的列（#202）
  const selectedRef = useRef<string | null>(assignmentId ?? null);
  // 在清單選了一筆之後把面板捲進畫面（已在畫面上時不捲動）。窄螢幕只顯示面板，捲到「← 待驗收」；
  // 從其他地方帶著工作進來時，窄螢幕不捲動（畫面上只有面板，導覽等也不會被這裡的捲動打斷）
  const panelRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  const scrollPending = useRef(assignmentId !== undefined && !isNarrow());
  // 使用者在清單選了一筆之後，焦點移到面板標題（#153 第 2 點）；初次載入、自動選第一筆時不移動
  const focusPending = useRef(false);
  // 窄螢幕按了「← 待驗收」：回到清單後焦點回到剛才那一列
  const backTo = useRef<string | null>(null);
  const listRef = useRef<HTMLElement>(null);

  const load = useCallback(
    async (want: string | null): Promise<Data> => {
      const list = await readWorkList(db, identity, language);
      let panel = want === null ? null : await readReviewPanel(db, identity, language, want, canReview);
      if (panel === null && !isNarrow()) {
        const first = initialSelection(list);
        panel = first === null ? null : await readReviewPanel(db, identity, language, first, canReview);
      }
      const selected = panel?.item.id ?? null;
      selectedRef.current = selected;
      return { list, selected, panel };
    },
    [db, identity, language, canReview],
  );

  const refresh = useCallback(
    async (want: string | null) => {
      try {
        setState({ kind: "ready", data: await load(want) });
      } catch {
        setState({ kind: "failed" });
      }
    },
    [load],
  );

  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    setSaveFailed(false);
    load(selectedRef.current).then(
      (data) => current && setState({ kind: "ready", data }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [load]);

  const select = (id: string) => {
    setSaveFailed(false);
    setNoUpload(false);
    setSavedGuideline(false);
    scrollPending.current = true;
    focusPending.current = true;
    void refresh(id);
  };

  useEffect(() => {
    if (state.kind !== "ready") return;
    const panel = panelRef.current;
    if (scrollPending.current) {
      scrollPending.current = false;
      const target = isNarrow() ? sideRef.current : panel;
      if (target && !topInView(target)) target.scrollIntoView?.({ block: "start" });
    }
    if (focusPending.current) {
      focusPending.current = false;
      panel?.querySelector<HTMLElement>("#crew-review-title")?.focus({ preventScroll: true });
    }
    if (backTo.current !== null) {
      const id = backTo.current;
      backTo.current = null;
      listRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
    }
  }, [state]);

  // 窄螢幕的「← 待驗收」：清掉選取，只顯示清單（不重新讀取）
  const back = () => {
    if (state.kind !== "ready") return;
    backTo.current = state.data.selected;
    selectedRef.current = null;
    setSaveFailed(false);
    setNoUpload(false);
    setSavedGuideline(false);
    setState({ kind: "ready", data: { ...state.data, selected: null, panel: null } });
  };

  const decide = async (input: Parameters<typeof createReview>[2]) => {
    setSaving(true);
    setSaveFailed(false);
    setNoUpload(false);
    setSavedGuideline(false);
    try {
      const { flowback, guidelineId } = await createReview(db, identity, input);
      setNoUpload(flowback === "no-upload-permission");
      setSavedGuideline(guidelineId !== null);
      onChanged?.();
    } catch {
      setSaveFailed(true);
    }
    // 成功或失敗都重新讀取，畫面與資料庫一致
    await refresh(selectedRef.current);
    setSaving(false);
  };

  // 事後更正（#164）：寫入後同樣重新讀取；記成守則時沿用「已記成守則」的通知
  const correct = async (input: Parameters<typeof createCorrection>[2]) => {
    setSaving(true);
    setSaveFailed(false);
    setNoUpload(false);
    setSavedGuideline(false);
    try {
      const { guidelineId } = await createCorrection(db, identity, input);
      setSavedGuideline(guidelineId !== null);
      onChanged?.();
    } catch {
      setSaveFailed(true);
    }
    await refresh(selectedRef.current);
    setSaving(false);
  };

  // 讀取中、讀取失敗與讀取後是同一張清單卡（標題列的切換是同一個元素，切換後焦點留在按鈕上）
  const ready = state.kind === "ready" ? state.data : null;
  const items = ready?.list.awaiting ?? [];
  const selected = ready?.selected ?? null;
  const panel = ready?.panel ?? null;
  return (
    <div className="crew-review" data-show={panel ? "panel" : "list"}>
      <nav ref={listRef} className="ui-card ui-card--flush crew-review__list" aria-label={t.listLabel}>
        <div className="ui-card-head crew-review__list-head">
          <h2 className="crew-review__group-title">{t.awaiting}</h2>
          {ready && <span className="ui-count ui-count--you">{items.length}</span>}
          <span className="crew-review__spacer" />
          {viewSwitch}
        </div>
        {state.kind === "loading" ? (
          <p className="muted crew-review__list-empty">{t.loading}</p>
        ) : state.kind === "failed" ? (
          <p className="error crew-review__list-empty" role="alert">
            {t.loadFailed}
          </p>
        ) : items.length === 0 ? (
          <p className="muted crew-review__list-empty">{t.awaitingEmpty}</p>
        ) : (
          <ul className="ui-list">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === selected ? "ui-row ui-row--sel crew-review__item" : "ui-row crew-review__item"}
                  data-id={item.id}
                  aria-current={item.id === selected ? "true" : undefined}
                  onClick={() => select(item.id)}
                >
                  <span className="ui-row__body">
                    <span className="ui-row__title">{item.title}</span>
                    <span className="ui-row__meta">
                      <EmployeeName name={item.employee.displayName} language={language} />
                      {rowStatus(item).map((s) => (
                        <StatusText key={s.kind} status={s} t={t} language={language} />
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {ready && navigate && (
          <div className="crew-review__list-foot">
            <button type="button" className="link" onClick={() => navigate({ section: "records" })}>
              {t.recordsLink}
            </button>
          </div>
        )}
      </nav>
      {panel ? (
        <div ref={sideRef} className="crew-review__side">
          <button type="button" className="link crew-review__back" onClick={back}>
            <span aria-hidden="true">← </span>
            {t.backToList}
          </button>
          <ReviewPanel
            key={panel.current.id}
            anchor={panelRef}
            panel={panel}
            language={language}
            saving={saving}
            saveFailed={saveFailed}
            decide={decide}
            correct={correct}
            noUpload={noUpload}
            savedGuideline={savedGuideline}
            onOpenSource={onOpenSource}
            onOpenTrust={navigate && (() => navigate({ section: "employees", employeeId: panel.item.employee.id }))}
            onOpenEmployee={navigate && ((employeeId) => navigate({ section: "employees", employeeId }))}
          />
        </div>
      ) : (
        items.length > 0 && (
          <div className="ui-empty crew-review__hint">
            <strong>{t.pickTitle}</strong>
            <span className="muted">{t.pickHint}</span>
          </div>
        )
      )}
    </div>
  );
}

// 一列的狀態（#202）：檢查沒通過是 danger 粗體、檢查中是 warning 字色；逾期是 danger、今天與明天到期是 warning（ui-due）
function StatusText({ status, t, language }: { status: RowStatus; t: Texts; language: LanguageCode }) {
  switch (status.kind) {
    case "checkFail":
      return <span className="crew-review__row-fail">{fill(t.rowCheckFail, { check: checkLabel(status.name, language) })}</span>;
    case "checkPending":
      return <span className="crew-review__row-pending">{t.checkPending}</span>;
    case "due":
      return (
        <span className={status.due.kind === "overdue" ? "ui-due ui-due--over" : "ui-due ui-due--soon"} data-due={status.due.kind}>
          {status.due.kind === "overdue" ? t.rowOverdue : relativeDueText(status.due, language)}
        </span>
      );
    case "spot":
      return <span>{t.rowSpot}</span>;
  }
}

// 面板的頂端是否在畫面上、且不被 sticky 的頂端列蓋住（scroll-margin-top 是頂端列讓出的高度，#50）
function topInView(element: HTMLElement): boolean {
  const top = element.getBoundingClientRect().top;
  const margin = Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
  return top >= margin && top < window.innerHeight;
}
