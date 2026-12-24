import type { ReactNode } from "react"
import { AlertTriangle, CircleAlert, Info } from "lucide-react"

import { cn } from "@/lib/utils"

const styles = {
  info: { icon: Info, box: "border-tint-line bg-tint text-tint-ink" },
  attention: { icon: AlertTriangle, box: "border-attention-line bg-attention-soft text-attention-ink" },
  critical: { icon: CircleAlert, box: "border-critical-line bg-critical-soft text-critical-ink" },
}

export function Notice({
  tone = "info",
  action,
  className,
  children,
}: {
  tone?: keyof typeof styles
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  const { icon: Icon, box } = styles[tone]
  return (
    <div
      role={tone === "critical" ? "alert" : undefined}
      className={cn("flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-[13px] leading-relaxed", box, className)}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}
