// 「紀錄」的統計表（#121；#210 起照 v5 的 15-records.html）：每個看得到的「員工 × 工作類型」一列，七欄：
// 員工、審查方式、驗收、一次就過、做錯了、抽查、補記錯誤。做錯了、抽查、補記錯誤大於 0 時是連結，切回事件表並篩選那位員工。
// 數字的定義在欄名旁的「?」。資料整理在 trust-report.ts；手機時每列一張（ui-tbl）。
import type { ReactNode } from "react";
import { fill } from "../../client/i18n";
import type { LanguageCode } from "../../client/types";
import { Qmark } from "../../ui/Qmark";
import { crewStrings } from "../i18n";
import { EmployeeName, employeeOptionText } from "./components";
import type { LedgerFilter } from "./ledger";
import { firstPassPercent, type TrustReportRow } from "./trust-report";

interface Props {
  rows: readonly TrustReportRow[];
  language: LanguageCode;
  /** 切回事件表並套用篩選；沒有時數字不是連結 */
  openEvents?: (filter: LedgerFilter) => void;
}

export function TrustReport({ rows, language, openEvents }: Props) {
  const t = crewStrings("trust", language);
  // 「其中錯在沒標記的地方 N 次」：表上各列的合計（每列的數字是 readTrust() 的 misses.notInPoints）
  const notInPoints = rows.reduce((sum, r) => sum + r.notInPoints, 0);
  const head = (text: string, tip?: { label: string; body: string }) => (
    <th scope="col" className="num">
      {tip ? (
        <span className="crew-records__head">
          {text}
          <Qmark label={tip.label} align="right">
            {tip.body}
          </Qmark>
        </span>
      ) : (
        text
      )}
    </th>
  );
  return (
    <section className="ui-card ui-card--flush crew-records__card">
      <table className="ui-tbl crew-records__table" aria-label={t.reportLabel}>
        <thead>
          <tr>
            <th scope="col">{t.reportColumnEmployee}</th>
            <th scope="col">{t.reportColumnLevel}</th>
            {head(t.reportColumnReviews)}
            {head(t.reportColumnFirstPass, { label: t.reportFirstPassTipLabel, body: t.reportFirstPassTip })}
            {head(t.reportColumnWrong)}
            {head(t.reportColumnSpot)}
            {head(t.reportColumnCorrections, { label: t.reportCorrectionsTipLabel, body: fill(t.reportCorrectionsTip, { count: notInPoints }, language) })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const percent = firstPassPercent(row.firstPass);
            const employee = employeeOptionText(row.employee.displayName, language);
            // 大於 0 時是連結：切回事件表並篩選那位員工（＋事件）
            const count = (value: number, label: string, event?: LedgerFilter["event"]): ReactNode =>
              openEvents && value > 0 ? (
                <button
                  type="button"
                  className="link crew-records__count"
                  aria-label={fill(label, { count: value, employee }, language)}
                  onClick={() => openEvents({ employeeId: row.employee.id, ...(event ? { event } : {}) })}
                >
                  {value}
                </button>
              ) : (
                value
              );
            return (
              <tr key={`${row.employee.id}/${row.workTypeId}`} data-employee={row.employee.id} data-work-type={row.workTypeId}>
                <td data-label={t.reportColumnEmployee}>
                  <EmployeeName name={row.employee.displayName} language={language} />
                </td>
                <td data-label={t.reportColumnLevel}>
                  {row.level === "light" ? <strong className="crew-records__light">{t.levelLight}</strong> : t.levelItem}
                </td>
                <Num label={t.reportColumnReviews}>{row.reviews}</Num>
                <Num label={t.reportColumnFirstPass}>{percent === null ? t.reportNone : fill(t.reportFirstPass, { percent })}</Num>
                <Num label={t.reportColumnWrong}>{count(row.returns.wrong, t.reportOpenWrong, "returned")}</Num>
                <Num label={t.reportColumnSpot}>{count(row.spot?.count ?? 0, t.reportOpenSpot)}</Num>
                <Num label={t.reportColumnCorrections}>{count(row.corrections, t.reportOpenCorrections, "corrected")}</Num>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** 數字格：右對齊、等寬；手機時欄名由 data-label 顯示在數值前（ui.css）。 */
function Num({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td className="num crew-records__num" data-label={label}>
      {children}
    </td>
  );
}
