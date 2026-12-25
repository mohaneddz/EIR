import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { Check, Printer, TriangleAlert, X } from "lucide-react"

import { useEir } from "@/context/EirContext"
import { errorMessage } from "@/lib/api"
import { withDraft, type PrintableReport } from "@/lib/reportExport"
import { draftSummary } from "@/lib/signalApi"

type ConfirmRequest = { title: string; description: string; confirmLabel: string }
type Toast = { id: number; message: string }

type WorkspaceUi = {
  confirm: (request: ConfirmRequest) => Promise<boolean>
  notify: (message: string) => void
  openReport: (report: PrintableReport) => void
}

const WorkspaceUiContext = createContext<WorkspaceUi | null>(null)

export function WorkspaceUiProvider({ children }: { children: ReactNode }) {
  const { prefs, server } = useEir()
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  const [report, setReport] = useState<PrintableReport | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const answer = useRef<((accepted: boolean) => void) | null>(null)
  const reportFrame = useRef<HTMLIFrameElement>(null)
  const nextToastId = useRef(0)

  const confirm = useCallback(
    (next: ConfirmRequest) =>
      new Promise<boolean>((resolve) => {
        answer.current = resolve
        setRequest(next)
      }),
    [],
  )

  const settle = (accepted: boolean) => {
    answer.current?.(accepted)
    answer.current = null
    setRequest(null)
  }

  const notify = useCallback(
    (message: string) => {
      if (!prefs.notifyCompleted) return
      const id = nextToastId.current++
      setToasts((prev) => [...prev, { id, message }])
      setTimeout(() => setToasts((prev) => prev.filter((toast) => toast.id !== id)), 3600)
    },
    [prefs.notifyCompleted],
  )

  const openReport = useCallback((next: PrintableReport) => {
    setDraftNote(null)
    setReport(next)
  }, [])

  const addDraft = async (source: PrintableReport) => {
    setDrafting(true)
    setDraftNote(null)
    try {
      const draft = await draftSummary(source.findings)
      // The dialog may have been closed or replaced while the draft was on its way.
      setReport((current) => (current === source ? { ...withDraft(source, draft), findings: "" } : current))
    } catch (err) {
      setDraftNote(errorMessage(err))
    }
    setDrafting(false)
  }

  const value = useMemo(() => ({ confirm, notify, openReport }), [confirm, notify, openReport])

  return (
    <WorkspaceUiContext.Provider value={value}>
      {children}

      <Dialog.Root open={request !== null} onOpenChange={(open) => !open && settle(false)}>
        <Dialog.Portal>
          <Dialog.Overlay className="eir-overlay fixed inset-0 z-50" />
          <Dialog.Content className="eir-dialog fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-popover p-6 shadow-2xl">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-critical-soft text-critical-ink">
                <TriangleAlert className="h-5 w-5" />
              </span>
              <div className="space-y-1.5">
                <Dialog.Title className="font-display text-base font-bold text-foreground">{request?.title}</Dialog.Title>
                <Dialog.Description className="text-[13px] leading-relaxed text-muted-foreground">
                  {request?.description}
                </Dialog.Description>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => settle(false)} className="eir-outline-btn rounded-xl px-4 py-2 text-xs font-semibold">
                Keep it
              </button>
              <button
                type="button"
                onClick={() => settle(true)}
                className="rounded-xl bg-critical-ink px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 dark:bg-critical dark:text-[#1B0A26]"
              >
                {request?.confirmLabel}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={report !== null} onOpenChange={(open) => !open && setReport(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="eir-overlay fixed inset-0 z-50" />
          <Dialog.Content
            aria-describedby={undefined}
            className="eir-dialog fixed left-1/2 top-1/2 z-50 flex h-[min(860px,92vh)] w-[min(900px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
              <Dialog.Title className="truncate font-display text-sm font-bold text-foreground">{report?.title}</Dialog.Title>
              <div className="flex items-center gap-2">
                {server.chatEnabled && report?.findings && (
                  <button
                    type="button"
                    onClick={() => addDraft(report)}
                    disabled={drafting}
                    title="Sends the model results, without name, record number or notes, to Groq"
                    className="eir-outline-btn rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {drafting ? "Drafting..." : "Draft summary with Groq"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => reportFrame.current?.contentWindow?.print()}
                  className="eir-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Printer className="h-3.5 w-3.5" /> Print or save as PDF
                </button>
                <Dialog.Close className="rounded-lg p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground" aria-label="Close report">
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
            </div>
            {draftNote && <p className="px-5 py-2 text-xs text-critical-ink">{draftNote}</p>}
            <iframe ref={reportFrame} title={report?.title} sandbox="allow-same-origin allow-modals" srcDoc={report?.html} className="w-full flex-1 bg-white" />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div aria-live="polite" className="pointer-events-none fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="eir-rise flex items-center gap-2.5 rounded-xl border border-calm-line bg-popover px-4 py-3 text-[13px] font-medium text-foreground shadow-xl"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-calm-soft text-calm-ink">
              <Check className="h-3 w-3" />
            </span>
            {toast.message}
          </div>
        ))}
      </div>
    </WorkspaceUiContext.Provider>
  )
}

export function useWorkspaceUi() {
  const ui = useContext(WorkspaceUiContext)
  if (!ui) throw new Error("useWorkspaceUi must be used inside WorkspaceUiProvider")
  return ui
}
