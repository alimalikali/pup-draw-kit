import type { Rect } from './geometry';
import { center } from './geometry';
import type { BoxShape } from './shapes';
import { fontSizeFor, LINE_HEIGHT } from './shapes';

export type MeasureWidth = (text: string, fontSize: number) => number;

export interface LabelLayout {
  readonly lines: readonly string[];
  readonly fontSize: number;
  /** The part of the shape that text may fill. */
  readonly area: Rect;
}

const MIN_FONT_SIZE = 10;
const FONT_STEP = 0.9;
/** How much of each side is free for text without touching a slanted or curved outline. */
const USABLE = { rectangle: 1, ellipse: Math.SQRT1_2, diamond: 0.5 } as const;

function usableArea(shape: BoxShape): Rect {
  const padding = shape.style.width / 2 + 4;
  const w = Math.max(1, shape.w * USABLE[shape.kind] - padding * 2);
  const h = Math.max(1, shape.h * USABLE[shape.kind] - padding * 2);
  const { x, y } = center(shape);
  return { x: x - w / 2, y: y - h / 2, w, h };
}

/** Breaks text between words. A word that is wider than the line stays whole. */
export function wrapText(
  text: string,
  maxWidth: number,
  widthOf: (text: string) => number,
): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(' ')) {
      const longer = line === '' ? word : `${line} ${word}`;
      if (line !== '' && widthOf(longer) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = longer;
      }
    }
    return [...lines, line];
  });
}

/** Wraps a label inside its shape, with the largest font that fits. */
export function layoutLabel(shape: BoxShape, text: string, measure: MeasureWidth): LabelLayout {
  const area = usableArea(shape);
  let fontSize = fontSizeFor(shape.style.width) * 0.75;
  for (;;) {
    const size = fontSize;
    const lines = wrapText(text, area.w, (part) => measure(part, size));
    const fits =
      lines.length * size * LINE_HEIGHT <= area.h &&
      lines.every((line) => measure(line, size) <= area.w);
    if (fits || size <= MIN_FONT_SIZE) return { lines, fontSize: size, area };
    fontSize = Math.max(MIN_FONT_SIZE, size * FONT_STEP);
  }
}
