# EIR Roadmap

EIR started as a six-hour hackathon prototype. Every page now runs on real local inference, risk scoring, signal math, SQLite or the Groq assistant.

## Principles

- **One tool per job.** The five imaging models share a workbench, both risk models share a calculator, and ECG and EEG share a studio.
- **Honest results.** Test metrics, confusion matrices and weak classes are shown next to the tool, and simulated signals say so.
- **Local first.** Models and patient records stay on the computer. Only assistant messages leave it.

## Done

1. **Imaging models:** five MobileNetV3-Small ONNX classifiers with class activation heatmaps.
2. **Risk models:** heart disease and stroke logistic regression with per-input explanations and calibration.
3. **Patients and history:** SQLite records, notes, saved results, flagging and JSON export.
4. **EIR identity:** new name, logo, illustrations, light and dark themes, and `Ctrl+K` search.
5. **Reports:** printable summaries for scans, risk scores and patients.
6. **One-click desktop app:** the app starts and stops its own server, and the Windows installer needs no Python.
7. **Palette and layout pass:** one hero per page, a full-resolution signal monitor, and status colors kept to violet, azure and orchid.

8. **Recorded signals:** EDF and WFDB import for real ECG and EEG files.
9. **Clinical files:** FHIR patient import and DICOM image import.
10. **Drafted reports:** optional assistant-written text inside a printable report.
11. **Live connections:** FHIR servers, DICOMweb PACS and an HL7 v2 monitor feed.
12. **Measurements on recordings:** heart rate and band power for imported files.
13. **Other systems:** installers for macOS and Linux, built and started in CI.

## Next

14. **Clinical validation:** check recording measurements against annotated datasets such as MIT-BIH.
15. **SMART on FHIR:** sign in to hospital systems instead of pasting a token.
16. **Signed installers:** code signing for Windows and notarisation for macOS.
