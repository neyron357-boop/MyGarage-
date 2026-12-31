#!/bin/bash
# Звук: голос (вырезка и темп — words.json), музыка тише под голосом, звуки касаний по events.json → build/mix.wav, затем build/reel.mp4
set -e; cd "$(dirname "$0")/../build"; mkdir -p snd
# рассказчик — тремя кусками, без фразы «С меня одно касание» (касаний до видео два) (между ними говорит сам отчёт); голос отчёта — две его фразы
N="highpass=f=75,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120,aresample=48000"
ffmpeg -v error -y -i ../assets/sound/voice.mp3 -filter_complex "[0]$N,asplit=3[a][b][c];[a]atrim=0:6.05,adelay=100[a1];[b]volume=0:enable='between(t,8.7,10.4)',atrim=6.15:35.42,asetpts=PTS-STARTPTS,adelay=10180[b1];[c]atrim=35.45,asetpts=PTS-STARTPTS,adelay=42890[c1];[a1][b1][c1]amix=inputs=3:normalize=0:duration=longest,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,apad,atrim=0:56.4" -ac 1 snd/man.wav
ffmpeg -v error -y -i ../assets/sound/report-voice.mp3 -filter_complex "[0]highpass=f=80,aresample=48000,asplit[a][b];[a]atrim=60.9:64.95,asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st=3.95:d=0.1,adelay=6060[a1];[b]atrim=81.66:85.2,asetpts=PTS-STARTPTS,afade=t=in:d=0.05,afade=t=out:st=3.44:d=0.1,adelay=39440[b1];[a1][b1]amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-15.5:TP=-2:LRA=7,aresample=48000,apad,atrim=0:56.4" -ac 1 snd/report.wav
ffmpeg -v error -y -i snd/man.wav -i snd/report.wav -filter_complex "amix=inputs=2:normalize=0" -ac 1 snd/voice.wav
# музыка: вход ритма (9,6 с файла) — на 10,2 с ролика; повтор трёх тактов 26,4–33,6, чтобы кончилась вместе с роликом
ffmpeg -v error -y -i ../assets/sound/music.mp3 -filter_complex "[0]aresample=48000,asplit[a][b];[a]atrim=0:33.62[a1];[b]atrim=26.4,asetpts=PTS-STARTPTS[b1];[a1][b1]acrossfade=d=0.02:c1=tri:c2=tri,adelay=600:all=1,apad,atrim=0:56.4" snd/music.wav
python3 - <<'P'
import json,wave,numpy as np
SR=48000;out=np.zeros(SR*62);G=dict(tap=.34,key=.2,whoosh=.2,swish=.13,riser=.2,hit=.5,shutter=.45,ok=.2,cash=.26,paper=.24,marker=.17,pop=.24,buzz=.2,ding=.3)
def load(n):
    w=wave.open(f'sfx/{n}.wav');return np.frombuffer(w.readframes(w.getnframes()),'<i2')/32768
for t,n,g in json.load(open('events.json')):
    x=load(n)*G.get(n,.3)*g;i=int(t*SR);out[i:i+len(x)]+=x[:len(out)-i]
w=wave.open('snd/sfx.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((np.clip(out[:int(SR*56.4)],-1,1)*32767).astype('<i2').tobytes())
P
ffmpeg -v error -y -i snd/voice.wav -i snd/music.wav -i snd/sfx.wav -filter_complex "[0]asplit[v][k];[1]volume=-1.5dB,equalizer=f=2200:t=q:w=0.8:g=-4,afade=t=in:d=0.15,atrim=0:56.4,afade=t=out:st=55.5:d=0.9[m];[m][k]sidechaincompress=threshold=0.03:ratio=3:attack=25:release=260:makeup=1[md];[v]pan=stereo|c0=c0|c1=c0[vs];[2]pan=stereo|c0=c0|c1=c0[s];[vs][md][s]amix=inputs=3:normalize=0,alimiter=limit=0.84:level=0,loudnorm=I=-14:TP=-1.2:LRA=9,aresample=48000,apad,atrim=0:56.4" -ac 2 mix.wav
ffmpeg -v error -y -framerate 30 -i out/%05d.jpg -i mix.wav -vf "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p" -c:v libx264 -preset medium -crf 17 -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -t 56.4 -movflags +faststart reel.mp4
for f in snd/voice.wav mix.wav; do echo "$f $(ffmpeg -i $f -af ebur128=peak=true -f null - 2>&1 | grep -E '^ +(I|Peak|LRA):' | tr -s ' ' | tr '\n' ' ')"; done; ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,pix_fmt -of csv=p=0 reel.mp4; ls -lh reel.mp4
