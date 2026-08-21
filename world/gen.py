#!/usr/bin/env python3
"""Generate index.html - a read-along page for the Free Will essay.

Content : post_en.md      (part titles + the essay's structure)
Audio   : english.m4v    (read-aloud audio; really an m4a)
Body    : english/english.vtt  (transcription) - exact spoken text + clocks

Each spoken sentence becomes a paragraph carrying data-start/data-end.
The Read button plays the audio and highlights the current sentence;
click any sentence to jump to it.  Regenerate:  python3 gen.py  (stdlib)
"""
import re
import html as H

ROOT = '/home/mod/Dev/x/world'
MD   = ROOT + '/post_en.md'
VTT  = ROOT + '/english/english.vtt'
OUT  = ROOT + '/index.html'
AUDIO = 'english.m4v'

# ---------------- transcription ----------------
def parse_vtt(path):
    cues, lines, i = [], open(path).read().splitlines(), 0
    while i < len(lines):
        if '-->' in lines[i]:
            m = re.match(r'(\d+):(\d+):([\d.]+) --> (\d+):(\d+):([\d.]+)', lines[i])
            ts = lambda a, b, c: int(a) * 3600 + int(b) * 60 + float(c)
            s, e = ts(*m.groups()[:3]), ts(*m.groups()[3:])
            txt, i = [], i + 1
            while i < len(lines) and lines[i].strip() and '-->' not in lines[i]:
                txt.append(lines[i].strip()); i += 1
            cues.append((s, e, ' '.join(txt)))
        else:
            i += 1
    return cues

cues = parse_vtt(VTT)

def norm(s):
    s = s.lower()
    for a, b in (('\u2019', "'"), ('\u201c', '"'), ('\u201d', '"'), ('\u2026', ' ')):
        s = s.replace(a, b)
    s = re.sub(r'2(?:\.|:)\s*37', 'two thirty seven', s)
    s = re.sub(r'til 2(?:\.|:)\s*36', 'two thirty six', s)
    s = re.sub(r'2(?:\.|:)\s*36', 'two thirty six', s)
    return re.sub(r'[^a-z0-9\s]', ' ', s).split()

part_marker = {}
for i, (s, e, t) in enumerate(cues):
    m = re.match(r'^part\s+(\d+)\s*\.?\s*$', t.strip().lower())
    if m:
        part_marker[int(m.group(1))] = i

# ---------------- markdown ----------------
part_no = {'one':1,'two':2,'three':3,'four':4,'five':5,'six':6,'seven':7,'eight':8}
sections = {}
cur = 0
for line in open(MD).read().split('\n'):
    line = line.strip()
    if not line:
        continue
    if line.startswith('```') or line.startswith('    '):
        kind, text = ('code', line[3:] if line.startswith('```') else line)
    elif line.startswith('#'):
        kind = 'head'
        text = re.sub(r'^#+ ', '', line, count=1)
        head = re.sub(r'<[^>]+>', '', text).lower()
        cur = 0
        for name, num in part_no.items():
            if re.match(r'^part\s+' + name + r'\b', head):
                cur = num
    elif line == '---':
        kind, text = ('hr', '')
    elif re.match(r'^\[.*\]$', line):
        kind, text = ('stage', line.strip('[]'))
    elif re.match(r'^(\d+\.|-)\s', line):
        kind, text = ('list', re.sub(r'^(\d+\.|-)\s*', '', line))
    else:
        kind, text = ('p', line)
    sections.setdefault(cur, []).append((kind, text))

def inline(text):
    t = H.escape(text)
    t = re.sub(r'``(.*?)``', r'<code>\1</code>', t)
    t = re.sub(r'\*\*(.*?)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'(?<!\*)\*(?!\*)(.*?)(?<!\*)\*(?!\*)', r'<em>\1</em>', t)
    return t

# ---------------- alignment ----------------
def window(part):
    lo = part_marker.get(part, 0) + (1 if part else 0)
    hi = part_marker.get(part + 1, len(cues))
    return lo, hi

def align(seq, part):
    lo, hi = window(part)
    out, scan = [], lo
    for (kind, text) in seq:
        want = set(norm(text))
        if kind in ('stage', 'hr') or not want:
            out.append((kind, text, None, None)); continue
        k = scan
        while k < hi and not (set(norm(cues[k][2])) & want):
            k += 1
        if k >= hi:
            out.append((kind, text, None, None)); continue
        start = cues[k][0]
        seen = set(norm(cues[k][2])); end, e = cues[k][1], k
        while e + 1 < hi and ((want - seen) & set(norm(cues[e + 1][2]))):
            e += 1; seen |= set(norm(cues[e][2])); end = cues[e][1]
        out.append((kind, text, start, end))
        scan = e + 1
    return out

def st(t):
    return '%.2f' % t if t is not None else ''

def render(kind, text, s, e):
    d = f' data-start="{st(s)}" data-end="{st(e)}"' if s is not None else ''
    if kind == 'head':
        return f'<h2 class="part-title">{inline(text)}</h2>'
    if kind == 'p':
        return f'<p{d}>{inline(text)}</p>'
    if kind == 'list':
        return f'<p class="li"{d}>{inline(text)}</p>'
    if kind == 'code':
        return f'<pre class="code"{d}>{H.escape(text)}</pre>'
    if kind == 'stage':
        return f'<p class="stage">{H.escape(text)}</p>'
    if kind == 'hr':
        return '<hr class="rule">'
    return ''

body = []
for part in sorted(sections):
    seg = '\n        '.join(render(*a) for a in align(sections[part], part))
    body.append(f'<section class="piece">\n        {seg}\n      </section>')
BODY = '\n      '.join(body)

CSS = r'''
:root{
  color-scheme: light;
  --ink:#241f2b; --muted:#6f6a7d; --accent:#5a3bdf; --soft:#e2ddf7;
  --paper:#f7f5ef; --paper2:#efeadd; --line:rgba(36,31,43,.16);
  --shadow:0 26px 60px rgba(28,20,52,.24); --max:840px;
}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);background:var(--paper2);
  font-family:Georgia,"Times New Roman",serif;line-height:1.62}
h1,h2{font-family:Georgia,"Times New Roman",serif}
.read-toggle{display:inline-flex;align-items:center;gap:10px;min-height:46px;
  margin-top:22px;padding:0 18px;border:1px solid rgba(253,247,239,.34);
  border-radius:999px;color:#fdf5ea;background:rgba(253,247,239,.1);
  font:inherit;font-size:.98rem;font-weight:800;cursor:pointer;
  box-shadow:0 14px 32px rgba(0,0,0,.25)}
.read-toggle::before{content:"";width:0;height:0;flex:0 0 auto;
  border-top:7px solid transparent;border-bottom:7px solid transparent;
  border-left:11px solid currentColor}
.read-toggle[aria-pressed="true"]::before{width:10px;height:14px;border:0;
  background:linear-gradient(to right,currentColor 0 4px,transparent 4px 6px,currentColor 6px 10px)}
.read-toggle:hover{background:rgba(90,59,184,.3)}
.read-toggle:focus-visible{outline:3px solid rgba(186,169,247,.9);outline-offset:3px}
.hero{position:relative;min-height:66vh;display:grid;align-items:end;overflow:hidden;
  background:radial-gradient(120% 85% at 18% 12%,#2b2250 0%,#1c1738 55%,#0f0d22 100%)}
.hero::after{content:"";position:absolute;inset:0;
  background:linear-gradient(to top,rgba(13,10,24,.95),rgba(13,10,24,.4) 55%,rgba(13,10,24,.08))}
.hero__text{position:relative;z-index:1;padding:88px 24px 64px;color:#fdf5ea;
  max-width:min(840px,calc(100% - 40px))}
.kicker{margin:0 0 14px;color:#b9aef1;font-size:.8rem;letter-spacing:.2em;
  text-transform:uppercase;font-weight:700}
h1{max-width:820px;margin:0 0 20px;font-weight:800;font-size:4rem;line-height:1.02}
.hero__dek{max-width:660px;color:rgba(253,244,234,.9);font-style:italic;font-size:1.3rem}
.hero__console{display:flex;flex-wrap:wrap;gap:14px;margin:8px 0 0}
main{background:linear-gradient(180deg,var(--paper) 0%,var(--paper2) 50%,var(--paper) 100%)}
.intro-piece{padding:58px 0 20px;max-width:820px;margin:0 auto}
.part-piece{padding:56px 0 8px}
.part-title{margin:0 0 28px;font-size:1.9rem;line-height:1.15;border-bottom:1px solid var(--line);padding-bottom:8px}
.outro-piece{max-width:820px;margin:0 auto;padding:40px 0}
[data-start]{border-radius:3px;cursor:pointer;transition:background-color .2s,box-shadow .2s,color .2s}
[data-start]:hover{background:rgba(90,59,184,.07);box-shadow:0 0 0 8px rgba(90,59,184,.07)}
[data-start].is-reading{background:rgba(90,59,184,.16);box-shadow:0 0 0 10px rgba(90,59,184,.16);color:#2a153d}
[data-start]:focus-visible{outline:3px solid var(--accent);outline-offset:6px}
.wrap{max-width:820px;margin:0 auto}
.intro-piece>p:first-child{font-style:italic;color:var(--muted)}
@media (max-width:700px){h1{font-size:2.7rem}.hero__dek{font-size:1.05rem}
  .intro-piece{padding:44px 0 16px}.part-piece{padding:44px 0 6px}.part-title{font-size:1.6rem}}
@media (max-width:500px){h1{font-size:2.15rem}.part-title{font-size:1.45rem}}
'''

JS = r'''
const readToggle=document.querySelector("[data-read-toggle]");
const readLabel=document.querySelector("[data-read-label]");
const audio=document.getElementById("audio");
const segments=[...document.querySelectorAll("main [data-start]")];
let timings=[],activeSegment,pendingStart;
const clear=()=>{activeSegment?.classList.remove("is-reading");activeSegment=null};
const build=()=>{timings=segments.map(s=>({seg:s,start:Number(s.dataset.start),end:Number(s.dataset.end)}));
if(!timings.every(t=>Number.isFinite(t.start)&&Number.isFinite(t.end)&&t.end>t.start))timings=[]};
const sync=()=>{if(!timings.length)build();
const s=timings.find(t=>audio.currentTime>=t.start&&audio.currentTime<t.end)?.seg;
if(s===activeSegment)return;clear();if(s){s.classList.add("is-reading");activeSegment=s}};
const reset=()=>{audio.currentTime=0;clear();readToggle.setAttribute("aria-pressed","false");readLabel.textContent="Read Aloud"};
const play=()=>audio.play().then(()=>{readToggle.setAttribute("aria-pressed","true");readLabel.textContent="Stop"}).catch(reset);
const seek=s=>{const start=Number(s.dataset.start);if(!Number.isFinite(start))return;pendingStart=start;
if(audio.readyState<1){audio.addEventListener("loadedmetadata",()=>{if(pendingStart==null)return;
const n=pendingStart;pendingStart=null;audio.currentTime=n;sync();play()},{once:true});audio.load();return}
pendingStart=null;audio.currentTime=start;sync();play()};
readToggle.addEventListener("click",()=>{if(readToggle.getAttribute("aria-pressed")==="true"){audio.pause();reset();return}play()});
segments.forEach(s=>s.tabIndex=0);
const main=document.querySelector("main");
main.addEventListener("click",e=>{const s=e.target.closest("[data-start]");if(s)seek(s)});
main.addEventListener("keydown",e=>{if(e.key!=="Enter"&&e.key!==" ")return;const s=e.target.closest("[data-start]");if(!s)return;e.preventDefault();seek(s)});
audio.addEventListener("loadedmetadata",build);
audio.addEventListener("timeupdate",sync);
audio.addEventListener("ended",reset);
'''

HERO = f'''
<header class="hero">
  <div class="hero__text">
    <p class="kicker">a stubborn thread of philosophy</p>
    <h1>Free Will</h1>
    <p class="hero__dek">The function nobody can find in the code &mdash; and the 2:37 coffee question that keeps the whole argument turning.</p>
    <div class="hero__console">
      <button class="read-toggle" type="button" aria-pressed="false" aria-controls="audio" data-read-toggle>
        <span data-read-label>Read Aloud</span>
      </button>
      <audio id="audio" preload="metadata" hidden>
        <source src="{AUDIO}" type="audio/mp4">
      </audio>
    </div>
  </div>
</header>
'''

page = f'''
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Free Will &mdash; The Function Nobody Can Find in the Code</title>
  <meta name="description" content="A short spoken essay about free will, determinism, and the function nobody can find in the code.">
  <style>{CSS}</style>
</head>
<body>
{HERO}
  <main>
      {BODY}
  </main>
  <footer class="closure">
    <p>The 2:37pm coffee question, the model that knew your hand &mdash; and a function nobody has ever found in the code.</p>
  </footer>
  <script>{JS}</script>
</body>
</html>
'''

open(OUT, 'w').write(page)
print('wrote', OUT, len(page), 'bytes;', len(parts), 'sections,', sum(len(v) for v in parts.values()), 'timed sentences')