# Collects user-facing English strings: from the runtime dump (/tmp/i18n-en.json) and from source literals.
import re, glob, json, sys
dump = json.load(open('/tmp/i18n-en.json'))
keys = {}
def add(k):
    k = k.strip()
    if k: keys.setdefault(k, 1)
BAD = re.compile(r'^(/|[A-Za-z]:\\|linux |Running from|Unavailable: Platform)|/tmp/|quickring-smoke')
for e in dump:
    o = e['orig'].strip()
    if not re.search('[A-Za-z]{2,}', o) or BAD.search(o): continue
    if o in ('QuickRing','English','Русский'): continue
    if re.match(r'^\d+\. ', o) or re.match(r'^Slot \d+( — .*)?$', o) or re.match(r'^Selected: Slot \d+ — ', o) or re.match(r'^Launch slot \d+$', o): continue
    if re.match(r'^(Modified|Saved): ', o) or o in ('Google','Slot 1'): continue
    add(o)
for k in ['Slot {n}', 'Launch slot {n}', '{n}. Slot {m}', 'Slot {n} — {name}', 'Slot {n} is empty']: add(k)
pat = re.compile(r"""(?<![\w$.])(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`)""")
SKIP = re.compile(r'^(IPC|Unknown channel|QuickRing \$\{app|Slot \$\{index \+ 1\}: \$\{plan|Hotkey \$|No icon for|No favicon for|Favicon:|Invalid path segment|Unknown IPC|HTTP \$|Overlay process|Critical error reading|Not found$|Unknown window|Unknown folder|Invalid |Expected |Unknown setting|Changing section|Value is too large|Appearance is too large|Unknown action|Unknown internal|Unknown kind|Unknown QuickRing)')
for f in glob.glob('src/**/*.js', recursive=True):
    if 'diagnostics' in f or 'i18n/' in f: continue
    s = open(f).read()
    for m in pat.finditer(s):
        t = m.group(1) or m.group(2) or m.group(3)
        if not t: continue
        t = t.replace('\\n', '\n').replace("\\'", "'").replace('\\"', '"').replace('\\\\', '\\')
        if not re.match(r"^[A-Z“‘][^<>]*[a-z]", t) or len(t) < 3: continue
        if ' ' not in t and not re.match(r'^[A-Z][a-z]+$', t): continue
        if SKIP.match(t) or 'Electron ${' in t or '${controls.moveModifier' in t: continue
        if t.startswith(('Control+','http')): continue
        if '${' in t:
            names = iter('abcdefgh'); 
            t = re.sub(r'\$\{[^}]*(?:\}[^}]*)?\}' if False else r'\$\{(?:[^{}]|\{[^{}]*\})*\}', lambda mm: '{n}' if re.search(r'(index|i) \+ 1', mm.group(0)) else '{%s}' % next(names), t)
        add(t)
keys['Hold {key} and drag the hub to move it'] = 1
json.dump(list(keys), open('/tmp/keys.json', 'w'), ensure_ascii=False, indent=0)
print(len(keys))
