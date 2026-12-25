"""Read EDF and WFDB recordings and cut out one window of them."""

import re
from dataclasses import dataclass
from pathlib import PurePath

import numpy as np

from signals.measure import channel_kind, measure

WINDOW_SECONDS = 10
MAX_CHANNELS = 32


class BadRecording(ValueError):
    pass


@dataclass
class Recording:
    names: list
    units: list
    fs: list
    signals: list

    @property
    def duration(self):
        return max(len(signal) / fs for signal, fs in zip(self.signals, self.fs))


def unique_names(names):
    seen = {}
    result = []
    for index, name in enumerate(names):
        name = name.strip() or f"ch{index + 1}"
        # "time" is the key of the time column in the response.
        if name == "time":
            name = "time signal"
        seen[name] = seen.get(name, 0) + 1
        result.append(name if seen[name] == 1 else f"{name} {seen[name]}")
    return result


def read_edf(data):
    try:
        header_bytes = int(data[184:192])
        record_count = int(data[236:244])
        record_seconds = float(data[244:252])
        count = int(data[252:256])
        if count < 1 or record_seconds <= 0 or header_bytes != 256 + count * 256:
            raise BadRecording("the EDF header is not consistent")

        cursor = 256

        def column(width):
            nonlocal cursor
            values = [data[cursor + i * width:cursor + (i + 1) * width].decode("latin-1").strip() for i in range(count)]
            cursor += width * count
            return values

        labels = column(16)
        column(80)
        units = column(8)
        physical_min = [float(v) for v in column(8)]
        physical_max = [float(v) for v in column(8)]
        digital_min = [float(v) for v in column(8)]
        digital_max = [float(v) for v in column(8)]
        column(80)
        per_record = [int(v) for v in column(8)]
    except (ValueError, IndexError) as error:
        raise BadRecording("this is not a readable EDF file") from error

    record_size = sum(per_record)
    body = np.frombuffer(data, dtype="<i2", offset=header_bytes, count=(len(data) - header_bytes) // 2)
    available = len(body) // record_size if record_size else 0
    records = available if record_count < 0 else min(record_count, available)
    if records < 1:
        raise BadRecording("the EDF file holds no complete data record")
    body = body[:records * record_size].reshape(records, record_size)

    names, kept_units, rates, signals = [], [], [], []
    offset = 0
    for i, size in enumerate(per_record):
        raw = body[:, offset:offset + size].reshape(-1)
        offset += size
        if labels[i] == "EDF Annotations" or size == 0:
            continue
        span = digital_max[i] - digital_min[i]
        if span == 0:
            raise BadRecording(f"channel {labels[i]} has no digital range")
        scale = (physical_max[i] - physical_min[i]) / span
        names.append(labels[i])
        kept_units.append(units[i])
        rates.append(size / record_seconds)
        signals.append((raw.astype(np.float64) - digital_min[i]) * scale + physical_min[i])
    if not signals:
        raise BadRecording("the EDF file has no signal channels")
    return Recording(unique_names(names), kept_units, rates, signals)


def decode_samples(data, fmt):
    if fmt == 16:
        return np.frombuffer(data, dtype="<i2", count=len(data) // 2).astype(np.int32)
    if fmt == 80:
        return np.frombuffer(data, dtype=np.uint8).astype(np.int32) - 128
    if fmt == 212:
        triples = np.frombuffer(data, dtype=np.uint8, count=len(data) // 3 * 3).reshape(-1, 3).astype(np.int32)
        first = triples[:, 0] | ((triples[:, 1] & 0x0F) << 8)
        second = triples[:, 2] | ((triples[:, 1] & 0xF0) << 4)
        pairs = np.stack([first, second], axis=1).reshape(-1)
        return np.where(pairs > 2047, pairs - 4096, pairs)
    raise BadRecording(f"WFDB format {fmt} is not supported (16, 212 and 80 are)")


def read_wfdb(header_text, files):
    """`files` maps a lower-case file name to its bytes."""
    lines = [line.strip() for line in header_text.splitlines() if line.strip() and not line.startswith("#")]
    try:
        record = lines[0].split()
        count = int(record[1])
        fs = float(record[2].split("/")[0]) if len(record) > 2 else 250.0
        specs = [line.split(maxsplit=8) for line in lines[1:count + 1]]
        if count < 1 or len(specs) != count or fs <= 0:
            raise BadRecording("the WFDB header is not consistent")

        groups = {}
        for spec in specs:
            groups.setdefault(spec[0], []).append(spec)

        names, units, rates, signals = [], [], [], []
        for file_name, members in groups.items():
            data = files.get(PurePath(file_name).name.lower())
            if data is None:
                raise BadRecording(f"select {file_name} together with the header file")
            formats = {member[1] for member in members}
            if len(formats) != 1 or not formats.pop().isdigit():
                raise BadRecording("this WFDB layout is not supported")
            samples = decode_samples(data, int(members[0][1]))
            samples = samples[:len(samples) // len(members) * len(members)].reshape(-1, len(members))
            if not len(samples):
                raise BadRecording(f"{file_name} holds no samples")
            for column, spec in enumerate(members):
                gain_field = spec[2] if len(spec) > 2 else "200"
                match = re.match(r"([-\d.eE+]+)(?:\((-?\d+)\))?(?:/(.+))?$", gain_field)
                gain = float(match.group(1)) or 200.0
                adc_zero = int(spec[4]) if len(spec) > 4 else 0
                baseline = int(match.group(2)) if match.group(2) else adc_zero
                names.append(spec[8] if len(spec) > 8 else "")
                units.append(match.group(3) or "mV")
                rates.append(fs)
                signals.append((samples[:, column] - baseline) / gain)
    except (ValueError, IndexError, AttributeError) as error:
        if isinstance(error, BadRecording):
            raise
        raise BadRecording("this is not a readable WFDB header") from error
    return Recording(unique_names(names), units, rates, signals)


def read_recording(files):
    """`files` is a list of (name, bytes): one EDF file, or a WFDB .hea with its .dat files."""
    by_name = {PurePath(name).name.lower(): data for name, data in files}
    edf = next((name for name in by_name if name.endswith(".edf")), None)
    if edf:
        return read_edf(by_name[edf])
    header = next((name for name in by_name if name.endswith(".hea")), None)
    if header:
        return read_wfdb(by_name[header].decode("latin-1"), by_name)
    raise BadRecording("choose an .edf file, or a WFDB .hea file together with its .dat")


def window(recording, start=0.0, seconds=WINDOW_SECONDS):
    """Rows of {time, channel: value} for one window, at the fastest channel's rate."""
    start = min(max(start, 0.0), max(recording.duration - seconds, 0.0))
    fs = max(recording.fs[:MAX_CHANNELS])
    end = min(start + seconds, recording.duration)
    times = start + np.arange(int(round((end - start) * fs))) / fs
    columns = [
        np.interp(times, np.arange(len(signal)) / rate, signal).round(4).tolist()
        for signal, rate in zip(recording.signals[:MAX_CHANNELS], recording.fs[:MAX_CHANNELS])
    ]
    names = recording.names[:MAX_CHANNELS]
    return {
        "channels": names,
        "units": recording.units[:MAX_CHANNELS],
        "fs": round(fs, 3),
        "start": round(start, 3),
        "duration": round(recording.duration, 3),
        "kinds": {name: channel_kind(name) for name in names},
        "measurements": {
            name: measure(signal[int(round(start * rate)):int(round(end * rate))], rate)
            for name, signal, rate in zip(names, recording.signals, recording.fs)
        },
        "hiddenChannels":max(len(recording.names) - MAX_CHANNELS, 0),
        "samples": [
            {"time": round(float(t), 4), **{name: column[i] for name, column in zip(names, columns)}}
            for i, t in enumerate(times)
        ],
    }
