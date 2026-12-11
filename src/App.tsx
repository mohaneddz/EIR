import { lazy, Suspense } from "react"
import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom"
import { Loader2 } from "lucide-react"

import { AppShell } from "@/components/eir/AppShell"
import { EirProvider } from "@/context/EirContext"

const Home = lazy(() => import("@/routes/Home"))
const Patients = lazy(() => import("@/routes/Patients"))
const Signals = lazy(() => import("@/routes/Signals"))
const Imaging = lazy(() => import("@/routes/Imaging"))
const Risk = lazy(() => import("@/routes/Risk"))
const Chat = lazy(() => import("@/routes/Chat"))
const Models = lazy(() => import("@/routes/Models"))
const History = lazy(() => import("@/routes/History"))
const Settings = lazy(() => import("@/routes/Settings"))

function RouteFallback() {
  return (
    <div className="eir-card flex min-h-[320px] items-center justify-center gap-2.5 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-primary" />
      Loading workspace...
    </div>
  )
}

export default function App() {
  return (
    <Router>
      <EirProvider>
        <AppShell>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              {/* Primary EIR Routes */}
              <Route path="/" element={<Home />} />
              <Route path="/patients" element={<Patients />} />
              <Route path="/signals" element={<Signals />} />
              <Route path="/imaging" element={<Imaging />} />
              <Route path="/risk" element={<Risk />} />
              <Route path="/assistant" element={<Chat />} />
              <Route path="/chat" element={<Chat />} />
              <Route path="/models" element={<Models />} />
              <Route path="/history" element={<History />} />
              <Route path="/settings" element={<Settings />} />

              {/* Backwards-compatible specialty deep links */}
              <Route path="/dashboard/cardiology/ecg-ai" element={<Signals initialMode="ecg" />} />
              <Route path="/dashboard/neurology/eeg-ai" element={<Signals initialMode="eeg" />} />
              <Route path="/dashboard/cardiology/risk-prediction" element={<Risk initialModel="heart" />} />
              <Route path="/dashboard/neurology/stroke-risk" element={<Risk initialModel="stroke" />} />
              <Route path="/dashboard/neurology/scan-analyzer" element={<Imaging initialModality="brain" />} />
              <Route path="/dashboard/pulmonology/chest-xray" element={<Imaging initialModality="pneumonia" />} />
              <Route path="/dashboard/radiology/breast-ultrasound" element={<Imaging initialModality="breast" />} />
              <Route path="/dashboard/pathology/cell-classification" element={<Imaging initialModality="blood" />} />
              <Route path="/dashboard/dermatology/skin-lesion" element={<Imaging initialModality="skin" />} />

              {/* Catch-all fallback to Dashboard */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AppShell>
      </EirProvider>
    </Router>
  )
}
