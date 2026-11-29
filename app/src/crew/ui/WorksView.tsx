// 「工作」子頁（#191，ADR 0009 第二節）：「清單｜看板」切換。清單＝ReviewView（#202 起切換在清單卡的標題列），
// 看板＝原本的「總覽」（OverviewView，切換在上方）。目前的模式只存在元件 state（一開始依 view）；點看板上的工作切回清單並選取那件。
import { useCallback, useRef, useState } from "react";
import { crewStrings } from "../i18n";
import { OverviewView } from "./OverviewView";
import { ReviewView } from "./ReviewView";
import type { CrewScreenProps, CrewTarget } from "./sections";

export function WorksView(props: CrewScreenProps) {
  const t = crewStrings("common", props.language);
  const [board, setBoard] = useState(props.view === "board");
  // 看板上點一件工作：切回清單（CrewPage 以新的 assignmentId 重新掛上畫面；同一件時這裡也切回清單）
  const navigate = props.navigate && ((to: CrewTarget) => (to.section === "works" && setBoard(false), props.navigate!(to)));
  // 切換在清單時位於清單卡的標題列、看板時在上方（#202），切換後是另一個元素：按了切換時，新的切換掛上後焦點移到按下的按鈕
  const refocus = useRef(false);
  const switchRef = useCallback((el: HTMLDivElement | null) => {
    if (el === null || !refocus.current) return;
    refocus.current = false;
    el.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }, []);
  const show = (next: boolean) => {
    if (next !== board) refocus.current = true;
    setBoard(next);
  };
  const viewSwitch = (
    <div ref={switchRef} className="ui-seg" role="group" aria-label={t.viewLabel}>
      <button type="button" aria-pressed={!board} onClick={() => show(false)}>
        {t.viewList}
      </button>
      <button type="button" aria-pressed={board} onClick={() => show(true)}>
        {t.viewBoard}
      </button>
    </div>
  );
  return (
    <div className="crew-view crew-works">
      {board ? (
        <>
          <div className="crew-view__switch">{viewSwitch}</div>
          <OverviewView {...props} navigate={navigate} />
        </>
      ) : (
        <ReviewView {...props} viewSwitch={viewSwitch} />
      )}
    </div>
  );
}
