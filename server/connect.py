"""Live connections over HTTP. JSON bodies only, so other websites cannot call these without a preflight."""

import io

from flask import Blueprint, jsonify, request, send_file

import fhir
from connectors import ConnectionFailed, monitor, retrieve_image, search_patients, search_studies

connect = Blueprint("connect", __name__, url_prefix="/api/connect")


@connect.app_errorhandler(ConnectionFailed)
def connection_failed(error):
    return jsonify({"error": str(error)}), 400


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ConnectionFailed("expected a JSON object")
    return data


def text(data, key):
    value = data.get(key) or ""
    if not isinstance(value, str) or len(value) > 4000:
        raise ConnectionFailed(f"{key} must be text")
    return value.strip()


@connect.post("/fhir/patients")
def fhir_patients():
    data = body()
    resources = search_patients(text(data, "url"), text(data, "name"), text(data, "token"))
    return jsonify([{"fields": fhir.patient_fields(r), "resource": r} for r in resources])


@connect.post("/dicom/studies")
def dicom_studies():
    data = body()
    return jsonify(search_studies(text(data, "url"), text(data, "name"), text(data, "token")))


@connect.post("/dicom/image")
def dicom_image():
    data = body()
    image = retrieve_image(text(data, "url"), text(data, "study"), text(data, "token"))
    return send_file(io.BytesIO(image), mimetype="application/dicom", download_name="study.dcm")


@connect.get("/monitor")
def monitor_state():
    return jsonify(monitor.state())


@connect.post("/monitor")
def monitor_listen():
    data = body()
    if data.get("listen") is False:
        monitor.stop()
        return jsonify(monitor.state())
    port = data.get("port", 2575)
    if isinstance(port, bool) or not isinstance(port, int) or not 1024 <= port <= 65535:
        raise ConnectionFailed("the port must be between 1024 and 65535")
    monitor.start(port, data.get("network") is True)
    return jsonify(monitor.state())
