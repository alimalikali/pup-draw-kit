import type { KeyboardEvent } from 'react';
import { useId, useState } from 'react';
import { formatAccelerator, toAccelerator } from '../../shared/accelerator';

interface HotkeyFieldProps {
  readonly label: string;
  readonly value: string | null;
  readonly problem: string | undefined;
  readonly platform: string;
  readonly onChange: (accelerator: string | null) => void;
}

const { pup } = window;

export function HotkeyField({ label, value, problem, platform, onChange }: HotkeyFieldProps) {
  const [isRecording, setIsRecording] = useState(false);
  const labelId = useId();
  const problemId = useId();

  const record = (recording: boolean): void => {
    setIsRecording(recording);
    pup.send({ type: 'pause-hotkeys', paused: recording });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isRecording) return;
    if (event.key === 'Tab') return;
    event.preventDefault();
    if (event.key === 'Escape') {
      record(false);
      return;
    }
    const accelerator = toAccelerator(event.nativeEvent, platform);
    if (!accelerator) return;
    setIsRecording(false);
    pup.send({ type: 'pause-hotkeys', paused: false });
    onChange(accelerator);
  };

  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      <span className="hotkey">
        <button
          type="button"
          className="control"
          aria-labelledby={labelId}
          aria-describedby={problem ? problemId : undefined}
          data-recording={isRecording || undefined}
          onClick={() => {
            record(!isRecording);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (isRecording) record(false);
          }}
        >
          {isRecording ? 'Press keys…' : value ? formatAccelerator(value) : 'Not set'}
        </button>
        <button
          type="button"
          className="control"
          disabled={value === null}
          aria-label={`Remove hotkey: ${label}`}
          onClick={() => {
            onChange(null);
          }}
        >
          Remove
        </button>
      </span>
      {problem && (
        <p id={problemId} className="field__problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
