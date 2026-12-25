import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  CheckCircle2,
  Columns2,
  Eye,
  History,
  ImageUp,
  Info,
  Loader2,
  Printer,
  RotateCcw,
  Server,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react"
import { Link } from "react-router-dom"

import { Notice } from "@/components/eir/Notice"
import { SegmentedTabs } from "@/components/eir/SegmentedTabs"
import { ServerSearch } from "@/components/eir/ServerSearch"
import { StatusBadge } from "@/components/eir/StatusBadge"
import ConfusionMatrix from "@/components/vision/ConfusionMatrix"
import AnalysisList from "@/components/records/AnalysisList"
import SaveAnalysis from "@/components/records/SaveAnalysis"
import { useEir } from "@/context/EirContext"
import { useWorkspaceUi } from "@/context/WorkspaceUiContext"
import { errorMessage } from "@/lib/api"
import { fetchStudyImage, searchStudies, type ServerAccess, type Study } from "@/lib/connectionsApi"
import { buildImagingReport } from "@/lib/reportExport"
import { listAnalyses, makeThumbnail, type Analysis } from "@/lib/recordsApi"
import {
  fetchModel,
  percent,
  predictFile,
  predictSample,
  sampleUrl,
  type ModelCard,
  type Prediction,
} from "@/lib/visionApi"

const LOW_CONFIDENCE = 0.6

type Selection = { imageUrl: string; trueLabel: number | null; name: string }

type Props = {
  modelId: string
  useFor?: ReactNode[]
  limits?: ReactNode[]
}

export default function ClassifierWorkbench({ modelId, useFor = [], limits = [] }: Props) {
  const { profile, prefs } = useEir()
  const { openReport } = useWorkspaceUi()
  const [card, setCard] = useState<ModelCard | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [prediction, setPrediction] = useState<Prediction | null>(null)
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<"compare" | "heatmap" | "original">("compare")
  const [activeTab, setActiveTab] = useState<"analysis" | "metrics" | "guidance" | "history">("analysis")
  const [recentHistory, setRecentHistory] = useState<Analysis[] | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadUrl = useRef<string | null>(null)

  useEffect(() => {
    setCard(null)
    setSelection(null)
    setPrediction(null)
    setRunError(null)
    setLoadError(null)
    setActiveTab("analysis")

    fetchModel(modelId)
      .then(setCard)
      .catch((err) => setLoadError(errorMessage(err)))

    listAnalyses({ model: modelId, limit: 12 })
      .then(setRecentHistory)
      .catch(() => setRecentHistory([]))

    return () => {
      if (uploadUrl.current) URL.revokeObjectURL(uploadUrl.current)
    }
  }, [modelId])

  const run = async (next: Selection, request: () => Promise<Prediction>) => {
    setSelection(next)
    setPrediction(null)
    setRunError(null)
    setRunning(true)
    try {
      const result = await request()
      if (result.preview) setSelection({ ...next, imageUrl: result.preview })
      setPrediction(result)
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Prediction failed")
    } finally {
      setRunning(false)
    }
  }

  const runFile = (file: File) => {
    if (uploadUrl.current) URL.revokeObjectURL(uploadUrl.current)
    uploadUrl.current = URL.createObjectURL(file)
    run({ imageUrl: uploadUrl.current, trueLabel: null, name: file.name }, () => predictFile(modelId, file))
  }

  const [showPacs, setShowPacs] = useState(false)

  const openStudy = async (access: ServerAccess, study: Study) => {
    setRunError(null)
    setRunning(true)
    try {
      runFile(await fetchStudyImage(access, study))
      setShowPacs(false)
    } catch (err) {
      setRunError(errorMessage(err))
      setRunning(false)
    }
  }

  const runSample = (file: string, label: number) =>
    run({ imageUrl: sampleUrl(modelId, file), trueLabel: label, name: file }, () => predictSample(modelId, file))

  if (loadError) {
    return (
      <div className="eir-card p-10 text-center text-sm text-muted-foreground">
        {loadError}
      </div>
    )
  }

  if (!card) {
    return (
      <div className="eir-card flex items-center justify-center gap-2.5 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading the model...
      </div>
    )
  }

  const classNames = card.classes.map((c) => c.name)
  const top = prediction ? prediction.probabilities[prediction.predicted] : null
  const ranked = prediction ? [...prediction.probabilities].sort((a, b) => b.probability - a.probability) : []
  const topStats = prediction ? card.metrics.perClass[prediction.predicted] : null

  return (
    <div className="eir-card p-5 sm:p-6 space-y-6">
      {/* Workbench Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-extrabold text-foreground">{card.title}</h2>
            <StatusBadge tone="normal" dot>
              Runs locally
            </StatusBadge>
          </div>
          <p className="text-xs text-muted-foreground">
            {card.modality} · {card.classes.length} classes · {card.input.size}×{card.input.size} input ·{" "}
            {card.dataset.name}
          </p>
        </div>

        <SegmentedTabs
          label="Workbench sections"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { id: "analysis", label: "Analyze" },
            { id: "metrics", label: "Performance" },
            { id: "guidance", label: "Use and limits" },
            { id: "history", label: `Saved (${recentHistory?.length ?? 0})` },
          ]}
        />
      </div>

      {/* TAB 1: PRIMARY ANALYSIS WORKSPACE */}
      {activeTab === "analysis" && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Upload + Original / CAM Heatmap Comparison + Test Samples */}
          <div className="space-y-5 xl:col-span-7">
            {/* View mode toolbar when a prediction exists */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="eir-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <ImageUp className="h-3.5 w-3.5" />
                  Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => setShowPacs(!showPacs)}
                  className="eir-outline-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                >
                  <Server className="h-3.5 w-3.5" />
                  From PACS
                </button>
                {selection && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelection(null)
                      setPrediction(null)
                      setRunError(null)
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-border bg-field px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
              </div>

              {prediction && (
                <SegmentedTabs
                  label="Image view"
                  tone="soft"
                  size="sm"
                  value={viewMode}
                  onChange={setViewMode}
                  options={[
                    { id: "compare", label: "Side by side", icon: Columns2 },
                    { id: "heatmap", label: "Heatmap", icon: Sparkles },
                    { id: "original", label: "Original", icon: Eye },
                  ]}
                />
              )}
            </div>

            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/bmp,image/webp,application/dicom,.dcm"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) runFile(file)
                e.target.value = ""
              }}
            />

            {showPacs && (
              <ServerSearch
                title="Studies on a DICOMweb server"
                storageKey="eir_dicom_url"
                placeholder="DICOMweb URL, such as https://pacs.example.org/dicom-web"
                search={searchStudies}
                onClose={() => setShowPacs(false)}
              >
                {(studies, access) =>
                  studies.map((study) => (
                    <button
                      key={study.uid}
                      type="button"
                      disabled={running}
                      onClick={() => openStudy(access, study)}
                      className="block w-full rounded-xl border border-border bg-surface px-3 py-2 text-left hover:border-primary/60 disabled:opacity-60"
                    >
                      <span className="block truncate text-xs font-bold text-foreground">{study.patient}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {[study.modalities, study.date, study.description].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                  ))
                }
              </ServerSearch>
            )}

            {runError && !selection && <Notice tone="critical">{runError}</Notice>}

            {/* Image Dropzone / Comparison Viewport */}
            {!selection ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInput.current?.click()}
                onKeyDown={(e) => e.key === "Enter" && fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  const file = e.dataTransfer.files[0]
                  if (file) runFile(file)
                }}
                className={`flex min-h-[290px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition ${
                  dragging
                    ? "border-primary bg-tint/70"
                    : "border-tint-line bg-tint/40 hover:border-primary/70"
                }`}
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-tint text-primary">
                  <ImageUp className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <p className="font-display text-base font-bold text-foreground">
                    Drop an image here, or click to browse
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {card.modality}. PNG, JPEG, BMP, WebP or DICOM, up to 30 MB.
                  </p>
                </div>
              </div>
            ) : (
              <div
                className={`grid gap-4 ${
                  prediction && viewMode === "compare" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                }`}
              >
                {(viewMode === "compare" || viewMode === "original" || !prediction) && (
                  <div className="relative overflow-hidden rounded-2xl border border-[#242D5C] bg-[#0B0F24]">
                    <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2 text-[11px] font-semibold text-[#C7C9FF]">
                      <span>Original Image</span>
                      <span className="truncate max-w-[160px] text-white/60">{selection.name}</span>
                    </div>
                    <div className="relative flex aspect-square max-h-[340px] w-full items-center justify-center p-2">
                      <img
                        src={selection.imageUrl}
                        alt="Original medical image"
                        className="h-full w-full object-contain"
                      />
                      {running && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0F24]/70 text-white backdrop-blur-xs">
                          <Loader2 className="h-7 w-7 animate-spin text-brand-to" />
                          <span className="text-xs font-medium">Running the model...</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {prediction && (viewMode === "compare" || viewMode === "heatmap") && (
                  <div className="relative overflow-hidden rounded-2xl border border-[#3B42A8] bg-[#0B0F24]">
                    <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2 text-[11px] font-semibold text-[#C7C9FF]">
                      <span>Attention heatmap</span>
                      <span className="text-[#8E9BFF]">where the model looked</span>
                    </div>
                    <div className="flex aspect-square max-h-[340px] w-full items-center justify-center p-2">
                      <img
                        src={prediction.heatmap}
                        alt="Class activation map attention visualization"
                        className="h-full w-full object-contain"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {prefs.showResearchNotice && (
              <Notice>
                The heatmap shows which regions influenced the prediction most. It is not a lesion outline or a measurement.
              </Notice>
            )}

            {/* Held-Out Test Sample Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-muted-foreground">
                  Test samples the model never trained on
                </p>
                <span className="text-[11px] text-muted-foreground">{card.samples.length} samples</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {card.samples.map((sample) => (
                  <button
                    key={sample.file}
                    type="button"
                    onClick={() => runSample(sample.file, sample.label)}
                    title={`Ground truth: ${classNames[sample.label]}`}
                    className={`group w-[78px] overflow-hidden rounded-xl border bg-surface text-left transition hover:-translate-y-0.5 hover:shadow-md ${
                      selection?.name === sample.file
                        ? "border-primary ring-2 ring-primary/40"
                        : "border-border"
                    }`}
                  >
                    <img
                      src={sampleUrl(modelId, sample.file)}
                      alt={classNames[sample.label]}
                      className="h-[68px] w-full object-cover"
                    />
                    <span className="block truncate px-1.5 py-1 text-[10px] font-medium text-foreground/80">
                      {classNames[sample.label]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Classification Result, Probabilities & Save to Record */}
          <div className="space-y-5 xl:col-span-5">
            {runError && <Notice tone="critical">{runError}</Notice>}

            {!prediction && !runError && (
              <div className="flex min-h-[290px] flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/25 p-8 text-center">
                <Info className="mb-2.5 h-7 w-7 text-primary/60" />
                <p className="font-display text-base font-bold text-foreground">
                  {running ? "Reading the image..." : "No image yet"}
                </p>
                <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                  Upload one, or pick a test sample on the left. The prediction, class probabilities and heatmap appear here.
                </p>
              </div>
            )}

            {prediction && top && topStats && (
              <>
                {/* Top Prediction Card */}
                <div className="rounded-2xl border border-tint-line bg-gradient-to-br from-tint to-field p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">
                        Prediction
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-extrabold text-foreground">{top.name}</h3>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-2xl font-extrabold tabular-nums eir-text-gradient">
                        {percent(top.probability)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">confidence</p>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                    {card.classes[prediction.predicted].description}
                  </p>

                  {selection?.trueLabel !== null && selection?.trueLabel !== undefined && (
                    <div
                      className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                        selection.trueLabel === prediction.predicted
                          ? "bg-calm-soft text-calm-ink"
                          : "bg-critical-soft text-critical-ink"
                      }`}
                    >
                      {selection.trueLabel === prediction.predicted ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      Test-set ground truth: {classNames[selection.trueLabel]}
                    </div>
                  )}
                </div>

                {top.probability < LOW_CONFIDENCE && (
                  <Notice tone="attention">
                    <strong>Low confidence.</strong> The probability is split across several classes, so treat this result as inconclusive.
                  </Notice>
                )}

                {/* Class Probability Distribution */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-muted-foreground">
                    All classes
                  </h4>
                  <ul className="space-y-2.5">
                    {ranked.map((entry, idx) => (
                      <li key={entry.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className={idx === 0 ? "font-bold text-foreground" : "font-medium text-foreground/80"}>
                            {entry.name}
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {percent(entry.probability)}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              idx === 0
                                ? "bg-gradient-to-r from-brand-from to-brand-to"
                                : "bg-tint-line"
                            }`}
                            style={{ width: `${Math.max(0.6, entry.probability * 100)}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Test-Set Context for Predicted Class */}
                <p className="flex items-start gap-2 rounded-xl bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    Test-set evaluation context (distinct from this image&apos;s confidence): {percent(topStats.precision, 0)} precision and {percent(topStats.recall, 0)} recall for &ldquo;{top.name}&rdquo; across {topStats.support} held-out test cases.
                  </span>
                </p>

                {/* Save to Patient Record + Printable Clinical Summary */}
                {selection && (
                  <div className="space-y-2.5">
                    <SaveAnalysis
                      resultKey={selection.imageUrl}
                      build={async () => ({
                        kind: "vision",
                        model: modelId,
                        result: prediction,
                        thumbnail: await makeThumbnail(selection.imageUrl),
                      })}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        openReport(
                          buildImagingReport({
                            card,
                            prediction,
                            imageUrl: selection.imageUrl,
                            imageName: selection.name,
                            clinicianName: profile.name,
                          }),
                        )
                      }
                      className="flex w-full items-center justify-center gap-2 eir-outline-btn rounded-xl px-4 py-2 text-xs font-semibold text-foreground"
                    >
                      <Printer className="h-3.5 w-3.5 text-primary" />
                      Open printable report
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MODEL EVALUATION & CONFUSION MATRIX */}
      {activeTab === "metrics" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Accuracy", value: percent(card.metrics.accuracy) },
                { label: "Balanced Acc.", value: percent(card.metrics.balancedAccuracy) },
                { label: "Macro F1", value: percent(card.metrics.macroF1) },
                { label: "ROC AUC", value: card.metrics.auc.toFixed(3) },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-border bg-muted/35 p-3 text-center">
                  <p className="text-[11px] font-medium text-muted-foreground">{m.label}</p>
                  <p className="mt-1 font-display text-lg font-extrabold tabular-nums text-foreground">{m.value}</p>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Class</th>
                    <th className="px-3 py-2 text-right font-semibold">Precision</th>
                    <th className="px-3 py-2 text-right font-semibold">Recall</th>
                    <th className="px-3 py-2 text-right font-semibold">F1</th>
                    <th className="px-3 py-2 text-right font-semibold">Support</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {card.metrics.perClass.map((row) => (
                    <tr key={row.name}>
                      <td className="px-3 py-2 font-medium text-foreground">{row.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{percent(row.precision)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{percent(row.recall)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{percent(row.f1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{row.support}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
              <dt className="font-semibold text-muted-foreground">Architecture</dt>
              <dd className="text-foreground">
                {card.architecture} ({(card.parameters / 1e6).toFixed(2)}M params · {(card.onnxBytes / 1e6).toFixed(1)} MB ONNX)
              </dd>
              <dt className="font-semibold text-muted-foreground">Dataset Splits</dt>
              <dd className="text-foreground">
                {card.dataset.splits.train.toLocaleString()} train / {card.dataset.splits.val.toLocaleString()} val / {card.dataset.splits.test.toLocaleString()} test
              </dd>
              <dt className="font-semibold text-muted-foreground">Provenance</dt>
              <dd className="text-foreground">
                <a href={card.dataset.url} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                  {card.dataset.name}
                </a>{" "}
                ({card.dataset.license}). {card.dataset.citation}.
              </dd>
            </dl>
          </div>

          <div className="space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-foreground">Held-Out Test Confusion Matrix</h3>
              <Link to="/models" className="text-xs font-semibold text-primary hover:underline">
                Full Model Registry →
              </Link>
            </div>
            <div className="rounded-2xl border border-border bg-muted/20 p-4">
              <ConfusionMatrix matrix={card.metrics.confusionMatrix} classes={classNames} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INTENDED USE & KNOWN LIMITS */}
      {activeTab === "guidance" && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-tint-line bg-tint p-5">
            <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold text-foreground">
              <CheckCircle2 className="h-4 w-4 text-calm-ink" /> Intended Research Use
            </h3>
            <ul className="list-disc space-y-2 pl-5 text-xs leading-relaxed text-foreground/85">
              {useFor.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-attention-line bg-attention-soft p-5">
            <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold text-foreground">
              <ShieldAlert className="h-4 w-4 text-attention-ink" /> Known Limitations
            </h3>
            <ul className="list-disc space-y-2 pl-5 text-xs leading-relaxed text-foreground/85">
              {limits.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* TAB 4: SAVED HISTORY FOR THIS MODALITY */}
      {activeTab === "history" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <History className="h-4 w-4 text-primary" /> Saved {card.title} results
            </p>
            <Link to={`/history?model=${modelId}`} className="text-xs font-semibold text-primary hover:underline">
              Open full archive →
            </Link>
          </div>
          <AnalysisList
            analyses={recentHistory ?? []}
            showPatient
            empty={`No saved ${card.title.toLowerCase()} analyses yet. Run an image in the Analysis tab and press Save.`}
          />
        </div>
      )}
    </div>
  )
}
