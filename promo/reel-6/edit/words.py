"""edit/voice.txt (слово|с|по из озвучки, строка — одна подпись) → edit/words.json; время ролика = время голоса + 0,1. «~» — неразрывный пробел."""
import json, os
D = os.path.dirname(os.path.abspath(__file__))
L = [[x.split('|') for x in l.split()] for l in open(f'{D}/voice.txt') if l.strip()]
out = [['', [[a.replace('~', '\u00a0'), round(float(b) + .1, 2), round(float(c) + .1, 2)] for a, b, c in l]] for l in L]
json.dump(dict(phrases=out), open(f'{D}/words.json', 'w'), ensure_ascii=False); print(len(out), out[-1])
