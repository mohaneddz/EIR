import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

type Option<T extends string> = { id: T; label: string; icon?: LucideIcon }

type Props<T extends string> = {
  options: readonly Option<T>[]
  value: T
  onChange: (next: T) => void
  label: string
  tone?: "solid" | "soft"
  size?: "sm" | "md"
  className?: string
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  label,
  tone = "solid",
  size = "md",
  className,
}: Props<T>) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex flex-wrap items-center gap-1 rounded-xl bg-muted p-1", className)}>
      {options.map(({ id, label: text, icon: Icon }) => {
        const active = id === value
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[9px] font-semibold transition-colors duration-150",
              size === "sm" ? "px-2.5 py-1 text-[11.5px]" : "px-3 py-1.5 text-xs",
              active
                ? tone === "solid"
                  ? "eir-nav-active"
                  : "bg-field text-primary shadow-xs dark:bg-tint dark:text-white"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {text}
          </button>
        )
      })}
    </div>
  )
}
