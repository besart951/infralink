import type { ReactNode } from "react";

export type PanelHeaderProps = {
  label?: string;
  title?: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
};

/** InfraLink Design System: PanelHeader. Mit `title` eine Überschrift, sonst ein Abschnittslabel. */
export function PanelHeader({ label, title, subtitle, actions }: PanelHeaderProps) {
  return (
    <div className="il-panel-header">
      {title === undefined ? (
        <span className="il-panel-label">{label}</span>
      ) : (
        <div>
          <h2 className="il-panel-title">{title}</h2>
          {subtitle === undefined ? null : <p className="il-panel-sub">{subtitle}</p>}
        </div>
      )}
      {actions ?? null}
    </div>
  );
}
