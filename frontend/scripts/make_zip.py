"""Zip a build folder for Amplify manual deployment: files at the zip root, forward slashes.
Usage: python scripts/make_zip.py dist site.zip
(PowerShell's Compress-Archive writes backslash paths that Amplify's unzip can mishandle.)
"""
import os
import sys
import zipfile

src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for name in files:
            full = os.path.join(root, name)
            z.write(full, os.path.relpath(full, src).replace(os.sep, "/"))
print("entries:", zipfile.ZipFile(out).namelist())
