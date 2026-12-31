#!/bin/bash
# Полный рендер: 5 окон браузера по кускам, затем звук и сборка. NODE_PATH — глобальные модули (playwright)
cd "$(dirname "$0")"; export NODE_PATH=$(npm root -g); rm -rf ../build/out; node shoot.cjs events
for i in 0 1 2 3 4; do node shoot.cjs frames $(python3 -c "print($i*10.5, min(52.4,($i+1)*10.5))") & done; wait; ls ../build/out | wc -l; bash mix.sh; echo ГОТОВО
