import { useState, type FormEvent, type ReactNode } from "react"
import { Loader2, Search, X } from "lucide-react"

import { Notice } from "@/components/eir/Notice"
import { Input } from "@/components/ui/input"
import { errorMessage } from "@/lib/api"
import type { ServerAccess } from "@/lib/connectionsApi"

type Props<Result> = {
  title: string
  storageKey: string
  placeholder: string
  search: (access: ServerAccess) => Promise<Result[]>
  children: (results: Result[], access: ServerAccess) => ReactNode
  onClose: () => void
}

/** Address, token and name search for a remote server. Only the address is remembered. */
export function ServerSearch<Result>({ title, storageKey, placeholder, search, children, onClose }: Props<Result>) {
  const [access, setAccess] = useState<ServerAccess>(() => ({
    url: localStorage.getItem(storageKey) ?? "",
    token: "",
    name: "",
  }))
  const [results, setResults] = useState<Result[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setResults(null)
    try {
      setResults(await search(access))
      localStorage.setItem(storageKey, access.url)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const field = (key: keyof ServerAccess, label: string, extra: object = {}) => (
    <Input
      aria-label={label}
      placeholder={label}
      value={access[key]}
      onChange={(e) => setAccess({ ...access, [key]: e.target.value })}
      className="rounded-xl bg-field text-xs"
      {...extra}
    />
  )

  return (
    <div className="space-y-3 rounded-2xl border border-tint-line bg-tint/40 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-sm font-bold text-foreground">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="sm:col-span-2">{field("url", placeholder, { required: true })}</div>
        {field("name", "Patient name (optional)")}
        {field("token", "Access token (if required)", { type: "password", autoComplete: "off" })}
        <button
          type="submit"
          disabled={busy}
          className="eir-gradient-btn inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-60 sm:col-span-2"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          Search
        </button>
      </form>
      {error && <Notice tone="critical">{error}</Notice>}
      {results?.length === 0 && <p className="text-xs text-muted-foreground">Nothing matched.</p>}
      {results && results.length > 0 && <div className="max-h-72 space-y-1.5 overflow-y-auto">{children(results, access)}</div>}
    </div>
  )
}
