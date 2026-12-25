![EIR: medical imaging, risk scores, ECG and EEG in one desktop workspace](screenshots/cover.avif)

# EIR

**EIR** is a desktop workspace for trying medical AI on your own computer. It reads scans, scores heart and stroke risk, shows ECG and EEG signals, and keeps patient records in a local database. It is built with Tauri 2, React and TypeScript, with a Python server running ONNX models. The name comes from the Norse figure associated with healing.

> **Research prototype.** EIR is not a medical device. It is not clinically validated, FDA-cleared, CE-marked or HIPAA-certified. Do not use it to diagnose anyone.

---

## Tech Used

![Tauri](https://img.shields.io/badge/Tauri_2-4349DF?style=for-the-badge&logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2B31A8?style=for-the-badge&logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React_18-7C5CFF?style=for-the-badge&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5B52EC?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_4-4DA8FF?style=for-the-badge&logo=tailwindcss&logoColor=black)
![Vite](https://img.shields.io/badge/Vite_6-8B3DFF?style=for-the-badge&logo=vite&logoColor=white)
![Python](https://img.shields.io/badge/Python-1F5FB8?style=for-the-badge&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-0B0F24?style=for-the-badge&logo=flask&logoColor=white)
![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-C7C9FF?style=for-the-badge&logo=onnx&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-6426C9?style=for-the-badge&logo=sqlite&logoColor=white)

---

## Screenshots

| Dashboard | Imaging with attention heatmap | Signal studio |
| --- | --- | --- |
| <img src="docs/screenshots/dashboard.webp" alt="Dashboard with patient counts, flagged cases and activity" width="260" /> | <img src="docs/screenshots/imaging.webp" alt="Brain MRI prediction beside a heatmap of where the model looked" width="260" /> | <img src="docs/screenshots/signals.webp" alt="ECG and EEG traces on a dark monitor" width="260" /> |

| Risk prediction | Patient records | All EEG channels |
| --- | --- | --- |
| <img src="docs/screenshots/risk.webp" alt="Heart disease risk with the inputs that moved the score" width="260" /> | <img src="docs/screenshots/patients.webp" alt="Patient directory with notes and saved results" width="260" /> | <img src="docs/screenshots/signalsAllChannels.webp" alt="Twelve EEG channels stacked on the monitor" width="260" /> |

| Model registry | Assistant | Dark theme |
| --- | --- | --- |
| <img src="docs/screenshots/models.webp" alt="Table of seven local models with test results" width="260" /> | <img src="docs/screenshots/assistant.webp" alt="Assistant start screen with suggested prompts" width="260" /> | <img src="docs/screenshots/dashboardDark.webp" alt="Dashboard in the dark theme" width="260" /> |

| Opening an EDF recording | A DICOM scan | Printable report |
| --- | --- | --- |
| <img src="docs/screenshots/recording.webp" alt="An EDF recording with heart rate measured from its R peaks" width="260" /> | <img src="docs/screenshots/dicom.webp" alt="A DICOM chest X-ray classified with its heatmap" width="260" /> | <img src="docs/screenshots/report.webp" alt="Report preview for a chest X-ray" width="260" /> |

| A study from a PACS | Bedside monitor feed |
| --- | --- |
| <img src="docs/screenshots/pacs.webp" alt="A brain MRI retrieved over DICOMweb and classified" width="260" /> | <img src="docs/screenshots/monitor.webp" alt="Vital signs received as an HL7 message" width="260" /> |

## Features

- **Imaging:** classifies brain MRI, chest X-ray, breast ultrasound, blood cells and skin lesions from ordinary images, DICOM files or a DICOMweb PACS, with a heatmap of where the model looked.
- **Risk:** scores heart disease and stroke, and shows how much each input raised or lowered the result.
- **Signals:** draws nine ECG leads and twelve EEG channels, measures heart rate and brainwave bands, and opens EDF, WFDB, CSV or TXT recordings. EDF and WFDB channels get heart rate or band power measurements.
- **Monitor feed:** receives vital signs sent as HL7 v2 observation messages over MLLP.
- **Patients:** records, notes and saved results in SQLite, importable from FHIR files or a FHIR server, with flagged cases surfaced on the dashboard.
- **Reports:** printable summaries for a scan, a risk score or a whole patient, saved as PDF from the print dialog, with an optional Groq-drafted summary.
- **Assistant:** answers clinical questions through Groq, with a patient's notes and results attached if you link one.
- **Model registry:** test metrics, confusion matrices, calibration plots and dataset sources for every model.
- **Everywhere:** `Ctrl+K` search, light and dark themes, three accent colors.

## Model results

Measured on held-out test data.

| Imaging model | Dataset | Test images | Accuracy | Balanced acc. | ROC AUC |
| --- | --- | --- | --- | --- | --- |
| Brain MRI, 4 classes | Brain Tumor Classification (MRI) | 394 | 83.5% | 83.8% | 0.951 |
| Chest X-ray, 2 classes | PneumoniaMNIST | 624 | 93.8% | 91.8% | 0.990 |
| Breast ultrasound, 2 classes | BreastMNIST | 156 | 87.8% | 83.4% | 0.897 |
| Blood cell, 8 classes | BloodMNIST | 3,421 | 97.7% | 97.6% | 0.998 |
| Skin lesion, 7 classes | DermaMNIST (HAM10000) | 2,005 | 82.2% | 77.3% | 0.936 |

| Risk model | Test patients | ROC AUC | Brier | Sensitivity / specificity |
| --- | --- | --- | --- | --- |
| Heart disease | 184 | 0.948 | 0.098 | 87% / 85% |
| Stroke | 1,022 | 0.800 | 0.043 | 66% / 75% |

Weak spots matter as much as averages: the brain model finds only 36% of gliomas in the test set, and the skin model 66% of melanomas. Each tool lists its own limits under **Use and limits**.

## Setup

You need Node.js with pnpm, Rust, and Python 3.10 to 3.13.

```bash
pnpm install
python -m venv server/.venv
server/.venv/Scripts/pip install -r server/requirements.txt   # server/.venv/bin/pip on macOS and Linux
pnpm start                                                    # desktop app, starts the Python server for you
```

For the browser version, run `python server/app.py` and `pnpm dev`, then open http://localhost:1420.

The assistant needs a [Groq](https://console.groq.com) key: copy `server/.env.example` to `server/.env` and fill in `GROQ_API_KEY`. In an installed copy, **Settings > Server** shows where that file goes.

```bash
cd server && python -m pytest    # server tests
pnpm build                       # type check and production bundle
pip install pyinstaller          # once, then:
pnpm package                     # installer that needs no Python
```

## Downloads

Installers for Windows, macOS (Apple silicon) and Linux are on the [releases page](https://github.com/mohaneddz/EIR/releases/latest), with SHA-256 checksums. None are code-signed, so Windows and macOS will warn before the first run. On macOS, right-click the app and choose **Open**.

## Known limitations

- The large ECG and EEG monitor is simulated. The bedside feed shows HL7 values, not waveforms.
- Server connections accept a bearer token, not an OAuth sign-in such as SMART on FHIR. Searches return the first 20 matches, and a study opens one image from its first series.
- The HL7 listener has no encryption or password. It accepts only this computer unless you turn network access on.
- Recording measurements have been checked on generated signals only, not against annotated clinical data.
- WFDB import reads formats 16, 212 and 80. DICOM files with JPEG compression are not read.
- The desktop app moves to a free port when 5600 is taken. The browser version still expects 5600.
- Assistant messages, any patient details you attach, and results you ask it to draft from are sent to Groq. Everything else stays on the computer.
- On macOS and Linux the app has been started and queried automatically in CI, but nobody has used it by hand there.

See the [roadmap](docs/ROADMAP.md).
