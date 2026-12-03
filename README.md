# Donna Talk 1

Open [the viewer](viewer/index.html) in a browser. It runs locally with the files in this folder. Use the phrase menu or Previous and Next to load the waveform, word boundaries, jaw trace and predicted prominence on a shared recording-time axis. Click the plot to seek or a word in the table to highlight its interval and jump to its start. The scatter plot highlights words in the selected phrase.

## Data and methods

- Analysis begins at 210 s. Channel 1 goes to WhisperX Large V3 with Silero speech detection and an English wav2vec2 forced aligner. The viewer uses WhisperX's aligned sentence segments as phrases. Phrase audio includes up to 150 ms of context on each side.
- ProcuMosPP runs on each mono phrase with its phrase-relative word intervals and the supplied `prom_model_full_seed142857.pt` checkpoint. The prominence model was trained on Swedish news speech. The English scores and their correlations are exploratory.
- The primary jaw measure is excursion, the difference between the 95th and 5th percentiles of channel 2 over each aligned word. Jaw readings are in PCM counts. Excursion works with either sensor polarity. The signed percentile endpoints and mean are also available for inspecting the trace's level.
- Correlations use one paired observation per word. The viewer reports pooled Pearson and Spearman coefficients and each phrase's Pearson coefficient. The pooled values are descriptive and retain both within-phrase and between-phrase variation. Coefficients are left blank for fewer than three pairs or when either input is constant.
- The viewer draws the speech envelope and mean jaw signal over 5 ms display bins. The word measurements use the original samples. The transcript and timings are automatic and have not been manually corrected.

## Outputs

| File | Contents |
| --- | --- |
| [Word measurements](analysis/words.csv) | Recording-relative start and end times in seconds, alignment score, model prediction, jaw excursion, mean, and signed percentile endpoints |
| [Correlations](analysis/correlations.json) | Pooled and per-phrase Pearson and Spearman coefficients for jaw excursion, jaw mean, jaw percentiles and word duration |
| [WhisperX alignment](analysis/whisperx.json) | Transcript, phrase and word timings relative to 210 s, and model metadata |
| `analysis/phrases/` | Phrase WAVs, word-interval CSV inputs and raw ProcuMosPP prediction CSVs |

To regenerate from the workspace root using the local models and virtual environments, run:

```bash
HF_HUB_OFFLINE=1 OMP_NUM_THREADS=4 MKL_NUM_THREADS=4 \
  ~/data/dev/whpipe/bin/python -Bu transcribe.py
bash run-prominence.sh
```
