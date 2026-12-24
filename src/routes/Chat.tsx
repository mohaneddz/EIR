import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import ReactMarkdown from "react-markdown"
import {
  Check,
  Copy,
  FileText,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Send,
  Sparkles,
  Stethoscope,
  UserRound,
} from "lucide-react"

import { EirLogo } from "@/components/eir/EirLogo"
import { Notice } from "@/components/eir/Notice"
import { StatusBadge } from "@/components/eir/StatusBadge"
import { useEir } from "@/context/EirContext"
import { getCookie } from "@/lib/cookies"
import { ageOf, formatDate, listAnalyses, listPatients, type Analysis, type Patient } from "@/lib/recordsApi"
import { fetchHealth, sendChat } from "@/lib/signalApi"

type Message = {
  id: string
  role: "user" | "assistant"
  content: string
  timestamp: string
  failed?: boolean
}

const STORAGE_KEY = "eir_assistant_messages_v1"

const SUGGESTED_PROMPTS = [
  {
    title: "Clinical Question",
    description: "Review differential considerations or diagnostic criteria.",
    prompt: "What clinical factors help distinguish atrial fibrillation from multifocal atrial tachycardia on ECG?",
    icon: Stethoscope,
  },
  {
    title: "Interpret Results",
    description: "Discuss how to read an imaging classification or CAM heatmap.",
    prompt: "How should I interpret a Brain MRI classifier prediction together with its CAM attention heatmap and known glioma recall limits?",
    icon: Layers,
  },
  {
    title: "Risk Explanation",
    description: "Understand log-odds risk drivers and calibration.",
    prompt: "Explain how to communicate a logistic regression cardiovascular risk probability and log-odds feature contributions carefully to a patient.",
    icon: Sparkles,
  },
  {
    title: "Report Structure",
    description: "Draft a concise clinical summary note template.",
    prompt: "Help me structure a concise clinical summary note for a patient after multi-modal AI imaging and cardiovascular risk screening.",
    icon: FileText,
  },
]

const FOLLOWUP_PROMPTS = [
  "Summarize the key findings from the attached patient context.",
  "What limitations or confounders should I keep in mind?",
  "What standard clinical confirmatory workup is typically considered?",
  "Draft a concise, non-diagnostic clinical summary note.",
]

function loadSavedMessages(): Message[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw)
    // Graceful migration from legacy cookie if present
    const legacy = getCookie("chatMessages")
    if (legacy) {
      const parsed = JSON.parse(legacy) as { role: "user" | "assistant"; content: string; failed?: boolean }[]
      return parsed.map((m, i) => ({
        id: `migrated-${i}`,
        role: m.role,
        content: m.content,
        timestamp: "",
        failed: m.failed,
      }))
    }
  } catch {
    // ignore
  }
  return []
}

export default function Chat() {
  const { server } = useEir()
  const [searchParams] = useSearchParams()
  const [messages, setMessages] = useState<Message[]>(loadSavedMessages)
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [chatStatus, setChatStatus] = useState<"checking" | "ready" | "noKey" | "offline">("checking")
  const [showContext, setShowContext] = useState(true)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Optional real patient & saved analysis context
  const [patients, setPatients] = useState<Patient[]>([])
  const [patientId, setPatientId] = useState<string>(() => searchParams.get("patient") ?? "")
  const [patientAnalyses, setPatientAnalyses] = useState<Analysis[]>([])
  const [attachedIds, setAttachedIds] = useState<number[]>([])

  const bottomRef = useRef<HTMLDivElement>(null)
  const requestedPrompt = searchParams.get("prompt")
  const requestedPatient = searchParams.get("patient")

  useEffect(() => {
    if (requestedPrompt) setInput(requestedPrompt)
  }, [requestedPrompt])

  useEffect(() => {
    if (requestedPatient) setPatientId(requestedPatient)
  }, [requestedPatient])

  useEffect(() => {
    fetchHealth()
      .then((h) => setChatStatus(h.chat ? "ready" : "noKey"))
      .catch(() => setChatStatus("offline"))

    listPatients()
      .then(setPatients)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!patientId) {
      setPatientAnalyses([])
      setAttachedIds([])
      return
    }
    listAnalyses({ patient: Number(patientId), limit: 10 })
      .then((list) => {
        setPatientAnalyses(list)
        setAttachedIds(list.slice(0, 3).map((a) => a.id))
      })
      .catch(() => setPatientAnalyses([]))
  }, [patientId])

  useEffect(() => {
    if (messages.length > 0) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [messages, loading])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40)))
    } catch {
      // ignore
    }
  }, [messages])

  const selectedPatient = useMemo(
    () => patients.find((p) => String(p.id) === patientId) ?? null,
    [patients, patientId],
  )

  const contextStrings = useMemo(() => {
    const ctx: string[] = []
    if (selectedPatient) {
      const age = ageOf(selectedPatient)
      ctx.push(
        `Patient context: ${selectedPatient.name}${age ? `, ${age}y` : ""}${selectedPatient.sex ? `, ${selectedPatient.sex}` : ""}${
          selectedPatient.notes ? `. Notes: ${selectedPatient.notes.slice(0, 240)}` : ""
        }`,
      )
    }
    patientAnalyses
      .filter((a) => attachedIds.includes(a.id))
      .forEach((a) => {
        ctx.push(`${a.title}: ${a.summary}${a.flagged ? " (flagged for review)" : ""}`)
      })
    return ctx
  }, [selectedPatient, patientAnalyses, attachedIds])

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim()
    if (!text || loading || chatStatus !== "ready") return

    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    const userMessage: Message = { id: `u-${Date.now()}`, role: "user", content: text, timestamp: now }
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    if (!overrideText) setInput("")
    setLoading(true)

    try {
      const history = nextMessages
        .filter((m) => !m.failed)
        .map(({ role, content }) => ({ role, content }))

      const reply = await sendChat(history, contextStrings)
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: reply,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ])
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `Could not complete request: ${err instanceof Error ? err.message : "unknown error"}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          failed: true,
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  const copyText = (id: string, content: string) => {
    navigator.clipboard
      .writeText(content)
      .then(() => {
        setCopiedId(id)
        setTimeout(() => setCopiedId(null), 1800)
      })
      .catch(() => {})
  }

  const toggleAttached = (id: number) => {
    setAttachedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  return (
    <div className="flex flex-col gap-5">

      {(chatStatus === "noKey" || chatStatus === "offline") && (
        <Notice tone="attention">
          {chatStatus === "noKey"
            ? `The assistant needs a Groq API key. Add a line GROQ_API_KEY=your-key to ${server.settingsFile}, then restart EIR.`
            : "The EIR server is not reachable, so the assistant is offline."}
        </Notice>
      )}

      {/* Main Conversational Workspace + Optional Context Sidebar */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div
          className={`eir-card flex h-[calc(100vh-7rem)] min-h-[520px] flex-col overflow-hidden ${
            showContext ? "xl:col-span-8" : "xl:col-span-12"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
            <div className="flex items-center gap-3">
              <EirLogo size={28} showWordmark={false} />
              <div>
                <h1 className="font-display text-base font-extrabold leading-tight text-foreground">EIR Assistant</h1>
                <p className="text-[11.5px] text-muted-foreground">Messages go to Groq. Everything else stays on this computer.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge
                tone={chatStatus === "ready" ? "normal" : chatStatus === "checking" ? "info" : "warning"}
                dot
              >
                {chatStatus === "ready"
                  ? "Ready"
                  : chatStatus === "checking"
                    ? "Checking..."
                    : chatStatus === "noKey"
                      ? "Needs a Groq key"
                      : "Server Offline"}
              </StatusBadge>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  className="inline-flex items-center gap-1.5 eir-outline-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-muted-foreground"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> New Chat
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowContext((v) => !v)}
                className="inline-flex items-center gap-1.5 eir-outline-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-foreground"
              >
                {showContext ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
                Context
              </button>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
            {messages.length === 0 ? (
              <div className="space-y-6">
                {/* Illustrated Welcome Banner */}
                <div className="relative overflow-hidden rounded-2xl bg-[#0B0F24] p-6 text-white">
                  <img
                    src="/assets/eir/card-assistant-wave.webp"
                    alt=""
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(95deg, rgba(11,15,36,0.92) 0%, rgba(20,27,74,0.72) 55%, rgba(43,49,168,0.28) 100%)",
                    }}
                  />
                  <div className="relative z-10 max-w-lg space-y-2">
                    <h2 className="font-display text-2xl font-extrabold text-white">What do you want to work through?</h2>
                    <p className="text-xs leading-relaxed text-[#CBD3FF]">
                      Ask a clinical question, or link a patient so EIR can use their notes and saved results.
                    </p>
                  </div>
                </div>

                {/* Suggested Prompt Cards */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Start with one of these
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {SUGGESTED_PROMPTS.map((item) => {
                      const Icon = item.icon
                      return (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => {
                            if (chatStatus === "ready") {
                              sendMessage(item.prompt)
                            } else {
                              setInput(item.prompt)
                            }
                          }}
                          className="group flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-primary/50 hover:bg-tint"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-display text-sm font-bold text-foreground group-hover:text-primary">
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "assistant" && (
                    <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-tint-line bg-surface shadow-2xs">
                      <EirLogo size={20} showWordmark={false} />
                    </div>
                  )}

                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-xs ${
                      msg.role === "user"
                        ? "eir-nav-active rounded-tr-sm"
                        : msg.failed
                          ? "border border-critical-line bg-critical-soft text-critical-ink"
                          : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    {msg.role === "assistant" ? (
                      <div className="eir-markdown text-sm leading-relaxed">
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    )}

                    <div
                      className={`mt-2 flex items-center justify-between gap-4 text-[10px] ${
                        msg.role === "user" ? "text-white/75" : "text-muted-foreground"
                      }`}
                    >
                      <span>{msg.timestamp}</span>
                      {msg.role === "assistant" && !msg.failed && (
                        <button
                          type="button"
                          onClick={() => copyText(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 font-medium hover:text-primary"
                        >
                          {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedId === msg.id ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-tint-line bg-surface">
                  <EirLogo size={20} showWordmark={false} />
                </div>
                <div className="flex items-center gap-1.5 rounded-2xl border border-border bg-surface px-4 py-3">
                  <span className="h-2 w-2 rounded-full bg-brand-from animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="h-2 w-2 rounded-full bg-brand-to animate-bounce" style={{ animationDelay: "140ms" }} />
                  <span className="h-2 w-2 rounded-full bg-calm animate-bounce" style={{ animationDelay: "280ms" }} />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Composer */}
          <div className="border-t border-border/80 bg-surface p-3.5 backdrop-blur-sm sm:px-5">
            {contextStrings.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-primary">
                <Sparkles className="h-3 w-3" />
                <span className="font-semibold">
                  Context attached: {selectedPatient?.name}
                  {attachedIds.length > 0 ? ` + ${attachedIds.length} saved analysis${attachedIds.length === 1 ? "" : "es"}` : ""}
                </span>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    sendMessage()
                  }
                }}
                placeholder={
                  chatStatus === "ready"
                    ? "Ask a clinical question, interpret a result, or request guidance..."
                    : "Add a Groq key to chat with EIR..."
                }
                className="flex-1 rounded-xl border border-input bg-surface px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/20"
              />
              <button
                type="button"
                onClick={() => sendMessage()}
                disabled={loading || chatStatus !== "ready" || !input.trim()}
                className="eir-gradient-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-xl disabled:opacity-45"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-[10.5px] text-muted-foreground">
              EIR Assistant supports clinician decision-making and is not a substitute for independent clinical judgement.
            </p>
          </div>
        </div>

        {/* Optional Context Sidebar */}
        {showContext && (
          <aside className="flex flex-col gap-4 xl:col-span-4">
            {/* Patient Context Card */}
            <div className="eir-card p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-display text-sm font-bold text-foreground">
                  <UserRound className="h-4 w-4 text-primary" /> Patient context
                </h3>
                {selectedPatient && <StatusBadge tone="info">Linked</StatusBadge>}
              </div>

              <select
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="w-full rounded-xl border border-input bg-field px-3 py-2 text-xs font-medium text-foreground"
              >
                <option value="">No patient context linked</option>
                {patients.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} {p.mrn ? `· MRN ${p.mrn}` : ""}
                  </option>
                ))}
              </select>

              {selectedPatient && (
                <div className="rounded-xl border border-border/70 bg-muted/40 p-3 text-xs space-y-1">
                  <p className="font-semibold text-foreground">{selectedPatient.name}</p>
                  <p className="text-muted-foreground">
                    {[
                      selectedPatient.mrn ? `MRN ${selectedPatient.mrn}` : null,
                      ageOf(selectedPatient) !== null ? `${ageOf(selectedPatient)} yrs` : null,
                      selectedPatient.sex,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {selectedPatient.notes && (
                    <p className="line-clamp-3 pt-1 text-[11px] text-foreground/80">{selectedPatient.notes}</p>
                  )}
                </div>
              )}

              {/* Attachable Saved Analyses */}
              {selectedPatient && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Attached results ({attachedIds.length})
                  </p>
                  {patientAnalyses.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No saved analyses for this patient yet.</p>
                  ) : (
                    <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                      {patientAnalyses.map((a) => {
                        const checked = attachedIds.includes(a.id)
                        return (
                          <li key={a.id}>
                            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-surface p-2.5 text-xs transition hover:border-primary/40">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAttached(a.id)}
                                className="mt-0.5 accent-primary"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-semibold text-foreground">{a.title}</p>
                                <p className="truncate text-[11px] text-muted-foreground">{a.summary}</p>
                                <p className="text-[10px] text-muted-foreground">{formatDate(a.createdAt)}</p>
                              </div>
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Recommended Follow-ups */}
            <div className="eir-card p-5 space-y-2.5">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-foreground">
                <Sparkles className="h-4 w-4 text-primary" /> Follow-ups
              </h3>
              <div className="space-y-1.5">
                {FOLLOWUP_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      if (chatStatus === "ready") sendMessage(q)
                      else setInput(q)
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface px-3 py-2 text-left text-xs font-medium text-foreground transition hover:border-primary/40 hover:bg-tint"
                  >
                    <span className="line-clamp-2">{q}</span>
                    <Send className="h-3 w-3 shrink-0 text-primary" />
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
