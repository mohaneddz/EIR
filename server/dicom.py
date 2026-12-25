"""Turn a DICOM image into the 8-bit picture the classifiers expect."""

import io

import numpy as np
import pydicom
from PIL import Image


class BadDicom(ValueError):
    pass


def is_dicom(data):
    return data[128:132] == b"DICM"


def first_value(value):
    return float(value[0] if isinstance(value, pydicom.multival.MultiValue) else value)


def to_image(data):
    """Apply the file's rescale and window settings. A multi-frame file gives its middle frame."""
    try:
        dataset = pydicom.dcmread(io.BytesIO(data))
        pixels = dataset.pixel_array
    except Exception as error:
        raise BadDicom("could not decode this DICOM image; compressed JPEG variants are not supported") from error

    colour = int(dataset.get("SamplesPerPixel", 1)) == 3
    if int(dataset.get("NumberOfFrames", 1)) > 1:
        pixels = pixels[len(pixels) // 2]
    if colour:
        return Image.fromarray(pixels.astype(np.uint8), "RGB")

    values = pixels.astype(np.float32) * float(dataset.get("RescaleSlope", 1)) + float(dataset.get("RescaleIntercept", 0))
    if "WindowCenter" in dataset and "WindowWidth" in dataset:
        centre, width = first_value(dataset.WindowCenter), max(first_value(dataset.WindowWidth), 1.0)
        low, high = centre - width / 2, centre + width / 2
    else:
        low, high = float(values.min()), float(values.max())
    scaled = np.clip((values - low) / max(high - low, 1e-6), 0, 1) * 255
    if dataset.get("PhotometricInterpretation") == "MONOCHROME1":
        scaled = 255 - scaled
    return Image.fromarray(scaled.astype(np.uint8), "L")
