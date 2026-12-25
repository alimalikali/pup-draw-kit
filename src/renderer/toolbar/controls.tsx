import type { ReactNode } from 'react';
import type { IconName } from '../ui/icons';
import { Icon } from '../ui/icons';

interface ButtonProps {
  readonly label: string;
  readonly shortcut?: string | null | undefined;
  readonly icon?: IconName;
  readonly children?: ReactNode;
  readonly pressed?: boolean;
  readonly expanded?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export function Button(props: ButtonProps) {
  const { label, shortcut, icon, children, pressed, expanded, disabled, onClick } = props;
  return (
    <button
      type="button"
      className="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

interface MenuItemProps {
  readonly label: string;
  readonly shortcut?: string | null;
  readonly isWarning?: boolean;
  readonly onClick: () => void;
}

export function MenuItem({ label, shortcut, isWarning = false, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      className={isWarning ? 'menu-item menu-item--warning' : 'menu-item'}
      onClick={onClick}
    >
      {label}
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}

export const Divider = () => <span className="divider" />;
