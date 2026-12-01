// 時間軸的接入點（#222，`docs/crew/design/v5/screens/04-timeline.html`）：守則的文件在標題前加書籤，
// 通過後補記錯誤的回流文件加 `danger` 的「補記錯誤」徽章。只標目前身分看得到紀錄的文件（readDocumentMarks()，與原文面板的來歷相同）。
// knowledge-kit 的 TimelinePage 只留 `decorate` 一個位置；文字在 client/i18n/crew/knowledge.<語言>.json。
import { useEffect, useState, type ReactNode } from "react";
import type { LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { crewStrings } from "../i18n";
import { NO_DOCUMENT_MARKS, readDocumentMarks, type DocumentMarks } from "../knowledge/origin";

const BOOKMARK = "M6 3h12v18l-6-4-6 4z";

/** 時間軸卡片的書籤與徽章；`enabled` 變成 true（打開時間軸）時重新讀取，false（不在時間軸、看不到 AI 員工頁）時不讀資料、不標示 */
export function useTimelineMarks(
  db: Database | null,
  identity: string | null,
  language: LanguageCode,
  enabled: boolean,
): (documentId: string) => { icon?: ReactNode; badge?: ReactNode } {
  const [marks, setMarks] = useState<DocumentMarks>(NO_DOCUMENT_MARKS);
  useEffect(() => {
    let current = true;
    setMarks(NO_DOCUMENT_MARKS);
    if (db === null || !enabled) return;
    readDocumentMarks(db, identity).then(
      (m) => current && setMarks(m),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [db, identity, enabled]);
  // 沒有 AI 員工的客戶沒有 crew 的翻譯檔（crewStrings() 會拋錯）：只在有標示的文件才讀文字
  const t = () => crewStrings("knowledge", language);
  return (documentId) => ({
    icon: marks.guidelines.has(documentId) && (
      <svg className="crew-timeline-guideline" width="16" height="16" viewBox="0 0 24 24" role="img" aria-label={t().timelineGuideline}>
        <path d={BOOKMARK} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    badge: marks.corrected.has(documentId) && <span className="badge danger">{t().timelineCorrected}</span>,
  });
}
