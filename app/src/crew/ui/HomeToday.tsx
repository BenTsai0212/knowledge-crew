// 首頁的 crew 區塊（#217，設計規格 v5 第 3 節「首頁」，畫面以 docs/crew/design/v5/screens/01-home.html 為準）：
// knowledge-kit 首頁的接入點只放這裡的元件（HomePage.tsx 的 todaySummary、todayCard、askSection）：頁首的一行，兩欄（左「今天的工作」，右「等你決定」與「最近的變化」），
// 與兩欄下方的「問知識庫」。
// 判斷與文字在 home-today.ts 與 client/i18n/crew/home.<語言>.json。資料由 App 以 useCrewToday() 讀一次，首頁、側欄與子導覽的數字共用。
import { useEffect, useState, type ReactNode } from "react";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import type { LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { crewStrings } from "../i18n";
import { EmployeeName, relativeDueText, withEmployee } from "./components";
import { checkLabel, checkShort } from "./glossary";
import { awaitingCount, decideTarget, guidelineNote, HOME_TODAY_LIMIT, homeRowStatus, homeSummary, readHomeToday, workTarget, type HomeToday } from "./home-today";
import { HOME_CHANGES_LIMIT } from "./recent-changes";
import { RecentChangeList, useRecentChanges } from "./RecentChanges";
import { QuestionPanel } from "../../ui/QuestionPanel";
import type { RowStatus } from "./review";
import type { CrewTarget } from "./sections";
import { canReviewOf } from "./today";
import "./HomeToday.css";

/** 讀取結果；identity 是讀取時的身分（切換身分後不顯示前一個身分的內容）。讀取中是 null */
export type CrewTodayState = { identity: string; data: HomeToday | "failed"; awaiting: number | null } | null;

/**
 * 讀取首頁的 crew 資料：enabled（有 AI 員工頁籤）時，身分、語言或 version 改變就重新讀取；重新讀取時保留上一次的結果（徽章不閃）。
 */
export function useCrewToday(db: Database | null, identity: string, language: LanguageCode, enabled: boolean, version: unknown): CrewTodayState {
  const [state, setState] = useState<CrewTodayState>(null);
  useEffect(() => {
    if (db === null || !enabled) return;
    let current = true;
    readHomeToday(db, identity, language, canReviewOf(clientConfig.access, identity)).then(
      (data) => current && setState({ identity, data, awaiting: awaitingCount(data) }),
      () => current && setState({ identity, data: "failed", awaiting: null }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language, enabled, version]);
  return enabled ? state : null;
}

const ready = (state: CrewTodayState, identity: string): HomeToday | "failed" | null => (state?.identity === identity ? state.data : null);

/** 頁首的一行（問候下方）：「{N} 件等你驗收・{M} 件等你決定」；不能驗收的身分沒有 */
export function HomeTodaySummary({ state, identity, language }: { state: CrewTodayState; identity: string; language: LanguageCode }) {
  const data = ready(state, identity);
  const text = data === null || data === "failed" ? null : homeSummary(data, language);
  return text === null ? null : <p className="ui-page-head__lead crew-home__summary">{text}</p>;
}

// 圖示（01-home.html）：系統檢查沒通過是 ✕，其他待驗收是收件匣；建議是眼睛、守則是書籤；列尾是箭頭
const ICONS = {
  fail: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M9 9l6 6 M15 9l-6 6",
  inbox: "M3 13l3-8h12l3 8v6H3z M3 13h5l1 2h6l1-2h5",
  suggestion: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  guideline: "M6 3h12v18l-6-4-6 4z",
  chevron: "M9 6l6 6-6 6",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

// 一列（01-home.html 的 .row--compact）：整列是按鈕；尾端是箭頭，或第一件待驗收的「驗收」（primary 的樣式，按鈕名稱裡的文字）
function Row(props: { icon: keyof typeof ICONS; bad?: boolean; title: ReactNode; meta: ReactNode; trail?: ReactNode; onClick(): void }) {
  const { icon, bad = false, title, meta, trail, onClick } = props;
  return (
    <li>
      <button type="button" className="ui-row crew-home__row" onClick={onClick}>
        <span className={bad ? "ui-row__lead crew-home__lead is-bad" : "ui-row__lead crew-home__lead"}>
          <Icon d={ICONS[icon]} />
        </span>
        <span className="ui-row__body">
          <span className="ui-row__title">{title}</span>
          <span className="ui-row__meta">{meta}</span>
        </span>
        {trail ?? (
          <span className="crew-home__chev">
            <Icon d={ICONS.chevron} />
          </span>
        )}
      </button>
    </li>
  );
}

// 一列的狀態：沒通過是結論的簡短原因（#195，danger 粗體）；逾期是 danger、今天與明天到期是 warning；抽查是一般字色
function Status({ status, language }: { status: RowStatus; language: LanguageCode }) {
  switch (status.kind) {
    case "checkFail":
      return <span className="crew-home__fail">{checkShort(status.name, language) ?? checkLabel(status.name, language)}</span>;
    case "due":
      return (
        <span className={status.due.kind === "overdue" ? "ui-due ui-due--over" : "ui-due ui-due--soon"} data-due={status.due.kind}>
          {status.due.kind === "overdue" ? crewStrings("review", language).rowOverdue : relativeDueText(status.due, language)}
        </span>
      );
    case "spot":
      return <span>{crewStrings("review", language).rowSpot}</span>;
    case "checkPending":
      return null;
  }
}

interface GridProps {
  db: Database | null;
  state: CrewTodayState;
  identity: string;
  language: LanguageCode;
  onOpen(target: CrewTarget): void;
}

/**
 * 兩欄（01-home.html 的 home-grid）：左「今天的工作」，右「等你決定」與「最近的變化」；窄時上下。
 * 空的卡片不顯示：沒有待驗收時沒有「今天的工作」，沒有建議與守則（或不能驗收的身分）時沒有「等你決定」，沒有變化時沒有「最近的變化」。
 */
export function HomeCrewGrid({ db, state, identity, language, onOpen }: GridProps) {
  // 沒有 AI 員工的客戶沒有 crew 的翻譯檔：先確認有資料，再讀文字
  const data = ready(state, identity);
  const changes = useRecentChanges(db, identity, language, data !== null, HOME_CHANGES_LIMIT);
  if (data === null) return null;
  const t = crewStrings("home", language);
  const changeTexts = crewStrings("changes", language);

  const today =
    data === "failed" ? (
      <section className="ui-card ui-card--tight crew-home" aria-labelledby="crew-home-title">
        <h2 id="crew-home-title" className="crew-home__title">
          {t.title}
        </h2>
        <p className="error" role="alert">
          {t.loadFailed}
        </p>
      </section>
    ) : (
      data.awaiting.length > 0 && (
        <section className="ui-card ui-card--flush crew-home" aria-labelledby="crew-home-title">
          <div className="ui-card-head">
            <h2 id="crew-home-title">{t.title}</h2>
          </div>
          <ul className="ui-list">
            {data.awaiting.slice(0, HOME_TODAY_LIMIT).map((a, i) => {
              const status = homeRowStatus(a);
              return (
                <Row
                  key={a.id}
                  icon={a.check?.status === "fail" ? "fail" : "inbox"}
                  bad={a.check?.status === "fail"}
                  title={a.title}
                  meta={
                    <>
                      <EmployeeName name={a.employee.displayName} language={language} />
                      {status.map((s) => (
                        <Status key={s.kind} status={s} language={language} />
                      ))}
                    </>
                  }
                  // 只有能驗收的身分的第一列是「驗收」（規格第 3 節）
                  trail={i === 0 && data.canReview ? <span className="ui-btn ui-btn--primary ui-btn--sm crew-home__review">{t.actionReview}</span> : undefined}
                  onClick={() => onOpen(workTarget(a))}
                />
              );
            })}
          </ul>
          <div className="crew-home__foot">
            <button type="button" className="link" onClick={() => onOpen({ section: "works" })}>
              {fill(t.all, { count: data.awaiting.length }, language)}
            </button>
          </div>
        </section>
      )
    );

  const decideCount = data === "failed" ? 0 : data.decide.length + data.guidelines.length;
  const decide = data !== "failed" && decideCount > 0 && (
    <section className="ui-card ui-card--flush crew-home-decide" aria-labelledby="crew-home-decide">
      <div className="ui-card-head">
        <h2 id="crew-home-decide">{t.decideTitle}</h2>
      </div>
      <ul className="ui-list">
        {data.decide.map((d) => (
          <Row
            key={`${d.employee.id}/${d.workTypeId}`}
            icon="suggestion"
            title={withEmployee(t.decideItem, {}, d.employee.displayName, language)}
            meta={<span>{fill(t.decideNote, { count: d.count }, language)}</span>}
            onClick={() => onOpen(decideTarget(d))}
          />
        ))}
        {data.guidelines.map((g) => (
          <Row
            key={`guideline/${g.id}`}
            icon="guideline"
            title={withEmployee(t.guidelineItem, {}, g.employee.displayName, language)}
            meta={<span title={g.text}>{guidelineNote(g.text, language)}</span>}
            onClick={() => onOpen(decideTarget(g))}
          />
        ))}
      </ul>
    </section>
  );

  // 最近的變化：沿用鈴鐺面板的清單（#185），句子用首頁的短句（#217 的決定）；讀取中與沒有變化時不顯示
  const recent = (changes === "failed" || (changes !== "loading" && changes.length > 0)) && (
    <section className="ui-card ui-card--tight crew-home-changes" aria-labelledby="crew-home-changes">
      <h2 id="crew-home-changes" className="crew-home__title">
        {changeTexts.title}
      </h2>
      <RecentChangeList state={changes} language={language} onOpen={onOpen} brief />
    </section>
  );

  if (!today && !decide && !recent) return null;
  return (
    <div className="crew-home-grid">
      {today}
      {(decide || recent) && (
        <div className="crew-home-grid__side">
          {decide}
          {recent}
        </div>
      )}
    </div>
  );
}

/** 側欄與手機導覽「AI 員工」的待驗收件數（與「待審」分開）；樣式與待審的數字徽章相同（app.css 的 .tab-count 規則） */
export function CrewTabCount({ count, language }: { count: number; language: LanguageCode }) {
  return (
    <span className="crew-tab-count">
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">{fill(crewStrings("home", language).tabCount, { count }, language)}</span>
    </span>
  );
}

interface AskProps {
  language: LanguageCode;
  identity: string;
  disabled: boolean;
  limit: string | null;
  draft: string;
  onDraft(text: string): void;
  onAsk(question: string): void;
  // 線上展示（crew-only，#207）：只回答預設問題，輸入框下方保留常見問題與一行說明
  presetsOnly: boolean;
}

/**
 * 問知識庫（01-home.html 兩欄下方）：標題＋一行輸入框＋「提問」，沿用 knowledge-kit 的提問框（送出後到問答頁）。
 * 一般 build 沒有預設問題（照 HTML）；線上展示自由輸入不會回答，所以保留「常見問題」與「示意版只回答預設問題。」（#217，使用者 11-30 同意）。
 */
export function CrewHomeAsk({ language, identity, disabled, limit, draft, onDraft, onAsk, presetsOnly }: AskProps) {
  const t = crewStrings("home", language);
  return (
    <section className="crew-home-ask" aria-labelledby="crew-home-ask">
      <h2 id="crew-home-ask" className="crew-home-ask__title">
        {t.askTitle}
      </h2>
      <QuestionPanel
        language={language}
        disabled={disabled}
        text={draft}
        onText={onDraft}
        onAsk={onAsk}
        limit={limit}
        role={identity}
        compact
        presets={presetsOnly}
        placeholder={t.askPlaceholder}
        presetsOnly={presetsOnly ? t.askPresetsOnly : undefined}
      />
    </section>
  );
}
