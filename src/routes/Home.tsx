import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ClipboardList,
  Database,
  Flag,
  HeartPulse,
  Layers,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { Notice } from "@/components/eir/Notice"
import { PageHero } from "@/components/eir/PageHero"
import { SegmentedTabs } from "@/components/eir/SegmentedTabs"
import { StatusBadge } from "@/components/eir/StatusBadge"
import { useEir } from "@/context/EirContext"
import { errorMessage } from "@/lib/api"
import { chartTooltip } from "@/lib/chartTooltip"
import { initials } from "@/lib/initials"
import {
  ageOf,
  fetchStats,
  formatDate,
  listAnalyses,
  listPatients,
  routeForModel,
  type Analysis,
  type Patient,
  type Stats,
} from "@/lib/recordsApi"
import { fetchRiskModels } from "@/lib/riskApi"
import { fetchModels } from "@/lib/visionApi"

const FEATURE_CARDS = [
  {
    title: "ECG Analysis",
    description: "Nine leads, heart rate and variability.",
    to: "/signals?mode=ecg",
    image: "/assets/eir/card-ecg.webp",
    icon: HeartPulse,
  },
  {
    title: "EEG Analysis",
    description: "Twelve channels and brainwave bands.",
    to: "/signals?mode=eeg",
    image: "/assets/eir/card-eeg.webp",
    icon: Brain,
  },
  {
    title: "Imaging Analysis",
    description: "Five scan types with attention heatmaps.",
    to: "/imaging",
    image: "/assets/eir/modality-mri.webp",
    icon: Layers,
  },
  {
    title: "Risk Prediction",
    description: "Heart and stroke scores, fully explained.",
    to: "/risk",
    image: "/assets/eir/hero-anatomy-heart.webp",
    icon: ShieldCheck,
  },
  {
    title: "EIR Assistant",
    description: "Clinical questions with patient context.",
    to: "/assistant",
    image: "/assets/eir/card-assistant-wave.webp",
    icon: Sparkles,
  },
]

function greetingForHour() {
  const hour = new Date().getHours()
  if (hour < 12) return "Good morning,"
  if (hour < 18) return "Good afternoon,"
  return "Good evening,"
}

function shortDay(day: string) {
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export default function Home() {
  const { profile, prefs } = useEir()
  const [stats, setStats] = useState<Stats | null>(null)
  const [flagged, setFlagged] = useState<Analysis[]>([])
  const [recent, setRecent] = useState<Analysis[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [modelCounts, setModelCounts] = useState<{ vision: number; risk: number } | null>(null)
  const [leftTab, setLeftTab] = useState<"flagged" | "patients">("flagged")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetchStats(),
      listAnalyses({ flagged: true, limit: 6 }),
      listAnalyses({ limit: 8 }),
      listPatients(),
      fetchModels(),
      fetchRiskModels(),
    ])
      .then(([nextStats, nextFlagged, nextRecent, nextPatients, vision, risk]) => {
        setStats(nextStats)
        setFlagged(nextFlagged)
        setRecent(nextRecent)
        setPatients(nextPatients)
        setModelCounts({ vision: vision.length, risk: risk.length })
        setError(null)
      })
      .catch((err) => setError(errorMessage(err)))
  }, [])

  const totalModels = modelCounts ? modelCounts.vision + modelCounts.risk : null
  const activity = useMemo(
    () => (stats?.perDay ?? []).map((d) => ({ ...d, routine: d.count - d.flagged })),
    [stats],
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHero
        tall
        eyebrow={new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        title={greetingForHour()}
        accentTitle={profile.name.trim() || "Doctor"}
        description="Read scans, score risk and inspect ECG and EEG signals. Every model runs on this computer."
        image="/assets/eir/hero-anatomy-heart.webp"
        actions={
          <>
            <Link to="/imaging" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-[#1D2468] transition hover:bg-[#E9E6FF]">
              <ScanSearch className="h-4 w-4 text-[#4349DF]" /> Analyze a scan
            </Link>
            <Link to="/patients?new=1" className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/20">
              <UserPlus className="h-4 w-4" /> Add a patient
            </Link>
          </>
        }
        stats={[
          { icon: Users, label: "Patients", value: stats?.patients, to: "/patients" },
          { icon: ClipboardList, label: "Saved analyses", value: stats?.analyses, to: "/history" },
          { icon: Flag, label: "Flagged for review", value: stats?.flagged, to: "/history?flagged=1" },
          {
            icon: Database,
            label: "Local models",
            value: totalModels,
            hint: modelCounts ? `${modelCounts.vision} imaging, ${modelCounts.risk} risk` : undefined,
            to: "/models",
          },
        ]}
      />

      {error && (
        <Notice tone="attention" action={<Link to="/settings" className="shrink-0 font-semibold underline">Server settings</Link>}>
          {error}
        </Notice>
      )}

      {/* Five Illustrated Module Cards */}
      <section aria-label="Core clinical modules" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {FEATURE_CARDS.map((card) => {
          const Icon = card.icon
          return (
            <Link
              key={card.title}
              to={card.to}
              className="group relative flex min-h-[168px] flex-col justify-end overflow-hidden rounded-2xl bg-[#0D1333] p-4 text-white shadow-[0_14px_30px_-14px_rgba(11,15,36,0.52)] ring-1 ring-white/10 transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_20px_36px_-14px_rgba(74,76,224,0.48)]"
            >
              <img
                src={card.image}
                alt=""
                className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(11,15,36,0.12) 0%, rgba(16,22,58,0.58) 54%, rgba(11,15,36,0.92) 100%)",
                }}
              />
              <span className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-tint-ink shadow-xs transition-transform duration-200 group-hover:translate-x-0.5">
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
              <div className="relative z-10 min-w-0 space-y-1">
                <div className="flex items-center gap-1.5">
                  <Icon className="h-4 w-4 shrink-0 text-[#C7C9FF]" />
                  <h3 className="font-display text-[15px] font-bold tracking-tight text-white">
                    {card.title}
                  </h3>
                </div>
                <p className="text-[11.5px] leading-snug text-[#D3DAFF]">{card.description}</p>
              </div>
            </Link>
          )
        })}
      </section>

      {/* Priority Cases + Analysis Activity + Clinical Briefing */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Priority Cases / Recent Patients */}
        <div className="eir-card flex flex-col p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <SegmentedTabs
              label="Case list"
              tone="soft"
              value={leftTab}
              onChange={setLeftTab}
              options={[
                { id: "flagged", label: `Flagged (${stats?.flagged ?? 0})` },
                { id: "patients", label: `Patients (${patients.length})` },
              ]}
            />
            <Link
              to={leftTab === "flagged" ? "/history?flagged=1" : "/patients"}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {leftTab === "flagged" ? (
            flagged.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border py-10 text-center">
                <CheckCircle2 className="mb-2 h-7 w-7 text-calm" />
                <p className="text-sm font-medium text-foreground">No flagged cases pending</p>
                <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">
                  Positive imaging findings and above-threshold risk results saved in EIR appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {flagged.slice(0, 5).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-3">
                      {item.thumbnail ? (
                        <img src={item.thumbnail} alt="" className="h-9 w-9 shrink-0 rounded-xl border border-border object-cover" />
                      ) : (
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-tint-ink">
                          <HeartPulse className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <Link
                          to={item.patientId ? `/patients?selected=${item.patientId}` : routeForModel(item.model)}
                          className="block truncate text-sm font-semibold text-foreground hover:text-primary"
                        >
                          {item.patientName ?? "Unassigned case"}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.title} · {item.summary}
                        </p>
                      </div>
                    </div>
                    <StatusBadge tone="warning" dot className="shrink-0">
                      Review
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )
          ) : patients.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border py-10 text-center">
              <Users className="mb-2 h-7 w-7 text-primary/60" />
              <p className="text-sm font-medium text-foreground">No patient records yet</p>
              <Link to="/patients" className="mt-2 text-xs font-semibold text-primary hover:underline">
                Add your first patient →
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {patients.slice(0, 5).map((p) => {
                const age = ageOf(p)
                return (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint font-display text-[11px] font-bold text-tint-ink">
                        {initials(p.name, "PT")}
                      </span>
                      <div className="min-w-0">
                        <Link
                          to={`/patients?selected=${p.id}`}
                          className="block truncate text-sm font-semibold text-foreground hover:text-primary"
                        >
                          {p.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {[p.mrn ? `MRN ${p.mrn}` : null, age ? `${age} yrs` : null, `${p.analysisCount} saved`]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </div>
                    <StatusBadge tone={p.flaggedCount > 0 ? "warning" : "normal"} dot>
                      {p.flaggedCount > 0 ? `${p.flaggedCount} flagged` : "Routine"}
                    </StatusBadge>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Analysis Activity */}
        <div className="eir-card flex flex-col p-5 xl:col-span-4">
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-foreground">Activity</h3>
              <p className="text-xs text-muted-foreground">Results saved in the last 14 days</p>
            </div>
            <div className="flex items-center gap-3 pt-1 text-[11px] font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-calm" />Routine</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-attention" />Flagged</span>
            </div>
          </div>

          <div className="mt-1 flex-1 min-h-[200px]">
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={activity} margin={{ left: -26, right: 4, top: 8, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="day" tickFormatter={shortDay} tickLine={false} axisLine={false} fontSize={11} interval={2} stroke="var(--chart-axis)" />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} stroke="var(--chart-axis)" />
                <Tooltip {...chartTooltip} labelFormatter={(day) => shortDay(String(day))} />
                <Bar dataKey="routine" name="Routine" stackId="day" fill="var(--calm)" isAnimationActive={false} />
                <Bar dataKey="flagged" name="Flagged" stackId="day" fill="var(--attention)" radius={[5, 5, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Most Used Tools */}
        <div className="eir-card flex flex-col p-5 xl:col-span-3">
          <h3 className="font-display text-base font-bold text-foreground">Most used tools</h3>
          <p className="text-xs text-muted-foreground">Ranked by saved analyses</p>
          {stats && stats.byModel.length > 0 ? (
            <ul className="mt-4 space-y-3.5">
              {stats.byModel.slice(0, 5).map((entry) => (
                <li key={entry.model}>
                  <Link to={routeForModel(entry.model)} className="group block space-y-1.5">
                    <span className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-foreground group-hover:text-primary">{entry.title}</span>
                      <span className="tabular-nums text-muted-foreground">{entry.count}</span>
                    </span>
                    <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-gradient-to-r from-brand-from to-brand-to"
                        style={{ width: `${(entry.count / stats.byModel[0].count) * 100}%` }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">Save a result and the tools you rely on show up here.</p>
          )}
          {prefs.showResearchNotice && (
            <p className="mt-auto pt-5 text-[11px] leading-relaxed text-muted-foreground">
              Research prototype. Not validated for autonomous clinical diagnosis.
            </p>
          )}
        </div>
      </section>

      {/* Recent Analyses Table */}
      <section className="eir-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-foreground">Recent analyses</h3>
            <p className="text-xs text-muted-foreground">The latest imaging and risk results you saved</p>
          </div>
          <Link
            to="/history"
            className="inline-flex items-center gap-1.5 eir-outline-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-primary"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recent.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border py-10 text-center">
            <p className="text-sm font-medium text-foreground">No saved analyses yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Run any Medical Imaging classifier or Risk Prediction model and save the result to populate this table.
            </p>
            <div className="mt-4 flex justify-center gap-2.5">
              <Link to="/imaging" className="eir-gradient-btn rounded-xl px-4 py-2 text-xs font-semibold">
                Open Medical Imaging
              </Link>
              <Link
                to="/risk"
                className="rounded-xl border border-border bg-surface px-4 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
              >
                Open Risk Prediction
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-border/80 text-xs font-semibold text-muted-foreground">
                  <th className="pb-2.5 pr-4">Patient</th>
                  <th className="pb-2.5 pr-4">Analysis</th>
                  <th className="pb-2.5 pr-4">Type</th>
                  <th className="pb-2.5 pr-4">Result</th>
                  <th className="pb-2.5 pr-4">Status</th>
                  <th className="pb-2.5 text-right">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {recent.map((row) => (
                  <tr key={row.id} className="transition hover:bg-muted/40">
                    <td className="py-3 pr-4 font-medium text-foreground">
                      {row.patientId ? (
                        <Link to={`/patients?selected=${row.patientId}`} className="hover:text-primary hover:underline">
                          {row.patientName}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <Link to={routeForModel(row.model)} className="font-semibold text-foreground hover:text-primary">
                        {row.title}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium capitalize text-secondary-foreground">
                        {row.kind === "vision" ? "Imaging" : "Risk"}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-foreground/85">{row.summary}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge tone={row.flagged ? "warning" : "normal"} dot>
                        {row.flagged ? "Review" : "Routine"}
                      </StatusBadge>
                    </td>
                    <td className="py-3 text-right text-xs tabular-nums text-muted-foreground">
                      {formatDate(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
