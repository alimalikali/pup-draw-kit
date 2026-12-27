import type { ToolId } from '../../engine';
import { formatAccelerator } from '../../shared/accelerator';
import type { AppCommand, AppState, Board } from '../../shared/model';
import { BOARD_KEY, colorKey, OPACITIES, PALETTE, TOOL_KEYS, WIDTHS } from '../../shared/model';
import { Button, MenuItem } from './controls';

export type PopoverName = 'shapes' | 'style' | 'board' | 'menu';

export const SHAPE_TOOLS = [
  'line',
  'arrow',
  'connector',
  'rectangle',
  'ellipse',
  'diamond',
] as const satisfies readonly ToolId[];

export const TOOL_LABELS: Readonly<Record<ToolId, string>> = {
  select: 'Select and move',
  pen: 'Pen',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  text: 'Text',
  line: 'Line',
  arrow: 'Arrow',
  connector: 'Connector',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  laser: 'Laser pointer',
  fade: 'Fading ink',
};

const COLOR_NAMES: Readonly<Record<(typeof PALETTE)[number], string>> = {
  '#ff3b30': 'Red',
  '#ff9f0a': 'Orange',
  '#ffd60a': 'Yellow',
  '#30d158': 'Green',
  '#0a84ff': 'Blue',
  '#bf5af2': 'Purple',
  '#ffffff': 'White',
  '#1c1c1e': 'Black',
};

const BOARDS: readonly { id: Board; label: string }[] = [
  { id: 'none', label: 'Screen' },
  { id: 'white', label: 'Whiteboard' },
  { id: 'black', label: 'Blackboard' },
];

interface PopoverProps {
  readonly name: PopoverName;
  readonly state: AppState;
  readonly send: (command: AppCommand) => void;
  readonly pick: (tool: ToolId) => void;
  readonly close: () => void;
}

type StyleProps = Pick<PopoverProps, 'state' | 'send' | 'close'>;

function StyleOptions({ state: { style }, send, close }: StyleProps) {
  return (
    <div className="popover popover--style" role="group" aria-label="Colour and stroke">
      <div className="row">
        {PALETTE.map((color) => (
          <Button
            key={color}
            className="button--colour"
            label={COLOR_NAMES[color]}
            shortcut={colorKey(color)}
            pressed={style.color === color}
            onClick={() => {
              send({ type: 'set-style', style: { color } });
              close();
            }}
          >
            <span className="ink" style={{ background: color }} />
          </Button>
        ))}
      </div>
      <div className="row">
        <span className="row__label">Width</span>
        {WIDTHS.map((width) => (
          <Button
            key={width}
            label={`${width} px`}
            pressed={style.width === width}
            onClick={() => {
              send({ type: 'set-style', style: { width } });
            }}
          >
            <span className="stroke" style={{ height: width }} />
          </Button>
        ))}
      </div>
      <div className="row">
        <span className="row__label">Opacity</span>
        {OPACITIES.map((opacity) => (
          <Button
            key={opacity}
            label={`${opacity * 100}%`}
            pressed={style.opacity === opacity}
            onClick={() => {
              send({ type: 'set-style', style: { opacity } });
            }}
          >
            <span className="stroke" style={{ height: 12, opacity }} />
          </Button>
        ))}
      </div>
    </div>
  );
}

export function Popover({ name, state, send, pick, close }: PopoverProps) {
  const run = (command: AppCommand) => () => {
    close();
    send(command);
  };
  const { hotkeys, collapsed, orientation } = state;
  const shortcut = (accelerator: string | null) => accelerator && formatAccelerator(accelerator);

  switch (name) {
    case 'shapes':
      return (
        <div className="popover" role="group" aria-label="Shapes and lines">
          {SHAPE_TOOLS.map((tool) => (
            <Button
              key={tool}
              label={TOOL_LABELS[tool]}
              shortcut={TOOL_KEYS[tool].toUpperCase()}
              icon={tool}
              pressed={state.mode === 'draw' && state.tool === tool}
              onClick={() => {
                pick(tool);
              }}
            />
          ))}
        </div>
      );
    case 'style':
      return <StyleOptions state={state} send={send} close={close} />;
    case 'board':
      return (
        <div className="popover popover--menu">
          {BOARDS.map(({ id, label }) => (
            <MenuItem
              key={id}
              label={state.board === id ? `${label} (current)` : label}
              shortcut={id === 'none' ? BOARD_KEY.toUpperCase() : null}
              onClick={run({ type: 'set-board', board: id })}
            />
          ))}
        </div>
      );
    case 'menu':
      return (
        <div className="popover popover--menu">
          {state.hasHotkeyProblem && (
            <MenuItem
              label="A hotkey isn't working"
              isWarning
              onClick={run({ type: 'open-settings' })}
            />
          )}
          <MenuItem
            label="Screenshot a region"
            shortcut={shortcut(hotkeys.screenshot)}
            onClick={run({ type: 'screenshot', target: 'region' })}
          />
          <MenuItem
            label="Screenshot full screen"
            shortcut={shortcut(hotkeys.screenshotFull)}
            onClick={run({ type: 'screenshot', target: 'full' })}
          />
          <MenuItem
            label="Copy diagram as Mermaid"
            disabled={!state.hasDiagram}
            onClick={run({ type: 'copy-diagram' })}
          />
          <MenuItem
            label={collapsed ? 'Show all tools' : 'Collapse toolbar'}
            onClick={run({ type: 'set-collapsed', collapsed: !collapsed })}
          />
          <MenuItem
            label={orientation === 'horizontal' ? 'Make vertical' : 'Make horizontal'}
            onClick={run({
              type: 'set-orientation',
              orientation: orientation === 'horizontal' ? 'vertical' : 'horizontal',
            })}
          />
          <MenuItem label="Settings" onClick={run({ type: 'open-settings' })} />
          <MenuItem label="Quit" onClick={run({ type: 'quit' })} />
        </div>
      );
  }
}
