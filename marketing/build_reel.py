"""15-second Praypure Instagram Reel. Original copy. Brand photos only."""
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT.parent / "frontend" / "public" / "assets" / "images"
LOGO_PATH = ROOT.parent / "qr_management" / "public" / "logo.png"
FRAMES = ROOT / "_frames"
OUT = ROOT / "praypure-instagram-reel.mp4"

W, H = 1080, 1920
FPS = 30
FADE = 12  # frames

BROWN = (62, 39, 35)
GOLD = (212, 175, 55)
CREAM = (255, 248, 236)
CREAM_DIM = (232, 220, 196)

FONT_DIR = Path(r"C:\Windows\Fonts")


def font(name, size, index=0):
    return ImageFont.truetype(str(FONT_DIR / name), size, index=index)


HINDI = font("Nirmala.ttc", 86, index=1)
HINDI_SM = font("Nirmala.ttc", 34, index=0)
EN_SUB = font("georgia.ttf", 40)
EN_KICK = font("palab.ttf", 30)
EN_URL = font("palab.ttf", 42)
EN_SMALL = font("segoeui.ttf", 32)


def text_width(text, fnt):
    probe = ImageDraw.Draw(Image.new("RGB", (10, 10)))
    box = probe.textbbox((0, 0), text, font=fnt)
    return box[2] - box[0], box[3] - box[1]


def fit_font(text, fnt, max_w):
    size = fnt.size
    name = fnt.path
    index = getattr(fnt, "index", 0)
    while size > 28 and text_width(text, fnt)[0] > max_w:
        size -= 2
        fnt = ImageFont.truetype(name, size, index=index)
    return fnt


def cover(path, focus, brightness=0.92, color=1.08):
    im = Image.open(path).convert("RGB")
    sw, sh = im.size
    scale = max(1296 / sw, 2304 / sh)
    im = im.resize((int(sw * scale) + 1, int(sh * scale) + 1), Image.Resampling.LANCZOS)
    nw, nh = im.size
    left = max(0, min(int((nw - 1296) * focus[0]), nw - 1296))
    top = max(0, min(int((nh - 2304) * focus[1]), nh - 2304))
    im = im.crop((left, top, left + 1296, top + 2304))
    im = ImageEnhance.Brightness(im).enhance(brightness)
    im = ImageEnhance.Color(im).enhance(color)
    im = ImageEnhance.Contrast(im).enhance(1.05)
    return im


def zoom_frame(master, t, z0=1.0, z1=1.07):
    z = z0 + (z1 - z0) * t
    cw, ch = int(1296 / z), int(2304 / z)
    left = (1296 - cw) // 2
    top = (2304 - ch) // 2
    crop = master.crop((left, top, left + cw, top + ch))
    return crop.resize((W, H), Image.Resampling.LANCZOS)


def gradient(h=H, strength=210, start=0.46):
    layer = Image.new("L", (1, h), 0)
    pix = layer.load()
    begin = int(h * start)
    for y in range(h):
        if y < begin:
            pix[0, y] = 0
        else:
            p = (y - begin) / (h - begin)
            pix[0, y] = int(strength * (p ** 1.15))
    return layer.resize((W, h))


GRAD = gradient()


def shade(photo, amount=1.0):
    mask = GRAD.point(lambda p: int(p * amount))
    veil = Image.new("RGB", (W, H), (28, 16, 12))
    return Image.composite(veil, photo, mask)


def draw_center(overlay, text, fnt, y, fill, tracking=0, shadow=True):
    fnt = fit_font(text, fnt, 920)
    if tracking:
        widths = [text_width(ch, fnt)[0] for ch in text]
        total = sum(widths) + tracking * (len(text) - 1)
        x = (W - total) // 2 - 24
        for ch, cw in zip(text, widths):
            if shadow:
                ImageDraw.Draw(overlay).text((x + 2, y + 3), ch, font=fnt, fill=(0, 0, 0, 150))
            ImageDraw.Draw(overlay).text((x, y), ch, font=fnt, fill=fill)
            x += cw + tracking
        tw, th = total, text_width(text, fnt)[1]
    else:
        tw, th = text_width(text, fnt)
        x = (W - tw) // 2 - 24
        draw = ImageDraw.Draw(overlay)
        if shadow:
            draw.text((x + 2, y + 3), text, font=fnt, fill=(0, 0, 0, 160))
        draw.text((x, y), text, font=fnt, fill=fill)
    return th


def rule(overlay, y):
    draw = ImageDraw.Draw(overlay)
    x0 = W // 2 - 24 - 70
    draw.rectangle((x0, y, x0 + 140, y + 3), fill=GOLD + (255,))


def overlay_lines(blocks, center_y):
    """blocks: list of (text, font, fill, gap_after, tracking or 0)"""
    heights = []
    for text, fnt, fill, gap, tracking in blocks:
        fnt = fit_font(text, fnt, 920)
        _, th = text_width(text, fnt)
        heights.append((text, fnt, fill, gap, tracking, th))
    total = sum(th + gap for *_, gap, _, th in [(a, b, c, d, e, f) for a, b, c, d, e, f in heights]) - heights[-1][3]
    y = int(center_y - total / 2)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    for text, fnt, fill, gap, tracking, th in heights:
        draw_center(layer, text, fnt, y, fill, tracking=tracking)
        y += th + gap
    return layer


def paste_overlay(frame, layer):
    base = frame.convert("RGBA")
    return Image.alpha_composite(base, layer).convert("RGB")


def logo_mark():
    im = Image.open(LOGO_PATH).convert("RGBA")
    pix = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = pix[x, y]
            m = max(r, g, b)
            if m < 28:
                pix[x, y] = (r, g, b, 0)
            elif m < 64:
                pix[x, y] = (r, g, b, int(a * (m - 28) / 36))
    # Crop away the thin rules at the edges if present, keep wordmark.
    target_w = 860
    ratio = target_w / w
    im = im.resize((target_w, int(h * ratio)), Image.Resampling.LANCZOS)
    return im


def scene_specs():
    making = cover(ASSETS / "hero_traditional_making_1764862269417.webp", (0.40, 0.52), 0.78, 1.05)
    burning = cover(ASSETS / "hero_incense_burning_1764862235560.webp", (0.30, 0.42), 0.82, 1.12)
    dhoop = cover(ASSETS / "collection_dhoop_sticks_1764862353813.webp", (0.50, 0.36), 0.9, 1.06)
    return [
        {
            "seconds": 2.7,
            "master": burning,
            "dim": 0.42,
            "shade": 1.35,
            "z": (1.02, 1.08),
            "layer": overlay_lines(
                [
                    ("रोज़ की पूजा", EN_KICK if False else HINDI_SM, GOLD + (255,), 28, 0),
                    ("चारकोल से नहीं.", HINDI, CREAM + (255,), 22, 0),
                    ("Most agarbatti starts there.", EN_SUB, CREAM_DIM + (255,), 0, 0),
                ],
                860,
            ),
        },
        {
            "seconds": 3.5,
            "master": making,
            "dim": 1.0,
            "shade": 1.0,
            "z": (1.0, 1.07),
            "layer": overlay_lines(
                [
                    ("PRAYPURE", EN_KICK, GOLD + (255,), 26, 8),
                    ("गोमय से.", HINDI, CREAM + (255,), 20, 0),
                    ("Desi cow dung. Hand-rolled.", EN_SUB, CREAM_DIM + (255,), 0, 0),
                ],
                1320,
            ),
        },
        {
            "seconds": 3.6,
            "master": burning,
            "dim": 1.0,
            "shade": 1.05,
            "z": (1.04, 1.0),
            "layer": overlay_lines(
                [
                    ("चारकोल नहीं.", HINDI, CREAM + (255,), 20, 0),
                    ("Low smoke. For daily puja.", EN_SUB, CREAM_DIM + (255,), 0, 0),
                ],
                1340,
            ),
        },
        {
            "seconds": 3.3,
            "master": dhoop,
            "dim": 1.0,
            "shade": 0.95,
            "z": (1.0, 1.08),
            "layer": overlay_lines(
                [
                    ("घर की पूजा.", HINDI, CREAM + (255,), 20, 0),
                    ("Light a prayer at home.", EN_SUB, CREAM_DIM + (255,), 0, 0),
                ],
                1360,
            ),
        },
    ]


def end_layer():
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mark = logo_mark()
    x = (W - mark.size[0]) // 2
    y = 700
    layer.paste(mark, (x, y), mark)
    draw_center(layer, "praypure.com", EN_URL, y + mark.size[1] + 36, GOLD + (255,), tracking=2, shadow=False)
    draw_center(layer, "Agarbatti   ·   Dhoop   ·   Cups", EN_SMALL, y + mark.size[1] + 110, CREAM_DIM + (255,), shadow=False)
    return layer


def render_scene(spec, folder, index):
    n = int(round(spec["seconds"] * FPS))
    paths = []
    for i in range(n):
        t = i / max(1, n - 1)
        bg = zoom_frame(spec["master"], t, *spec["z"])
        if spec["dim"] < 1:
            bg = ImageEnhance.Brightness(bg).enhance(spec["dim"])
        bg = shade(bg, spec["shade"])
        frame = paste_overlay(bg, spec["layer"])
        path = folder / f"s{index}_{i:04d}.jpg"
        frame.save(path, quality=94, optimize=True)
        paths.append(path)
    return paths


def render_end(folder):
    n = int(round(3.0 * FPS))
    master = cover(ASSETS / "hero_incense_burning_1764862235560.webp", (0.5, 0.45), 0.55, 1.05)
    layer = end_layer()
    # Solid brand field with a hint of the puja photo, so the lockup stays readable.
    plate = Image.new("RGB", (1296, 2304), BROWN)
    hint = ImageEnhance.Brightness(master).enhance(0.28)
    plate = Image.blend(plate, hint, 0.35)
    paths = []
    for i in range(n):
        t = i / max(1, n - 1)
        bg = zoom_frame(plate, t, 1.0, 1.04)
        frame = paste_overlay(bg, layer)
        path = folder / f"s4_{i:04d}.jpg"
        frame.save(path, quality=94, optimize=True)
        paths.append(path)
    return paths


def blend_pair(a_path, b_path, alpha):
    a = Image.open(a_path).convert("RGB")
    b = Image.open(b_path).convert("RGB")
    return Image.blend(a, b, alpha)


def encode(frame_iter, n_frames, audio_path):
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [
        ffmpeg, "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
    ]
    if audio_path and audio_path.exists():
        cmd += ["-i", str(audio_path), "-shortest"]
    cmd += [
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium",
        "-movflags", "+faststart",
    ]
    if audio_path and audio_path.exists():
        cmd += ["-c:a", "aac", "-b:a", "160k"]
    cmd.append(str(OUT))
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        for frame in frame_iter:
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        code = proc.wait()
    except Exception:
        proc.kill()
        raise
    if code != 0:
        raise RuntimeError(f"ffmpeg exited with code {code}")
    return n_frames / FPS


def make_audio(duration):
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    path = ROOT / "_bed.wav"
    # Quiet drone only, so the Reel can also run muted. Replace in Instagram if you add music.
    expr = (
        "0.045*sin(2*PI*92*t)"
        "+0.02*sin(2*PI*138*t)"
        "+0.012*sin(2*PI*184*t)"
    )
    cmd = [
        ffmpeg, "-y",
        "-f", "lavfi", "-i", f"aevalsrc={expr}:s=44100:d={duration:.3f}",
        "-af", f"lowpass=f=700,afade=t=in:st=0:d=0.8,afade=t=out:st={max(0, duration-1.4):.3f}:d=1.4",
        str(path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(result.stderr[-800:])
        return None
    return path


def main():
    if FRAMES.exists():
        for old in FRAMES.glob("*.jpg"):
            old.unlink()
    FRAMES.mkdir(parents=True, exist_ok=True)

    scenes = []
    for i, spec in enumerate(scene_specs()):
        print(f"rendering scene {i + 1}")
        scenes.append(render_scene(spec, FRAMES, i))
    print("rendering end card")
    scenes.append(render_end(FRAMES))

    # Build the playback list with crossfades.
    sequence = []
    for s in range(len(scenes)):
        clip = scenes[s]
        if s == 0:
            sequence.extend(clip[:-FADE] if len(scenes) > 1 else clip)
            continue
        prev = scenes[s - 1]
        for i in range(FADE):
            sequence.append(("blend", prev[-FADE + i], clip[i], (i + 1) / (FADE + 1)))
        sequence.extend(clip[FADE:-FADE] if s < len(scenes) - 1 else clip[FADE:])

    def frames():
        for item in sequence:
            if isinstance(item, tuple):
                yield blend_pair(item[1], item[2], item[3])
            else:
                yield Image.open(item).convert("RGB")

    duration = len(sequence) / FPS
    print(f"encoding {len(sequence)} frames ({duration:.2f}s)")
    audio = make_audio(duration)
    encode(frames(), len(sequence), audio)
    if audio and audio.exists():
        audio.unlink()
    for old in FRAMES.glob("*.jpg"):
        old.unlink()
    FRAMES.rmdir()
    print(OUT)


if __name__ == "__main__":
    main()
