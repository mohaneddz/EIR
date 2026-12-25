"""Freeze the server into src-tauri/binaries/server, so an installed EIR needs no Python.

Run with the server requirements plus PyInstaller installed: python server/build.py
"""

import shutil
from pathlib import Path

import PyInstaller.__main__

SERVER = Path(__file__).resolve().parent
OUTPUT = SERVER.parent / "src-tauri" / "binaries"
WORK = SERVER / "build"

if __name__ == "__main__":
    PyInstaller.__main__.run([
        str(SERVER / "app.py"),
        "--name=eir-server",
        "--onedir",
        "--noconfirm",
        "--clean",
        f"--paths={SERVER}",
        f"--add-data={SERVER / 'models'}:models",
        f"--distpath={WORK / 'dist'}",
        f"--workpath={WORK / 'work'}",
        f"--specpath={WORK}",
        "--exclude-module=torch",
        "--exclude-module=sklearn",
        "--exclude-module=pytest",
        "--exclude-module=setuptools",
        "--hidden-import=onnxruntime",
        "--collect-submodules=pydicom",
    ])
    shutil.rmtree(OUTPUT / "server", ignore_errors=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    shutil.move(WORK / "dist" / "eir-server", OUTPUT / "server")
