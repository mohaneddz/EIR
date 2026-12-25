import { useEffect, useState } from "react"

import { SegmentedTabs } from "@/components/eir/SegmentedTabs"
import type { ChannelKind, ChannelMeasurement } from "@/lib/signalApi"

const BANDS = ["delta", "theta", "alpha", "beta", "gamma"] as const

export function RecordingMeasurements({
  channel,
  kind,
  measurement,
}: {
  channel: string
  kind: ChannelKind | null
  measurement: ChannelMeasurement
}) {
  const [measureAs, setMeasureAs] = useState<ChannelKind>(kind ?? "ecg")
  useEffect(() => setMeasureAs(kind ?? "ecg"), [channel, kind])

  const { ecg, eeg } = measurement
  const tiles =
    measureAs === "ecg"
      ? [
          { label: "Heart rate", value: ecg.heartRate, unit: "bpm" },
          { label: "Mean R-R", value: ecg.rrMeanMs, unit: "ms" },
          { label: "R-R std", value: ecg.rrStdMs, unit: "ms" },
          { label: "Beats", value: ecg.beatCount, unit: "in this window" },
        ]
      : BANDS.map((band) => ({
          label: band[0].toUpperCase() + band.slice(1),
          value: eeg ? Math.round(eeg[band] * 100) : null,
          unit: "% power",
        }))

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Measured on {channel} over the ten seconds shown. Research use only.
        </p>
        <SegmentedTabs
          label="Measure this channel as"
          tone="soft"
          size="sm"
          value={measureAs}
          onChange={setMeasureAs}
          options={[
            { id: "ecg", label: "ECG" },
            { id: "eeg", label: "EEG" },
          ]}
        />
      </div>
      <div className={`grid grid-cols-2 gap-2.5 ${measureAs === "ecg" ? "sm:grid-cols-4" : "sm:grid-cols-5"}`}>
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-xl border border-border/70 bg-muted/35 p-3 text-center">
            <p className="text-[11px] font-medium text-muted-foreground">{tile.label}</p>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground">{tile.value ?? "--"}</p>
            <p className="text-[11px] text-muted-foreground">{tile.unit}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
