"""Prepare phrase inputs and assemble the word-level analysis and local viewer data."""
import argparse
import csv
import json
import math
from pathlib import Path
import wave

import numpy as np
from scipy.stats import rankdata

RATE = 16000
ANALYSIS = Path("analysis")
PHRASES = ANALYSIS / "phrases"


def load_recording():
    with wave.open("Donna_Talk1.wav", "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (2, 2, RATE):
            raise ValueError("Expected 16 kHz stereo PCM16")
        wav.setpos(210 * RATE)
        return np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").reshape(-1, 2)


def phrase_bounds(segment, length):
    start = max(0, round((segment["start"] - 0.15) * RATE))
    end = min(length, round((segment["end"] + 0.15) * RATE))
    return start, end


def word_bounds(word, length):
    if word.get("start") is None or word.get("end") is None:
        return None
    start = max(0, round(word["start"] * RATE))
    end = min(length, round(word["end"] * RATE))
    return (start, end) if end > start else None


def write_csv(path, rows, fields):
    with path.open("w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def prepare(recording, aligned):
    PHRASES.mkdir(parents=True, exist_ok=True)
    for phrase_id, phrase in enumerate(aligned["segments"], 1):
        start, end = phrase_bounds(phrase, len(recording))
        stem = PHRASES / f"phrase_{phrase_id:03d}"
        with wave.open(str(stem.with_suffix(".wav")), "wb") as wav:
            wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            wav.writeframes(recording[start:end, 0].tobytes())
        rows = []
        for word in phrase["words"]:
            interval = word_bounds(word, len(recording))
            if interval:
                left, right = interval
                rows.append(dict(start=(left - start) / RATE, end=(right - start) / RATE, word=word["word"]))
        if rows:
            write_csv(stem.with_suffix(".csv"), rows, ["start", "end", "word"])


def pearson(x, y):
    if len(x) < 3 or np.ptp(x) == 0 or np.ptp(y) == 0:
        return None
    return float(np.corrcoef(x, y)[0, 1])


def summarize(words):
    paired = [word for word in words if word["prominence"] is not None]
    prominence = [word["prominence"] for word in paired]
    stats = {"n": len(paired), "total": len(words)}
    for metric in ("jaw_excursion", "jaw_mean", "jaw_p05", "jaw_p95", "word_duration"):
        values = [word[metric] for word in paired]
        stats[metric] = {
            "pearson": pearson(values, prominence),
            "spearman": pearson(rankdata(values), rankdata(prominence)),
        }
    return stats


def trace_bins(samples, size=80):
    """Use 5 ms speech envelopes and jaw averages for display."""
    starts = np.arange(0, len(samples), size)
    counts = np.diff(np.append(starts, len(samples)))
    speech, jaw = samples.T
    envelope = np.stack((np.minimum.reduceat(speech, starts), np.maximum.reduceat(speech, starts)), axis=1)
    return envelope.tolist(), np.round(np.add.reduceat(jaw, starts) / counts, 2).tolist()


def assemble(recording, aligned):
    phrases, all_words = [], []
    offset = aligned["recording_offset_seconds"]
    for phrase_id, phrase in enumerate(aligned["segments"], 1):
        start, end = phrase_bounds(phrase, len(recording))
        stem = PHRASES / f"phrase_{phrase_id:03d}"
        predictions = {}
        words = []
        valid = any(word_bounds(word, len(recording)) for word in phrase["words"])
        if valid:
            with stem.with_name(stem.name + "_pred.csv").open(newline="") as file:
                for row in csv.DictReader(file):
                    key = (round(float(row["start"]) * RATE), round(float(row["end"]) * RATE))
                    score = float(row["pred"])
                    if key in predictions or not np.isfinite(score):
                        raise ValueError(f"Invalid prediction in {stem.name}: {row}")
                    predictions[key] = score
        for word_id, word in enumerate(phrase["words"], 1):
            row = dict(phrase=phrase_id, word_index=word_id, word=word["word"],
                       start=None, end=None, word_duration=None, prominence=None,
                       jaw_excursion=None, jaw_mean=None, jaw_p05=None, jaw_p95=None,
                       alignment_score=word.get("score"))
            interval = word_bounds(word, len(recording))
            if interval:
                left, right = interval
                jaw = recording[left:right, 1]
                p05, p95 = (float(value) for value in np.percentile(jaw, [5, 95]))
                row.update(start=round(offset + left / RATE, 6), end=round(offset + right / RATE, 6),
                           word_duration=(right - left) / RATE,
                           prominence=predictions.pop((left - start, right - start), None),
                           jaw_excursion=p95 - p05, jaw_mean=float(np.mean(jaw)),
                           jaw_p05=p05, jaw_p95=p95)
            words.append(row)
        if predictions:
            raise ValueError(f"Unmatched predictions for {stem.name}: {predictions}")
        speech, jaw = trace_bins(recording[start:end])
        phrases.append(dict(id=phrase_id, text=phrase["text"].strip(),
                            start=offset + start / RATE, end=offset + end / RATE,
                            audio=f"../{stem}.wav", words=words,
                            speech=speech, jaw=jaw, stats=summarize(words)))
        all_words.extend(words)
    stats = summarize(all_words)
    max_excursion = max(word["jaw_excursion"] for word in all_words if word["jaw_excursion"] is not None)
    max_prominence = max(word["prominence"] for word in all_words if word["prominence"] is not None)
    data = dict(offset=offset, end=offset + len(recording) / RATE,
                stats=stats, phrases=phrases,
                speech_limit=int(np.abs(recording[:, 0].astype(np.int32)).max()),
                jaw_limits=[int(recording[:, 1].min()), int(recording[:, 1].max())],
                excursion_limit=max(100, 100 * math.ceil(max_excursion / 100)),
                prominence_limit=max(0.5, math.ceil(2 * max_prominence) / 2))
    write_csv(ANALYSIS / "words.csv", all_words, list(all_words[0]))
    (ANALYSIS / "correlations.json").write_text(json.dumps({
        "overall": stats, "phrases": {phrase["id"]: phrase["stats"] for phrase in phrases},
    }, indent=2, allow_nan=False) + "\n")
    Path("viewer/data.js").write_text("window.talkData = " + json.dumps(
        data, separators=(",", ":"), allow_nan=False) + ";\n")
    print(f"{len(phrases)} phrases, {stats['n']} of {stats['total']} words paired")
    print(json.dumps(stats, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["prepare", "assemble"])
    args = parser.parse_args()
    recording = load_recording()
    aligned = json.loads((ANALYSIS / "whisperx.json").read_text())
    if args.stage == "prepare":
        prepare(recording, aligned)
    else:
        assemble(recording, aligned)


if __name__ == "__main__":
    main()
