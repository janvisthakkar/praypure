import asyncio
import json
from pathlib import Path

import edge_tts

OUT = Path(__file__).resolve().parent
LINES = [
    "घर जागे, उससे पहले आप अगरबत्ती जलाते हैं।",
    "यह पवित्र है।",
    "पवित्र नहीं है चारकोल।",
    "ज्यादातर अगरबत्ती वहीं से शुरू होती है।",
    "Praypure गोमय से शुरू होती है।",
    "देसी गाय का गोबर। हाथ से बनी। चारकोल नहीं।",
    "वही सुबह। हल्का धुआं।",
    "घर में एक प्रार्थना जलाओ।",
    "Praypure.",
]
TEXT = "\n".join(LINES)


async def main():
    comm = edge_tts.Communicate(
        TEXT,
        "hi-IN-SwaraNeural",
        rate="-8%",
        pitch="-1Hz",
        boundary="WordBoundary",
    )
    words = []
    audio = bytearray()
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            words.append(
                {
                    "text": chunk["text"],
                    "offset": chunk["offset"] / 1e7,
                    "duration": chunk["duration"] / 1e7,
                }
            )
    (OUT / "meera-vo.mp3").write_bytes(audio)
    (OUT / "meera-vo.json").write_text(
        json.dumps(words, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    end = words[-1]["offset"] + words[-1]["duration"] if words else 0
    print("words", len(words), "end", round(end, 2), "bytes", len(audio))


if __name__ == "__main__":
    asyncio.run(main())
