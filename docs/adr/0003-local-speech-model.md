# ADR 0003: Revision-pinned local Whisper

Status: Superseded by the v2 rewrite (see `Habla — Build Plan v2`), which
removes voice (speech-to-text, text-to-speech, and microphone capture)
entirely in favor of a typed-only interaction model. This ADR is kept for
history; nothing it describes is present in the current source.

## Context

Speech transcription must run in the browser and must not upload audio. Model
downloads are large and should be deferred until the learner starts recording.

## Decision

- Use Transformers.js automatic speech recognition in a dedicated worker.
- Offer `onnx-community/whisper-tiny` and `onnx-community/whisper-base`.
- Pin each model to an immutable Hub revision and use WebGPU when it loads,
  falling back to the WASM backend.
- Cache through the browser Cache API. The learner can remove Transformers.js
  caches in Settings.

## Consequences

The first transcription can take time and storage. The browser model cache is
separate from the service-worker shell cache. WASM runs without cross-origin
isolation; this avoids blocking Hugging Face model fetches under COEP.

## Sources

- Transformers.js pipeline options: https://huggingface.co/docs/transformers.js/pipelines
- Whisper Tiny model card: https://huggingface.co/onnx-community/whisper-tiny
- Whisper Base model card: https://huggingface.co/onnx-community/whisper-base
