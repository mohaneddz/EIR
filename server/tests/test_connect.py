import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import pytest

from app import app
from connectors import END, START, monitor, parse_oru
from signals.measure import bands, channel_kind, heart_rate
from tests.test_imports import dicom_bytes, edf_bytes, read

PATIENT = {"resourceType": "Patient", "name": [{"given": ["Lina"], "family": "Haddad"}], "birthDate": "1980-04-02"}
STUDY = {"0020000D": {"Value": ["1.2.3"]}, "00100010": {"Value": [{"Alphabetic": "Haddad^Lina"}]},
         "00080020": {"Value": ["20260105"]}, "00080061": {"Value": ["CR"]}}


@pytest.fixture
def remote():
    """A small FHIR and DICOMweb server."""
    image = dicom_bytes(np.arange(64 * 64).reshape(64, 64) % 2000)
    seen = []
    replies = {
        "/Patient": {"resourceType": "Bundle", "entry": [{"resource": PATIENT}]},
        "/studies": [STUDY],
        "/studies/1.2.3/series": [{"0020000E": {"Value": ["4.5"]}, "00080060": {"Value": ["CR"]}}],
        "/studies/1.2.3/series/4.5/instances": [{"00080018": {"Value": ["6.7"]}}],
    }

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append((self.path, self.headers.get("Authorization")))
            path = self.path.split("?")[0]
            content_type = "application/json"
            if path in replies:
                payload = json.dumps(replies[path]).encode()
            elif path == "/studies/1.2.3/series/4.5/instances/6.7":
                content_type = 'multipart/related; type="application/dicom"; boundary=edge'
                payload = b"--edge\r\nContent-Type: application/dicom\r\n\r\n" + image + b"\r\n--edge--\r\n"
            else:
                self.send_error(401)
                return
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}", image, seen
    server.shutdown()


def post(path, **data):
    return app.test_client().post(f"/api/connect/{path}", json=data)


def test_fhir_search_returns_fields_and_sends_the_token(remote):
    url, _, seen = remote
    found = post("fhir/patients", url=url, name="Lina", token="t").get_json()
    assert found[0]["fields"]["name"] == "Lina Haddad"
    assert seen[0] == ("/Patient?_count=20&name=Lina", "Bearer t")


def test_study_search_and_retrieval(remote):
    url, image, _ = remote
    studies = post("dicom/studies", url=url).get_json()
    assert studies == [{"uid": "1.2.3", "patient": "Haddad Lina", "date": "20260105", "description": "", "modalities": "CR"}]
    assert post("dicom/image", url=url, study="1.2.3").data == image


@pytest.mark.parametrize("path, data, message", [
    ("fhir/patients", {"url": "file:///etc/passwd"}, "must start with http"),
    ("fhir/patients", {"url": "http://127.0.0.1:1"}, "could not reach"),
    ("dicom/image", {"url": "http://127.0.0.1:1", "study": "x/y"}, "not a DICOM UID"),
])
def test_bad_connections_say_why(path, data, message):
    response = post(path, **data)
    assert response.status_code == 400
    assert message in response.get_json()["error"]


def test_connect_ignores_bodies_that_are_not_json():
    response = app.test_client().post("/api/connect/monitor", data='{"listen": true}', content_type="text/plain")
    assert response.status_code == 400


ORU = ("MSH|^~\\&|MON|ICU|EIR||20260105||ORU^R01|77|P|2.5\rPID|1||9||Haddad^Lina\r"
       "OBR|1\rOBX|1|NM|8867-4^Heart rate^LN||128|/min||H\rOBX|2|NM|59408-5^SpO2^LN||97|%||N\r")


def test_oru_observations():
    message = parse_oru(ORU)
    assert message["patient"] == "Lina Haddad"
    assert message["observations"][0] == {"name": "Heart rate", "value": "128", "unit": "/min", "abnormal": True}
    assert message["observations"][1]["abnormal"] is False


def test_monitor_receives_and_acknowledges_over_mllp():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    assert post("monitor", port=port).get_json()["listening"] is True
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=5) as link:
            link.sendall(START + ORU.encode() + END)
            reply = b""
            while END not in reply:
                reply += link.recv(1024)
        assert b"MSA|AA|77" in reply
        assert monitor.state()["messages"][0]["patient"] == "Lina Haddad"
    finally:
        assert post("monitor", listen=False).get_json()["listening"] is False


def beats(fs, bpm, seconds=10):
    times = np.arange(seconds * fs) / fs
    period = 60 / bpm
    return np.exp(-0.5 * (((times % period) - period / 2) / 0.012) ** 2)


@pytest.mark.parametrize("scale, offset", [(1.0, 0.0), (1000.0, -512.0), (-0.4, 3.0)])
def test_heart_rate_ignores_units_offset_and_polarity(scale, offset):
    drift = 0.2 * np.sin(2 * np.pi * 0.2 * np.arange(2500) / 250)
    assert heart_rate((beats(250, 75) + drift) * scale + offset, 250)["heartRate"] == pytest.approx(75, abs=1)


def test_noise_and_flat_channels_give_no_heart_rate():
    noise = np.random.default_rng(3).normal(0, 1, 2500)
    assert heart_rate(noise, 250)["heartRate"] is None
    assert heart_rate(np.zeros(2500), 250)["heartRate"] is None


def test_alpha_rhythm_dominates_its_band():
    times = np.arange(2500) / 250
    assert bands(np.sin(2 * np.pi * 10 * times) + 40, 250)["alpha"] > 0.95
    assert bands(np.zeros(2500), 250) is None


def test_channel_kinds():
    assert [channel_kind(n) for n in ("MLII", "V5", "II", "EEG Fpz-Cz", "O1", "Resp")] == ["ecg", "ecg", "ecg", "eeg", "eeg", None]


def test_recording_window_carries_measurements():
    samples = (beats(100, 60) * 500).astype(int).tolist()
    body = read(app.test_client(), ("a.edf", edf_bytes([("ECG", samples)], 100, 10))).get_json()
    assert body["kinds"] == {"ECG": "ecg"}
    assert body["measurements"]["ECG"]["ecg"]["heartRate"] == pytest.approx(60, abs=1)
