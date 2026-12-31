"""edit/voice.txt (слово|с|по из озвучки) → edit/words.json: подписи по фразам, время ролика = время голоса + 0,1. «~» и порядок слов — как в тексте."""
import json, os
D = os.path.dirname(os.path.abspath(__file__)); w = [x.split('|') for x in open(f'{D}/voice.txt').read().split()]; w = [[a.replace('~', '\u00a0'), round(float(b) + .1, 2), round(float(c) + .1, 2)] for a, b, c in w]
N = [5, 2, 5, 3, 4, 3, 2, 2, 2, 3, 2, 4, 2, 3, 2, 5, 3, 3, 4, 2, 2, 3, 3, 2, 3, 2, 5, 2, 4, 3, 3, 2, 2, 5, 5, 1, 1, 2, 1]
out, i = [], 0
for n in N: out.append(['', w[i:i + n]]); i += n
assert i == len(w), (i, len(w)); json.dump(dict(phrases=out), open(f'{D}/words.json', 'w'), ensure_ascii=False)
for q in out: print(q[1][0][1], ' '.join(x[0] for x in q[1]), q[1][-1][2])
