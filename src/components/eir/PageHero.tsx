import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"
import { Link } from "react-router-dom"

import { cn } from "@/lib/utils"

export type HeroStat = {
  icon: LucideIcon
  label: string
  value: string | number | null | undefined
  hint?: string
  to?: string
}

type Props = {
  eyebrow?: string
  title: string
  accentTitle?: string
  description: string
  image: string
  stats?: HeroStat[]
  actions?: ReactNode
  tall?: boolean
}

function StatTile({ icon: Icon, label, value, hint, to }: HeroStat) {
  const tile = (
    <div
      className={cn(
        "flex h-full items-center gap-3 rounded-2xl border border-white/12 bg-[#141A44]/55 px-3.5 py-3 backdrop-blur-md transition duration-200",
        to && "hover:border-white/30 hover:bg-[#1F2766]/70",
      )}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#C7C9FF]">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <p className="flex items-baseline gap-1.5 leading-none">
          <span className="font-display text-xl font-extrabold tabular-nums tracking-tight text-white">{value ?? "--"}</span>
          {hint && <span className="truncate text-[11px] font-medium text-[#A9B2EA]">{hint}</span>}
        </p>
        <p className="mt-1.5 truncate text-[11.5px] font-medium leading-none text-[#C5CCF7]">{label}</p>
      </div>
    </div>
  )
  return to ? (
    <Link to={to} className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70">
      {tile}
    </Link>
  ) : (
    tile
  )
}

export function PageHero({ eyebrow, title, accentTitle, description, image, stats, actions, tall = false }: Props) {
  return (
    <header className="relative isolate overflow-hidden rounded-3xl bg-[#0B0F24] text-white shadow-[0_24px_50px_-26px_rgba(20,22,80,0.75)] ring-1 ring-white/10">
      <img
        src={image}
        alt=""
        className="eir-hero-art pointer-events-none absolute inset-y-0 right-0 -z-10 h-full w-full object-cover object-right select-none md:w-[72%]"
      />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0B0F24_0%,rgba(11,15,36,0.88)_38%,rgba(11,15,36,0.15)_70%,rgba(11,15,36,0)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-[linear-gradient(0deg,rgba(11,15,36,0.72),rgba(11,15,36,0))]" />

      <div className={cn("flex flex-col justify-between gap-6 p-6 sm:p-7", tall ? "min-h-[292px]" : "min-h-[196px]")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl space-y-2">
            {eyebrow && <p className="text-xs font-medium text-[#A9B2EA]">{eyebrow}</p>}
            <h1 className="font-display text-[1.9rem] font-extrabold leading-[1.12] tracking-tight sm:text-[2.2rem]">
              {title}
              {accentTitle && (
                <>
                  {" "}
                  <span className="bg-gradient-to-r from-[#B9A8FF] to-[#7CC1FF] bg-clip-text text-transparent">{accentTitle}</span>
                </>
              )}
            </h1>
            <p className="max-w-[52ch] text-sm leading-relaxed text-[#CBD3FF]">{description}</p>
          </div>
        </div>

        {(actions || stats) && (
          <div className="flex flex-col gap-5">
            {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
            {stats && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {stats.map((stat) => (
                  <StatTile key={stat.label} {...stat} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
