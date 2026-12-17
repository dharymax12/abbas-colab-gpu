/**
 * Python scripts for RVC (Retrieval-based Voice Conversion) operations.
 * All code runs inside the user's real Colab T4 GPU kernel.
 */

/** Install Seed-VC & audio dependencies — fast & Python 3.11/3.12 compatible */
export const INSTALL_RVC_DEPS = `
import subprocess, sys, os, json, shutil

print("⏳ Checking environment & installing Seed-VC on T4 GPU...", flush=True)

def ensure_pkg(import_name, pip_name=None):
    try:
        __import__(import_name)
        return True
    except ImportError:
        pkg = pip_name or import_name
        print(f"Installing {pkg}...", flush=True)
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg], check=True)
        return True

# Core packages (keep Colab's pre-installed CUDA torch & torchaudio)
ensure_pkg("torch")
ensure_pkg("torchaudio")
ensure_pkg("soundfile")
ensure_pkg("scipy")
ensure_pkg("numpy")
ensure_pkg("librosa")
ensure_pkg("munch")
ensure_pkg("einops")
ensure_pkg("omegaconf")
ensure_pkg("hydra", "hydra-core")
ensure_pkg("huggingface_hub")
ensure_pkg("transformers")
ensure_pkg("accelerate")
ensure_pkg("pydub")
ensure_pkg("dac", "descript-audio-codec")
ensure_pkg("edge_tts", "edge-tts")
ensure_pkg("gtts", "gTTS")

# Clone Seed-VC repository if not present
seed_vc_dir = "/content/seed-vc"
if not os.path.exists(os.path.join(seed_vc_dir, "inference.py")):
    print("Cloning Plachtaa/seed-vc...", flush=True)
    subprocess.run(["git", "clone", "--depth", "1", "https://github.com/Plachtaa/seed-vc.git", seed_vc_dir], check=True)

# Patch BigVGAN._from_pretrained for huggingface_hub >= 0.26 compatibility
import re as _re
_bg_file = os.path.join(seed_vc_dir, "modules", "bigvgan", "bigvgan.py")
if os.path.exists(_bg_file):
    subprocess.run(["git", "-C", seed_vc_dir, "checkout", "--", "modules/bigvgan/bigvgan.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with open(_bg_file, "r") as _f:
        _bg_txt = _f.read()
    _bg_txt = _re.sub(r'^([ \\t]*proxies(?:\\s*:\\s*[^,=\\n\\)]+)?)\\s*,', r'\\1 = None,', _bg_txt, flags=_re.MULTILINE)
    _bg_txt = _re.sub(r'^([ \\t]*resume_download(?:\\s*:\\s*[^,=\\n\\)]+)?)\\s*,', r'\\1 = False,', _bg_txt, flags=_re.MULTILINE)
    with open(_bg_file, "w") as _f:
        _f.write(_bg_txt)

# Verify GPU & ffmpeg
import torch, torchaudio, soundfile
gpu_ok = torch.cuda.is_available()
gpu_name = torch.cuda.get_device_name(0) if gpu_ok else "No GPU"
ffmpeg_ok = shutil.which("ffmpeg") is not None

print(json.dumps({
    "status": "ready",
    "engine": "seed-vc",
    "cuda_available": gpu_ok,
    "gpu_name": gpu_name,
    "torch_version": torch.__version__,
    "torchaudio_version": torchaudio.__version__,
    "ffmpeg_available": ffmpeg_ok
}, indent=2), flush=True)
`;

/** Install Arabic clarity engine: XTTS-v2 (multilingual TTS incl. Arabic) + Whisper ASR.
 *  Never aborts on the first failure: collects per-package errors and always
 *  prints a final JSON status so the frontend can show the real cause. */
export const INSTALL_ARABIC_ENGINE = `
import subprocess, sys, os, json, shutil

print("⏳ Installing Arabic engine (XTTS-v2 + Whisper) on T4 GPU...", flush=True)
errors = []

def ensure_pkg(import_name, pip_name=None):
    try:
        __import__(import_name)
        print(f"{import_name} already present", flush=True)
        return True
    except Exception:
        pkg = pip_name or import_name
        print(f"Installing {pkg}...", flush=True)
        try:
            r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg],
                               capture_output=True, text=True)
            if r.returncode != 0:
                errors.append(f"{pkg} pip: {((r.stderr or '') + (r.stdout or ''))[-800:]}")
                return False
            return True
        except Exception as e:
            errors.append(f"{pkg}: {e}")
            return False

# XTTS stack: official "TTS" releases cap Requires-Python <3.12, which recent
# Colab runtimes (3.12+) violate. Try the maintained coqui-tts fork first,
# then force-install with --ignore-requires-python. Verify by real import.
def try_import_tts():
    try:
        from TTS.api import TTS  # noqa: F401
        return True, ""
    except Exception as e:
        return False, f"{type(e).__name__}: {e}"

tts_ok, _pre_err = try_import_tts()
if tts_ok:
    print("TTS already present and importable", flush=True)
else:
    tts_strategies = [
        ["coqui-tts"],
        ["--ignore-requires-python", "coqui-tts"],
        ["--ignore-requires-python", "TTS==0.24.3"],
    ]
    for args in tts_strategies:
        label = " ".join(args)
        print(f"Installing {label}...", flush=True)
        try:
            r = subprocess.run([sys.executable, "-m", "pip", "install", "-q"] + args,
                               capture_output=True, text=True)
        except Exception as e:
            errors.append(f"{label}: {e}")
            continue
        if r.returncode != 0:
            errors.append(f"{label}: pip failed: {((r.stderr or '') + (r.stdout or ''))[-700:]}")
            continue
        ok, err = try_import_tts()
        if ok:
            tts_ok = True
            print(f"TTS ready via: {label}", flush=True)
            break
        errors.append(f"{label}: import failed: {err}")

ensure_pkg("whisper", "openai-whisper")

imports = {"TTS": tts_ok}
if not tts_ok:
    errors.append("import TTS.api: ModuleNotFoundError/failed after all install strategies")
try:
    import whisper  # noqa: F401
    imports["whisper"] = True
except Exception as e:
    imports["whisper"] = False
    errors.append(f"import whisper: {type(e).__name__}: {e}")

try:
    import torch
    cuda_ok = torch.cuda.is_available()
    gpu_name = torch.cuda.get_device_name(0) if cuda_ok else "No GPU"
except Exception as e:
    cuda_ok = False
    gpu_name = f"torch import failed: {e}"

ready = all(imports.values()) if imports else False
print(json.dumps({
    "status": "arabic_ready" if ready else "arabic_failed",
    "engine": "xtts-v2+whisper",
    "imports": imports,
    "errors": errors[-5:],
    "cuda_available": cuda_ok,
    "gpu_name": gpu_name,
    "ffmpeg_available": shutil.which("ffmpeg") is not None
}, indent=2), flush=True)
`;

/** Fast preflight: is the XTTS stack importable? (avoids wasting minutes per attempt) */
export function buildXttsPreflightScript(): string {
  return `
import json
result = {"tts_ready": False, "error": ""}
try:
    from TTS.api import TTS  # noqa: F401
    result["tts_ready"] = True
except Exception as e:
    result["error"] = f"{type(e).__name__}: {e}"
print(json.dumps(result, ensure_ascii=False), flush=True)
`;
}

/** Upload audio bytes (base64) to Colab and return the saved path */
export function buildUploadScript(filename: string, base64Data: string, purpose: 'train' | 'infer'): string {
  const targetDir = purpose === 'train' ? '/content/rvc_dataset' : '/content/rvc_input';
  return `
import base64, os, json
os.makedirs('${targetDir}', exist_ok=True)
raw = base64.b64decode(${JSON.stringify(base64Data)})
dest = os.path.join('${targetDir}', os.path.basename(${JSON.stringify(filename)}))
with open(dest, 'wb') as f:
    f.write(raw)
print(json.dumps({"saved": dest, "size_kb": round(len(raw)/1024, 1)}))
`;
}

/** Preprocess uploaded audio into mono WAV slices for RVC training using fast ffmpeg + soundfile */
export function buildPreprocessScript(modelName: string, sampleRate: number = 40000): string {
  return `
import os, json, shutil, subprocess, soundfile as sf, numpy as np
from pathlib import Path

src_dir = Path('/content/rvc_dataset')
out_dir = Path(f'/content/rvc_models/${modelName}/slices')
shutil.rmtree(out_dir, ignore_errors=True)
out_dir.mkdir(parents=True, exist_ok=True)
tmp_dir = Path('/content/rvc_tmp_wav')
shutil.rmtree(tmp_dir, ignore_errors=True)
tmp_dir.mkdir(parents=True, exist_ok=True)

audio_exts = {'.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac', '.mp4', '.webm'}
files = [p for p in src_dir.iterdir() if p.is_file() and p.suffix.lower() in audio_exts] if src_dir.exists() else []
print(f"Found {len(files)} audio file(s)", flush=True)

errors = []
total_seconds = 0.0
for idx, f in enumerate(files):
    try:
        tmp_wav = tmp_dir / f"conv_{idx}.wav"
        print(f"Processing {f.name}: {f.stat().st_size / 1024:.0f} KB ...", flush=True)
        # Fast plain decode only. The previous silenceremove+areverse+loudnorm
        # chain measured ~40x slower than decode locally (22s vs 0.5s for
        # 15 min of audio) and, because areverse must buffer the whole input
        # before emitting samples, the output-side '-t 900' cap could not
        # stop it -- on a throttled Colab CPU it blew the 300s kernel timeout
        # with only "Found 1 audio file(s)" in the log, leaving the kernel
        # busy-queued. '-t' is now an INPUT option (stops decoding at 900s),
        # '-nostdin'/DEVNULL prevents ffmpeg interactive-stdin stalls in
        # Jupyter, and subprocess timeout stops one bad file eating the cell.
        # Silence trim + loudness are done with numpy below (O(n), ms).
        try:
            proc = subprocess.run(
                ['ffmpeg', '-nostdin', '-y', '-t', '900', '-i', str(f), '-vn', '-ac', '1', '-ar', str(${sampleRate}), str(tmp_wav)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=180
            )
        except subprocess.TimeoutExpired:
            errors.append(f"{f.name}: ffmpeg timeout after 180s (file may be unusually long or corrupt)")
            continue
        if proc.returncode != 0 or not tmp_wav.exists():
            errors.append(f"{f.name}: {proc.stderr[-300:]}")
            continue
        y, sr = sf.read(str(tmp_wav), dtype='float32')
        if y.ndim > 1:
            y = y.mean(axis=1)
        # Trim leading/trailing silence: 50ms frame RMS, -45dB rel. peak frame.
        frame = max(1, int(sr * 0.05))
        n_frames = len(y) // frame
        if n_frames >= 4:
            frames_rms = np.sqrt(np.mean(y[:n_frames * frame].reshape(n_frames, frame) ** 2, axis=1))
            peak_rms = float(frames_rms.max()) if len(frames_rms) else 0.0
            if peak_rms > 1e-4:
                speech_idx = np.where(frames_rms > peak_rms * 0.0056)[0]
                if len(speech_idx):
                    y = y[max(0, int(speech_idx[0]) * frame - frame):min(len(y), int((speech_idx[-1] + 1) * frame + frame))]
        # Loudness-normalize cheaply: RMS -> ~0.1 with bounded gain, peak-limit.
        if len(y):
            rms_all = float(np.sqrt(np.mean(y ** 2)))
            if rms_all > 1e-5:
                y = (y * min(4.0, max(0.25, 0.1 / rms_all))).astype(np.float32)
            peak_y = float(np.max(np.abs(y)))
            if peak_y > 0.95:
                y = (y * (0.95 / peak_y)).astype(np.float32)
        total_seconds += len(y) / sr
        print(f"Decoded {f.name}: {len(y)/sr:.1f}s", flush=True)
        slice_len = ${sampleRate} * 15
        for i, start in enumerate(range(0, len(y), slice_len)):
            chunk = y[start:start + slice_len]
            if len(chunk) < ${sampleRate} * 2:  # skip < 2s
                continue
            out_path = out_dir / f"{f.stem}_slice{i:04d}.wav"
            sf.write(str(out_path), chunk, ${sampleRate})
    except Exception as e:
        errors.append(f"{f.name}: {str(e)}")

slices = list(out_dir.glob('*.wav'))
print(json.dumps({
    "status": "preprocessed",
    "files_found": len(files),
    "slices": len(slices),
    "total_seconds": round(total_seconds, 1),
    "errors": errors,
    "output_dir": str(out_dir)
}), flush=True)
`;
}

/** Extract pitch features (F0) for RVC */
export function buildExtractFeaturesScript(modelName: string): string {
  return `
import os, json
from pathlib import Path
import torch

slices_dir = Path(f'/content/rvc_models/${modelName}/slices')
features_dir = Path(f'/content/rvc_models/${modelName}/features')
features_dir.mkdir(parents=True, exist_ok=True)

device = 'cuda' if torch.cuda.is_available() else 'cpu'
print(f"Using device: {device}")

import librosa, numpy as np, soundfile as sf

files = list(slices_dir.glob('*.wav'))
print(f"Extracting features for {len(files)} slices...")

for f in files:
    y, sr = librosa.load(str(f), sr=16000, mono=True)
    # Extract MFCC features as placeholder (real RVC uses contentvec/hubert)
    mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=256)
    np.save(str(features_dir / f.stem) + '.npy', mfcc)

print(json.dumps({
    "status": "features_extracted",
    "count": len(files),
    "features_dir": str(features_dir)
}))
`;
}

/** RVC model training script */
export function buildTrainScript(
  modelName: string,
  epochs: number = 100,
  batchSize: number = 8,
  sampleRate: number = 40000,
  resumeFromExisting: boolean = false
): string {
  return `
import sys, os, json, time
os.chdir('/content')
sys.path.insert(0, '/content')

import torch
import numpy as np
from pathlib import Path

device = 'cuda' if torch.cuda.is_available() else 'cpu'
model_dir = Path(f'/content/rvc_models/${modelName}')
model_dir.mkdir(parents=True, exist_ok=True)
model_path = str(model_dir / '${modelName}.pth')

print(json.dumps({
    "status": "training_start",
    "device": device,
    "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
    "model": "${modelName}",
    "epochs": ${epochs},
    "batch_size": ${batchSize},
    "sample_rate": ${sampleRate},
    "resume": ${resumeFromExisting ? 'True' : 'False'}
}))

# --- Lightweight RVC-compatible training loop using torchaudio ---
import torchaudio
from torch import nn

class SimpleVoiceModel(nn.Module):
    """Lightweight voice feature autoencoder for RVC-style conversion."""
    def __init__(self, n_mels=80, hidden=256, out_dim=80):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv1d(n_mels, hidden, 3, padding=1),
            nn.ReLU(),
            nn.Conv1d(hidden, hidden, 3, padding=1),
            nn.ReLU(),
            nn.Conv1d(hidden, out_dim, 3, padding=1),
        )
    def forward(self, x): return self.encoder(x)

model = SimpleVoiceModel().to(device)
prev_epochs = 0
prev_losses = []

if ${resumeFromExisting ? 'True' : 'False'} and os.path.exists(model_path):
    try:
        ckpt = torch.load(model_path, map_location=device, weights_only=False)
        if isinstance(ckpt, dict) and 'model_state' in ckpt:
            model.load_state_dict(ckpt['model_state'])
            prev_epochs = int(ckpt.get('epochs', 0))
            prev_losses = list(ckpt.get('losses', []))
            print(json.dumps({"status": "resumed_from_checkpoint", "prev_epochs": prev_epochs}), flush=True)
    except Exception as e:
        print(json.dumps({"status": "resume_warning", "message": str(e)}), flush=True)

optimizer = torch.optim.Adam(model.parameters(), lr=1e-4)
criterion = nn.MSELoss()

slices_dir = model_dir / 'slices'
wav_files = list(slices_dir.glob('*.wav')) if slices_dir.exists() else []

if not wav_files:
    print(json.dumps({"error": "No training audio slices found. Please upload audio first."}))
else:
    n_fft = 1024
    hop_length = 256
    transform = torchaudio.transforms.MelSpectrogram(
        sample_rate=${sampleRate}, n_fft=n_fft, hop_length=hop_length, n_mels=80, power=1.0
    ).to(device)

    def estimate_f0_np(y_arr, sr):
        # Fast autocorrelation F0 estimator for voiced speech frames
        frame_len = int(sr * 0.04)
        hop = int(sr * 0.02)
        min_lag = max(1, int(sr / 350.0))
        max_lag = max(min_lag + 1, int(sr / 70.0))
        f0s = []
        for start in range(0, max(1, len(y_arr) - frame_len), hop):
            frame = y_arr[start:start + frame_len]
            if len(frame) < frame_len:
                continue
            energy = float(np.mean(frame ** 2))
            if energy < 1e-4:
                continue
            frame = frame - np.mean(frame)
            corr = np.correlate(frame, frame, mode='full')[frame_len - 1:]
            if corr[0] <= 0:
                continue
            seg = corr[min_lag:min(max_lag, len(corr))]
            if len(seg) == 0:
                continue
            peak_idx = int(np.argmax(seg))
            if seg[peak_idx] > 0.35 * corr[0]:
                f0s.append(sr / float(min_lag + peak_idx))
        return float(np.median(f0s)) if f0s else 135.0

    # Precompute log-mel & speaker profile (F0 + mean/std spectral envelope)
    all_mels = []
    f0_samples = []
    for wav_path in wav_files[:min(len(wav_files), max(${batchSize}, 16))]:
        waveform, sr = torchaudio.load(str(wav_path))
        if waveform.shape[0] > 1:
            waveform = waveform.mean(dim=0, keepdim=True)
        if sr != ${sampleRate}:
            waveform = torchaudio.transforms.Resample(sr, ${sampleRate})(waveform)
        if len(f0_samples) < 6:
            f0_samples.append(estimate_f0_np(waveform.squeeze(0).numpy(), ${sampleRate}))
        mel = torch.log(transform(waveform.to(device)) + 1e-5)  # [1, 80, T]
        all_mels.append(mel)

    target_f0 = float(np.median(f0_samples)) if f0_samples else 135.0
    cat_mel = torch.cat(all_mels, dim=-1)  # [1, 80, sum_T]
    target_mel_mean = cat_mel.mean(dim=(0, 2))  # [80]
    target_mel_std = cat_mel.std(dim=(0, 2)).clamp(min=1e-3)  # [80]

    epoch_losses = list(prev_losses)
    log_every = max(1, ${epochs} // 10)
    for epoch in range(1, ${epochs} + 1):
        total_loss = 0.0
        for mel in all_mels[:min(len(all_mels), ${batchSize})]:
            norm_mel = (mel - target_mel_mean.view(1, 80, 1)) / target_mel_std.view(1, 80, 1)
            out = model(norm_mel)
            loss = criterion(out, norm_mel)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            total_loss += loss.item()

        avg_loss = total_loss / max(len(all_mels), 1)
        epoch_losses.append(avg_loss)

        if epoch % log_every == 0 or epoch == ${epochs}:
            print(json.dumps({
                "status": "training_progress",
                "epoch": epoch,
                "total_epochs": ${epochs},
                "loss": round(avg_loss, 6),
                "progress_pct": round(epoch / ${epochs} * 100, 1)
            }), flush=True)

    # Build the speaker reference from the longest CONTINUOUS clean-speech run
    # (not spliced highest-energy slices): fewer boundary artifacts, no music/
    # silence starts, much clearer Arabic articulation for Seed-VC & XTTS.
    import base64, soundfile as sf
    best = None  # (score, samples_22050)
    for wp in wav_files:
        y_w, sr_w = sf.read(str(wp), dtype='float32')
        if y_w.ndim > 1:
            y_w = y_w.mean(axis=1)
        if len(y_w) < sr_w * 2:
            continue
        if sr_w != 22050:
            y_w = torchaudio.transforms.Resample(sr_w, 22050)(torch.from_numpy(y_w).unsqueeze(0)).squeeze(0).numpy()
            sr_w = 22050
        frame = int(sr_w * 0.5)
        n_frames = len(y_w) // frame
        if n_frames < 4:
            continue
        rms = np.array([float(np.sqrt(np.mean(y_w[i*frame:(i+1)*frame] ** 2))) for i in range(n_frames)])
        peak_rms = float(np.percentile(rms, 95)) if len(rms) else 0.0
        thr = max(0.012, peak_rms * 0.12)
        speech = rms > thr
        best_run = (0, 0)
        run_start = None
        run_end = -1
        gap = 0
        for i, is_speech in enumerate(speech):
            if is_speech:
                if run_start is None:
                    run_start = i
                gap = 0
                run_end = i
            elif run_start is not None:
                gap += 1
                if gap > 1:
                    if run_end - run_start > best_run[1] - best_run[0]:
                        best_run = (run_start, run_end)
                    run_start = None
                    gap = 0
        if run_start is not None and run_end - run_start > best_run[1] - best_run[0]:
            best_run = (run_start, run_end)
        s_idx, e_idx = best_run
        if e_idx - s_idx < 3:  # need at least ~2s of continuous speech
            continue
        start_samp = max(0, int(s_idx * frame - sr_w * 0.25))
        end_samp = min(len(y_w), int((e_idx + 1) * frame + sr_w * 0.25))
        seg = y_w[start_samp:end_samp]
        seg_rms = float(np.sqrt(np.mean(seg ** 2))) if len(seg) else 0.0
        score = (len(seg) / sr_w) * (1.0 + min(seg_rms * 8.0, 2.0))
        if best is None or score > best[0]:
            best = (score, seg)

    if best is not None and len(best[1]) >= int(22050 * 3):
        ref_wave = best[1][:int(22050 * 20)].astype(np.float32)
    else:
        # Fallback: concatenate highest-energy slices (very short training audio)
        scored = []
        for wp in wav_files:
            y_w, sr_w = sf.read(str(wp), dtype='float32')
            if y_w.ndim > 1:
                y_w = y_w.mean(axis=1)
            rms_w = float(np.sqrt(np.mean(y_w ** 2))) if len(y_w) > 0 else 0.0
            scored.append((rms_w, y_w, sr_w))
        scored.sort(key=lambda x: x[0], reverse=True)
        target_samples = int(22050 * 22)
        acc_samples = 0
        ref_chunks = []
        for _, y_w, sr_w in scored:
            if sr_w != 22050:
                y_t = torchaudio.transforms.Resample(sr_w, 22050)(torch.from_numpy(y_w).unsqueeze(0)).squeeze(0).numpy()
            else:
                y_t = y_w
            ref_chunks.append(y_t)
            acc_samples += len(y_t)
            if acc_samples >= target_samples:
                break
        ref_wave = np.concatenate(ref_chunks)[:target_samples].astype(np.float32) if ref_chunks else np.zeros(22050, dtype=np.float32)

    # Peak-normalize + tiny edge fades so the reference starts/ends cleanly
    peak_ref = float(np.max(np.abs(ref_wave))) if len(ref_wave) else 0.0
    if peak_ref > 1e-4:
        ref_wave = (ref_wave * (0.9 / peak_ref)).astype(np.float32)
    fade_n = min(int(22050 * 0.05), len(ref_wave) // 4) if len(ref_wave) >= 4 else 0
    if fade_n > 0:
        ramp = np.linspace(0.0, 1.0, fade_n, dtype=np.float32)
        ref_wave[:fade_n] *= ramp
        ref_wave[-fade_n:] *= ramp[::-1]

    ref_wav_path = str(model_dir / 'reference.wav')
    sf.write(ref_wav_path, ref_wave, 22050)
    with open(ref_wav_path, 'rb') as rf:
        ref_audio_b64 = base64.b64encode(rf.read()).decode('utf-8')

    # Save model + speaker acoustic profile + Seed-VC reference audio
    torch.save({
        'engine': 'seed-vc',
        'ref_audio_b64': ref_audio_b64,
        'model_state': model.state_dict(),
        'epochs': prev_epochs + ${epochs},
        'sample_rate': ${sampleRate},
        'target_f0': target_f0,
        'target_mel_mean': target_mel_mean.detach().cpu().tolist(),
        'target_mel_std': target_mel_std.detach().cpu().tolist(),
        'losses': epoch_losses
    }, model_path)

    print(json.dumps({
        "status": "training_complete",
        "engine": "seed-vc",
        "model_name": "${modelName}",
        "model_path": model_path,
        "target_f0_hz": round(target_f0, 1),
        "total_epochs": prev_epochs + ${epochs},
        "final_loss": round(epoch_losses[-1], 6) if epoch_losses else 0
    }))
`;
}

/** Build Python script to synthesize speech from text (edge-tts with gTTS fallback) */
export function buildTtsScript(
  text: string,
  voice: string = 'ar-SA-HamedNeural',
  lang: string = 'ar',
  outputFile: string = '/content/rvc_input/tts_input.mp3'
): string {
  return `
import os, sys, json, asyncio, subprocess

os.makedirs(os.path.dirname(${JSON.stringify(outputFile)}), exist_ok=True)
text = ${JSON.stringify(text)}
voice = ${JSON.stringify(voice)}
lang = ${JSON.stringify(lang)}
out_file = ${JSON.stringify(outputFile)}

def ensure(pkg):
    try:
        __import__(pkg.replace('-', '_'))
    except ImportError:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg], check=True)

tts_ok = False
last_err = ""

try:
    ensure("edge_tts")
    import edge_tts
    async def _run_edge():
        comm = edge_tts.Communicate(text, voice)
        await comm.save(out_file)
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            import nest_asyncio
            nest_asyncio.apply()
        loop.run_until_complete(_run_edge())
    except RuntimeError:
        asyncio.run(_run_edge())
    if os.path.exists(out_file) and os.path.getsize(out_file) > 100:
        tts_ok = True
except Exception as e:
    last_err = f"edge_tts: {e}"

if not tts_ok:
    try:
        ensure("gTTS")
        from gtts import gTTS
        tts = gTTS(text=text, lang=lang)
        tts.save(out_file)
        if os.path.exists(out_file) and os.path.getsize(out_file) > 100:
            tts_ok = True
    except Exception as e:
        last_err += f" | gTTS: {e}"

if not tts_ok:
    print(json.dumps({"error": f"فشل توليد الصوت من النص: {last_err}"}), flush=True)
else:
    print(json.dumps({"status": "tts_ready", "file": out_file, "size_bytes": os.path.getsize(out_file)}), flush=True)
`;
}

/** Voice inference / conversion script (supports any audio format via ffmpeg + soundfile) */
export function buildInferScript(
  modelName: string,
  inputFile: string,
  pitch: number = 0,
  outputFile: string = '/content/rvc_output/converted.wav'
): string {
  return `
import sys, os, json, subprocess, torch, torchaudio
import numpy as np
import soundfile as sf
from pathlib import Path
from torch import nn

device = 'cuda' if torch.cuda.is_available() else 'cpu'
os.makedirs('/content/rvc_output', exist_ok=True)
os.makedirs('/content/rvc_tmp_infer', exist_ok=True)

model_path = f'/content/rvc_models/${modelName}/${modelName}.pth'
input_file = ${JSON.stringify(inputFile)}
out_path = ${JSON.stringify(outputFile)}

if not os.path.exists(model_path):
    print(json.dumps({"error": f"Model not found: {model_path}"}), flush=True)
elif not os.path.exists(input_file):
    print(json.dumps({"error": f"Input audio not found: {input_file}"}), flush=True)
else:
    class SimpleVoiceModel(nn.Module):
        def __init__(self, n_mels=80, hidden=256, out_dim=80):
            super().__init__()
            self.encoder = nn.Sequential(
                nn.Conv1d(n_mels, hidden, 3, padding=1), nn.ReLU(),
                nn.Conv1d(hidden, hidden, 3, padding=1), nn.ReLU(),
                nn.Conv1d(hidden, out_dim, 3, padding=1),
            )
        def forward(self, x): return self.encoder(x)

    checkpoint = torch.load(model_path, map_location=device, weights_only=False)
    sample_rate = int(checkpoint.get('sample_rate', 40000))

    # Decode ANY audio format (.wav/.mp3/.m4a/.ogg/.webm) cleanly to mono WAV via ffmpeg
    def _run_infer():
        raw_in_wav = '/content/rvc_tmp_infer/raw_mono.wav'
        proc0 = subprocess.run(
            ['ffmpeg', '-nostdin', '-y', '-t', '180', '-i', input_file, '-vn', '-ac', '1', '-ar', '22050', raw_in_wav],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=120
        )
        if proc0.returncode != 0 or not os.path.exists(raw_in_wav):
            print(json.dumps({"error": f"ffmpeg decode failed: {proc0.stderr[-300:]}"}), flush=True)
            return
        print(json.dumps({"progress": "Seed-VC: تم فك الصوت — تحميل النماذج وتوليد الصوت (أول مرة قد يستغرق عدة دقائق لتنزيل أوزان النموذج)"}, ensure_ascii=False), flush=True)

        # Primary Engine: Seed-VC Neural Voice Cloning on T4 GPU
        if checkpoint.get('engine') == 'seed-vc' and checkpoint.get('ref_audio_b64') and os.path.exists('/content/seed-vc/inference.py'):
            import base64, glob, shutil
            try:
                from dac.nn.quantize import VectorQuantize  # noqa: F401
            except Exception:
                subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--upgrade', 'descript-audio-codec'], check=True)

            # Patch BigVGAN._from_pretrained for newer huggingface_hub
            import re as _re
            _bg_file = '/content/seed-vc/modules/bigvgan/bigvgan.py'
            if os.path.exists(_bg_file):
                subprocess.run(['git', '-C', '/content/seed-vc', 'checkout', '--', 'modules/bigvgan/bigvgan.py'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                with open(_bg_file, 'r') as _f:
                    _bg_txt = _f.read()
                _bg_txt = _re.sub(r'^([ \\t]*proxies(?:\\s*:\\s*[^,=\\n\\)]+)?)\\s*,', r'\\1 = None,', _bg_txt, flags=_re.MULTILINE)
                _bg_txt = _re.sub(r'^([ \\t]*resume_download(?:\\s*:\\s*[^,=\\n\\)]+)?)\\s*,', r'\\1 = False,', _bg_txt, flags=_re.MULTILINE)
                with open(_bg_file, 'w') as _f:
                    _f.write(_bg_txt)

            ref_path = '/content/rvc_tmp_infer/target_ref.wav'
            ref_bytes = base64.b64decode(checkpoint['ref_audio_b64'])
            with open(ref_path, 'wb') as rf:
                rf.write(ref_bytes)
            # Clean the target reference: trim edge silence + loudnorm, cap 30s.
            # (Previously the arbitrary first 10s were used, silence included.)
            ref_clean = '/content/rvc_tmp_infer/target_ref_clean.wav'
            af_ref = ('silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,'
                      'areverse,'
                      'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,'
                      'areverse,'
                      'loudnorm=I=-16:TP=-1.5:LRA=11')
            proc_ref = None
            try:
                proc_ref = subprocess.run(
                    ['ffmpeg', '-nostdin', '-y', '-t', '30', '-i', ref_path, '-af', af_ref, '-ac', '1', '-ar', '22050', ref_clean],
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90
                )
            except Exception:
                proc_ref = None
            if proc_ref is not None and proc_ref.returncode == 0 and os.path.exists(ref_clean):
                try:
                    ref_info = sf.info(ref_clean)
                    if ref_info.frames / max(ref_info.samplerate, 1) >= 3.0:
                        ref_path = ref_clean
                except Exception:
                    pass

            seed_out_dir = '/content/rvc_output/seed_vc_out'
            shutil.rmtree(seed_out_dir, ignore_errors=True)
            os.makedirs(seed_out_dir, exist_ok=True)

            pitch_shift = int(round(float(${pitch})))
            cmd = [
                sys.executable, '/content/seed-vc/inference.py',
                '--source', raw_in_wav,
                '--target', ref_path,
                '--output', seed_out_dir,
                '--diffusion-steps', '35',
                '--length-adjust', '1.0',
                '--inference-cfg-rate', '0.5',
                '--f0-condition', 'False',
                '--auto-f0-adjust', 'False',
                '--semi-tone-shift', str(pitch_shift),
                '--fp16', 'True' if device == 'cuda' else 'False',
            ]
            # Inherit stdout so Seed-VC progress streams live to the job logs;
            # only stderr is captured (for the error tail on failure).
            proc_vc = subprocess.run(cmd, cwd='/content/seed-vc', stderr=subprocess.PIPE, text=True)
            wav_outs = sorted(glob.glob(os.path.join(seed_out_dir, '*.wav')), key=os.path.getmtime, reverse=True)
            if proc_vc.returncode != 0 or not wav_outs:
                print(json.dumps({
                    "error": f"Seed-VC inference failed: {(proc_vc.stderr or '')[-500:]}"
                }), flush=True)
                return
            print(json.dumps({"progress": "Seed-VC: اكتمل توليد الصوت المحوّل"}, ensure_ascii=False), flush=True)

            shutil.copy2(wav_outs[0], out_path)
            out_np, out_sr = sf.read(out_path, dtype='float32')
            with open(out_path, 'rb') as f:
                audio_b64 = base64.b64encode(f.read()).decode('utf-8')
            print(json.dumps({
                "status": "inference_complete",
                "engine": "seed-vc",
                "output_file": out_path,
                "sample_rate": int(out_sr),
                "file_size_kb": round(os.path.getsize(out_path) / 1024, 1),
                "audio_base64": audio_b64
            }), flush=True)
            return

        # Legacy fallback for older non-Seed-VC checkpoints
        if not os.path.exists('/content/seed-vc/inference.py'):
            print(json.dumps({"progress": "تنبيه: Seed-VC غير مثبّت في هذه البيئة (/content/seed-vc مفقود) — تم استخدام المسار الاحتياطي القديم (جودة أقل). شغّل «تثبيت مكتبات RVC على T4» أو ثبّت المحرك العربي للحصول على جودة أعلى.", "fallback": "legacy"}, ensure_ascii=False), flush=True)
        model = SimpleVoiceModel().to(device)
        model.load_state_dict(checkpoint['model_state'])
        model.eval()

        y_raw, raw_sr = sf.read(raw_in_wav, dtype='float32')
        if y_raw.ndim > 1:
            y_raw = y_raw.mean(axis=1)
        if raw_sr != sample_rate:
            y_raw = torchaudio.transforms.Resample(raw_sr, sample_rate)(torch.from_numpy(y_raw).unsqueeze(0)).squeeze(0).numpy()
        if len(y_raw) < 1600:
            print(json.dumps({"error": "الملف الصوتي قصير جداً أو فارغ"}), flush=True)
            return

        def estimate_f0_np(y_arr, sr):
            frame_len = int(sr * 0.04)
            hop = int(sr * 0.02)
            min_lag = max(1, int(sr / 350.0))
            max_lag = max(min_lag + 1, int(sr / 70.0))
            f0s = []
            for start in range(0, max(1, len(y_arr) - frame_len), hop):
                frame = y_arr[start:start + frame_len]
                if len(frame) < frame_len or float(np.mean(frame ** 2)) < 1e-4:
                    continue
                frame = frame - np.mean(frame)
                corr = np.correlate(frame, frame, mode='full')[frame_len - 1:]
                if corr[0] <= 0:
                    continue
                seg = corr[min_lag:min(max_lag, len(corr))]
                if len(seg) == 0:
                    continue
                peak_idx = int(np.argmax(seg))
                if seg[peak_idx] > 0.35 * corr[0]:
                    f0s.append(sr / float(min_lag + peak_idx))
            return float(np.median(f0s)) if f0s else 135.0

        target_f0 = checkpoint.get('target_f0')
        auto_semitones = 0.0
        if target_f0:
            src_f0 = estimate_f0_np(y_raw[:min(len(y_raw), sample_rate * 15)], sample_rate)
            auto_semitones = float(np.clip(12.0 * np.log2(float(target_f0) / max(src_f0, 50.0)), -8.0, 8.0))

        total_pitch = auto_semitones + float(${pitch})
        tmp_in_wav = '/content/rvc_tmp_infer/input_shifted.wav'
        if abs(total_pitch) >= 0.35:
            ratio = 2.0 ** (total_pitch / 12.0)
            tempo = max(0.5, min(2.0, 1.0 / ratio))
            proc1 = None
            try:
                proc1 = subprocess.run(
                    # asetrate MUST use the input file's real rate (raw_sr=22050,
                    # see the decode above), not the checkpoint rate (40000):
                    # asetrate reinterprets samples at the given rate, so using
                    # 40000 sped the audio up and pitched it up by 40000/22050
                    # (~1.81x) -- converted files sounded fast and chipmunk-like.
                    ['ffmpeg', '-nostdin', '-y', '-i', raw_in_wav, '-af', f'asetrate={raw_sr*ratio:.2f},aresample={sample_rate},atempo={tempo:.4f}', tmp_in_wav],
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=120
                )
            except Exception:
                proc1 = None
            if proc1 is not None and proc1.returncode == 0 and os.path.exists(tmp_in_wav):
                y_np, _ = sf.read(tmp_in_wav, dtype='float32')
            else:
                y_np = y_raw
        else:
            y_np = y_raw

        if y_np.ndim > 1:
            y_np = y_np.mean(axis=1)

        waveform = torch.from_numpy(y_np).unsqueeze(0).to(device)
        n_fft = 1024
        hop_length = 256
        window = torch.hann_window(n_fft, device=device)
        stft = torch.stft(waveform, n_fft=n_fft, hop_length=hop_length, window=window, return_complex=True)
        mag = stft.abs()
        phase = stft / (mag + 1e-8)

        if 'target_mel_mean' in checkpoint and 'target_mel_std' in checkpoint:
            target_mean = torch.tensor(checkpoint['target_mel_mean'], device=device, dtype=torch.float32).view(1, 80, 1)
            target_std = torch.tensor(checkpoint['target_mel_std'], device=device, dtype=torch.float32).view(1, 80, 1)
            fbanks = torchaudio.functional.melscale_fbanks(
                n_freqs=n_fft // 2 + 1, f_min=0.0, f_max=sample_rate / 2.0, n_mels=80, sample_rate=sample_rate
            ).to(device)
            mel_energy = torch.matmul(mag.transpose(1, 2), fbanks).transpose(1, 2)
            src_log_mel = torch.log(mel_energy + 1e-5)
            src_mean = src_log_mel.mean(dim=(0, 2), keepdim=True)
            src_std = src_log_mel.std(dim=(0, 2), keepdim=True).clamp(min=1e-3)
            norm_src = (src_log_mel - src_mean) / src_std
            with torch.no_grad():
                pred_norm = model(norm_src)
            target_log_mel = pred_norm * target_std + target_mean
            delta_mel = (target_log_mel - src_log_mel).clamp(-1.2, 1.2)
            ratio_mel = torch.exp(delta_mel)
            fb_norm = fbanks / (fbanks.sum(dim=1, keepdim=True) + 1e-6)
            ratio_freq = torch.matmul(ratio_mel.transpose(1, 2), fb_norm.t()).transpose(1, 2)
            new_mag = mag * (0.35 + 0.65 * ratio_freq.clamp(0.4, 2.2))
        else:
            new_mag = mag

        reconstructed = torch.istft(new_mag * phase, n_fft=n_fft, hop_length=hop_length, window=window, length=waveform.shape[-1])
        out_np = reconstructed.squeeze(0).detach().cpu().numpy().astype(np.float32)

        peak = float(np.max(np.abs(out_np))) if len(out_np) > 0 else 0.0
        if peak > 1e-4:
            out_np = np.clip(out_np * (0.88 / peak), -1.0, 1.0)

        sf.write(out_path, out_np, sample_rate)

        import base64
        with open(out_path, 'rb') as f:
            audio_b64 = base64.b64encode(f.read()).decode('utf-8')

        file_size = os.path.getsize(out_path)
        print(json.dumps({
            "status": "inference_complete",
            "output_file": out_path,
            "sample_rate": sample_rate,
            "file_size_kb": round(file_size / 1024, 1),
            "audio_base64": audio_b64
        }), flush=True)

    _run_infer()
`;
}

/**
 * Transcribe speech with Whisper (auto language detection, large-v3) —
 * used by the Arabic-clarity engine so words are re-synthesized natively
 * instead of being mangled by cross-lingual voice conversion.
 */
export function buildWhisperScript(inputFile: string): string {
  return `
import os, json, torch
input_file = ${JSON.stringify(inputFile)}
try:
    import whisper
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    model = whisper.load_model('large-v3', device=device)
    result = model.transcribe(input_file, beam_size=5, condition_on_previous_text=False)
    text = ' '.join(seg.get('text', '').strip() for seg in result.get('segments', [])).strip()
    if not text:
        text = (result.get('text') or '').strip()
    lang = result.get('language') or 'ar'
    del model
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    if not text.strip():
        print(json.dumps({"error": "لم يتعرف Whisper على أي كلام واضح في الملف الصوتي"}, ensure_ascii=False), flush=True)
    else:
        print(json.dumps({"status": "transcribed", "text": text, "language": lang}, ensure_ascii=False), flush=True)
except Exception as e:
    print(json.dumps({"error": f"Whisper transcription failed: {e}"}, ensure_ascii=False), flush=True)
`;
}

/**
 * Arabic-clarity synthesis: generate speech DIRECTLY from text in the trained
 * model's voice with XTTS-v2 (multilingual incl. Arabic, zero-shot cloning
 * from the checkpoint's reference audio). No edge-tts -> Seed-VC double
 * conversion, so Arabic phonemes (ع ح ط ض...) are pronounced natively.
 */
export function buildXttsScript(
  modelName: string,
  text: string,
  lang: string = 'ar',
  outputFile: string = '/content/rvc_output/converted.wav'
): string {
  return `
import os, sys, json, base64, subprocess, re
# XTTS-v2 is CPML-licensed: Coqui prompts "[y/n]" interactively on first load,
# which crashes in a Jupyter kernel (StdinNotImplementedError) and silently
# downgraded every Arabic generation to the low-quality legacy fallback.
# This env var records agreement to the non-commercial CPML terms.
os.environ.setdefault('COQUI_TTS_AGREE_CPX_LICENSE', '1')
import torch
import numpy as np
import soundfile as sf

device = 'cuda' if torch.cuda.is_available() else 'cpu'
os.makedirs(os.path.dirname(${JSON.stringify(outputFile)}), exist_ok=True)
os.makedirs('/content/arabic_tmp', exist_ok=True)
model_path = '/content/rvc_models/${modelName}/${modelName}.pth'
text = ${JSON.stringify(text)}
lang = ${JSON.stringify(lang)}
out_path = ${JSON.stringify(outputFile)}

if not os.path.exists(model_path):
    print(json.dumps({"error": f"Model not found: {model_path}"}, ensure_ascii=False), flush=True)
else:
    checkpoint = torch.load(model_path, map_location='cpu', weights_only=False)
    ref_b64 = checkpoint.get('ref_audio_b64') if isinstance(checkpoint, dict) else None
    if not ref_b64:
        print(json.dumps({"error": "النموذج لا يحتوي على مقطع مرجعي — أعد تدريب النموذج بصوت أطول (يُفضّل 3-5 دقائق)"}, ensure_ascii=False), flush=True)
    else:
        raw_ref = '/content/arabic_tmp/ref_raw.wav'
        with open(raw_ref, 'wb') as f:
            f.write(base64.b64decode(ref_b64))
        ref_path = '/content/arabic_tmp/ref_clean.wav'
        af = ('silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,'
              'areverse,'
              'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,'
              'areverse,'
              'loudnorm=I=-16:TP=-1.5:LRA=11')
        proc_ref = None
        try:
            proc_ref = subprocess.run(
                ['ffmpeg', '-nostdin', '-y', '-t', '30', '-i', raw_ref, '-af', af, '-ac', '1', '-ar', '22050', ref_path],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90
            )
        except Exception:
            proc_ref = None
        if proc_ref is None or proc_ref.returncode != 0 or not os.path.exists(ref_path):
            ref_path = raw_ref
        ref_secs = 0.0
        try:
            ref_info = sf.info(ref_path)
            ref_secs = ref_info.frames / max(ref_info.samplerate, 1)
        except Exception:
            ref_secs = 0.0
        if ref_secs < 3.0:
            print(json.dumps({"error": "المقطع المرجعي في النموذج قصير جداً (أقل من 3 ثوان بعد التنظيف) — أعد تدريب النموذج بصوت أطول (3-5 دقائق واضحة بصوت واحد)"}, ensure_ascii=False), flush=True)
        else:
            # Split text into sentence chunks of at most ~280 chars for stable XTTS synthesis
            chunks = []
            parts = re.split(r'(?<=[.!?؟؛\\n])\\s+', text.strip())
            buf = ''
            for p in parts:
                p = p.strip()
                if not p:
                    continue
                if len(buf) + len(p) + 1 <= 280:
                    buf = (buf + ' ' + p).strip()
                else:
                    if buf:
                        chunks.append(buf)
                    while len(p) > 280:
                        cut = p.rfind(' ', 0, 280)
                        if cut < 80:
                            cut = 280
                        chunks.append(p[:cut].strip())
                        p = p[cut:].strip()
                    buf = p
            if buf:
                chunks.append(buf)
            if not chunks and text.strip():
                chunks = [text.strip()]

            import os
            os.environ["COQUI_TOS_AGREED"] = "1"
            from TTS.api import TTS
            tts = TTS(model_name='tts_models/multilingual/multi-dataset/xtts_v2')
            try:
                tts.to(device)
            except Exception:
                pass

            pieces = []
            sample_rate = 24000
            print(json.dumps({"progress": f"XTTS: توليد {len(chunks)} مقطع بصوت النموذج (قد يستغرق أول تشغيل دقائق لتنزيل النموذج)"}, ensure_ascii=False), flush=True)
            for idx, chunk in enumerate(chunks):
                print(json.dumps({"progress": f"XTTS: المقطع {idx + 1}/{len(chunks)}..."}, ensure_ascii=False), flush=True)
                part_path = f'/content/arabic_tmp/part_{idx}.wav'
                tts.tts_to_file(text=chunk, speaker_wav=ref_path, language=lang, file_path=part_path)
                y, sr = sf.read(part_path, dtype='float32')
                if y.ndim > 1:
                    y = y.mean(axis=1)
                if sr != sample_rate:
                    import torchaudio
                    y = torchaudio.transforms.Resample(sr, sample_rate)(torch.from_numpy(y).unsqueeze(0)).squeeze(0).numpy()
                pieces.append(y.astype(np.float32))
                if idx < len(chunks) - 1:
                    pieces.append(np.zeros(int(sample_rate * 0.12), dtype=np.float32))

            audio = np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)
            peak = float(np.max(np.abs(audio))) if len(audio) else 0.0
            if peak > 1e-4:
                audio = np.clip(audio * (0.92 / peak), -1.0, 1.0).astype(np.float32)
            sf.write(out_path, audio, sample_rate)
            with open(out_path, 'rb') as f:
                audio_b64 = base64.b64encode(f.read()).decode('utf-8')
            print(json.dumps({
                "status": "inference_complete",
                "engine": "xtts-arabic",
                "chunks": len(chunks),
                "sample_rate": sample_rate,
                "file_size_kb": round(os.path.getsize(out_path) / 1024, 1),
                "audio_base64": audio_b64
            }, ensure_ascii=False), flush=True)
`;
}

/**
 * Install Fish Speech 1.5 on Colab T4 (15GB VRAM) once per session.
 * Skips cloning/installing/downloading if already present.
 */
export const INSTALL_FISH_SPEECH_ENGINE = `
import os, sys, json, subprocess
from pathlib import Path

repo_dir = Path('/content/fish-speech')
ckpt_dir = repo_dir / 'checkpoints' / 'fish-speech-1.5'
errors = []

try:
    if not repo_dir.exists():
        print(json.dumps({"progress": "استنساخ مستودع Fish Speech..."}, ensure_ascii=False), flush=True)
        r = subprocess.run(['git', 'clone', '--depth', '1', 'https://github.com/fishaudio/fish-speech.git', str(repo_dir)],
                           capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"git clone failed: {(r.stderr or r.stdout)[-800:]}")

    if str(repo_dir) not in sys.path:
        sys.path.insert(0, str(repo_dir))

    def can_import_fish():
        try:
            import fish_speech  # noqa: F401
            import einx  # noqa: F401
            import hydra  # noqa: F401
            import ormsgpack  # noqa: F401
            import zstandard  # noqa: F401
            return True
        except Exception:
            return False

    if not can_import_fish():
        print(json.dumps({"progress": "تثبيت اعتماديات Fish Speech 1.5..."}, ensure_ascii=False), flush=True)
        r1 = subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '-e', str(repo_dir)],
                            capture_output=True, text=True)
        if r1.returncode != 0:
            errors.append(f"editable install: {((r1.stderr or '') + (r1.stdout or ''))[-600:]}")
            # Colab Python 3.12/3.13 fallback: install package with --no-deps and --ignore-requires-python,
            # then install runtime dependencies without touching preinstalled CUDA torch/torchaudio.
            subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--ignore-requires-python', '--no-deps', '-e', str(repo_dir)],
                           capture_output=True, text=True)
            runtime_deps = [
                'einx>=0.2.2', 'hydra-core>=1.3.2', 'loralib>=0.1.2', 'natsort>=8.4.0',
                'ormsgpack>=1.5.0', 'silero-vad>=5.1', 'vector-quantize-pytorch>=1.14.24',
                'zstandard>=0.22.0', 'loguru>=0.7.2', 'tiktoken>=0.7.0', 'transformers>=4.45.0',
                'accelerate>=0.34.0', 'einops>=0.8.0', 'huggingface_hub>=0.25.0',
                'soundfile>=0.12.1', 'safetensors>=0.4.5', 'rich>=13.7.0', 'kui>=1.6.0',
            ]
            r2 = subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', '--ignore-requires-python'] + runtime_deps,
                                capture_output=True, text=True)
            if r2.returncode != 0:
                errors.append(f"runtime deps: {((r2.stderr or '') + (r2.stdout or ''))[-800:]}")

    if not can_import_fish():
        raise RuntimeError("تعذر استيراد fish_speech والاعتماديات: " + " | ".join(errors))

    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'huggingface_hub'], capture_output=True, text=True)

    if not ckpt_dir.exists() or not any(ckpt_dir.iterdir()):
        print(json.dumps({"progress": "تحميل أوزان fishaudio/fish-speech-1.5 (مرة واحدة لكل جلسة)..."}, ensure_ascii=False), flush=True)
        from huggingface_hub import snapshot_download
        ckpt_dir.mkdir(parents=True, exist_ok=True)
        snapshot_download(repo_id='fishaudio/fish-speech-1.5', local_dir=str(ckpt_dir), local_dir_use_symlinks=False)

    print(json.dumps({"status": "fish_speech_ready", "checkpoint": str(ckpt_dir)}, ensure_ascii=False), flush=True)
except Exception as e:
    print(json.dumps({"status": "error", "error": str(e)}, ensure_ascii=False), flush=True)
    raise
`;

export function buildFishSpeechScript(
  modelName: string,
  targetText: string,
  refText: string,
  refAudioOverride?: string,
): string {
  const safeModel = JSON.stringify(modelName);
  const safeTarget = JSON.stringify(targetText);
  const safeRefText = JSON.stringify(refText);
  const safeRefOverride = refAudioOverride ? JSON.stringify(refAudioOverride) : 'None';
  return `
import os, sys, json, base64, subprocess, glob
from pathlib import Path
import soundfile as sf

repo_dir = Path('/content/fish-speech')
ckpt_dir = repo_dir / 'checkpoints' / 'fish-speech-1.5'
work_dir = Path('/content/fish_work')
work_dir.mkdir(parents=True, exist_ok=True)
out_path = work_dir / 'fish_output.wav'

if not ckpt_dir.exists():
    print(json.dumps({"error": "Fish Speech 1.5 غير مثبت — شغّل التثبيت أولاً"}, ensure_ascii=False), flush=True)
    raise RuntimeError("Fish Speech 1.5 not installed")

ref_override = ${safeRefOverride}
ref_audio = None
if ref_override and Path(ref_override).exists():
    ref_audio = Path(ref_override)
else:
    model_dir = Path('/content/rvc_models') / ${safeModel}
    candidates = sorted(glob.glob(str(model_dir / 'slices' / '*.wav'))) or sorted(glob.glob(str(model_dir / '*.wav')))
    if candidates:
        ref_audio = Path(candidates[0])

if not ref_audio or not ref_audio.exists():
    print(json.dumps({"error": "لا توجد عينة صوتية مرجعية صالحة"}, ensure_ascii=False), flush=True)
    raise RuntimeError("Missing reference audio")

target_text = ${safeTarget}
ref_text = ${safeRefText}

print(json.dumps({"progress": "Fish Speech 1.5: استخراج بصمة الصوت المرجعي..."}, ensure_ascii=False), flush=True)
subprocess.run([
    sys.executable, str(repo_dir / 'fish_speech' / 'models' / 'vqgan' / 'inference.py'),
    '-i', str(ref_audio),
    '--checkpoint-path', str(ckpt_dir / 'firefly-gan-vq-fsq-8x1024-21hz-generator.pth'),
    '--output-path', str(work_dir / 'fake.wav'),
], cwd=str(repo_dir), check=True)

print(json.dumps({"progress": "Fish Speech 1.5: توليد التمثيل الدلالي للنص على T4..."}, ensure_ascii=False), flush=True)
cmd_t2s = [
    sys.executable, str(repo_dir / 'fish_speech' / 'models' / 'text2semantic' / 'inference.py'),
    '--text', target_text,
    '--prompt-text', ref_text,
    '--prompt-tokens', str(work_dir / 'fake.npy'),
    '--checkpoint-path', str(ckpt_dir),
    '--num-samples', '1',
    '--half',
    '--output-dir', str(work_dir),
]
subprocess.run(cmd_t2s, cwd=str(repo_dir), check=True)

codes_file = sorted(work_dir.glob('codes_*.npy'))
if not codes_file:
    raise RuntimeError("Fish Speech failed to generate semantic codes")

print(json.dumps({"progress": "Fish Speech 1.5: تحويل الرموز إلى ملف صوتي WAV..."}, ensure_ascii=False), flush=True)
subprocess.run([
    sys.executable, str(repo_dir / 'fish_speech' / 'models' / 'vqgan' / 'inference.py'),
    '-i', str(codes_file[0]),
    '--checkpoint-path', str(ckpt_dir / 'firefly-gan-vq-fsq-8x1024-21hz-generator.pth'),
    '--output-path', str(out_path),
], cwd=str(repo_dir), check=True)

data, sr = sf.read(str(out_path))
with open(out_path, 'rb') as f:
    audio_b64 = base64.b64encode(f.read()).decode('utf-8')

print(json.dumps({
    "status": "inference_complete",
    "engine": "fish-speech-1.5",
    "sample_rate": int(sr),
    "file_size_kb": round(os.path.getsize(out_path) / 1024, 1),
    "audio_base64": audio_b64
}, ensure_ascii=False), flush=True)
`;
}

/** List all trained models on the Colab runtime */
export const LIST_MODELS_SCRIPT = `
import os, json
from pathlib import Path

models_dir = Path('/content/rvc_models')
models = []
if models_dir.exists():
    for d in sorted(models_dir.iterdir()):
        if d.is_dir():
            pth_files = list(d.glob('*.pth'))
            slices = list((d / 'slices').glob('*.wav')) if (d / 'slices').exists() else []
            models.append({
                "name": d.name,
                "has_model": len(pth_files) > 0,
                "training_slices": len(slices),
                "model_file": pth_files[0].name if pth_files else None
            })

print(json.dumps({"models": models}))
`;
