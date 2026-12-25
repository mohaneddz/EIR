"""Read from a FHIR server, a DICOMweb server (PACS) or an HL7 v2 bedside feed."""

import json
import socketserver
import threading
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from datetime import datetime, timezone

TIMEOUT = 20
MAX_REPLY = 60 * 1024 * 1024
UID_CHARACTERS = set("0123456789.")
START, END = b"\x0b", b"\x1c\r"
MAX_MESSAGE = 256 * 1024


class ConnectionFailed(ValueError):
    pass


def fetch(base, path, accept, token=None, params=None):
    """GET below a server's base URL and return (content type, bytes)."""
    if urllib.parse.urlsplit(str(base)).scheme not in ("http", "https"):
        raise ConnectionFailed("the server address must start with http:// or https://")
    url = f"{str(base).rstrip('/')}/{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    headers = {"Accept": accept, "User-Agent": "EIR"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=TIMEOUT) as response:
            body = response.read(MAX_REPLY + 1)
            content_type = response.headers.get("Content-Type", "")
    except urllib.error.HTTPError as error:
        reason = "it refused the sign-in; check the token" if error.code in (401, 403) else f"it answered {error.code}"
        raise ConnectionFailed(f"the server could not be read: {reason}") from error
    except (OSError, ValueError) as error:
        raise ConnectionFailed(f"could not reach the server: {getattr(error, 'reason', error)}") from error
    if len(body) > MAX_REPLY:
        raise ConnectionFailed("the reply is over 60 MB")
    return content_type, body


def fetch_json(base, path, accept, token=None, params=None):
    _, body = fetch(base, path, accept, token, params)
    # DICOMweb answers an empty search with an empty body.
    if not body.strip():
        return []
    try:
        return json.loads(body)
    except ValueError as error:
        raise ConnectionFailed("the server did not answer with JSON; check the address") from error


def search_patients(base, name="", token=None):
    """Up to 20 FHIR Patient resources."""
    params = {"_count": 20, **({"name": name} if name else {})}
    bundle = fetch_json(base, "Patient", "application/fhir+json", token, params)
    if not isinstance(bundle, dict) or bundle.get("resourceType") != "Bundle":
        raise ConnectionFailed("that address is not a FHIR server")
    found = [e.get("resource") for e in bundle.get("entry") or [] if isinstance(e, dict)]
    return [r for r in found if isinstance(r, dict) and r.get("resourceType") == "Patient"]


def tag(record, key):
    values = (record.get(key) or {}).get("Value") or [""]
    first = values[0]
    if isinstance(first, dict):
        first = first.get("Alphabetic", "")
    return str(first).replace("^", " ").strip()


def dicom_json(base, path, token, params=None):
    records = fetch_json(base, path, "application/dicom+json", token, params)
    if not isinstance(records, list) or not all(isinstance(r, dict) for r in records):
        raise ConnectionFailed("that address is not a DICOMweb server")
    return records


def search_studies(base, name="", token=None):
    params = {"limit": 20, "includefield": "00081030"}
    if name:
        params["PatientName"] = f"*{name}*"
    return [
        {
            "uid": tag(study, "0020000D"),
            "patient": tag(study, "00100010") or "Unnamed patient",
            "date": tag(study, "00080020"),
            "description": tag(study, "00081030"),
            "modalities": "/".join((study.get("00080061") or {}).get("Value") or []),
        }
        for study in dicom_json(base, "studies", token, params)[:20]
        if tag(study, "0020000D")
    ]


def safe_uid(uid):
    if not uid or not set(uid) <= UID_CHARACTERS:
        raise ConnectionFailed("that study identifier is not a DICOM UID")
    return uid


def first_part(content_type, body):
    """The file inside a multipart/related reply."""
    if "multipart/" not in content_type.lower():
        return body
    boundary = next(
        (p.split("=", 1)[1].strip().strip('"') for p in content_type.split(";") if p.strip().lower().startswith("boundary=")),
        None,
    )
    if not boundary:
        raise ConnectionFailed("the server sent a multipart reply without a boundary")
    part = body.split(b"--" + boundary.encode("latin-1"))[1:2]
    _, separator, data = (part[0] if part else b"").partition(b"\r\n\r\n")
    if not separator:
        raise ConnectionFailed("the server sent an empty multipart reply")
    return data.removesuffix(b"\r\n")


def retrieve_image(base, study, token=None):
    """One DICOM file from the study: the middle instance of its first image series."""
    path = f"studies/{safe_uid(study)}/series"
    series = dicom_json(base, path, token)
    images = [s for s in series if tag(s, "00080060") not in ("SR", "PR", "KO")]
    if not images:
        raise ConnectionFailed("that study has no image series")
    path += f"/{safe_uid(tag(images[0], '0020000E'))}/instances"
    instances = sorted(dicom_json(base, path, token), key=lambda i: int(tag(i, "00200013") or 0))
    if not instances:
        raise ConnectionFailed("that series has no images")
    path += f"/{safe_uid(tag(instances[len(instances) // 2], '00080018'))}"
    accept = 'multipart/related; type="application/dicom"; transfer-syntax=1.2.840.10008.1.2.1'
    return first_part(*fetch(base, path, accept, token))


def parse_oru(message):
    """Patient and observations of one HL7 v2 ORU message."""
    segments = [line for line in message.replace("\n", "\r").split("\r") if line]
    if not segments or not segments[0].startswith("MSH") or len(segments[0]) < 8:
        raise ConnectionFailed("not an HL7 v2 message")
    separator, component = segments[0][3], segments[0][4]
    header = segments[0].split(separator)
    patient, observations = "", []
    for fields in (segment.split(separator) for segment in segments[1:]):
        fields += [""] * (12 - len(fields))
        if fields[0] == "PID":
            patient = " ".join(part for part in reversed(fields[5].split(component)[:2]) if part)
        elif fields[0] == "OBX" and fields[5]:
            code = fields[3].split(component)
            observations.append({
                "name": (code[1] if len(code) > 1 and code[1] else code[0])[:60],
                "value": fields[5].split(component)[0][:40],
                "unit": fields[6].split(component)[0][:20],
                "abnormal": fields[8] not in ("", "N"),
            })
    return {
        "controlId": header[9] if len(header) > 9 else "",
        "patient": patient[:120],
        "observations": observations[:100],
    }


def acknowledgement(control_id, code):
    now = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    return f"MSH|^~\\&|EIR||||{now}||ACK|{control_id}|P|2.5\rMSA|{code}|{control_id}\r"


class MonitorHandler(socketserver.BaseRequestHandler):
    def handle(self):
        buffer = b""
        while chunk := self.request.recv(4096):
            buffer += chunk
            while END in buffer:
                frame, buffer = buffer.split(END, 1)
                reply = self.server.feed.receive(frame.lstrip(START))
                self.request.sendall(START + reply.encode() + END)
            if len(buffer) > MAX_MESSAGE:
                return


class MonitorServer(socketserver.ThreadingTCPServer):
    daemon_threads = True


class MonitorFeed:
    """Listens for MLLP messages and keeps the latest ones in memory."""

    def __init__(self):
        self.lock = threading.Lock()
        self.server = None
        self.network = False
        self.messages = deque(maxlen=50)
        self.received = 0

    def receive(self, frame):
        try:
            message = parse_oru(frame.decode("utf-8", "replace"))
        except ConnectionFailed:
            return acknowledgement("", "AR")
        with self.lock:
            self.received += 1
            self.messages.appendleft({
                "id": self.received,
                "receivedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "patient": message["patient"],
                "observations": message["observations"],
            })
        return acknowledgement(message["controlId"], "AA")

    def start(self, port, network=False):
        self.stop()
        try:
            server = MonitorServer(("0.0.0.0" if network else "127.0.0.1", port), MonitorHandler)
        except OSError as error:
            raise ConnectionFailed(f"port {port} is not available") from error
        server.feed = self
        self.network = network
        self.server = server
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def stop(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None

    def state(self):
        with self.lock:
            return {
                "listening": self.server is not None,
                "port": self.server.server_address[1] if self.server else None,
                "network": self.server is not None and self.network,
                "messages": list(self.messages),
            }


monitor = MonitorFeed()
