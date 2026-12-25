import { useEffect, useState } from "react"
import { Radio } from "lucide-react"

import { Notice } from "@/components/eir/Notice"
import { StatusBadge } from "@/components/eir/StatusBadge"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { errorMessage } from "@/lib/api"
import { fetchMonitor, setMonitor, type MonitorState } from "@/lib/connectionsApi"

/** Vital signs a bedside monitor or interface engine sends as HL7 v2 over MLLP. */
export function MonitorFeed() {
  const [state, setState] = useState<MonitorState | null>(null)
  const [port, setPort] = useState("2575")
  const [network, setNetwork] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchMonitor()
      .then(setState)
      .catch(() => {})
  }, [])

  const listening = state?.listening ?? false

  useEffect(() => {
    if (!listening) return
    const timer = setInterval(() => {
      fetchMonitor()
        .then(setState)
        .catch(() => {})
    }, 2000)
    return () => clearInterval(timer)
  }, [listening])

  const toggle = async () => {
    setError(null)
    try {
      setState(await setMonitor(listening ? { listen: false } : { listen: true, port: Number(port), network }))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <section className="eir-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-foreground">Bedside monitor feed</h3>
          <p className="text-xs text-muted-foreground">Receives HL7 v2 observation messages (MLLP)</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {listening ? (
            <StatusBadge tone="normal" dot>
              Listening on port {state?.port}
              {state?.network ? ", open to the network" : ", this computer only"}
            </StatusBadge>
          ) : (
            <>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Port
                <Input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" className="w-20 rounded-lg bg-field text-xs" />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={network} onCheckedChange={setNetwork} />
                Accept from the network
              </label>
            </>
          )}
          <button
            type="button"
            onClick={toggle}
            className="eir-outline-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
          >
            <Radio className="h-3.5 w-3.5 text-primary" />
            {listening ? "Stop" : "Listen"}
          </button>
        </div>
      </div>

      {network && !listening && (
        <Notice tone="attention">
          HL7 has no password. Anything on your network will be able to send messages to this computer, so only use a trusted clinical network.
        </Notice>
      )}
      {error && <Notice tone="critical">{error}</Notice>}

      {state && state.messages.length > 0 ? (
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {state.messages.map((message) => (
            <li key={message.id} className="rounded-xl border border-border bg-surface p-3">
              <p className="text-xs font-bold text-foreground">
                {message.patient || "Unnamed patient"}
                <span className="ml-2 font-normal text-muted-foreground">{new Date(message.receivedAt).toLocaleTimeString()}</span>
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {message.observations.map((item, index) => (
                  <StatusBadge key={index} tone={item.abnormal ? "warning" : "info"}>
                    {item.name}: {item.value} {item.unit}
                  </StatusBadge>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
          {listening ? "Waiting for the first message." : "Not listening."}
        </p>
      )}
    </section>
  )
}
