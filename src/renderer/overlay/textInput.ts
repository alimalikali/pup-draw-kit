import type { Size, TextRequest } from '../../engine';
import { FONT_FAMILY, fontOf, layoutLabel, LINE_HEIGHT } from '../../engine';

const measuring = document.createElement('canvas').getContext('2d');

function measureWidth(text: string, fontSize: number): number {
  if (!measuring) throw new Error('Canvas 2D is not available');
  measuring.font = fontOf(fontSize);
  return measuring.measureText(text).width;
}

export function measureText(text: string, fontSize: number): Size {
  const lines = text.split('\n');
  return {
    w: Math.max(...lines.map((line) => measureWidth(line, fontSize))),
    h: lines.length * fontSize * LINE_HEIGHT,
  };
}

interface FieldLayout {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
}

function layoutField(request: TextRequest, text: string): FieldLayout {
  if (request.type === 'label') {
    const { lines, fontSize, area } = layoutLabel(request.shape, text, measureWidth);
    const height = lines.length * fontSize * LINE_HEIGHT;
    // A little wider than the text, so that the browser never wraps earlier than the canvas.
    return {
      left: area.x - 1,
      top: area.y + (area.h - height) / 2,
      width: area.w + 2,
      height,
      fontSize,
    };
  }
  const { point, fontSize } = request;
  const { w, h } = measureText(text, fontSize);
  return { left: point.x, top: point.y, width: Math.ceil(w) + fontSize, height: h, fontSize };
}

/**
 * An in-place text field. Clicking elsewhere, Escape and Ctrl+Enter all keep the text. In a
 * label Enter is enough, because labels are usually one line.
 */
export class TextInput {
  #finish: (() => void) | null = null;
  #request: TextRequest | null = null;
  #field: HTMLTextAreaElement | null = null;

  get isOpen(): boolean {
    return this.#finish !== null;
  }

  open(request: TextRequest, onDone: (text: string) => void): void {
    this.close();
    const field = document.createElement('textarea');
    const isLabel = request.type === 'label';
    field.className = isLabel ? 'text-input text-input--label' : 'text-input';
    field.setAttribute('aria-label', isLabel ? 'Label' : 'Text');
    field.spellcheck = false;
    field.style.fontFamily = FONT_FAMILY;
    field.value = (isLabel ? request.shape.label : request.existing?.text) ?? '';
    field.addEventListener('input', () => {
      this.#fit();
    });
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      // Enter also confirms a word in an input method, for example for Chinese.
      if (event.isComposing) return;
      const isDone =
        event.key === 'Escape' ||
        (event.key === 'Enter' && (event.ctrlKey || event.metaKey || (isLabel && !event.shiftKey)));
      if (!isDone) return;
      event.preventDefault();
      this.close();
    });
    this.#field = field;
    this.#finish = () => {
      this.#finish = null;
      this.#field = null;
      field.remove();
      onDone(field.value);
    };
    document.body.append(field);
    this.update(request);
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /** Shows a new style without losing what was typed. */
  update(request: TextRequest): void {
    this.#request = request;
    if (!this.#field) return;
    const { color, opacity } = request.type === 'label' ? request.shape.style : request.style;
    this.#field.style.color = color;
    this.#field.style.opacity = String(opacity);
    this.#fit();
  }

  close(): void {
    this.#finish?.();
  }

  #fit(): void {
    if (!this.#field || !this.#request) return;
    const layout = layoutField(this.#request, this.#field.value);
    Object.assign(this.#field.style, {
      left: `${layout.left}px`,
      top: `${layout.top}px`,
      width: `${layout.width}px`,
      height: `${layout.height}px`,
      fontSize: `${layout.fontSize}px`,
    });
  }
}
