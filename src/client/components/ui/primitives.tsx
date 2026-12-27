import { Plus, X } from "lucide-react";
import {
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
} from "react";
import { base } from "../../lib/base";
import { cn, initials } from "../../lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type ButtonSize = "sm" | "md" | "icon";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-leaf-fill text-white hover:bg-leaf-fill-dark shadow-xs border border-transparent",
  secondary: "bg-line-soft text-ink hover:bg-line border border-transparent",
  outline:
    "bg-surface text-ink border border-line-strong hover:bg-page dark:hover:bg-hover shadow-2xs",
  ghost: "bg-transparent text-ink-muted hover:bg-line-soft hover:text-ink",
  danger:
    "bg-danger-wash text-danger border border-danger-line hover:bg-danger-wash-strong",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-lg",
  md: "h-9 px-3.5 text-sm gap-2 rounded-lg",
  icon: "h-8 w-8 rounded-lg justify-center",
};

/** For links that should look like buttons. */
export function buttonClass(
  variant: ButtonVariant = "outline",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(
    "inline-flex items-center font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
    className,
  );
}

export function Button({
  variant = "outline",
  size = "md",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      {...props}
    />
  );
}

/** The quiet "add" action beside a section heading. */
export function AddButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-mr-2 h-6 px-2 text-leaf"
      onClick={onClick}
    >
      <Plus className="h-3 w-3" />
      {label}
    </Button>
  );
}

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-leaf focus:outline-none focus:ring-2 focus:ring-leaf/15",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-leaf focus:outline-none focus:ring-2 focus:ring-leaf/15",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "select-chevron w-full rounded-lg border border-line-strong bg-surface pl-3 pr-9 py-2 text-sm text-ink focus:border-leaf focus:outline-none focus:ring-2 focus:ring-leaf/15 cursor-pointer",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  group = false,
  children,
}: {
  label: string;
  hint?: string;
  /** Set when the field holds several controls, such as a row of buttons. */
  group?: boolean;
  children: ReactNode;
}) {
  const content = (
    <>
      <span className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-ink-soft">{label}</span>
        {hint ? (
          <span className="text-[11px] text-ink-subtle">{hint}</span>
        ) : null}
      </span>
      {children}
    </>
  );
  return group ? (
    <fieldset aria-label={label} className="min-w-0 space-y-0.5">
      {content}
    </fieldset>
  ) : (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is in children
    <label className="block space-y-0.5">{content}</label>
  );
}

const AVATAR_COLORS = [
  "bg-[#E3EDE7] text-leaf-dark dark:bg-[#24382E]",
  "bg-[#F3E8D8] text-[#7C4A15] dark:bg-[#40301C] dark:text-[#E6BE8A]",
  "bg-[#E4E9F2] text-[#2B4366] dark:bg-[#263147] dark:text-[#AFC4E6]",
  "bg-[#EFE4EC] text-[#6B2D5C] dark:bg-[#3C2637] dark:text-[#DDAFD0]",
  "bg-[#EAE8DF] text-[#4A4638] dark:bg-[#36332A] dark:text-[#CFC9B6]",
];

function GenderSilhouette({ gender }: { gender: "male" | "female" }) {
  if (gender === "male") {
    return (
      <svg
        viewBox="0 0 80 80"
        fill="#404a63"
        className="h-full w-full"
        aria-hidden="true"
      >
        <path
          fill="#7facc0"
          d="M55,15.2c5.3,5.6,7,15.2,5.8,22s-3.5,9.3-11.7,9.3c0,0-0.6,6.8-1.3,15.9c-0.7,4.5-8.4,4.4-12.3,3.2 c-3.7-1.1-8.9-3.4-7.1-7.1c1.7-3.8,8.1-17.9,8.1-17.9s-9.3-6.5-6.5-18.3C32.9,10.5,49.4,9.4,55,15.2z"
        />
        <path d="M49.5,22.3c0,0,6.8,1.3,9.5-5.3C47.2,6.7,31.6,9,28.6,21.5c-3,12.7,7.9,19.3,7.9,19.3s4-1.6,7.3-5.7 c-1.7-0.4-3-2-3-3.8c0-2.2,1.7-3.9,3.9-3.9c1,0,2,0.4,2.7,1.1c0-0.1,0.1-0.2,0.1-0.3C47.5,28.1,47.8,23.9,49.5,22.3z" />
        <path d="M2.4,80h55c-3.8-7-6.2-15.4-7.2-24.7l-8.6-0.6l-3.3-1.4c-0.3-1.2-0.5-1.9-0.5-1.9l-5.9-2.3 c-3.4,1.2-13.9,8.4-21.7,17.7C7.1,70.6,4.3,74.8,2.7,79C2.7,79,2.6,79.4,2.4,80z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 80 80"
      fill="#9d4225"
      className="h-full w-full"
      aria-hidden="true"
    >
      <path
        fill="#d06e54"
        d="M54.6,15.7c5.2,5.5,6.9,14.8,5.7,21.4s-3.4,9.1-11.4,9.1c0,0-0.6,6.6-1.2,15.5c-0.7,4.3-8.2,4.3-12,3.2 c-3.6-1.1-8.7-3.3-7-6.9c1.7-3.7,7.9-17.4,7.9-17.4s-9.1-6.3-6.3-17.8C33.1,11.1,49.2,9.9,54.6,15.7z"
      />
      <path d="M54,15.1c0,0.3-0.3,6.4-5.6,14.2c-0.6-1.4-1.9-2.4-3.5-2.4c-2.1,0-3.8,1.7-3.8,3.8c0,1.9,1.4,3.5,3.3,3.8 c-2.8,3.1-5.3,5.1-7,6.3c-0.3,1.6-1.1,3-2.3,4.2c-2.4,2.4-5.9,3-9.1,1.9c-1.3-0.4-2.6-1.2-3.7-2.3c-3.6-3.6-3.8-9.3-0.4-12.7 c1.5-1.5,3.5-2.3,5.6-2.4c-0.2-2-0.1-4.2,0.5-6.6C30.9,10.5,47.9,9.1,54,15.1z" />
      <path d="M54.1,77.5c-2.4-4.7-4-10.1-5-16.1C49,61,49,60.6,48.9,60.2c0-0.8,0-1.6,0-2.4l-18.6-4.3l0,0H29 c-7.3,6.6-12.5,11.8-16.2,15.9c-4.7,5.2-6.9,8.5-8,10.6h50.6C55,79.2,54.5,78.3,54.1,77.5z" />
    </svg>
  );
}

export function Avatar({
  person,
  size = "md",
  className,
}: {
  person: {
    id: number;
    first_name: string;
    last_name?: string | null;
    photo_path?: string | null;
    gender?: "male" | "female" | "other" | null;
  };
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizeClass = {
    sm: "h-8 w-8 text-xs",
    md: "h-10 w-10 text-sm",
    lg: "h-14 w-14 text-base",
    xl: "h-24 w-24 text-2xl",
  }[size];

  const colorClass = AVATAR_COLORS[person.id % AVATAR_COLORS.length];

  if (person.photo_path) {
    return (
      <img
        src={`${base}/uploads/${person.photo_path}`}
        alt={`${person.first_name} ${person.last_name ?? ""}`.trim()}
        className={cn(
          "rounded-full object-cover border border-line shrink-0 bg-line-soft",
          sizeClass,
          className,
        )}
      />
    );
  }

  if (person.gender === "male" || person.gender === "female") {
    return (
      <div
        className={cn(
          "rounded-full overflow-hidden flex items-end justify-center border border-black/5 dark:border-white/10 shrink-0 select-none",
          person.gender === "male"
            ? "bg-[#E6EFF3] dark:bg-[#25343C]"
            : "bg-[#F5E6E1] dark:bg-[#402A24]",
          sizeClass,
          className,
        )}
      >
        <GenderSilhouette gender={person.gender} />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center font-semibold border border-black/5 dark:border-white/10 shrink-0 select-none",
        sizeClass,
        colorClass,
        className,
      )}
    >
      {initials(person)}
    </div>
  );
}

const FIRST_FIELD =
  "input:not([type=hidden]):not([type=file]), textarea, select";

/**
 * A modal built on the native <dialog>, which gives us the focus trap, Escape
 * handling, inert background and dialog role for free.
 */
export function ModalShell({
  onClose,
  label,
  className,
  children,
}: {
  onClose: () => void;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>(FIRST_FIELD)?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        // File inputs also fire a bubbling "cancel" when their picker closes.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        // Only the backdrop reports the dialog itself as the target.
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "m-auto w-[calc(100%-1.5rem)] border bg-transparent p-0 text-ink shadow-2xl overflow-hidden backdrop:bg-black/35",
        className,
      )}
    >
      {children}
    </dialog>
  );
}

/** Mounts its children only while open, so forms always start fresh. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;

  return (
    <ModalShell
      onClose={onClose}
      label={title}
      className={cn("rounded-lg border-line", maxWidth)}
    >
      <div className="bg-panel">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <h3 className="text-sm font-semibold tracking-tight text-ink">
              {title}
            </h3>
            {subtitle ? (
              <span className="text-xs text-ink-subtle truncate">
                {subtitle}
              </span>
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto p-3">{children}</div>
      </div>
    </ModalShell>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // An open dialog handles its own Escape; don't close the panel behind it.
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <aside className="fixed right-4 top-4 bottom-4 z-40 w-[390px] max-w-[calc(100vw-2rem)] flex flex-col rounded-2xl border border-line-strong bg-surface/95 backdrop-blur-md shadow-2xl overflow-hidden">
      {title !== undefined ? (
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5 shrink-0">
          <div className="min-w-0 flex-1">{title}</div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : null}
      <div className="flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}

export function ErrorAlert({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-lg border border-danger-line bg-danger-wash px-3 py-2 text-xs text-danger">
      {message}
    </div>
  );
}

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/g;

function trimTrailingPunctuation(raw: string): {
  url: string;
  trailing: string;
} {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (
      last === ")" &&
      (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)
    ) {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return { url, trailing: raw.slice(url.length) };
}

export function LinkedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_REGEX)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }
    const raw = match[0];
    const { url, trailing } = trimTrailingPunctuation(raw);
    parts.push(
      <a
        key={`${start}-${url}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-leaf underline decoration-leaf/40 underline-offset-2 hover:text-leaf-dark hover:decoration-leaf-dark [overflow-wrap:anywhere]"
      >
        {url}
      </a>,
    );
    if (trailing) parts.push(trailing);
    lastIndex = start + raw.length;
  }

  if (lastIndex === 0) return text;
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return <>{parts}</>;
}

/** Short remarks set apart by space alone; empty ones are left out. */
export function Remarks({
  items,
  className,
}: {
  items: (string | null | undefined)[];
  className?: string;
}) {
  const shown = items.filter((item): item is string => Boolean(item));
  if (shown.length === 0) return null;
  return (
    <span
      className={cn(
        "flex flex-wrap gap-x-3 text-xs leading-relaxed text-ink-subtle",
        className,
      )}
    >
      {shown.map((item) => (
        <span key={item} className="min-w-0">
          {item}
        </span>
      ))}
    </span>
  );
}

/** Shown in place of content that could not be loaded, so it never looks empty. */
export function LoadError({
  error,
  onRetry,
}: {
  error: Error;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="mx-auto my-16 max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-xs"
    >
      <h2 className="text-sm font-semibold text-ink">Could not load this</h2>
      <p className="mt-1 text-xs text-ink-subtle">{error.message}</p>
      <Button size="sm" className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
