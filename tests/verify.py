"""Compare each page to the corresponding RGB image and optionally to its source PDF."""
from hashlib import sha256
from pathlib import Path
from sys import argv
from zipfile import ZipFile

from PIL import Image
from pypdf import PdfReader

out = Path('tmp/results')
original = PdfReader(argv[1]) if len(argv) > 1 else None
pdfs = [PdfReader(out / name, strict=True) for name in ('local.pdf', 'preview.pdf', 'one.pdf')]
n = len(pdfs[0].pages)
assert n == len(pdfs[1].pages) and len(pdfs[2].pages) == 1
assert not original or len(original.pages) == n
assert (out / 'local.pdf').read_bytes() == (out / 'preview.pdf').read_bytes()


def rgb(page):
    images = page['/Resources']['/XObject']
    assert len(images) == 1
    target = next(iter(images.values())).get_object()
    assert target['/ColorSpace'] == '/DeviceRGB'
    assert target['/Filter'] == '/FlateDecode' and target['/BitsPerComponent'] == 8
    return (target['/Width'], target['/Height']), target.get_data()


with ZipFile(out / 'pages.zip') as archive:
    assert len(archive.namelist()) == n and archive.testzip() is None
    for i in range(n):
        size, data = rgb(pdfs[0].pages[i])
        assert len(data) == size[0] * size[1] * 3
        box = pdfs[0].pages[i].mediabox
        assert abs(float(box.width) / float(box.height) - size[0]/size[1]) < 1e-6
        if original:
            assert (size, data) == rgb(original.pages[i])
        if i == 0:
            assert (size, data) == rgb(pdfs[2].pages[0])
        with archive.open(archive.namelist()[i]) as f:
            with Image.open(f) as im:
                assert im.size == size and im.convert('RGB').tobytes() == data
        print(i+1, size, sha256(data).hexdigest()[:16], 'OK')
