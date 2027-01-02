import { FlaskConical } from "lucide-react";
import { cn } from "../../lib/utils";

export function IconButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-950",
        active && "bg-slate-100 text-slate-950",
      )}
    >
      {children}
    </button>
  );
}

export function CopilotAvatar({
  size = "header",
}: {
  size?: "header" | "large" | "empty" | "message";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full bg-slate-950 text-lime-300 ring-1 ring-slate-200",
        size === "large"
          ? "h-[52px] w-[52px]"
          : size === "empty"
            ? "mb-3 h-12 w-12"
            : size === "message"
              ? "h-5 w-5"
              : "h-[34px] w-[34px]",
      )}
    >
      <FlaskConical
        className={cn(
          size === "large"
            ? "h-6 w-6"
            : size === "empty"
              ? "h-5 w-5"
              : size === "message"
                ? "h-2.5 w-2.5"
                : "h-4 w-4",
        )}
      />
      {size !== "message" ? (
        <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full border border-slate-950 bg-lime-300" />
      ) : null}
    </span>
  );
}
