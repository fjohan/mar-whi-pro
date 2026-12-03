"""Transcribe channel 1 from 210 s onward with the local WhisperX installation."""
import argparse
import gc
import json
from pathlib import Path
import wave

import numpy as np
import torch
import whisperx


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default="large-v3")
    args = parser.parse_args()
    with wave.open("Donna_Talk1.wav", "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (2, 2, 16000):
            raise ValueError("Expected 16 kHz stereo PCM16")
        wav.setpos(210 * 16000)
        audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2")[::2]
    audio = audio.astype(np.float32) / 32768
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Transcribing {len(audio)/16000:.3f} s on {device}", flush=True)
    model = whisperx.load_model(
        args.model, device, language="en", vad_method="silero",
        compute_type="int8_float16" if device == "cuda" else "int8", local_files_only=True,
        threads=4,
    )
    result = model.transcribe(audio, batch_size=4, chunk_size=20, print_progress=True)
    del model
    gc.collect()
    if device == "cuda":
        torch.cuda.empty_cache()

    print("Aligning with English wav2vec2", flush=True)
    align_name = "facebook/wav2vec2-base-960h"
    aligner, metadata = whisperx.load_align_model("en", device, model_name=align_name)
    aligned = whisperx.align(result["segments"], aligner, metadata, audio, device)
    Path("analysis/whisperx.json").write_text(json.dumps({
        "recording_offset_seconds": 210, "asr_model": args.model, "alignment_model": align_name,
        "segments": aligned["segments"],
    }, indent=2) + "\n")
    print(f"Aligned {len(aligned['segments'])} phrases", flush=True)


if __name__ == "__main__":
    main()
