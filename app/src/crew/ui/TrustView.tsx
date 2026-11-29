// 審查方式的寫入（原本的「信任」畫面，#37；#75 改為時間軸）。
// #191：子頁「信任」拿掉，每一列移到「員工」子頁的員工卡內，總覽報表（TrustReport.tsx）移到「紀錄」的「看統計」。
// #205：員工卡改為少字版，時間軸與「建議的經過」照設計規格 v5 拿掉；這裡只留同意建議與收回的寫入（員工卡的按鈕用）。
import { useState } from "react";
import type { CrewEmployee, TrustRow } from "./trust";

/** 寫入的對象：員工 × 工作類型 */
export type TrustRowKey = Pick<TrustRow, "workTypeId"> & { employee: Pick<CrewEmployee, "id"> };

const rowKey = (r: TrustRowKey) => `${r.employee.id}/${r.workTypeId}`;

/**
 * 審查方式的寫入（#191：由「員工」子頁使用）。onWritten 在寫入成功後呼叫（子導覽的數字、首頁的「等你決定」跟著更新）；
 * onSettled 在成功或失敗後都呼叫（員工卡重新讀取，畫面與資料庫一致）。
 */
export function useTrust(onWritten: () => void, onSettled: () => void) {
  // 寫入中的組合與寫入失敗的組合（只存在元件 state）
  const [saving, setSaving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const write = async (row: TrustRowKey, action: () => Promise<unknown>) => {
    const key = rowKey(row);
    setSaving(key);
    setFailed(null);
    try {
      await action();
      onWritten();
    } catch {
      setFailed(key);
    }
    onSettled();
    setSaving(null);
  };
  return { saving, failed, write };
}
