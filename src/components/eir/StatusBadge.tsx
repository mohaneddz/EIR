import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export type StatusTone = "normal" | "warning" | "critical" | "info" | "prototype"

const styles: Record<StatusTone, string> = {
  normal: "bg-calm-soft text-calm-ink border-calm-line",
  warning: "bg-attention-soft text-attention-ink border-attention-line",
  critical: "bg-critical-soft text-critical-ink border-critical-line",
  info: "bg-tint text-tint-ink border-tint-line",
  prototype: "bg-muted text-muted-foreground border-border",
}

export function StatusBadge({
  tone = "info",
  children,
  dot = false,
  className,
}: {
  tone?: StatusTone
  children: ReactNode
  dot?: boolean
  className?: string
}) {
  const dotColor = {
    normal: "bg-calm",
    warning: "bg-attention",
    critical: "bg-critical",
    info: "bg-primary",
    prototype: "bg-muted-foreground",
  }[tone]

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5",
        styles[tone],
        className,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", dotColor)} />}
      {children}
    </span>
  )
}
