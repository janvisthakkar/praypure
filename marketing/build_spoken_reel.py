"""Cut the Praypure Reel to Meera's recorded script."""
import json
import subprocess
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

import build_reel as base

ROOT = Path(__file__).resolve().parent
WORDS = json.loads((ROOT / "meera-vo.json").read_text(encoding="utf-8"))
VOICE = ROOT / "meera-vo.mp3"
OUT = ROOT / "praypure-reel-morning.mp4"
W, H, FPS = base.W, base.H, base.FPS

HINDI = ImageFont.truetype(str(base.FONT_DIR / "Nirmala.ttc"), 78, index=1)
HINDI_BIG = ImageFont.truetype(str(base.FONT_DIR / "Nirmala.ttc"), 110, index=1)


def find_word(text, start=0):
    for i, word in enumerate(WORDS):
        if i >= start and word["text"] == text:
            return i, word["offset"]
    raise KeyError(text)


def audio_duration():
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    result = subprocess.run([ffmpeg, "-i", str(VOICE)], capture_output=True, text=True)
    for line in result.stderr.splitlines():
        if "Duration:" in line:
            stamp = line.split("Duration:")[1].split(",")[0].strip()
            hh, mm, ss = stamp.split(":")
            return int(hh) * 3600 + int(mm) * 60 + float(ss)
    raise RuntimeError("could not read voice duration")


def caption_layer(text, big=False, y=1360):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    font = HINDI_BIG if big else HINDI
    base.draw_center(layer, text, font, y, base.CREAM + (255,))
    return layer


def logo_layer():
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mark = base.logo_mark()
    x = (W - mark.size[0]) // 2
    y = 700
    layer.paste(mark, (x, y), mark)
    base.draw_center(
        layer, "praypure.com", base.EN_URL, y + mark.size[1] + 36, base.GOLD + (255,), tracking=2, shadow=False
    )
    base.draw_center(
        layer,
        "Agarbatti   ·   Dhoop   ·   Cups",
        base.EN_SMALL,
        y + mark.size[1] + 110,
        base.CREAM_DIM + (255,),
        shadow=False,
    )
    return layer


def prepare():
    burn = base.cover(base.ASSETS / "hero_incense_burning_1764862235560.webp", (0.30, 0.42), 0.84, 1.12)
    making = base.cover(base.ASSETS / "hero_traditional_making_1764862269417.webp", (0.40, 0.52), 0.78, 1.05)
    dhoop = base.cover(base.ASSETS / "collection_dhoop_sticks_1764862353813.webp", (0.50, 0.36), 0.9, 1.06)
    dark = ImageEnhance.Brightness(burn).enhance(0.22)
    plate = Image.new("RGB", (1296, 2304), base.BROWN)
    plate = Image.blend(plate, ImageEnhance.Brightness(burn).enhance(0.45), 0.35)

    i_char, t_char = find_word("पवित्र")
    # The second पवित्र is the turn: "पवित्र नहीं है चारकोल।"
    i_char, t_char = find_word("पवित्र", i_char + 1)
    i_brand, t_brand = find_word("Praypure")
    _, t_morning = find_word("वही")
    i_home, t_home = find_word("घर", 1)
    _, t_logo = find_word("Praypure", i_brand + 1)
    _, t_yeh = find_word("यह")
    _, t_most = find_word("ज्यादातर")
    _, t_desi = find_word("देसी")
    end = audio_duration() + 0.45

    shots = [
        {"t0": 0.0, "t1": t_char, "master": burn, "shade": 1.05, "z": (1.0, 1.06), "mode": "lower",
         "caps": [(0.0, "सुबह की पूजा"), (t_yeh, "यह पवित्र है")]},
        {"t0": t_char, "t1": t_brand, "master": dark, "shade": 0.35, "z": (1.02, 1.06), "mode": "center",
         "caps": [(t_char, "चारकोल"), (t_most, "ज़्यादातर अगरबत्ती")]},
        {"t0": t_brand, "t1": t_morning, "master": making, "shade": 1.0, "z": (1.0, 1.06), "mode": "lower",
         "caps": [(t_brand, "गोमय से"), (t_desi, "हाथ से बनी")]},
        {"t0": t_morning, "t1": t_home, "master": dhoop, "shade": 0.95, "z": (1.0, 1.07), "mode": "lower",
         "caps": [(t_morning, "हल्का धुआँ")]},
        {"t0": t_home, "t1": t_logo, "master": burn, "shade": 1.05, "z": (1.04, 1.0), "mode": "lower",
         "caps": [(t_home, "एक प्रार्थना")]},
        {"t0": t_logo, "t1": end, "master": plate, "shade": 0.0, "z": (1.0, 1.03), "mode": "logo",
         "caps": []},
    ]
    for shot in shots:
        layers = []
        for t, text in shot["caps"]:
            big = shot["mode"] == "center"
            y = 860 if big else 1380
            layers.append((t, caption_layer(text, big=big, y=y)))
        shot["layers"] = layers
        shot["logo"] = logo_layer() if shot["mode"] == "logo" else None
    return shots


def frame_at(shots, t):
    shot = shots[-1]
    for candidate in shots:
        if candidate["t0"] <= t < candidate["t1"]:
            shot = candidate
            break
    local = (t - shot["t0"]) / max(0.001, shot["t1"] - shot["t0"])
    bg = base.zoom_frame(shot["master"], local, *shot["z"])
    if shot["shade"]:
        bg = base.shade(bg, shot["shade"])
    if shot["mode"] == "logo":
        return base.paste_overlay(bg, shot["logo"])
    layer = None
    for start, overlay in shot["layers"]:
        if t >= start:
            layer = overlay
    if layer is None:
        return bg
    return base.paste_overlay(bg, layer)


def main():
    shots = prepare()
    duration = shots[-1]["t1"]
    n = int(round(duration * FPS))
    print(f"encoding {n} frames, {duration:.2f}s")
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [
        ffmpeg, "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
        "-i", str(VOICE),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "veryfast",
        "-c:a", "aac", "-b:a", "160k",
        "-movflags", "+faststart",
        "-shortest",
        str(OUT),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        for i in range(n):
            frame = frame_at(shots, i / FPS)
            proc.stdin.write(frame.tobytes())
            if i % (FPS * 5) == 0:
                print(f"  {i / FPS:.0f}s")
        proc.stdin.close()
        code = proc.wait()
    except Exception:
        proc.kill()
        raise
    if code != 0:
        raise RuntimeError(f"ffmpeg exited {code}")
    print(OUT)


if __name__ == "__main__":
    main()
