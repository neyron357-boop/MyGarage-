#!/bin/bash
# Звук: голос (вырезка и темп — words.json), музыка тише под голосом, звуки касаний по events.json → build/mix.wav, затем build/reel.mp4
set -e; cd "$(dirname "$0")/../build"; mkdir -p snd
# рассказчик — двумя кусками (между ними говорит Зам); Зам — чуть выше и с «железом» (так же, как проверено на разборчивость)
N="highpass=f=75,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120,aresample=48000"
ffmpeg -v error -y -i ../assets/sound/voice.mp3 -filter_complex "[0]$N,asplit[a][b];[a]atrim=0:20.5,adelay=5300[a1];[b]atrim=20.6,asetpts=PTS-STARTPTS,adelay=31150[b1];[a1][b1]amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,apad,atrim=0:57.9" -ac 1 snd/man.wav
Z="aresample=48000,asetrate=48000*1.13,aresample=48000,highpass=f=170,aecho=0.85:0.7:8|15:0.32|0.2,chorus=0.7:0.9:18:0.25:0.6:1.5,treble=g=3:f=4500"
ffmpeg -v error -y -i ../assets/sound/zam.mp3 -filter_complex "[0]$Z,asplit[a][b];[a]atrim=0:5.15,afade=t=out:st=5.05:d=0.1,adelay=100[a1];[b]atrim=5.2,asetpts=PTS-STARTPTS,adelay=26000[b1];[a1][b1]amix=inputs=2:normalize=0:duration=longest,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,apad,atrim=0:57.9" -ac 1 snd/zam.wav
ffmpeg -v error -y -i snd/man.wav -i snd/zam.wav -filter_complex "amix=inputs=2:normalize=0" -ac 1 snd/voice.wav
python3 - <<'P'
import json,wave,numpy as np
SR=48000;out=np.zeros(SR*62);G=dict(tap=.34,key=.2,whoosh=.2,swish=.13,riser=.2,hit=.5,shutter=.45,ok=.2,cash=.26,paper=.24,marker=.17,pop=.24,buzz=.2,ding=.3)
def load(n):
    w=wave.open(f'../assets/sound/{n}.wav' if n[:4]=='zam-' else f'sfx/{n}.wav');return np.frombuffer(w.readframes(w.getnframes()),'<i2')/32768
for t,n,g in json.load(open('events.json')):
    x=load(n)*G.get(n,.3)*g;i=int(t*SR);out[i:i+len(x)]+=x[:len(out)-i]
w=wave.open('snd/sfx.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((np.clip(out[:int(SR*57.9)],-1,1)*32767).astype('<i2').tobytes())
P
ffmpeg -v error -y -i snd/voice.wav -i ../assets/sound/music.mp3 -i snd/sfx.wav -filter_complex "[0]asplit[v][k];[1]aresample=48000,atrim=1.11,asetpts=PTS-STARTPTS,volume=-1.5dB,equalizer=f=2200:t=q:w=0.8:g=-4,afade=t=in:d=0.15,atrim=0:57.9,afade=t=out:st=56.9:d=1.0[m];[m][k]sidechaincompress=threshold=0.03:ratio=3:attack=25:release=260:makeup=1[md];[v]pan=stereo|c0=c0|c1=c0[vs];[2]pan=stereo|c0=c0|c1=c0[s];[vs][md][s]amix=inputs=3:normalize=0,alimiter=limit=0.84:level=0,loudnorm=I=-14:TP=-1.2:LRA=9,aresample=48000,apad,atrim=0:57.9" -ac 2 mix.wav
ffmpeg -v error -y -framerate 30 -i out/%05d.jpg -i mix.wav -vf "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p" -c:v libx264 -preset medium -crf 17 -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -t 57.9 -movflags +faststart reel.mp4
for f in snd/voice.wav mix.wav; do echo "$f $(ffmpeg -i $f -af ebur128=peak=true -f null - 2>&1 | grep -E '^ +(I|Peak|LRA):' | tr -s ' ' | tr '\n' ' ')"; done; ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,pix_fmt -of csv=p=0 reel.mp4; ls -lh reel.mp4
