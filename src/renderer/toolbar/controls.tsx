import type { ReactNode } from 'react';
import type { IconName } from '../ui/icons';
import { Icon } from '../ui/icons';

interface ButtonProps {
  readonly label: string;
  readonly shortcut?: string | null | undefined;
  readonly icon?: IconName;
  readonly children?: ReactNode;
  readonly pressed?: boolean;
  /** Highlights a button whose label already says what it will do. */
  readonly isActive?: boolean;
  readonly className?: string;
  readonly expanded?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export function Button(props: ButtonProps) {
  const { label, shortcut, icon, children, pressed, expanded, disabled, onClick } = props;
  const { isActive, className } = props;
  return (
    <button
      type="button"
      className={className ? `button ${className}` : 'button'}
      data-active={isActive ? '' : undefined}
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
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export function MenuItem(props: MenuItemProps) {
  const { label, shortcut, isWarning = false, disabled, onClick } = props;
  return (
    <button
      type="button"
      className={isWarning ? 'menu-item menu-item--warning' : 'menu-item'}
      disabled={disabled}
      onClick={onClick}
    >
      {label}
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}

export const Divider = () => <span className="divider" />;
