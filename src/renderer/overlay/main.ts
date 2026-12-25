import './overlay.css';
import type { Point, ToolId } from '../../engine';
import { Editor } from '../../engine';
import type { AppState, OverlayAction, OverlayStatus } from '../../shared/model';
import { TOOL_KEYS } from '../../shared/model';
import { pickRegion } from './regionPicker';
import { Stage } from './stage';
import { measureText, TextInput } from './textInput';

const { pup } = window;

function canvas(id: string): HTMLCanvasElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLCanvasElement)) throw new Error(`Missing canvas: ${id}`);
  return element;
}

const TOOL_BY_KEY = new Map(
  Object.entries(TOOL_KEYS).map(([tool, key]) => [key, tool as ToolId] as const),
);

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

function createEditor(): Editor {
  const editor: Editor = new Editor({
    measureText,
    createId: () => crypto.randomUUID(),
    requestText: (request) => {
      stage.hiddenShape = request.existing?.id ?? null;
      stage.repaint();
      textInput.open(request, (text) => {
        stage.hiddenShape = null;
        editor.commitText(request, text);
        stage.repaint();
      });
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
  };
  const signature = JSON.stringify(status);
  if (signature === lastStatus) return;
  lastStatus = signature;
  pup.overlay.reportStatus(status);
}

function applyState(next: AppState): void {
  const previous = state;
  if (previous?.tool !== next.tool || previous.board !== next.board) textInput.close();
  if (previous?.board !== next.board) currentEditor().cancel();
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

const toPoint = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

liveCanvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (textInput.isOpen) {
    textInput.close();
    return;
  }
  event.preventDefault();
  liveCanvas.setPointerCapture(event.pointerId);
  currentEditor().pointerDown(toPoint(event), { shift: event.shiftKey }, performance.now());
});

liveCanvas.addEventListener('pointermove', (event) => {
  const editor = currentEditor();
  const coalesced = event.getCoalescedEvents();
  const points = (coalesced.length > 0 ? coalesced : [event]).map(toPoint);
  editor.pointerMove(points, { shift: event.shiftKey }, performance.now());
  if (editor.tool === 'laser') {
    stage.laserAt = toPoint(event);
    stage.repaintLive();
  }
});

liveCanvas.addEventListener('pointerup', () => {
  currentEditor().pointerUp(performance.now());
});

liveCanvas.addEventListener('pointercancel', () => {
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
  const key = event.key.toLowerCase();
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
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    editor.deleteSelection();
  } else if (nudge) {
    const step = event.shiftKey ? 10 : 1;
    editor.nudgeSelection(nudge.x * step, nudge.y * step);
  } else {
    const tool = event.altKey ? undefined : TOOL_BY_KEY.get(key);
    if (tool) pup.send({ type: 'set-tool', tool });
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
