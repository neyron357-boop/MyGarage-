"""python3 voice.py — голос отчёта (assets/sound/report-voice.mp3) по строкам → assets/voice/NN.wav, 24 кГц моно: как их отдаёт сервер мастерской."""
import subprocess, os
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
CUT = [0, 7.2, 16.5, 23.9, 31.7, 38.3, 46.2, 54.05, 60.5, 68.6, 85.3]
for i, (a, b) in enumerate(zip(CUT, CUT[1:])):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(a), '-to', str(b), '-i', f'{R}/sound/report-voice.mp3', '-af', 'silenceremove=start_periods=1:start_threshold=0.015:detection=peak,areverse,silenceremove=start_periods=1:start_threshold=0.015:detection=peak,areverse,lowpass=f=9000,volume=3dB,alimiter=limit=0.9:level=0', '-ac', '1', '-ar', '24000', '-bitexact', '-c:a', 'pcm_s16le', f'{R}/voice/{i:02d}.wav'], check=True)
