// Line art in the todalo logo's style: horizontal rounded strokes, one per slice.
// The bonsai pair was generated as halftone images, then sliced with scripts/slice-art.py
// (`python3 slice-art.py <alpha.png> <out> <rows> <threshold>`), so the strokes can be drawn in.

/** A drawing as horizontal strokes: [x1, x2, y] in a w × h box, all with the same stroke width. */
export interface LineArt { w: number; h: number; stroke: number; lines: [number, number, number][] }

/** The todalo logo (public/todalo-logo.svg). */
export const logoArt: LineArt = { w: 893, h: 771.5, stroke: 14, lines: [[377,398,33.7],[442,509,33.7],[292,586,73.1],[239,670,112.5],[190,261,151.9],[290,316,151.9],[356,705,151.9],[125,397,191.2],[448,555,191.2],[604,708,191.2],[217,304,230.6],[371,466,230.6],[516,763,230.6],[200,224,270],[384,451,270],[498,801,270],[49,286,309.4],[415,483,309.4],[679,800,309.4],[86,297,348.8],[322,337,348.8],[405,430,348.8],[610,745,348.8],[21,435,388.2],[536,853,388.2],[414,464,427.6],[484,509,427.6],[561,711,427.6],[783,815,427.6],[431,489,467],[604,642,467],[409,480,506.4],[324,439,545.8],[275,365,585.1],[247,327,624.5],[237,321,663.9],[222,633,703.3],[42.6,850.4,757.5]] };

/** Welcome: a bonsai seedling (22 slices). */
export const seedlingArt: LineArt = { w: 489, h: 598, stroke: 9.6, lines: [[284.9,324.1,13.6],[184.9,208.6,40.8],[256,315.2,40.8],[196,304.1,68],[216,257.5,95.1],[229,237.7,122.3],[69.3,137.4,149.5],[158.2,179.7,149.5],[209.3,219.7,149.5],[127.1,168.5,176.7],[200.1,208.8,176.7],[196,213,203.9],[220.4,248.6,231],[349.3,359.7,231],[253.8,273,258.2],[309.3,364.1,258.2],[271.6,317.5,285.4],[256,279.7,312.6],[229.3,259.7,339.8],[218.2,237.5,367],[178.2,273,394.1],[38.2,446.4,421.3],[18.2,470.8,448.5],[35.9,455.3,475.7],[47.1,441.9,502.9],[55.9,433.1,530],[73.7,415.3,557.2],[82.6,144.1,584.4],[349.3,404.2,584.4]] };

/** Ready: the grown bonsai (22 slices). */
export const treeArt: LineArt = { w: 640, h: 561, stroke: 9.1, lines: [[291.2,299.3,12.8],[324.5,341.7,12.8],[240.2,408.6,38.2],[211.1,469.7,63.8],[179.1,490,89.2],[120.9,501.7,114.8],[83.1,364.9,140.2],[400.2,408.6,140.2],[77.3,332.9,165.8],[356.5,522,165.8],[109.3,213.7,191.2],[257.6,295.1,191.2],[324.5,577.3,191.2],[80.2,583.1,216.8],[33.6,216.6,242.2],[263.4,373.7,242.2],[467.1,519.1,242.2],[16.2,257.3,267.8],[318.7,394,267.8],[417.6,580.2,267.8],[336.2,618,293.2],[301.3,396.9,318.8],[440.9,594.7,318.8],[243.1,266,344.2],[283.8,376.6,344.2],[225.6,321.3,369.8],[219.8,309.7,395.2],[222.7,344.6,420.8],[177.7,185.9,446.2],[199.4,405.7,446.2],[132.5,478.4,471.8],[120.9,484.2,497.2],[129.6,475.5,522.8],[147.1,202,548.2],[406,460.9,548.2]] };

export interface Growth { from: number; start: number; dur: number }
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * How each slice grows, like a tree rather than a reveal: the pot settles first (each slice from
 * its middle), then the trunk climbs row by row and every slice grows out from where the trunk
 * crosses its row, at a steady pace, so far branches finish last. Starts and durations in seconds.
 */
export function growthPlan(art: LineArt): Growth[] {
  const rows = [...new Set(art.lines.map(([, , y]) => y))].sort((a, b) => b - a); // bottom first
  const isPot = (y: number) => art.lines.some(([x1, x2, ly]) => ly === y && x2 - x1 > art.w * 0.45);
  const potRows = rows.findIndex((y) => !isPot(y));
  const pot = potRows < 0 ? rows.length : potRows;
  const away = ([x1, x2]: [number, number, number], x: number) => x < x1 ? x1 - x : x > x2 ? x - x2 : 0;
  const plan: Growth[] = art.lines.map(() => ({ from: 0.5, start: 0, dur: 0.3 }));
  let trunk = art.w / 2;
  rows.forEach((y, row) => {
    const slices = art.lines.map((line, index) => ({ line, index })).filter(({ line }) => line[2] === y);
    if (row < pot) { slices.forEach(({ index }) => (plan[index] = { from: 0.5, start: row * 0.05, dur: 0.32 })); return; }
    // The trunk follows the nearest narrow slice upward; in the canopy it holds its line.
    const nearest = slices.reduce((best, each) => away(each.line, trunk) < away(best.line, trunk) ? each : best);
    if (nearest.line[1] - nearest.line[0] < art.w * 0.3) trunk += ((nearest.line[0] + nearest.line[1]) / 2 - trunk) * 0.8;
    const climb = pot * 0.05 + 0.12 + (row - pot) * 0.075;
    slices.forEach(({ line: [x1, x2], index }) => {
      const reach = Math.max(trunk - x1, x2 - trunk, 0) / art.w;
      plan[index] = { from: clamp01((trunk - x1) / Math.max(1, x2 - x1)), start: climb + (away([x1, x2, y], trunk) / art.w) * 0.9, dur: 0.22 + reach * 1.1 };
    });
  });
  return plan;
}
