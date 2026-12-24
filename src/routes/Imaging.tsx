import { useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import {
  Brain,
  ClipboardList,
  Database,
  Droplets,
  Layers,
  ScanSearch,
  Sparkles,
  Stethoscope,
  Waves,
} from "lucide-react"

import { PageHero } from "@/components/eir/PageHero"
import ClassifierWorkbench from "@/components/vision/ClassifierWorkbench"
import { fetchStats } from "@/lib/recordsApi"
import { fetchModels, percent, type ModelCard } from "@/lib/visionApi"

type ModalityKey = "brain" | "pneumonia" | "breast" | "blood" | "skin"

type ModalityConfig = {
  id: ModalityKey
  title: string
  modalityLabel: string
  image: string
  icon: typeof Brain
  useFor: string[]
  limits: string[]
}

const MODALITIES: ModalityConfig[] = [
  {
    id: "brain",
    title: "Brain MRI",
    modalityLabel: "MRI slice",
    image: "/assets/eir/modality-mri.webp",
    icon: Brain,
    useFor: [
      "Sorting individual contrast-enhanced MRI slices into glioma, meningioma, pituitary tumour, or no tumour.",
      "Inspecting CAM attention attribution to check whether the model attends to the lesion, sella, or meninges.",
    ],
    limits: [
      "Operates on a single 2D slice, not a 3D volume. 'No tumour' only applies to what is visible on that slice.",
      "Does not perform segmentation, volumetric sizing, grading, or enhancement characterization.",
      "Glioma recall on the separately collected test folder is substantially lower than validation accuracy; do not use a negative call to rule out glioma.",
    ],
  },
  {
    id: "pneumonia",
    title: "Chest X-ray",
    modalityLabel: "Radiograph",
    image: "/assets/eir/modality-xray.webp",
    icon: Stethoscope,
    useFor: [
      "Second-reader screening of frontal paediatric chest radiographs for pneumonia vs normal.",
      "Checking CAM attention over lung fields to verify the model is not reacting to labels or tubes.",
    ],
    limits: [
      "Trained on children aged 1 to 5 from a single hospital in Guangzhou; adult films are out-of-distribution.",
      "Does not differentiate bacterial from viral pneumonia or detect effusion, pneumothorax, or lines.",
      "Source images are 128 px, so fine interstitial detail is lost prior to inference.",
    ],
  },
  {
    id: "breast",
    title: "Breast Ultrasound",
    modalityLabel: "Ultrasound frame",
    image: "/assets/eir/modality-ultrasound.webp",
    icon: Waves,
    useFor: [
      "Flagging single breast ultrasound frames with malignant appearance for secondary clinician review.",
      "Comparing CAM attention attribution against the visible lesion region.",
    ],
    limits: [
      "Source dataset contains 780 images from a single centre, resulting in a small test set with wider metric variance.",
      "Normal and benign images are combined into a single class; no BI-RADS category is produced.",
      "Histopathology/biopsy, not this prototype classifier, determines malignancy.",
    ],
  },
  {
    id: "blood",
    title: "Blood Cell",
    modalityLabel: "Microscopy",
    image: "/assets/eir/modality-blood.webp",
    icon: Droplets,
    useFor: [
      "Classifying single-cell crops from stained peripheral blood smears across eight leukocyte/erythroblast classes.",
      "Spot-checking manual differentials, especially immature granulocytes and erythroblasts.",
    ],
    limits: [
      "Expects one centred single cell per image; whole-field smear photos will produce unreliable outputs.",
      "Trained on healthy donors without infection or haematological malignancy (no blasts or atypical lymphocytes).",
      "Source images are 28 px, limiting fine nuclear chromatin resolution.",
    ],
  },
  {
    id: "skin",
    title: "Skin Lesion",
    modalityLabel: "Dermoscopy",
    image: "/assets/eir/modality-skin.webp",
    icon: ScanSearch,
    useFor: [
      "Triaging dermatoscopic skin lesion images across the seven HAM10000 diagnostic categories.",
      "Surfacing meaningful probability mass on melanoma or basal cell carcinoma even when another class ranks first.",
    ],
    limits: [
      "Dermatoscopy only. Smartphone photos and clinical close-ups are out-of-distribution.",
      "Roughly two-thirds of training images are benign nevi, and lighter skin phototypes dominate HAM10000.",
      "Review per-class melanoma recall in Performance & Matrix before relying on a negative result. Source resolution is 64 px.",
    ],
  },
]

const VALID_IDS = new Set<string>(MODALITIES.map((m) => m.id))

export default function Imaging({ initialModality }: { initialModality?: ModalityKey }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const paramModality = searchParams.get("modality")
  const resolved: ModalityKey =
    paramModality && VALID_IDS.has(paramModality)
      ? (paramModality as ModalityKey)
      : initialModality ?? "brain"

  const [selected, setSelected] = useState<ModalityKey>(resolved)
  const [cards, setCards] = useState<Record<string, ModelCard>>({})
  const [savedImagingCount, setSavedImagingCount] = useState<number | null>(null)

  useEffect(() => {
    setSelected(resolved)
  }, [resolved])

  useEffect(() => {
    fetchModels()
      .then((list) => setCards(Object.fromEntries(list.map((m) => [m.id, m]))))
      .catch(() => {})

    fetchStats()
      .then((s) => {
        const visionCount = s.byModel
          .filter((m) => VALID_IDS.has(m.model))
          .reduce((sum, m) => sum + m.count, 0)
        setSavedImagingCount(visionCount)
      })
      .catch(() => {})
  }, [])

  const cardList = useMemo(() => Object.values(cards), [cards])
  const totalTestImages = useMemo(
    () => cardList.reduce((sum, m) => sum + m.dataset.splits.test, 0),
    [cardList],
  )
  const meanAuc = useMemo(() => {
    if (cardList.length === 0) return null
    return (cardList.reduce((sum, m) => sum + m.metrics.auc, 0) / cardList.length).toFixed(3)
  }, [cardList])

  const activeConfig = MODALITIES.find((m) => m.id === selected) ?? MODALITIES[0]

  const selectModality = (id: ModalityKey) => {
    setSelected(id)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set("modality", id)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHero
        title="Medical"
        accentTitle="Imaging"
        description="Classify MRI, X-ray, ultrasound, microscopy and dermoscopy images, with a heatmap of where the model looked."
        image="/assets/eir/hero-imaging.webp"
        stats={[
          { icon: Layers, label: "Scan types", value: cardList.length || null, to: "/models" },
          { icon: Sparkles, label: "Mean test AUC", value: meanAuc, to: "/models" },
          { icon: Database, label: "Held-out test images", value: totalTestImages > 0 ? totalTestImages.toLocaleString() : null },
          { icon: ClipboardList, label: "Saved cases", value: savedImagingCount, to: "/history" },
        ]}
      />

      <section aria-label="Scan types" className="grid grid-cols-2 gap-3.5 md:grid-cols-3 lg:grid-cols-5">
        {MODALITIES.map((mod) => {
          const Icon = mod.icon
          const modelCard = cards[mod.id]
          const isActive = selected === mod.id
          return (
            <button
              key={mod.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => selectModality(mod.id)}
              className={`group relative flex h-[132px] flex-col justify-end overflow-hidden rounded-2xl bg-[#0B0F24] p-3.5 text-left text-white transition duration-200 ${
                isActive
                  ? "ring-[3px] ring-brand-to ring-offset-2 ring-offset-background"
                  : "ring-1 ring-black/5 hover:-translate-y-0.5"
              }`}
            >
              <img
                src={mod.image}
                alt=""
                className={`absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105 ${isActive ? "" : "opacity-80"}`}
              />
              <span className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,15,36,0.05)_20%,rgba(17,20,66,0.92)_100%)]" />
              {modelCard && (
                <span className="absolute right-2.5 top-2.5 rounded-full bg-[#141A44]/75 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#D9D4FF] backdrop-blur-sm">
                  {percent(modelCard.metrics.accuracy)}
                </span>
              )}
              <span className="relative flex items-center gap-1.5 font-display text-sm font-bold">
                <Icon className="h-4 w-4 shrink-0 text-[#C7C9FF]" />
                {mod.title}
              </span>
              <span className="relative mt-0.5 text-[11.5px] text-[#CBD3FF]">{mod.modalityLabel}</span>
            </button>
          )
        })}
      </section>

      {/* Reusable Classifier Workbench for Selected Modality */}
      <ClassifierWorkbench
        key={activeConfig.id}
        modelId={activeConfig.id}
        useFor={activeConfig.useFor}
        limits={activeConfig.limits}
      />
    </div>
  )
}
