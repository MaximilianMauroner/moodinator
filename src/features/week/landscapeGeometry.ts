/** Shapes of the week landscape, in dp. Every repeating shape has the page width as its period. */

export const LANDSCAPE = {
  /** Height with the week strip, and while a check-in is being filled in. */
  height: 270,
  draftHeight: 136,
  /** Baseline of the front tree bank; weekday labels sit below it. */
  ground: 226,
  signSize: 36,
} as const;

/** Lift of each layer when the landscape folds to its draft height. */
export const DRAFT_LIFT = { far: 36, ridge: 66, bank: 104 } as const;

const TAU = Math.PI * 2;
/** A sign floats this far above the ridge. */
export const RIDGE_BELOW_SIGN = 25;

/** Centre of a day's sign. Lower ratings are lighter, so they sit higher. */
export function signY(average: number): number {
  return 112 + Math.max(0, Math.min(10, average)) * 7;
}

/**
 * Ridge height for each day, oldest first. A day without entries lies on the
 * line between its neighbours, so a missed day never reads as a dip.
 */
export function ridgeHeights(averages: readonly (number | null)[]): number[] {
  const known = averages.flatMap((average, index) => (average === null ? [] : [{ index, average }]));
  return averages.map((average, index) => {
    if (average !== null) return signY(average) + RIDGE_BELOW_SIGN;
    const before = known.filter((day) => day.index < index).at(-1);
    const after = known.find((day) => day.index > index);
    if (!before && !after) return signY(5) + RIDGE_BELOW_SIGN;
    if (!before || !after) return signY((before ?? after)!.average) + RIDGE_BELOW_SIGN;
    const share = (index - before.index) / (after.index - before.index);
    return signY(before.average + (after.average - before.average) * share) + RIDGE_BELOW_SIGN;
  });
}

/**
 * One page of the mood ridge. `heights` holds the last day of the week before,
 * the seven days of this page, and the first day of the week after, so pages
 * join without a step.
 */
export function ridgePath(heights: readonly number[], pageWidth: number, height: number): string {
  "worklet";
  const step = pageWidth / 7;
  let x = -step / 2;
  let path = `M${x} ${heights[0]}`;
  for (let i = 1; i < heights.length; i++) {
    const middle = x + step / 2;
    path += `C${middle} ${heights[i - 1]} ${middle} ${heights[i]} ${x + step} ${heights[i]}`;
    x += step;
  }
  return `${path}V${height}H${-step / 2}Z`;
}

function area(y: (x: number) => number, width: number, height: number): string {
  const points: string[] = [];
  for (let x = 0; x < width + 6; x += 6) points.push(`${x} ${y(x).toFixed(1)}`);
  return `M${points.join("L")}V${height}H0Z`;
}

/** Two pages wide, so it can scroll by one page and start over without a seam. */
export function farHillPaths(pageWidth: number, height: number): [string, string] {
  const wave = (x: number, cycles: number, phase: number) => Math.sin((TAU * cycles * x) / pageWidth + phase);
  return [
    area((x) => 122 + 15 * wave(x, 1, 1) + 7 * wave(x, 2, 0), pageWidth * 2, height),
    area((x) => 146 + 13 * wave(x, 1, 3.4) + 5 * wave(x, 2, 1), pageWidth * 2, height),
  ];
}

/** The front bank with its trees as one silhouette, and the card surface that cuts below it. */
export function bankPaths(pageWidth: number, height: number): { bank: string; surface: string } {
  const top = (x: number) => LANDSCAPE.ground - 4 - 14 * Math.cos((TAU * x) / pageWidth) ** 2;
  const count = Math.round(pageWidth / 4.5);
  let trees = "";
  for (let i = 0; i < count; i++) {
    const x = (i * pageWidth) / count;
    const tree = Math.round(6 + Math.sin(i * 9) ** 2 * 15);
    trees += `M${x.toFixed(1)} ${(top(x) - tree + 1).toFixed(1)}l4 ${tree}h-8Z`;
  }
  return {
    bank: trees + area(top, pageWidth, height),
    surface: area((x) => LANDSCAPE.ground + 2 - 5 * Math.sin((TAU * x) / pageWidth), pageWidth, height),
  };
}
