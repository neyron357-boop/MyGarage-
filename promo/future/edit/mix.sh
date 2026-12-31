#!/bin/bash
# Звук: голос, музыка (склеена по тактам 2,4 с под сцены), звуки по events.json → build/mix.wav, затем build/reel.mp4
set -e; cd "$(dirname "$0")/../build"; mkdir -p snd; D=60.4
ffmpeg -v error -y -i ../assets/sound/voice.mp3 -af "highpass=f=75,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120,aresample=48000,adelay=100,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,apad,atrim=0:$D" -ac 1 snd/voice.wav
python3 - <<'P'
import json,wave,subprocess,numpy as np
SR=48000;D=60.4;N=int(SR*D)
m=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i','../assets/sound/music.mp3','-ac','2','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout,'<f4').reshape(-1,2)
out=np.zeros((N,2));X=int(.02*SR)
# [с секунды ролика, с секунды музыки, сколько, громкость]: ритм — на «Машина в работе», подъём — на «живая копия» (41,1), ночь — гул, удар — «Гараж подсказывает»
for at,src,n,g in ((0,0,8.1,.9),(2.4,9.6,7.22,2.4),(9.6,9.6,9.62,2.8),(19.2,19.2,17.12,1),(36.3,33.6,9.92,1),(46.2,0,2.92,.75),(49.1,48.0,2.42,1),(51.5,21.6,7.12,.85),(58.6,48.0,1.8,1)):
    a=int(at*SR);x=m[int(src*SR):int((src+n)*SR)].copy()*g;x[:X//4]*=np.linspace(0,1,X//4)[:,None];x[-X:]*=np.linspace(1,0,X)[:,None];k=min(len(x),N-a);out[a:a+k]+=x[:k]
out[int(59.6*SR):]*=np.linspace(1,0,N-int(59.6*SR))[:,None]
def save(n,x,c):
    w=wave.open(n,'wb');w.setnchannels(c);w.setsampwidth(2);w.setframerate(SR);w.writeframes((np.clip(x,-1,1)*32767).astype('<i2').tobytes())
save('snd/music.wav',out,2)
fx=np.zeros(N+SR*3);G=dict(tap=.34,key=.2,whoosh=.22,swish=.14,riser=.22,hit=.5,shutter=.45,ok=.2,cash=.26,paper=.24,marker=.17,pop=.24,buzz=.2,ding=.3,squeal=.13,rewind=.2,ring=.22,scan=.12,tick=.1)
for t,n,g in json.load(open('events.json')):
    w=wave.open(f'sfx/{n}.wav');x=np.frombuffer(w.readframes(w.getnframes()),'<i2')/32768*G.get(n,.3)*g;i=int(t*SR);fx[i:i+len(x)]+=x
save('snd/sfx.wav',fx[:N],1)
P
ffmpeg -v error -y -i snd/voice.wav -i snd/music.wav -i snd/sfx.wav -filter_complex "[0]asplit[v][k];[1]volume=-1.5dB,equalizer=f=2200:t=q:w=0.8:g=-4[m];[m][k]sidechaincompress=threshold=0.03:ratio=3:attack=25:release=260:makeup=1[md];[v]pan=stereo|c0=c0|c1=c0[vs];[2]pan=stereo|c0=c0|c1=c0[s];[vs][md][s]amix=inputs=3:normalize=0,alimiter=limit=0.84:level=0,loudnorm=I=-14:TP=-1.2:LRA=9,aresample=48000,apad,atrim=0:$D" -ac 2 mix.wav
ffmpeg -v error -y -framerate 30 -i out/%05d.jpg -i mix.wav -vf "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p" -c:v libx264 -preset medium -crf 18 -profile:v high -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 256k -t $D -movflags +faststart reel.mp4
for f in snd/voice.wav mix.wav; do echo "$f $(ffmpeg -i $f -af ebur128=peak=true -f null - 2>&1 | grep -E '^ +(I|Peak|LRA):' | tr -s ' ' | tr '\n' ' ')"; done; ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,pix_fmt -of csv=p=0 reel.mp4; ls -lh reel.mp4
