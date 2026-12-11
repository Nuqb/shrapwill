import type { ReactNode } from 'react';
import type { AgentControls } from './useAgentSettings';

type Toggle = { checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void };

function Switch({ label, toggle }: { label: string; toggle: Toggle }) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="agent-switch"
      aria-label={label}
      checked={toggle.checked}
      disabled={toggle.disabled}
      onChange={(event) => toggle.onChange(event.target.checked)}
    />
  );
}

/** One on/off choice with a short explanation. */
export function SettingSwitch({
  label,
  detail,
  ...toggle
}: Toggle & { label: string; detail: string }) {
  return (
    <label className="agent-switch-row">
      <span>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <Switch label={label} toggle={toggle} />
    </label>
  );
}

type CardProps = {
  icon: ReactNode;
  title: string;
  detail: string;
  /** A header switch; the body shows only while it is on. */
  toggle?: Toggle;
  children?: ReactNode;
};

/** A section of the AI agent settings page. */
export function AgentCard({ icon, title, detail, toggle, children }: CardProps) {
  const open = !toggle || toggle.checked;
  const heading = (
    <>
      <span className="agent-card-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="agent-card-title">
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
    </>
  );
  return (
    <section className={`agent-card${open ? ' open' : ''}`} aria-label={title}>
      {toggle ? (
        <label className="agent-card-head">
          {heading}
          <Switch label={title} toggle={toggle} />
        </label>
      ) : (
        <div className="agent-card-head">{heading}</div>
      )}
      {open && children && <div className="agent-card-body">{children}</div>}
    </section>
  );
}

/** The result of the last change, test or key action. */
export function AgentStatus({ controls }: { controls: AgentControls }) {
  if (controls.error)
    return (
      <p role="alert" className="agent-status error">
        {controls.error}
      </p>
    );
  if (controls.notice)
    return (
      <p role="status" className="agent-status">
        {controls.notice}
      </p>
    );
  return null;
}
