import { requestBlob, requestJson, sendJson } from "@/lib/api"
import type { PatientFields } from "@/lib/recordsApi"

export type ServerAccess = { url: string; token: string; name: string }

export type RemotePatient = { fields: PatientFields; resource: unknown }

export type Study = { uid: string; patient: string; date: string; description: string; modalities: string }

export type Observation = { name: string; value: string; unit: string; abnormal: boolean }

export type MonitorState = {
  listening: boolean
  port: number | null
  network: boolean
  messages: { id: number; receivedAt: string; patient: string; observations: Observation[] }[]
}

export const searchFhirPatients = (access: ServerAccess) =>
  sendJson<RemotePatient[]>("/api/connect/fhir/patients", "POST", access)

export const searchStudies = (access: ServerAccess) => sendJson<Study[]>("/api/connect/dicom/studies", "POST", access)

export async function fetchStudyImage(access: ServerAccess, study: Study) {
  const blob = await requestBlob("/api/connect/dicom/image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: access.url, token: access.token, study: study.uid }),
  })
  return new File([blob], `${study.patient}.dcm`, { type: "application/dicom" })
}

export const fetchMonitor = () => requestJson<MonitorState>("/api/connect/monitor")

export const setMonitor = (settings: { listen: boolean; port?: number; network?: boolean }) =>
  sendJson<MonitorState>("/api/connect/monitor", "POST", settings)
