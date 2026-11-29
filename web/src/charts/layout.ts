/**
 * Where a time chart's plot sits inside its box, shared by the Recharts chart and the HTML drawn beside it (the
 * Errors tab's cause lanes): the margins and the axes' widths are fixed, so a column's band starts at the same x in
 * both, and a lane's dot sits under its column's bar. No Recharts here, so the page loads it only with a chart.
 */

export const CHART_MARGIN = { top: 14, right: 8, bottom: 0, left: 0 };
/** The left axis is as wide as the lanes' names beside the plot, so both start the plot at the same x. */
export const LEFT_AXIS_WIDTH = 132;
export const RIGHT_AXIS_WIDTH = 44;

/** The space left and right of the plot, for HTML that lines up with its columns. */
export function plotInset(): { left: number; right: number } {
  return { left: CHART_MARGIN.left + LEFT_AXIS_WIDTH, right: CHART_MARGIN.right + RIGHT_AXIS_WIDTH };
}
