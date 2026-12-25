import type { Size, TextRequest } from '../../engine';
import { FONT_FAMILY, fontOf, LINE_HEIGHT } from '../../engine';

const measuring = document.createElement('canvas').getContext('2d');

export function measureText(text: string, fontSize: number): Size {
  if (!measuring) throw new Error('Canvas 2D is not available');
  measuring.font = fontOf(fontSize);
  const lines = text.split('\n');
  return {
    w: Math.max(...lines.map((line) => measuring.measureText(line).width)),
    h: lines.length * fontSize * LINE_HEIGHT,
  };
}

/** An in-place text field. Clicking elsewhere, Escape and Ctrl+Enter all keep the text. */
export class TextInput {
  #finish: (() => void) | null = null;

  get isOpen(): boolean {
    return this.#finish !== null;
  }

  open(request: TextRequest, onDone: (text: string) => void): void {
    this.close();
    const field = document.createElement('textarea');
    field.className = 'text-input';
    field.setAttribute('aria-label', 'Text');
    field.spellcheck = false;
    field.value = request.existing?.text ?? '';
    Object.assign(field.style, {
      left: `${request.point.x}px`,
      top: `${request.point.y}px`,
      color: request.style.color,
      opacity: String(request.style.opacity),
      fontSize: `${request.fontSize}px`,
      fontFamily: FONT_FAMILY,
    });
    const fit = (): void => {
      const { w, h } = measureText(field.value, request.fontSize);
      field.style.width = `${Math.ceil(w) + request.fontSize}px`;
      field.style.height = `${h}px`;
    };
    field.addEventListener('input', fit);
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        this.close();
      }
    });
    this.#finish = () => {
      this.#finish = null;
      field.remove();
      onDone(field.value);
    };
    document.body.append(field);
    fit();
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  close(): void {
    this.#finish?.();
  }
}
