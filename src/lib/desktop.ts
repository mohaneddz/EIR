import type { MouseEvent } from "react"
import { invoke } from "@tauri-apps/api/core"
import { openUrl } from "@tauri-apps/plugin-opener"
import { setDesktopPort } from "@/lib/api"

export const isTauri = "__TAURI_INTERNALS__" in window

/** The webview ignores target="_blank", so outside links go to the system browser. */
export function openExternal(event: MouseEvent) {
  if (!isTauri) return
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[target="_blank"]')
  if (!link) return
  event.preventDefault()
  openUrl(link.href)
}

/** Starts the bundled server and points the API client at the port it took. */
export async function startServer() {
  const port = await invoke<number>("start_server")
  setDesktopPort(port)
}
