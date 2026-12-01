// 實體類型的形狀（docs/design.md「實體顏色」）：圖譜的節點（graph-style.ts）與時間軸（timeline-view.ts）共用。
// 原本在入口頁主視覺的 entry-hero.ts；主視覺拿掉後（knowledge-crew #222）移到這裡。
import type { EntityIconName } from "../client/types";

export type EntityShape = "circle" | "block" | "tile";

// 人員圓形、部門圓角方形、專案小圓角方形；其他圖示依性質歸類
const SHAPES: Record<EntityIconName, EntityShape> = {
  person: "circle",
  handshake: "circle",
  generic: "circle",
  team: "block",
  building: "block",
  factory: "block",
  hospital: "block",
  folder: "tile",
  box: "tile",
  gavel: "tile",
  document: "tile",
};

export const entityShape = (icon: EntityIconName | undefined): EntityShape => SHAPES[icon ?? "generic"];
