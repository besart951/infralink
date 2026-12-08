import type { ReactNode } from "react";

/** InfraLink Design System: EmptyState (docs/design-system/components.d.ts). */
export type EmptyStateProps = {
  title: string;
  text?: string;
  action?: ReactNode;
};

export function EmptyState({ title, text, action }: EmptyStateProps) {
  return (
    <div className="il-empty">
      <p className="il-empty-title">{title}</p>
      {text ? <p className="il-empty-text">{text}</p> : null}
      {action ?? null}
    </div>
  );
}
