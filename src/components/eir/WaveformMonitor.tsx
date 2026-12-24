import { useEffect, useRef, useState } from "react"

import type { SignalSample } from "@/lib/signalApi"

export type Trace = { key: string; label: string; color: string }

type Props = {
  samples: SignalSample[]
  traces: Trace[]
  height: number
  unit?: string
  sweep?: boolean
}

const GUTTER = 46
const FOOTER = 22
const SWEEP_MS = 2600

function traceRange(samples: SignalSample[], key: string) {
  let low = Infinity
  let high = -Infinity
  for (const sample of samples) {
    const value = sample[key]
    if (value < low) low = value
    if (value > high) high = value
  }
  const pad = (high - low || 1) * 0.1
  return { low: low - pad, high: high + pad }
}

function tickStep(span: number) {
  if (span <= 6) return 0.5
  if (span <= 12) return 1
  return Math.ceil(span / 12)
}

/** Draws every sample on a canvas, so narrow R peaks keep their true height. */
export function WaveformMonitor({ samples, traces, height, unit = "", sweep = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [cursor, setCursor] = useState<number | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext("2d")
    if (!canvas || !context || width === 0 || samples.length < 2) return

    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)

    const start = samples[0].time
    const span = samples[samples.length - 1].time - start || 1
    const plotWidth = width - GUTTER - 10
    const plotHeight = height - FOOTER
    const laneHeight = plotHeight / traces.length
    const x = (time: number) => GUTTER + ((time - start) / span) * plotWidth
    const lanes = traces.map((trace, index) => {
      const range = traceRange(samples, trace.key)
      const top = index * laneHeight
      return {
        trace,
        range,
        top,
        y: (value: number) => top + laneHeight - ((value - range.low) / (range.high - range.low)) * laneHeight,
      }
    })

    const draw = (progress: number) => {
      context.clearRect(0, 0, width, height)

      const minor = plotWidth / Math.max(20, Math.round(span * 5))
      context.lineWidth = 1
      context.beginPath()
      context.strokeStyle = "rgba(150, 140, 255, 0.07)"
      for (let gx = GUTTER; gx <= GUTTER + plotWidth + 0.5; gx += minor) {
        context.moveTo(gx, 0)
        context.lineTo(gx, plotHeight)
      }
      for (let gy = 0; gy <= plotHeight; gy += minor) {
        context.moveTo(GUTTER, gy)
        context.lineTo(GUTTER + plotWidth, gy)
      }
      context.stroke()

      context.font = '500 10.5px "Inter Variable", sans-serif'
      context.fillStyle = "#8E98CC"
      context.textAlign = "center"
      context.beginPath()
      context.strokeStyle = "rgba(150, 140, 255, 0.16)"
      for (let t = 0; t <= span + 0.001; t += tickStep(span)) {
        const gx = x(start + t)
        context.moveTo(gx, 0)
        context.lineTo(gx, plotHeight)
        context.fillText(`${(start + t).toFixed(tickStep(span) < 1 ? 1 : 0)}s`, gx, height - 6)
      }
      context.stroke()

      for (const lane of lanes) {
        if (lane.top > 0) {
          context.beginPath()
          context.strokeStyle = "rgba(150, 140, 255, 0.22)"
          context.moveTo(0, lane.top)
          context.lineTo(GUTTER + plotWidth, lane.top)
          context.stroke()
        }

        context.textAlign = "left"
        context.font = '700 12px "Inter Variable", sans-serif'
        context.fillStyle = lane.trace.color
        context.fillText(lane.trace.label, 12, lane.top + laneHeight / 2 + 4)

        context.save()
        context.beginPath()
        context.rect(GUTTER, 0, plotWidth * progress, plotHeight)
        context.clip()
        context.beginPath()
        samples.forEach((sample, i) => {
          const px = x(sample.time)
          const py = lane.y(sample[lane.trace.key])
          if (i === 0) context.moveTo(px, py)
          else context.lineTo(px, py)
        })
        context.lineJoin = "round"
        context.strokeStyle = lane.trace.color
        context.shadowColor = lane.trace.color
        context.shadowBlur = 9
        context.lineWidth = traces.length > 4 ? 1.2 : 1.7
        context.stroke()
        context.restore()
      }

      if (progress < 1) {
        const head = GUTTER + plotWidth * progress
        const glow = context.createLinearGradient(head - 46, 0, head, 0)
        glow.addColorStop(0, "rgba(160, 130, 255, 0)")
        glow.addColorStop(1, "rgba(160, 130, 255, 0.28)")
        context.fillStyle = glow
        context.fillRect(Math.max(GUTTER, head - 46), 0, Math.min(46, head - GUTTER), plotHeight)
      }

      if (cursor !== null && progress === 1) {
        const index = Math.min(samples.length - 1, Math.max(0, Math.round(((cursor - GUTTER) / plotWidth) * (samples.length - 1))))
        const sample = samples[index]
        const px = x(sample.time)
        context.beginPath()
        context.strokeStyle = "rgba(220, 215, 255, 0.55)"
        context.moveTo(px, 0)
        context.lineTo(px, plotHeight)
        context.stroke()
        for (const lane of lanes) {
          const py = lane.y(sample[lane.trace.key])
          context.beginPath()
          context.fillStyle = "#FFFFFF"
          context.arc(px, py, 3, 0, Math.PI * 2)
          context.fill()
          const text = `${sample[lane.trace.key].toFixed(3)}${unit ? ` ${unit}` : ""}  ${sample.time.toFixed(2)}s`
          context.font = '600 11px "Inter Variable", sans-serif'
          const textWidth = context.measureText(text).width
          const flip = px + textWidth + 26 > GUTTER + plotWidth
          const boxX = flip ? px - textWidth - 24 : px + 8
          context.fillStyle = "rgba(24, 28, 74, 0.94)"
          context.beginPath()
          context.roundRect(boxX, lane.top + 6, textWidth + 16, 20, 6)
          context.fill()
          context.fillStyle = "#E7E4FF"
          context.fillText(text, boxX + 8, lane.top + 20)
        }
      }
    }

    const still = !sweep || cursor !== null || window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (still) {
      draw(1)
      return
    }
    let frame = 0
    const began = performance.now()
    const animate = (now: number) => {
      const progress = Math.min(1, (now - began) / SWEEP_MS)
      draw(progress)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    // Background windows get no animation frames, so finish the drawing on a timer.
    const finish = setTimeout(() => draw(1), SWEEP_MS + 200)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(finish)
    }
  }, [samples, traces, width, height, unit, sweep, cursor])

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Waveform for ${traces.map((t) => t.label).join(", ")}`}
      className="block w-full cursor-crosshair"
      style={{ height }}
      onMouseMove={(event) => {
        const px = event.clientX - event.currentTarget.getBoundingClientRect().left
        setCursor(px >= GUTTER ? px : null)
      }}
      onMouseLeave={() => setCursor(null)}
    />
  )
}
