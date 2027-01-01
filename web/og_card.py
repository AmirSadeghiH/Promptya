"""Server-rendered Open Graph card for a prompt post.

Text-only posts used to share with a generic site icon. This draws a 1200x630
PNG from the post's own title and prompt, so every prompt has a real share
image without an external service or stored file.
"""

from __future__ import annotations

from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

CARD_WIDTH = 1200
CARD_HEIGHT = 630


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except Exception:  # pragma: no cover - very old Pillow
        return ImageFont.load_default()


def _wrap(draw, text: str, font, max_width: int, max_lines: int) -> list[str]:
    words = (text or "").split()
    if not words:
        return []
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if draw.textlength(candidate, font=font) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
            if len(lines) >= max_lines:
                break
    if current and len(lines) < max_lines:
        lines.append(current)
    if len(lines) == max_lines and words:
        last = lines[-1]
        while last and draw.textlength(last + "…", font=font) > max_width:
            last = last[:-1].rstrip()
        if last != lines[-1]:
            lines[-1] = last + "…"
    return lines


def _background() -> Image.Image:
    image = Image.new("RGB", (CARD_WIDTH, CARD_HEIGHT), "#07060e")
    draw = ImageDraw.Draw(image)
    # Vertical gradient from deep violet-black to near-black.
    top = (18, 12, 38)
    bottom = (7, 6, 14)
    for y in range(CARD_HEIGHT):
        ratio = y / (CARD_HEIGHT - 1)
        colour = tuple(int(top[i] + (bottom[i] - top[i]) * ratio) for i in range(3))
        draw.line([(0, y), (CARD_WIDTH, y)], fill=colour)
    # Soft aurora circles.
    glow = Image.new("RGB", (CARD_WIDTH, CARD_HEIGHT), "#07060e")
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((-180, -260, 520, 300), fill=(64, 34, 148))
    gdraw.ellipse((820, -220, 1480, 360), fill=(14, 84, 110))
    gdraw.ellipse((360, 420, 1040, 900), fill=(92, 20, 74))
    image = Image.blend(image, glow, 0.32)
    draw = ImageDraw.Draw(image)
    # Thin accent line.
    draw.rectangle([0, 0, CARD_WIDTH, 8], fill="#9b6cff")
    return image


def render_post_card(title: str, prompt: str, author: str = "", language: str = "") -> bytes:
    """Return PNG bytes for one post's social card."""
    image = _background()
    draw = ImageDraw.Draw(image)
    pad = 72

    brand_font = _font(34)
    title_font = _font(58)
    body_font = _font(30)
    meta_font = _font(26)

    # Brand mark + wordmark.
    draw.rounded_rectangle([pad, pad, pad + 46, pad + 46], radius=13, fill="#9b6cff")
    draw.text((pad + 62, pad + 4), "Promptya", font=brand_font, fill="#f5f2ff")

    # Title.
    y = 196
    title_lines = _wrap(draw, title or "Untitled prompt", title_font, CARD_WIDTH - pad * 2, 2)
    for line in title_lines:
        draw.text((pad, y), line, font=title_font, fill="#ffffff")
        y += 72

    # Prompt excerpt.
    y += 18
    prompt_lines = _wrap(draw, prompt or "", body_font, CARD_WIDTH - pad * 2, 3)
    for line in prompt_lines:
        draw.text((pad, y), line, font=body_font, fill="#c9c2e4")
        y += 44

    # Author + footer.
    footer = f"@{author}" if author else ""
    draw.text((pad, CARD_HEIGHT - pad - 30), footer, font=meta_font, fill="#aca6c4")
    right = "AI prompt · image · video · studio"
    right_w = draw.textlength(right, font=meta_font)
    draw.text((CARD_WIDTH - pad - right_w, CARD_HEIGHT - pad - 30), right, font=meta_font, fill="#8d87a6")

    buffer = BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()
