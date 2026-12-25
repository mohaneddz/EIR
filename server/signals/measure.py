"""Heart rate and band power for one channel of a recorded signal."""

import re

import numpy as np

from signals.ecg import detect_r_peaks
from signals.eeg import band_powers

EEG_NAME = re.compile(r"\b(eeg|fp[12z]|af[3478z]|f[3478z]|c[34z]|p[3478z]|o[12z]|t[3-6]|fc[1-6z]|cp[1-6z]|tp[78]|ft[78])\b", re.I)
ECG_NAME = re.compile(r"\b(ecg|ekg|mlii|mliii|mcl1|i{1,3}|av[rlf]|v[1-6]?|lead ?\w+)\b", re.I)


def channel_kind(name):
    if ECG_NAME.search(name):
        return "ecg"
    if EEG_NAME.search(name):
        return "eeg"
    return None


def heart_rate(signal, fs):
    """R peaks of a real lead, whatever its units, offset, drift or polarity."""
    empty = {"heartRate": None, "rrMeanMs": None, "rrStdMs": None, "beatCount": 0}
    width = int(fs * 0.6) | 1
    if len(signal) < 2 * width:
        return empty
    padded = np.pad(signal, width // 2, mode="edge")
    flattened = signal - np.convolve(padded, np.ones(width) / width, mode="valid")
    low, high = np.percentile(flattened, [0.5, 99.5])
    if -low > 1.5 * high:
        flattened, high = -flattened, -low
    # R peaks stand far above the typical sample; noise and slow waves do not.
    if high <= 4 * np.median(np.abs(flattened)):
        return empty
    peaks = detect_r_peaks(flattened, fs, threshold=0.55 * high)
    if len(peaks) < 2:
        return {**empty, "beatCount": int(len(peaks))}
    rr_ms = np.diff(peaks) / fs * 1000
    return {
        "heartRate": round(float(60000 / rr_ms.mean()), 1),
        "rrMeanMs": round(float(rr_ms.mean()), 1),
        "rrStdMs": round(float(rr_ms.std(ddof=1)), 1) if len(rr_ms) > 1 else 0.0,
        "beatCount": int(len(peaks)),
    }


def bands(signal, fs):
    """Relative power per band, or None when the window is flat or too short."""
    if len(signal) < fs:
        return None
    powers = band_powers((signal - signal.mean())[None, :], fs)
    total = sum(powers.values())
    if total <= 1e-12:
        return None
    return {name: round(power / total, 3) for name, power in powers.items()}


def measure(signal, fs):
    return {"ecg": heart_rate(signal, fs), "eeg": bands(signal, fs)}
