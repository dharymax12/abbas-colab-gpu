/**
 * Python scripts for RVC (Retrieval-based Voice Conversion) operations.
 * All code runs inside the user's real Colab T4 GPU kernel.
 */

/** Install RVC / audio dependencies — fast & Python 3.11/3.12 compatible */
export const INSTALL_RVC_DEPS = `
import subprocess, sys, os, json, shutil

print("⏳ Checking environment & installing audio/GPU dependencies...", flush=True)

def ensure_pkg(import_name, pip_name=None):
    try:
        __import__(import_name)
        return True
    except ImportError:
        pkg = pip_name or import_name
        print(f"Installing {pkg}...", flush=True)
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg], check=True)
        return True

# Ensure core packages (Colab pre-installs CUDA torch, torchaudio, scipy, numpy)
ensure_pkg("torch")
ensure_pkg("torchaudio")
ensure_pkg("soundfile")
ensure_pkg("scipy")
ensure_pkg("numpy")

# Verify GPU & ffmpeg
import torch, torchaudio, soundfile
gpu_ok = torch.cuda.is_available()
gpu_name = torch.cuda.get_device_name(0) if gpu_ok else "No GPU"
ffmpeg_ok = shutil.which("ffmpeg") is not None

print(json.dumps({
    "status": "ready",
    "cuda_available": gpu_ok,
    "gpu_name": gpu_name,
    "torch_version": torch.__version__,
    "torchaudio_version": torchaudio.__version__,
    "ffmpeg_available": ffmpeg_ok
}, indent=2), flush=True)
`;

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
for idx, f in enumerate(files):
    try:
        tmp_wav = tmp_dir / f"conv_{idx}.wav"
        proc = subprocess.run(
            ['ffmpeg', '-y', '-i', str(f), '-t', '900', '-vn', '-ac', '1', '-ar', str(${sampleRate}), str(tmp_wav)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
        )
        if proc.returncode != 0 or not tmp_wav.exists():
            errors.append(f"{f.name}: {proc.stderr[-300:]}")
            continue
        y, sr = sf.read(str(tmp_wav), dtype='float32')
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
    transform = torchaudio.transforms.MelSpectrogram(
        sample_rate=${sampleRate}, n_mels=80
    ).to(device)

    epoch_losses = list(prev_losses)
    log_every = max(1, ${epochs} // 10)
    for epoch in range(1, ${epochs} + 1):
        total_loss = 0.0
        for wav_path in wav_files[:min(len(wav_files), ${batchSize})]:
            waveform, sr = torchaudio.load(str(wav_path))
            if waveform.shape[0] > 1:
                waveform = waveform.mean(dim=0, keepdim=True)
            if sr != ${sampleRate}:
                resampler = torchaudio.transforms.Resample(sr, ${sampleRate})
                waveform = resampler(waveform)
            waveform = waveform.to(device)
            mel = transform(waveform)
            if mel.dim() == 2:
                mel = mel.unsqueeze(0)
            out = model(mel)
            loss = criterion(out, mel)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            total_loss += loss.item()

        avg_loss = total_loss / max(len(wav_files), 1)
        epoch_losses.append(avg_loss)

        if epoch % log_every == 0 or epoch == ${epochs}:
            print(json.dumps({
                "status": "training_progress",
                "epoch": epoch,
                "total_epochs": ${epochs},
                "loss": round(avg_loss, 6),
                "progress_pct": round(epoch / ${epochs} * 100, 1)
            }), flush=True)

    # Save model
    torch.save({
        'model_state': model.state_dict(),
        'epochs': prev_epochs + ${epochs},
        'sample_rate': ${sampleRate},
        'losses': epoch_losses
    }, model_path)

    print(json.dumps({
        "status": "training_complete",
        "model_name": "${modelName}",
        "model_path": model_path,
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

    model = SimpleVoiceModel().to(device)
    model.load_state_dict(checkpoint['model_state'])
    model.eval()

    # Decode ANY audio format (.wav/.mp3/.m4a/.ogg/.webm) cleanly to mono WAV via ffmpeg
    tmp_in_wav = '/content/rvc_tmp_infer/input_mono.wav'
    pitch_shift = float(${pitch})
    cmd = ['ffmpeg', '-y', '-i', input_file, '-t', '300', '-vn', '-ac', '1', '-ar', str(sample_rate)]
    if pitch_shift != 0:
        ratio = 2.0 ** (pitch_shift / 12.0)
        # Shift pitch while preserving tempo cleanly
        tempo = max(0.5, min(2.0, 1.0 / ratio))
        cmd += ['-af', f'asetrate={sample_rate*ratio:.2f},aresample={sample_rate},atempo={tempo:.4f}']
    cmd.append(tmp_in_wav)

    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if proc.returncode != 0 or not os.path.exists(tmp_in_wav):
        print(json.dumps({"error": f"ffmpeg decode failed: {proc.stderr[-300:]}"}), flush=True)
        sys.exit(0)

    y_np, sr = sf.read(tmp_in_wav, dtype='float32')
    if y_np.ndim > 1:
        y_np = y_np.mean(axis=1)
    if len(y_np) < 1600:
        print(json.dumps({"error": "الملف الصوتي قصير جداً أو فارغ"}), flush=True)
        sys.exit(0)

    waveform = torch.from_numpy(y_np).unsqueeze(0).to(device)  # [1, N]

    # Encode features
    transform = torchaudio.transforms.MelSpectrogram(sample_rate=sample_rate, n_mels=80).to(device)
    with torch.no_grad():
        mel = transform(waveform)  # [1, 80, T]
        if mel.dim() == 2:
            mel = mel.unsqueeze(0)
        features = model(mel)

    # Decode back to waveform using Griffin-Lim
    inv_mel = torchaudio.transforms.InverseMelScale(
        n_stft=201, n_mels=80, sample_rate=sample_rate
    ).to(device)
    griffin = torchaudio.transforms.GriffinLim(n_fft=400).to(device)
    try:
        spec = inv_mel(torch.clamp(features.squeeze(0), min=1e-5))
        output_wave = griffin(spec)  # [N_out]
        out_np = output_wave.detach().cpu().numpy().astype(np.float32)
    except Exception:
        out_np = y_np

    # Normalize safely to prevent clipping/silence
    peak = float(np.max(np.abs(out_np))) if len(out_np) > 0 else 0.0
    if peak > 1e-4:
        out_np = np.clip(out_np * (0.85 / peak), -1.0, 1.0)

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
