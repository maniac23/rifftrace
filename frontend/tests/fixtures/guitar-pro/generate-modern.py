from __future__ import annotations

import re
import tempfile
import zipfile
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent
RAW_DIR = Path(tempfile.gettempdir()) / 'rifftrace-gp-fixtures-raw'

FIXTURES = {
    'complex': ('complex-gp8.gp', '8.1.3', 'GP8'),
    'standard': ('standard-gp7.gp', '7.0.0', 'GP7'),
    'multi': ('multi-track-gpx.gpx', '6', 'GP6'),
    'malformed': ('malformed-repeat-gpx.gpx', '6', 'GP6'),
    'pickupTempo': ('pickup-tempo-gp8.gp', '8.1.3', 'GP8'),
    'overLimit': ('over-limit-gp8.gp', '8.1.3', 'GP8'),
    'practiceJourney': ('practice-journey-gp8.gp', '8.1.3', 'GP8'),
}

for name, (filename, version, description) in FIXTURES.items():
    source = RAW_DIR / f'{name}.zip'
    with zipfile.ZipFile(source) as archive:
        items = [(info, archive.read(info.filename)) for info in archive.infolist()]
    converted = []
    for info, data in items:
        if info.filename == 'Content/score.gpif':
            text = data.decode('utf-8')
            text = re.sub(
                r'<GPVersion>[^<]*</GPVersion>',
                f'<GPVersion>{version}</GPVersion>',
                text,
                count=1,
            )
            text = re.sub(
                r'<EncodingDescription>[^<]*</EncodingDescription>',
                f'<EncodingDescription>{description}</EncodingDescription>',
                text,
                count=1,
            )
            if name == 'complex':
                # Gp7Exporter truncates fractional BPM when writing GPIF.
                text = text.replace('<Value>132 2</Value>', '<Value>132.5 2</Value>')
            data = text.encode('utf-8')
        converted.append((info, data))
    destination = OUT_DIR / filename
    with zipfile.ZipFile(destination, 'w') as archive:
        for info, data in converted:
            archive.writestr(info, data)
    print(destination)
