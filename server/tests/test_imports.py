import io
import json

import numpy as np
import pydicom
import pytest
from pydicom.dataset import Dataset, FileMetaDataset

import chat
import store
from app import app
from dicom import to_image


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DB_PATH", tmp_path / "eir.sqlite3")
    return app.test_client()


def edf_bytes(channels, fs, seconds):
    """One-second records; physical and digital ranges are equal, so samples pass through."""
    count = len(channels)

    def field(value, width):
        return str(value).ljust(width).encode("latin-1")

    header = b"".join([
        field("0", 8), field("", 80), field("", 80), field("01.01.26", 8), field("00.00.00", 8),
        field(256 + count * 256, 8), field("", 44), field(seconds, 8), field(1, 8), field(count, 4),
    ])
    columns = [(16, [name for name, _ in channels]), (80, [""] * count), (8, ["uV"] * count), (8, [-1000] * count),
               (8, [1000] * count), (8, [-1000] * count), (8, [1000] * count), (80, [""] * count),
               (8, [fs] * count), (32, [""] * count)]
    for width, values in columns:
        header += b"".join(field(value, width) for value in values)
    body = b"".join(
        np.array(samples[second * fs:(second + 1) * fs], dtype="<i2").tobytes()
        for second in range(seconds) for _, samples in channels
    )
    return header + body


def read(client, *files, **form):
    data = {"files": [(io.BytesIO(content), name) for name, content in files], **form}
    return client.post("/api/signals/read", data=data, content_type="multipart/form-data")


def test_edf_returns_one_window_with_scaled_values(client):
    ramp = list(range(0, 1000)) * 3
    body = read(client, ("a.edf", edf_bytes([("C3", ramp), ("C4", ramp)], 100, 30)), start="5").get_json()
    assert body["channels"] == ["C3", "C4"]
    assert (body["fs"], body["start"], body["duration"], len(body["samples"])) == (100, 5, 30, 1000)
    assert body["samples"][0] == {"time": 5.0, "C3": 500.0, "C4": 500.0}


def test_edf_window_start_is_clamped_to_the_end(client):
    body = read(client, ("a.edf", edf_bytes([("C3", [1] * 1500)], 100, 15)), start="99").get_json()
    assert body["start"] == 5


def test_wfdb_format_16_uses_gain_and_baseline(client):
    header = b"rec 2 100 4\nrec.dat 16 200(100)/mV 16 0 0 0 0 I\nrec.dat 16 100/mV 16 0 0 0 0 II\n"
    samples = np.array([[300, 100], [500, 200], [100, 0], [100, 0]], dtype="<i2").tobytes()
    body = read(client, ("rec.hea", header), ("rec.dat", samples)).get_json()
    assert body["channels"] == ["I", "II"]
    assert [row["I"] for row in body["samples"]] == [1.0, 2.0, 0.0, 0.0]
    assert [row["II"] for row in body["samples"]] == [1.0, 2.0, 0.0, 0.0]


def test_wfdb_format_212_decodes_signed_twelve_bit_pairs(client):
    header = b"rec 2 100 1\nrec.dat 212 1/mV 12 0 0 0 0 A\nrec.dat 212 1/mV 12 0 0 0 0 B\n"
    # 5 and -5 packed into three bytes.
    body = read(client, ("rec.hea", header), ("rec.dat", bytes([0x05, 0xF0, 0xFB]))).get_json()
    assert body["samples"][0] == {"time": 0.0, "A": 5.0, "B": -5.0}


@pytest.mark.parametrize("files, message", [
    ([("notes.txt", b"hello")], "choose an .edf"),
    ([("a.edf", b"not an edf")], "not a readable EDF"),
    ([("rec.hea", b"rec 1 100 1\nrec.dat 16 200 16 0 0 0 0 I\n")], "select rec.dat"),
])
def test_unreadable_recordings_say_why(client, files, message):
    response = read(client, *files)
    assert response.status_code == 400
    assert message in response.get_json()["error"]


def dicom_bytes(pixels, photometric="MONOCHROME2"):
    dataset = Dataset()
    dataset.file_meta = FileMetaDataset()
    dataset.file_meta.TransferSyntaxUID = pydicom.uid.ExplicitVRLittleEndian
    dataset.file_meta.MediaStorageSOPClassUID = pydicom.uid.SecondaryCaptureImageStorage
    dataset.file_meta.MediaStorageSOPInstanceUID = pydicom.uid.generate_uid()
    dataset.Rows, dataset.Columns = pixels.shape
    dataset.SamplesPerPixel, dataset.PhotometricInterpretation = 1, photometric
    dataset.BitsAllocated, dataset.BitsStored, dataset.HighBit, dataset.PixelRepresentation = 16, 16, 15, 0
    dataset.WindowCenter, dataset.WindowWidth = 1000, 2000
    dataset.PixelData = pixels.astype("<u2").tobytes()
    buffer = io.BytesIO()
    dataset.save_as(buffer, enforce_file_format=True)
    return buffer.getvalue()


def test_dicom_window_and_inversion():
    pixels = np.array([[0, 2000], [1000, 4000]])
    assert np.asarray(to_image(dicom_bytes(pixels))).tolist() == [[0, 255], [127, 255]]
    assert np.asarray(to_image(dicom_bytes(pixels, "MONOCHROME1"))).tolist() == [[255, 0], [127, 0]]


def test_dicom_upload_is_classified_and_previewed(client):
    pixels = np.random.default_rng(1).integers(0, 2000, (64, 64))
    response = client.post("/api/models/pneumonia/predict", data={"image": (io.BytesIO(dicom_bytes(pixels)), "a.dcm")},
                           content_type="multipart/form-data")
    body = response.get_json()
    assert response.status_code == 200
    assert body["preview"].startswith("data:image/png;base64,")


def test_fhir_bundle_import_creates_patients_and_reports_duplicates(client):
    patient = {
        "resourceType": "Patient", "gender": "female", "birthDate": "1980-04-02",
        "name": [{"use": "official", "given": ["Lina"], "family": "Haddad"}],
        "identifier": [{"value": "X-1"}, {"value": "MRN-9", "type": {"coding": [{"code": "MR"}]}}],
    }
    bundle = {"resourceType": "Bundle", "entry": [{"resource": patient}, {"resource": patient}, {"resource": {"resourceType": "Observation"}}]}
    body = client.post("/api/patients/import", data=json.dumps(bundle), content_type="application/json").get_json()
    created = body["created"][0]
    assert (created["name"], created["mrn"], created["birthYear"], created["sex"]) == ("Lina Haddad", "MRN-9", 1980, "F")
    assert len(body["created"]) == 1 and "already exists" in body["skipped"][0]["reason"]


def test_fhir_rejects_other_files(client):
    response = client.post("/api/patients/import", json={"resourceType": "Observation"})
    assert response.status_code == 400


def test_draft_sends_only_the_findings(client, monkeypatch):
    sent = []
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(chat, "post_json", lambda url, payload, key: sent.append(payload) or {"choices": [{"message": {"content": "Draft."}}]})
    assert client.post("/api/reports/draft", json={"findings": "Pneumonia 90%"}).get_json() == {"draft": "Draft."}
    assert sent[0]["messages"][1] == {"role": "user", "content": "Pneumonia 90%"}
    assert client.post("/api/reports/draft", json={"findings": " "}).status_code == 400
