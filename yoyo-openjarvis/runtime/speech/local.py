"""Local English speech over stdin/stdout. No network or temp files."""
import sys
import os
import json
import wave
import io
from pathlib import Path


def transcribe(model_path, pcm):
    import numpy as np
    from pywhispercpp.model import Model
    s = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768
    p = np.arange(max(1, int(len(s) * 2 / 3)), dtype=np.float64) * 1.5
    x = np.interp(p, np.arange(len(s)), s).astype(np.float32)
    m = Model(str(model_path), n_threads=2, language='en', translate=False,
              print_progress=False, print_realtime=False, print_timestamps=False,
              context_params={'use_gpu': False}, redirect_whispercpp_logs_to=sys.stderr)
    return ' '.join(segment.text.strip() for segment in m.transcribe(x)).strip()


def speak(model_path, text):
    from piper_tts import PiperVoice
    engine = PiperVoice.load(model_path, use_cuda=False)
    out = io.BytesIO()
    with wave.open(out, 'wb') as wavfile:
        engine.synthesize_wav(text, wavfile)
    return out.getvalue()


def main():
    config = Path(os.environ.get('LOCAL_SPEECH_MODELS', '/models'))
    if len(sys.argv) != 2:
        raise ValueError('Unknown local speech operation')
    if sys.argv[1] == 'transcribe':
        pcm = sys.stdin.buffer.read(1000001)
        if len(pcm) < 7200 or len(pcm) > 1000000 or len(pcm) % 2:
            raise ValueError('Invalid PCM input size')
        model = config / 'ggml-tiny.en.bin'
        if not model.is_file():
            raise ValueError('Whisper model is not installed')
        out = transcribe(model, pcm)
        sys.stdout.write(json.dumps({'transcript': out}))
    elif sys.argv[1] == 'speak':
        text = sys.stdin.buffer.read(7000).decode('utf-8')
        if not text.strip() or len(text) > 1800:
            raise ValueError('Invalid speech text')
        model = config / 'en_US-ljspeech-medium.onnx'
        if not model.is_file() or not Path(str(model)+'.json').is_file():
            raise ValueError('Piper voice is not installed')
        sys.stdout.buffer.write(speak(model, text))
    else:
        raise ValueError('Unknown local speech operation')


if __name__ == '__main__':
    main()
