import { requestJson, sendJson } from "@/lib/api"

export type SignalSample = { time: number } & Record<string, number>

export type EcgVitals = {
  heartRate: number | null
  rrStdMs: number | null
  rrMeanMs: number | null
  beatCount: number
}

export type EegMetrics = {
  alphaBetaRatio: number
  thetaRelative: number
  deltaRelative: number
  waveVariability: number
  bandRelative: Record<"delta" | "theta" | "alpha" | "beta" | "gamma", number>
}

export type EcgWindow = {
  fs: number
  duration: number
  leads: string[]
  samples: SignalSample[]
  vitals: EcgVitals
}

export type EegWindow = {
  fs: number
  duration: number
  channels: string[]
  samples: SignalSample[]
  metrics: EegMetrics
}

export type EcgParams = {
  duration?: number
  fs?: number
  hr?: number
  hrv?: number
  seed?: number
}

export type EegParams = {
  duration?: number
  fs?: number
  seed?: number
}

export type ChatTurn = { role: "user" | "assistant"; content: string }

function toQuery(params?: Record<string, number | undefined>) {
  if (!params) return ""
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && !Number.isNaN(value)) search.set(key, String(value))
  }
  const str = search.toString()
  return str ? `?${str}` : ""
}

export const fetchEcg = (signal?: AbortSignal, params?: EcgParams) =>
  requestJson<EcgWindow>(`/api/ecg${toQuery(params)}`, { signal })

export const fetchEeg = (signal?: AbortSignal, params?: EegParams) =>
  requestJson<EegWindow>(`/api/eeg${toQuery(params)}`, { signal })

export type ChannelKind = "ecg" | "eeg"

export type ChannelMeasurement = {
  ecg: EcgVitals
  eeg: EegMetrics["bandRelative"] | null
}

export type Recording = {
  channels: string[]
  units: string[]
  fs: number
  start: number
  duration: number
  hiddenChannels: number
  kinds: Record<string, ChannelKind | null>
  measurements: Record<string, ChannelMeasurement>
  samples: SignalSample[]
}

/** One ten-second window of an EDF or WFDB recording. */
export function readRecording(files: File[], start: number) {
  const form = new FormData()
  files.forEach((file) => form.append("files", file))
  form.append("start", String(start))
  return requestJson<Recording>("/api/signals/read", { method: "POST", body: form })
}

export const draftSummary = async (findings: string) =>
  (await sendJson<{ draft: string }>("/api/reports/draft", "POST", { findings })).draft

export const fetchHealth = () => requestJson<{ status: string; chat: boolean; settingsFile: string }>("/api/health")

export const sendChat = async (messages: ChatTurn[], addedFeatures: string[]) =>
  (await sendJson<{ reply: string }>("/api/chat", "POST", { messages, addedFeatures })).reply
