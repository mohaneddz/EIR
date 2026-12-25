import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import {
  Activity,
  Brain,
  Camera,
  HeartPulse,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Upload,
  UserRound,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { Notice } from "@/components/eir/Notice"
import { PageHero } from "@/components/eir/PageHero"
import { SegmentedTabs } from "@/components/eir/SegmentedTabs"
import { StatusBadge } from "@/components/eir/StatusBadge"
import { WaveformMonitor, type Trace } from "@/components/eir/WaveformMonitor"
import { MonitorFeed } from "@/components/signals/MonitorFeed"
import { RecordingMeasurements } from "@/components/signals/RecordingMeasurements"
import { useEir } from "@/context/EirContext"
import { errorMessage } from "@/lib/api"
import { chartTooltip } from "@/lib/chartTooltip"
import { listPatients, type Patient } from "@/lib/recordsApi"
import {
  fetchEcg,
  fetchEeg,
  readRecording,
  type EcgWindow,
  type EegWindow,
  type Recording,
  type SignalSample,
} from "@/lib/signalApi"

type ViewMode = "both" | "ecg" | "eeg"

type UploadedSignal = {
  filename: string
  channels: string[]
  samples: SignalSample[]
  fsEstimate: number | null
  /** Present for EDF and WFDB, which the server reads one window at a time. */
  paged?: { files: File[]; start: number; duration: number; units: string[] } & Pick<Recording, "kinds" | "measurements">
}

type SignalSnapshot = {
  id: string
  timestamp: string
  mode: ViewMode
  source: "synthetic" | "uploaded"
  patientName: string | null
  hr: number | null
  rrStd: number | null
  alphaBeta: number | null
  dominantBand: string | null
}

const ECG_COLOR = "#B49CFF"
const EEG_COLOR = "#6FC0FF"
const UPLOAD_COLOR = "#DFA6FF"

const BAND_META = [
  { key: "delta" as const, label: "Delta", range: "1–4 Hz", color: "#4349DF" },
  { key: "theta" as const, label: "Theta", range: "4–8 Hz", color: "#6A55F0" },
  { key: "alpha" as const, label: "Alpha", range: "8–12 Hz", color: "#9B7BFF" },
  { key: "beta" as const, label: "Beta", range: "12–30 Hz", color: "#4DA8FF" },
  { key: "gamma" as const, label: "Gamma", range: "30–45 Hz", color: "#8CCBFF" },
]

function parseUploadedSignal(text: string, filename: string): UploadedSignal {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
  if (lines.length < 5) {
    throw new Error("File must contain at least 5 rows of numeric signal values.")
  }

  const sep = lines[0].includes(",") ? "," : lines[0].includes("\t") ? "\t" : /\s+/
  const firstParts = lines[0].split(sep).map((s) => s.trim())
  const hasHeader = firstParts.some((cell) => Number.isNaN(Number(cell)))
  const startRow = hasHeader ? 1 : 0
  const dataLines = lines.slice(startRow, startRow + 3000)

  const colCount = dataLines[0].split(sep).filter(Boolean).length
  if (colCount < 1) throw new Error("Could not detect numeric columns.")

  let headers: string[]
  if (hasHeader) {
    headers = firstParts.slice(0, colCount)
  } else if (colCount === 1) {
    headers = ["channel_1"]
  } else {
    headers = ["time", ...Array.from({ length: colCount - 1 }, (_, i) => `ch${i + 1}`)]
  }

  const hasTimeCol = colCount > 1 && /^(t|time|timestamp|sec|seconds|ms|time[_ ]?\(?(s|sec|ms)\)?)$/i.test(headers[0])
  const timeScale = hasTimeCol && /^ms$|_ms$|\(ms\)$/i.test(headers[0]) ? 0.001 : 1
  const channels = hasTimeCol ? headers.slice(1) : headers
  const samples: SignalSample[] = []

  for (let i = 0; i < dataLines.length; i++) {
    const nums = dataLines[i]
      .split(sep)
      .filter(Boolean)
      .map((v) => Number(v))
    if (nums.length < colCount || nums.some((n) => Number.isNaN(n))) continue

    const time = hasTimeCol ? nums[0] * timeScale : Number((i / 250).toFixed(4))
    const row: SignalSample = { time }
    channels.forEach((ch, idx) => {
      row[ch] = nums[hasTimeCol ? idx + 1 : idx]
    })
    samples.push(row)
  }

  if (samples.length < 5) {
    throw new Error("Not enough valid numeric rows found in file.")
  }

  const dt = samples.length > 1 ? samples[1].time - samples[0].time : 0
  const fsEstimate = dt > 0 ? Math.round(1 / dt) : null

  return { filename, channels, samples, fsEstimate }
}

export default function Signals({ initialMode = "both" }: { initialMode?: ViewMode }) {
  const { prefs } = useEir()
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get("mode")
  const mode: ViewMode = requested === "ecg" || requested === "eeg" || requested === "both" ? requested : initialMode
  const setMode = (next: ViewMode) =>
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.set("mode", next)
      return params
    })
  const [patients, setPatients] = useState<Patient[]>([])
  const [selectedPatientId, setSelectedPatientId] = useState<string>(() => searchParams.get("patient") ?? "")

  // Live synthetic generator state
  const [live, setLive] = useState(true)
  const [targetHr, setTargetHr] = useState(72)
  const [targetHrv, setTargetHrv] = useState(30)
  const [duration, setDuration] = useState(10)
  const [showSimControls, setShowSimControls] = useState(false)

  // Fetched windows
  const [ecg, setEcg] = useState<EcgWindow | null>(null)
  const [eeg, setEeg] = useState<EegWindow | null>(null)
  const [activeLead, setActiveLead] = useState("lead1")
  const [allLeads, setAllLeads] = useState(false)
  const [activeChannel, setActiveChannel] = useState("C3")
  const [allChannels, setAllChannels] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // Uploaded file state (distinct from synthetic!)
  const [uploaded, setUploaded] = useState<UploadedSignal | null>(null)
  const [uploadChannel, setUploadChannel] = useState<string>("")
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Session snapshot log
  const [snapshots, setSnapshots] = useState<SignalSnapshot[]>([])

  useEffect(() => {
    listPatients()
      .then(setPatients)
      .catch(() => {})
  }, [])

  const loadSignals = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      try {
        const tasks: Promise<unknown>[] = []
        if (mode === "both" || mode === "ecg") {
          tasks.push(fetchEcg(signal, { hr: targetHr, hrv: targetHrv, duration }).then(setEcg))
        }
        if (mode === "both" || mode === "eeg") {
          tasks.push(fetchEeg(signal, { duration }).then(setEeg))
        }
        await Promise.all(tasks)
        setError(null)
      } catch (err) {
        if (signal?.aborted) return
        setError(errorMessage(err))
      } finally {
        setLoading(false)
      }
    },
    [mode, targetHr, targetHrv, duration],
  )

  useEffect(() => {
    const controller = new AbortController()
    loadSignals(controller.signal)
    if (!live) return () => controller.abort()
    const timer = setInterval(() => loadSignals(controller.signal), 10000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [loadSignals, live])

  const ecgTraces = useMemo<Trace[]>(
    () => (allLeads ? ecg?.leads ?? [] : [activeLead]).map((lead) => ({ key: lead, label: lead.replace("lead", "L"), color: ECG_COLOR })),
    [allLeads, activeLead, ecg?.leads],
  )
  const eegTraces = useMemo<Trace[]>(
    () => (allChannels ? eeg?.channels ?? [] : [activeChannel]).map((channel) => ({ key: channel, label: channel, color: EEG_COLOR })),
    [allChannels, activeChannel, eeg?.channels],
  )
  const uploadTraces = useMemo<Trace[]>(
    () => [{ key: uploadChannel, label: uploadChannel.slice(0, 5), color: UPLOAD_COLOR }],
    [uploadChannel],
  )

  const bandChartData = useMemo(() => {
    if (!eeg) return []
    return BAND_META.map((b) => ({
      ...b,
      pct: Number((eeg.metrics.bandRelative[b.key] * 100).toFixed(1)),
    }))
  }, [eeg])

  const dominantBand = useMemo(() => {
    if (bandChartData.length === 0) return null
    return [...bandChartData].sort((a, b) => b.pct - a.pct)[0]
  }, [bandChartData])

  const selectedPatient = patients.find((p) => String(p.id) === selectedPatientId) ?? null

  const showWindow = async (files: File[], start: number) => {
    setUploadError(null)
    try {
      const recording = await readRecording(files, start)
      const header = files.find((f) => /\.(edf|hea)$/i.test(f.name))
      setUploaded({
        filename: header?.name ?? files[0].name,
        channels: recording.channels,
        samples: recording.samples,
        fsEstimate: recording.fs,
        paged: {
          files,
          start: recording.start,
          duration: recording.duration,
          units: recording.units,
          kinds: recording.kinds,
          measurements: recording.measurements,
        },
      })
      setUploadChannel((current) => (recording.channels.includes(current) ? current : recording.channels[0]))
    } catch (err) {
      setUploadError(errorMessage(err))
    }
  }

  const handleFiles = async (files: File[]) => {
    if (files.some((f) => /\.(edf|hea|dat)$/i.test(f.name))) return showWindow(files, 0)
    const file = files[0]
    setUploadError(null)
    try {
      const text = await file.text()
      const parsed = parseUploadedSignal(text, file.name)
      setUploaded(parsed)
      setUploadChannel(parsed.channels[0])
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to parse signal file")
    }
  }

  const captureSnapshot = () => {
    const snap: SignalSnapshot = {
      id: `${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      mode,
      source: uploaded ? "uploaded" : "synthetic",
      patientName: selectedPatient?.name ?? null,
      hr: ecg?.vitals.heartRate ?? null,
      rrStd: ecg?.vitals.rrStdMs ?? null,
      alphaBeta: eeg?.metrics.alphaBetaRatio ?? null,
      dominantBand: dominantBand ? `${dominantBand.label} (${dominantBand.pct}%)` : null,
    }
    setSnapshots((prev) => [snap, ...prev].slice(0, 8))
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHero
        title="Signal"
        accentTitle="Studio"
        description="Watch ECG and EEG waveforms, measure heart rate and brainwave bands, or open a recording of your own."
        image="/assets/eir/hero-signals.webp"
      />

      {/* Primary Workspace Toolbar */}
      <section className="eir-card flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          {/* Patient Context Dropdown */}
          <div className="flex items-center gap-2 rounded-xl border border-border bg-field px-3 py-1.5">
            <UserRound className="h-4 w-4 text-primary" />
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              aria-label="Session patient context"
              className="bg-transparent text-xs font-semibold text-foreground outline-none"
            >
              <option value="">No patient selected</option>
              {patients.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name} {p.mrn ? `(${p.mrn})` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Mode Tabs */}
          <SegmentedTabs
            label="Signals shown"
            value={mode}
            onChange={setMode}
            options={[
              { id: "both", label: "ECG + EEG", icon: Activity },
              { id: "ecg", label: "ECG", icon: HeartPulse },
              { id: "eeg", label: "EEG", icon: Brain },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSimControls((s) => !s)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showSimControls
                ? "border-primary bg-tint text-primary"
                : "border-border bg-field text-foreground hover:bg-secondary"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Generator
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 eir-outline-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-foreground"
          >
            <Upload className="h-3.5 w-3.5 text-primary" />
            Open recording
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".csv,.txt,.ecg,.eeg,.edf,.hea,.dat"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              if (files.length) handleFiles(files)
              e.target.value = ""
            }}
          />

          <button
            type="button"
            onClick={() => setLive((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              live
                ? "border-calm-line bg-calm-soft text-calm-ink"
                : "border-border bg-field text-muted-foreground"
            }`}
          >
            {live ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {live ? "Live" : "Paused"}
          </button>

          <button
            type="button"
            onClick={() => loadSignals()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 eir-outline-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-foreground"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={captureSnapshot}
            className="eir-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
          >
            <Camera className="h-3.5 w-3.5" />
            Snapshot
          </button>
        </div>
      </section>

      {/* Collapsible Synthetic Generator Parameter Bar */}
      {showSimControls && (
        <section className="eir-card grid grid-cols-1 gap-4 p-4 sm:grid-cols-3 sm:px-5">
          <label className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-foreground">
              <span>Simulated Heart Rate</span>
              <span className="tabular-nums text-primary">{targetHr} bpm</span>
            </div>
            <input
              type="range"
              min={45}
              max={150}
              value={targetHr}
              onChange={(e) => setTargetHr(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-foreground">
              <span>R-R Variability (HRV)</span>
              <span className="tabular-nums text-primary">{targetHrv} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              value={targetHrv}
              onChange={(e) => setTargetHrv(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-foreground">
              <span>Window Duration</span>
              <span className="tabular-nums text-primary">{duration} s</span>
            </div>
            <input
              type="range"
              min={5}
              max={20}
              step={5}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
        </section>
      )}

      {prefs.showResearchNotice && (
        <Notice>
          <strong>The live monitor is simulated.</strong> Its waveforms come from a generator on this computer. Recordings you open are shown as they are. This is not a patient monitor.
        </Notice>
      )}

      {error && <Notice tone="attention">{error}</Notice>}
      {uploadError && <Notice tone="critical">{uploadError}</Notice>}

      {/* Optional Uploaded Real CSV/TXT Signal Viewer */}
      {uploaded && (
        <section className="eir-card p-5 space-y-4 border-calm-line">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StatusBadge tone="normal" dot>Uploaded Recording</StatusBadge>
              <h3 className="font-display text-base font-bold text-foreground">{uploaded.filename}</h3>
              <span className="text-xs text-muted-foreground">
                {uploaded.samples.length.toLocaleString()} samples
                {uploaded.fsEstimate ? ` · ~${uploaded.fsEstimate} Hz` : ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {uploaded.paged && uploaded.paged.duration > 10 && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => showWindow(uploaded.paged!.files, uploaded.paged!.start - 10)}
                    disabled={uploaded.paged.start <= 0}
                    className="eir-outline-btn rounded-lg px-2.5 py-1 font-medium disabled:opacity-45"
                  >
                    Previous
                  </button>
                  <span className="tabular-nums">
                    {Math.round(uploaded.paged.start)} to {Math.round(Math.min(uploaded.paged.start + 10, uploaded.paged.duration))} of{" "}
                    {Math.round(uploaded.paged.duration)} s
                  </span>
                  <button
                    type="button"
                    onClick={() => showWindow(uploaded.paged!.files, uploaded.paged!.start + 10)}
                    disabled={uploaded.paged.start + 10 >= uploaded.paged.duration}
                    className="eir-outline-btn rounded-lg px-2.5 py-1 font-medium disabled:opacity-45"
                  >
                    Next
                  </button>
                </div>
              )}
              <select
                value={uploadChannel}
                onChange={(e) => setUploadChannel(e.target.value)}
                className="rounded-lg border border-input bg-field px-2.5 py-1 text-xs font-semibold"
              >
                {uploaded.channels.map((ch) => (
                  <option key={ch} value={ch}>{ch}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setUploaded(null)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Close File
              </button>
            </div>
          </div>
          <div className="eir-monitor p-3">
            <WaveformMonitor
              samples={uploaded.samples}
              traces={uploadTraces}
              height={240}
              unit={uploaded.paged?.units[uploaded.channels.indexOf(uploadChannel)]}
            />
          </div>
          {uploaded.paged?.measurements[uploadChannel] && (
            <RecordingMeasurements
              channel={uploadChannel}
              kind={uploaded.paged.kinds[uploadChannel]}
              measurement={uploaded.paged.measurements[uploadChannel]}
            />
          )}
        </section>
      )}

      {/* CENTRAL LARGE SIGNAL VIEWER */}
      <section className="eir-card p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-tint text-primary">
              <Activity className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">Monitor</h2>
              <p className="text-xs text-muted-foreground">
                {ecg ? `${ecg.fs} Hz · ${ecg.duration}s window` : "Connecting..."}
                {selectedPatient ? ` · Context: ${selectedPatient.name}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge tone="prototype" dot>Simulated</StatusBadge>
            <StatusBadge tone={live ? "normal" : "info"}>
              {live ? "New window every 10 s" : "Frozen"}
            </StatusBadge>
          </div>
        </div>

        {/* ECG Channel Plot */}
        {(mode === "both" || mode === "ecg") && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-tint px-2.5 py-1 text-xs font-bold text-tint-ink">
                  <HeartPulse className="h-3.5 w-3.5" /> ECG (mV)
                </span>
                <span className="text-xs text-muted-foreground">{allLeads ? "All nine leads" : `Lead ${activeLead.replace("lead", "")}`}</span>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  aria-pressed={allLeads}
                  onClick={() => setAllLeads((v) => !v)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    allLeads ? "eir-nav-active" : "bg-muted text-muted-foreground hover:bg-tint hover:text-tint-ink"
                  }`}
                >
                  All
                </button>
                {(ecg?.leads ?? ["lead1", "lead2", "lead3", "lead4", "lead5", "lead6", "lead7", "lead8", "lead9"]).map(
                  (lead) => (
                    <button
                      key={lead}
                      type="button"
                      onClick={() => {
                        setAllLeads(false)
                        setActiveLead(lead)
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold uppercase transition ${
                        !allLeads && activeLead === lead
                          ? "eir-nav-active"
                          : "bg-muted/80 text-muted-foreground hover:bg-secondary hover:text-foreground"
                      }`}
                    >
                      {lead.replace("lead", "L")}
                    </button>
                  ),
                )}
              </div>
            </div>

            <div className="eir-monitor p-3">
              {!ecg ? (
                <div className="flex h-[240px] items-center justify-center text-sm text-[#A9B2EA]">Waiting for the ECG signal...</div>
              ) : (
                <WaveformMonitor
                  samples={ecg.samples}
                  traces={ecgTraces}
                  height={allLeads ? 560 : mode === "ecg" ? 340 : 230}
                  unit="mV"
                  sweep={live}
                />
              )}
            </div>
          </div>
        )}

        {/* EEG Channel Plot */}
        {(mode === "both" || mode === "eeg") && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-calm-soft px-2.5 py-1 text-xs font-bold text-calm-ink">
                  <Brain className="h-3.5 w-3.5" /> EEG (normalized µV)
                </span>
                <span className="text-xs text-muted-foreground">{allChannels ? "All twelve channels" : `Channel ${activeChannel}`}</span>
              </div>

              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  aria-pressed={allChannels}
                  onClick={() => setAllChannels((v) => !v)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    allChannels ? "eir-nav-active" : "bg-muted text-muted-foreground hover:bg-tint hover:text-tint-ink"
                  }`}
                >
                  All
                </button>
                {(
                  eeg?.channels ?? ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "P3", "P4", "O1", "O2", "T3", "T4"]
                ).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setAllChannels(false)
                      setActiveChannel(ch)
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      !allChannels && activeChannel === ch
                        ? "eir-nav-active"
                        : "bg-muted/80 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            <div className="eir-monitor p-3">
              {!eeg ? (
                <div className="flex h-[240px] items-center justify-center text-sm text-[#A9B2EA]">Waiting for the EEG signal...</div>
              ) : (
                <WaveformMonitor
                  samples={eeg.samples}
                  traces={eegTraces}
                  height={allChannels ? 620 : mode === "eeg" ? 340 : 220}
                  sweep={live}
                />
              )}
            </div>
          </div>
        )}
      </section>

      {/* Computed Metrics Row (Strictly real computed backend metrics!) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {(mode === "both" || mode === "ecg") && (
          <div className="eir-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">ECG measurements</h3>
                <p className="text-xs text-muted-foreground">From R peaks detected on lead 1</p>
              </div>
              <StatusBadge tone="info">Measured</StatusBadge>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Heart Rate", value: ecg?.vitals.heartRate !== null && ecg ? `${ecg.vitals.heartRate}` : "--", unit: "bpm" },
                { label: "Mean R-R", value: ecg?.vitals.rrMeanMs !== null && ecg ? `${ecg.vitals.rrMeanMs}` : "--", unit: "ms" },
                { label: "R-R Std (HRV)", value: ecg?.vitals.rrStdMs !== null && ecg ? `${ecg.vitals.rrStdMs}` : "--", unit: "ms" },
                { label: "Detected Beats", value: ecg ? `${ecg.vitals.beatCount}` : "--", unit: `in ${duration}s` },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-border/70 bg-muted/35 p-3.5 text-center">
                  <p className="text-[11px] font-medium text-muted-foreground">{m.label}</p>
                  <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">{m.value}</p>
                  <p className="text-[11px] text-muted-foreground">{m.unit}</p>
                </div>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Intervals such as PR, QRS duration, and QTc are intentionally omitted because the synthetic ECG generator models simplified Gaussian complexes rather than clinical diagnostic morphology.
            </p>
          </div>
        )}

        {(mode === "both" || mode === "eeg") && (
          <div className="eir-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-foreground">EEG band power</h3>
                <p className="text-xs text-muted-foreground">Relative power across all twelve channels</p>
              </div>
              <StatusBadge tone="info">
                α/β Ratio: {eeg ? eeg.metrics.alphaBetaRatio.toFixed(2) : "--"}
              </StatusBadge>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-5 items-center">
              <div className="sm:col-span-3 h-[160px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bandChartData} margin={{ left: -24, right: 6, top: 6, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} stroke="var(--chart-axis)" />
                    <YAxis tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} fontSize={11} stroke="var(--chart-axis)" />
                    <Tooltip {...chartTooltip} formatter={(v: number) => [`${v}%`, "Relative power"]} />
                    <Bar dataKey="pct" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                      {bandChartData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="sm:col-span-2 space-y-2">
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3">
                  <p className="text-[11px] text-muted-foreground">Dominant Band</p>
                  <p className="font-display text-base font-bold text-foreground">
                    {dominantBand ? `${dominantBand.label} (${dominantBand.pct}%)` : "--"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{dominantBand?.range ?? ""}</p>
                </div>
                <div className="rounded-xl border border-border/70 bg-muted/35 p-3">
                  <p className="text-[11px] text-muted-foreground">Channel RMS Variability</p>
                  <p className="font-display text-base font-bold tabular-nums text-foreground">
                    {eeg ? eeg.metrics.waveVariability.toFixed(3) : "--"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <MonitorFeed />

      {/* Session snapshots Strip */}
      <section className="eir-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-foreground">Session snapshots</h3>
            <p className="text-xs text-muted-foreground">
              Snapshot keeps the measurements of the current window until you leave the page
            </p>
          </div>
          {snapshots.length > 0 && (
            <button
              type="button"
              onClick={() => setSnapshots([])}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>

        {snapshots.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
            No snapshots yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3"
              >
                <img
                  src={snap.mode === "eeg" ? "/assets/eir/card-eeg.webp" : "/assets/eir/card-ecg.webp"}
                  alt=""
                  className="h-12 w-14 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-foreground">
                    {snap.timestamp} · {snap.mode.toUpperCase()}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {snap.hr ? `HR ${snap.hr} bpm` : ""}
                    {snap.hr && snap.dominantBand ? " · " : ""}
                    {snap.dominantBand ?? ""}
                  </p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {snap.patientName ?? "Session only"} · {snap.source}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
