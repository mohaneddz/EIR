"""Check that a running EIR server can classify a sample and read its data folder.

python server/smoke.py [base url]
"""

import json
import sys
import time
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5600"


def call(path, data=None):
    request = urllib.request.Request(
        BASE + path,
        data=json.dumps(data).encode() if data else None,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def wait_for_health(seconds=90):
    deadline = time.monotonic() + seconds
    while True:
        try:
            return call("/api/health")
        except OSError:
            if time.monotonic() > deadline:
                raise
            time.sleep(1)


if __name__ == "__main__":
    wait_for_health()
    sample = call("/api/models/pneumonia")["samples"][0]["file"]
    prediction = call("/api/models/pneumonia/predict", {"sample": sample})
    assert len(prediction["probabilities"]) == 2, prediction
    assert call("/api/patients") == [] or isinstance(call("/api/patients"), list)
    print("server ok")
