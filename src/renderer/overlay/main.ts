import './overlay.css';
import type { Point } from '../../engine';
import { distance, Editor } from '../../engine';
import type { AppState, OverlayAction, OverlayStatus } from '../../shared/model';
import { BOARD_KEY, PALETTE } from '../../shared/model';
import { shortcutKey, toolForKey } from './keys';
import { pickRegion } from './regionPicker';
import { Stage } from './stage';
import { measureText, TextInput } from './textInput';

const { pup } = window;

function canvas(id: string): HTMLCanvasElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLCanvasElement)) throw new Error(`Missing canvas: ${id}`);
  return element;
}

/** Resting this long at the end of a pen stroke turns it into a clean shape. */
const TIDY_AFTER_MS = 450;
/** A hand that holds still moves the mouse a little anyway. */
const REST_RADIUS = 3;

const NUDGES: Readonly<Record<string, Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

const liveCanvas = canvas('live');
const textInput = new TextInput();
let state: AppState | null = null;
let lastStatus = '';
let regionPicker: AbortController | null = null;
let restTimer: ReturnType<typeof setTimeout> | undefined;
let restingAt: Point | null = null;

function createEditor(): Editor {
  const editor: Editor = new Editor({
    measureText,
    createId: () => crypto.randomUUID(),
    requestText: (request) => {
      stage.edited = request;
      stage.repaint();
      textInput.open(request, (text) => {
        stage.edited = null;
        editor.commitText(text);
        stage.repaint();
        reportStatus();
      });
      reportStatus();
    },
    restyleText: (request) => {
      stage.edited = request;
      textInput.update(request);
    },
    onChange: (change) => {
      if (editor !== currentEditor()) return;
      if (change.type === 'append') stage.append(change.shape);
      else if (change.type === 'scene') stage.repaint();
      else stage.repaintLive();
      reportStatus();
    },
  });
  return editor;
}

// The board has its own page, so drawings on it never end up over the desktop.
const screenPage = createEditor();
const boardPage = createEditor();
const pages = [screenPage, boardPage];
const currentEditor = (): Editor => (state && state.board !== 'none' ? boardPage : screenPage);
const stage = new Stage(canvas('finished'), liveCanvas, currentEditor, reportStatus);

function reportStatus(): void {
  const editor = currentEditor();
  const status: OverlayStatus = {
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
    isEmpty: screenPage.scene.size === 0 && !screenPage.ink.isActive,
    isBusy: editor.isBusy || textInput.isOpen,
    hasDiagram: editor.hasDiagram,
  };
  const signature = JSON.stringify(status);
  if (signature === lastStatus) return;
  lastStatus = signature;
  pup.overlay.reportStatus(status);
}

function applyState(next: AppState): void {
  const previous = state;
  if (previous?.tool !== next.tool || previous.board !== next.board) textInput.close();
  if (previous?.board !== next.board) {
    // Otherwise the next colour change would also restyle what is selected on the hidden page.
    currentEditor().cancel();
    currentEditor().clearSelection();
  }
  state = next;
  document.body.dataset['board'] = next.board;
  document.body.dataset['tool'] = next.tool;
  for (const page of pages) {
    page.ink.holdMs = next.fadeSeconds * 1000;
    page.setTool(next.tool);
  }
  currentEditor().setStyle(next.style);
  if (previous?.board !== next.board) {
    stage.repaint();
    reportStatus();
  }
}

function perform(action: OverlayAction): void {
  if (action === 'select-region') {
    void selectRegion();
    return;
  }
  if (action === 'copy-diagram') {
    textInput.close();
    const diagram = currentEditor().toMermaid();
    if (diagram) pup.overlay.copyDiagram(diagram);
    return;
  }
  textInput.close();
  const editor = currentEditor();
  if (action === 'cancel') {
    regionPicker?.abort();
    stage.laserAt = null;
    editor.cancel();
    editor.clearSelection();
  } else {
    editor[action]();
  }
}

async function selectRegion(): Promise<void> {
  if (regionPicker) return;
  textInput.close();
  currentEditor().cancel();
  currentEditor().clearSelection();
  stage.laserAt = null;
  regionPicker = new AbortController();
  const result = await pickRegion(regionPicker.signal);
  regionPicker = null;
  pup.overlay.reportRegion(result);
}

function stopResting(): void {
  clearTimeout(restTimer);
  restingAt = null;
}

/** Waits for the pointer to hold still during a pen stroke. */
function watchForRest(p: Point): void {
  if (restingAt && distance(restingAt, p) <= REST_RADIUS) return;
  stopResting();
  restingAt = p;
  restTimer = setTimeout(() => currentEditor().tidy(), TIDY_AFTER_MS);
}

const toPoint = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

liveCanvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  // The same click finishes one text and starts whatever comes next.
  textInput.close();
  event.preventDefault();
  liveCanvas.setPointerCapture(event.pointerId);
  currentEditor().pointerDown(toPoint(event), { shift: event.shiftKey }, performance.now());
});

liveCanvas.addEventListener('pointermove', (event) => {
  const editor = currentEditor();
  const coalesced = event.getCoalescedEvents();
  const points = (coalesced.length > 0 ? coalesced : [event]).map(toPoint);
  editor.pointerMove(points, { shift: event.shiftKey }, performance.now());
  if (editor.tool === 'pen' && editor.isBusy && !event.shiftKey) watchForRest(toPoint(event));
  if (editor.tool === 'laser') {
    stage.laserAt = toPoint(event);
    stage.repaintLive();
  }
});

liveCanvas.addEventListener('pointerup', () => {
  stopResting();
  currentEditor().pointerUp(performance.now());
});

liveCanvas.addEventListener('pointercancel', () => {
  stopResting();
  currentEditor().cancel();
});

liveCanvas.addEventListener('pointerleave', () => {
  stage.laserAt = null;
  stage.repaintLive();
});

liveCanvas.addEventListener('dblclick', (event) => {
  const editor = currentEditor();
  if (editor.tool === 'select') editor.editTextAt({ x: event.clientX, y: event.clientY });
});

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
});

window.addEventListener('keydown', (event) => {
  if (state?.mode !== 'draw') return;
  const editor = currentEditor();
  const key = shortcutKey(event);
  if (event.ctrlKey || event.metaKey) {
    if (event.altKey) return;
    if (key === 'z') editor[event.shiftKey ? 'redo' : 'undo']();
    else if (key === 'y') editor.redo();
    else if (key === 'a') {
      pup.send({ type: 'set-tool', tool: 'select' });
      editor.setTool('select');
      editor.selectAll();
    } else return;
    event.preventDefault();
    return;
  }
  const nudge = NUDGES[event.key];
  if (event.key === 'Escape') {
    if (editor.isBusy) editor.cancel();
    else pup.send({ type: 'set-mode', mode: 'click-through' });
  } else if (event.key === 'Enter') {
    if (editor.editCurrentText()) event.preventDefault();
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    editor.deleteSelection();
  } else if (nudge) {
    const step = event.shiftKey ? 10 : 1;
    editor.nudgeSelection(nudge.x * step, nudge.y * step);
  } else if (!event.altKey) {
    const tool = toolForKey(key);
    const color = /^[1-9]$/.test(key) ? PALETTE[Number(key) - 1] : undefined;
    if (tool) pup.send({ type: 'set-tool', tool });
    else if (color) pup.send({ type: 'set-style', style: { color } });
    else if (key === BOARD_KEY && !event.repeat) pup.send({ type: 'toggle-board' });
  }
});

window.addEventListener('resize', () => {
  stage.fit();
});

pup.onState(applyState);
pup.overlay.onAction(perform);
void pup.getState().then((initial) => {
  applyState(initial);
  pup.overlay.ready();
});
