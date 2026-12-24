import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Check, Loader2, Save } from "lucide-react"

import { errorMessage } from "@/lib/api"
import { listPatients, saveAnalysis, type NewAnalysis, type Patient } from "@/lib/recordsApi"
import { useEir } from "@/context/EirContext"
import { useWorkspaceUi } from "@/context/WorkspaceUiContext"

type Props = {
  build: () => Promise<NewAnalysis>
  resultKey: string
}

export default function SaveAnalysis({ build, resultKey }: Props) {
  const [searchParams] = useSearchParams()
  const { refreshAlerts } = useEir()
  const { notify } = useWorkspaceUi()
  const [patients, setPatients] = useState<Patient[]>([])
  const [patientId, setPatientId] = useState<number | null>(() => Number(searchParams.get("patient")) || null)
  const [note, setNote] = useState("")
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listPatients().then(setPatients).catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    setState("idle")
    setError(null)
  }, [resultKey])

  const save = async () => {
    setState("saving")
    setError(null)
    try {
      await saveAnalysis({ ...(await build()), patientId, note })
      setState("saved")
      refreshAlerts()
      notify("Result saved")
    } catch (err) {
      setError(errorMessage(err))
      setState("idle")
    }
  }

  if (state === "saved") {
    return (
      <div className="flex items-center justify-between rounded-xl border border-calm-line bg-calm-soft px-4 py-3 text-sm text-calm-ink">
        <span className="flex items-center gap-2 font-medium">
          <Check className="h-4 w-4" />
          Saved to {patientId ? patients.find((p) => p.id === patientId)?.name : "Reports"}
        </span>
        <Link
          to={patientId ? `/patients?selected=${patientId}` : "/history"}
          className="font-semibold text-calm-ink hover:underline"
        >
          View record →
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-2xl border border-tint-line bg-tint/90 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted-foreground">Save this result</p>
      </div>
      <select
        value={patientId ?? ""}
        onChange={(e) => setPatientId(e.target.value ? Number(e.target.value) : null)}
        className="w-full rounded-xl border border-input bg-field px-3 py-2 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/20"
      >
        <option value="">No patient (save to reports only)</option>
        {patients.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
            {p.mrn ? ` · MRN ${p.mrn}` : ""}
          </option>
        ))}
      </select>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Clinical note or impression (optional)..."
        rows={2}
        maxLength={2000}
        className="w-full resize-none rounded-xl border border-input bg-field px-3 py-2 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/20"
      />
      {error && <p className="text-xs font-medium text-critical-ink">{error}</p>}
      <button
        type="button"
        onClick={save}
        disabled={state === "saving"}
        className="eir-gradient-btn flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
      >
        {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {patientId ? "Save to patient" : "Save to reports"}
      </button>
    </div>
  )
}
