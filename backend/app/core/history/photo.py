"""A profile photo (M42.1): always stored as our own small JPEG, never as the file that was sent. That drops camera and
location data, and anything else hidden in the file."""

import pymupdf

from app.domain.errors import InvalidInput

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 50_000_000  # a small file can claim a huge picture; measured before anything is decoded
SIDE = 256
MAX_BYTES = 50_000
QUALITIES = (85, 70, 50, 30)
SIGNATURES = (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")


def reencode(data: bytes) -> bytes:
    """The middle square of a JPEG or PNG, SIDE pixels wide. CPU-bound: call it in a thread."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise InvalidInput("photo_too_large")
    if not data.startswith(SIGNATURES):
        raise InvalidInput("not_a_photo")
    try:
        with pymupdf.open(stream=data, filetype="png") as image:  # MuPDF reads the real type, and the rotation
            page = image[0]
            [info] = page.get_image_info()
            if info["width"] * info["height"] > MAX_PIXELS:
                raise InvalidInput("photo_too_large")
            return _square(page)
    except InvalidInput:
        raise
    except Exception:  # MuPDF raises its own types, and plain RuntimeError, for a damaged image
        raise InvalidInput("not_a_photo") from None


def _square(page: pymupdf.Page) -> bytes:
    width, height = page.rect.width, page.rect.height
    scale = SIDE / min(width, height)
    with pymupdf.open() as canvas:
        target = canvas.new_page(width=SIDE, height=SIDE)
        picture = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        left, top = (SIDE - width * scale) / 2, (SIDE - height * scale) / 2
        target.insert_image(pymupdf.Rect(left, top, SIDE - left, SIDE - top), pixmap=picture)
        square = target.get_pixmap(alpha=False)
    for quality in QUALITIES:
        jpeg = square.tobytes("jpeg", jpg_quality=quality)
        if len(jpeg) <= MAX_BYTES:
            break
    return jpeg
