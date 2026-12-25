import { useEffect, useState, type ReactNode } from "react"
import { useLocation } from "react-router-dom"
import { Loader2, RefreshCw } from "lucide-react"

import { EirLogo } from "@/components/eir/EirLogo"
import { useEir } from "@/context/EirContext"
import { isTauri, startServer } from "@/lib/desktop"

const SLOW_START_MS = 45000

/** Pages load their data once on mount, so hold them back until the server has answered. */
export function StartupGate({ children }: { children: ReactNode }) {
  const { server, refreshServer } = useEir()
  const { pathname } = useLocation()
  const [failure, setFailure] = useState<string | null>(null)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (server.everOnline) return
    setSlow(false)
    setFailure(null)
    if (isTauri) startServer().then(refreshServer, (reason) => setFailure(String(reason)))
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS)
    return () => clearTimeout(timer)
  }, [server.everOnline, attempt])

  if (server.everOnline || pathname === "/settings") return children
  if (server.online === null) return null

  const starting = isTauri && !failure && !slow

  return (
    <div className="eir-card mx-auto mt-[10vh] flex max-w-lg flex-col items-center gap-5 px-8 py-12 text-center">
      <EirLogo size={52} showWordmark={false} />
      <div className="space-y-2">
        <h1 className="font-display text-xl font-extrabold text-foreground">
          {starting ? "Starting the EIR server" : "The EIR server is not running"}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {starting
            ? "Loading the imaging and risk models on this machine. This takes a few seconds."
            : failure ?? "Imaging, risk scores, signals and patient records all come from the local server."}
        </p>
      </div>
      {starting ? (
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      ) : (
        <>
          <code className="rounded-xl bg-muted px-4 py-2.5 font-mono text-xs text-foreground">python server/app.py</code>
          <button
            type="button"
            onClick={() => {
              setAttempt((n) => n + 1)
              refreshServer()
            }}
            className="eir-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Try again
          </button>
        </>
      )}
    </div>
  )
}
