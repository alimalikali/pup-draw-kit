import type { Point } from './geometry';
import type { Style } from './shapes';

export const LASER_TRAIL_MS = 600;
export const FADE_OUT_MS = 500;

export interface EphemeralStroke {
  readonly kind: 'laser' | 'fade';
  readonly style: Style;
  readonly points: readonly Point[];
  readonly opacity: number;
}

interface TimedPoint extends Point {
  readonly at: number;
}

interface LiveStroke {
  readonly kind: 'laser' | 'fade';
  readonly style: Style;
  points: TimedPoint[];
  endedAt: number | null;
}

/** Ink that disappears by itself. It never enters the scene or the undo history. */
export class EphemeralInk {
  #strokes: LiveStroke[] = [];

  constructor(public holdMs = 3000) {}

  get isActive(): boolean {
    return this.#strokes.length > 0;
  }

  begin(kind: 'laser' | 'fade', style: Style, point: Point, at: number): void {
    this.#strokes.push({ kind, style, points: [{ ...point, at }], endedAt: null });
  }

  extend(points: readonly Point[], at: number): void {
    const stroke = this.#strokes.at(-1);
    if (stroke?.endedAt === null) stroke.points.push(...points.map((p) => ({ ...p, at })));
  }

  end(at: number): void {
    const stroke = this.#strokes.at(-1);
    if (stroke?.endedAt === null) stroke.endedAt = at;
  }

  clear(): void {
    this.#strokes = [];
  }

  /** Drops expired ink and returns what is still visible at `now`. */
  sample(now: number): EphemeralStroke[] {
    for (const stroke of this.#strokes) {
      if (stroke.kind === 'laser') {
        stroke.points = stroke.points.filter((p) => now - p.at < LASER_TRAIL_MS);
      }
    }
    this.#strokes = this.#strokes.filter(
      ({ kind, points, endedAt }) =>
        endedAt === null ||
        (kind === 'laser' ? points.length > 0 : now - endedAt < this.holdMs + FADE_OUT_MS),
    );
    return this.#strokes.map(({ kind, style, points, endedAt }) => ({
      kind,
      style,
      points,
      opacity:
        kind === 'laser' || endedAt === null
          ? 1
          : Math.min(1, 1 - (now - endedAt - this.holdMs) / FADE_OUT_MS),
    }));
  }
}
