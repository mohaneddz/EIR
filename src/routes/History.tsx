import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { CheckCircle2, ClipboardList, Filter, Flag, Search } from "lucide-react"

import { Notice } from "@/components/eir/Notice"
import { PageHero } from "@/components/eir/PageHero"
import { Input } from "@/components/ui/input"
import AnalysisList from "@/components/records/AnalysisList"
import { errorMessage } from "@/lib/api"
import { riskRoutes } from "@/lib/riskApi"
import { toolRoutes } from "@/lib/visionApi"
import { deleteAnalysis, listAnalyses, type Analysis } from "@/lib/recordsApi"
import { useEir } from "@/context/EirContext"
import { useWorkspaceUi } from "@/context/WorkspaceUiContext"

const MODEL_NAMES: Record<string, string> = {
  brain: "Brain MRI",
  pneumonia: "Chest X-ray",
  breast: "Breast ultrasound",
  blood: "Blood cell",
  skin: "Skin lesion",
  heart: "Heart disease risk",
  stroke: "Stroke risk",
}

const MODEL_OPTIONS = Object.entries({ ...toolRoutes, ...riskRoutes }).map(([id]) => ({ id, name: MODEL_NAMES[id] ?? id }))

export default function History() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { refreshAlerts } = useEir()
  const { confirm, notify } = useWorkspaceUi()
  const model = searchParams.get("model") ?? ""
  const flaggedOnly = searchParams.get("flagged") === "1"
  const [search, setSearch] = useState("")
  const [analyses, setAnalyses] = useState<Analysis[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listAnalyses({ model: model || undefined, flagged: flaggedOnly, limit: 200 })
      .then((list) => {
        setAnalyses(list)
        setError(null)
      })
      .catch((err) => setError(errorMessage(err)))
  }, [model, flaggedOnly])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!analyses) return []
    if (!q) return analyses
    return analyses.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        (a.patientName ?? "").toLowerCase().includes(q) ||
        a.note.toLowerCase().includes(q),
    )
  }, [analyses, search])

  const flaggedCount = useMemo(() => filtered.filter((a) => a.flagged).length, [filtered])

  const remove = async (analysis: Analysis) => {
    const accepted = await confirm({
      title: "Delete this result?",
      description: `${analysis.title}: ${analysis.summary}. This cannot be undone.`,
      confirmLabel: "Delete result",
    })
    if (!accepted) return
    try {
      await deleteAnalysis(analysis.id)
      setAnalyses((prev) => prev?.filter((a) => a.id !== analysis.id) ?? null)
      refreshAlerts()
      notify("Result deleted")
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHero
        title="Saved"
        accentTitle="Reports"
        description="Every imaging and risk result you saved. Filter by tool, find flagged cases and jump back to the patient."
        image="/assets/eir/hero-history.webp"
        stats={[
          { icon: ClipboardList, label: "Results shown", value: analyses ? filtered.length : null },
          { icon: Flag, label: "Flagged for review", value: analyses ? flaggedCount : null },
          { icon: CheckCircle2, label: "Routine", value: analyses ? filtered.length - flaggedCount : null },
        ]}
      />

      <section className="eir-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by patient, finding, model, or note..."
              className="rounded-xl bg-field pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <select
                value={model}
                onChange={(e) => {
                  const next = e.target.value
                  setSearchParams((prev) => {
                    const params = new URLSearchParams(prev)
                    if (next) params.set("model", next)
                    else params.delete("model")
                    return params
                  })
                }}
                className="rounded-xl border border-input bg-field px-3 py-1.5 text-xs font-medium text-foreground"
              >
                <option value="">All models</option>
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !flaggedOnly
                setSearchParams((prev) => {
                  const params = new URLSearchParams(prev)
                  if (next) params.set("flagged", "1")
                  else params.delete("flagged")
                  return params
                })
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                flaggedOnly
                  ? "border-attention-line bg-attention-soft text-attention-ink"
                  : "border-border bg-field text-muted-foreground hover:text-foreground"
              }`}
            >
              Flagged only
            </button>
          </div>
        </div>

        {error && <Notice tone="attention">{error}</Notice>}

        {analyses === null && !error ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading saved analyses...</p>
        ) : (
          <AnalysisList
            analyses={filtered}
            showPatient
            onDelete={remove}
            empty={
              model || flaggedOnly || search
                ? "No saved analyses match your current filters."
                : "No saved results yet. Run any Medical Imaging or Risk Prediction model and press Save."
            }
          />
        )}
      </section>
    </div>
  )
}
