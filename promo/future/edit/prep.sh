#!/bin/bash
# Съёмка → кадры build/fr (d и e — зеркально: царапина и колесо у машины слева), «3D-модель» и звуки
set -e; cd "$(dirname "$0")/../build" 2>/dev/null || { mkdir -p "$(dirname "$0")/../build"; cd "$(dirname "$0")/../build"; }
mkdir -p fr/dm; cp ../assets/shots/*.jpg fr/
for c in a b c d e f g h1 h2 i j; do echo $c; done | xargs -P4 -I{} sh -c 'mkdir -p fr/{}; case {} in d|e) V="-vf hflip";; *) V="";; esac; ffmpeg -v error -y -i ../assets/shots/{}.mp4 $V -vsync 0 -q:v 3 fr/{}/%04d.jpg'
python3 ../edit/model.py; cd ../edit; python3 sfx.py
