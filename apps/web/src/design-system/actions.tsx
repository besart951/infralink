import type { ButtonHTMLAttributes, Ref } from "react";
import { cx } from "./cx.ts";
import type { IconName } from "./Icon.tsx";
import { Icon } from "./Icon.tsx";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  variant?: "secondary" | "primary" | "accent" | "ghost" | "danger";
  size?: "md" | "sm";
  icon?: IconName;
};

/** InfraLink Design System: Button. Genau ein `primary` pro Ansicht oder Dialog. */
export function Button({
  variant = "secondary",
  size,
  icon,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type === "submit" ? "submit" : type === "reset" ? "reset" : "button"}
      {...rest}
      className={cx(
        "il-btn",
        variant !== "secondary" && `il-btn-${variant}`,
        size === "sm" && "il-btn-sm",
        className,
      )}
    >
      {icon === undefined ? null : <Icon name={icon} />}
      {children}
    </button>
  );
}

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  icon: IconName;
  label: string;
  size?: "md" | "sm";
  danger?: boolean;
};

/** InfraLink Design System: IconButton. `label` ist Pflicht und wird zum zugänglichen Namen. */
export function IconButton({
  icon,
  label,
  size,
  danger,
  className,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type === "submit" ? "submit" : type === "reset" ? "reset" : "button"}
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "il-iconbtn",
        size === "sm" && "il-iconbtn-sm",
        danger === true && "il-iconbtn-danger",
        className,
      )}
    >
      <Icon name={icon} />
    </button>
  );
}
