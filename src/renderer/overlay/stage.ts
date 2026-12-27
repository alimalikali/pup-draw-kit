import type { Editor, Point, Shape, TextRequest } from '../../engine';
import {
  drawAdornments,
  drawEphemeral,
  drawLaserDot,
  drawShape,
  isBox,
  withLabel,
} from '../../engine';

class Layer {
  readonly context: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is not available');
    this.context = context;
  }

  fit(): void {
    this.canvas.width = Math.round(window.innerWidth * devicePixelRatio);
    this.canvas.height = Math.round(window.innerHeight * devicePixelRatio);
    this.context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  }

  clear(): void {
    this.context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}

/**
 * Paints an editor on two canvases. Finished ink stays on one and is only repainted when it
 * changes, so a stroke in progress costs the same however much is already on screen.
 */
export class Stage {
  readonly #finished: Layer;
  readonly #live: Layer;
  #isFinishedStale = true;
  #frame = 0;
  /** The text field shows this text, so the canvas leaves it out. */
  edited: TextRequest | null = null;
  laserAt: Point | null = null;

  constructor(
    finished: HTMLCanvasElement,
    live: HTMLCanvasElement,
    private readonly currentEditor: () => Editor,
    private readonly onInkFaded: () => void,
  ) {
    this.#finished = new Layer(finished);
    this.#live = new Layer(live);
    this.fit();
  }

  fit(): void {
    this.#finished.fit();
    this.#live.fit();
    this.repaint();
  }

  /** Repaints everything in the next frame. */
  repaint(): void {
    this.#isFinishedStale = true;
    this.repaintLive();
  }

  repaintLive(): void {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0;
      this.#paint();
    });
  }

  /** Adds one finished shape on top without repainting the others. */
  append(shape: Shape): void {
    if (!this.#isFinishedStale) {
      drawShape(this.#finished.context, shape, this.currentEditor().lookup);
    }
    this.repaintLive();
  }

  #withoutEditedText(shape: Shape): Shape | null {
    const { edited } = this;
    if (edited?.type === 'text') return edited.existing?.id === shape.id ? null : shape;
    return edited?.shape.id === shape.id && isBox(shape) ? withLabel(shape, '') : shape;
  }

  #paint(): void {
    const editor = this.currentEditor();
    if (this.#isFinishedStale) {
      this.#isFinishedStale = false;
      this.#finished.clear();
      for (const shape of editor.staticShapes()) {
        const visible = this.#withoutEditedText(shape);
        if (visible) drawShape(this.#finished.context, visible, editor.lookup);
      }
    }
    const { context } = this.#live;
    const hadInk = editor.ink.isActive;
    this.#live.clear();
    for (const shape of editor.liveShapes()) drawShape(context, shape, editor.lookup);
    drawEphemeral(context, editor.ink.sample(performance.now()));
    if (editor.tool === 'laser' && this.laserAt) {
      drawLaserDot(context, this.laserAt, editor.style.color);
    }
    drawAdornments(context, editor.adornments());
    if (editor.ink.isActive) this.repaintLive();
    else if (hadInk) this.onInkFaded();
  }
}
