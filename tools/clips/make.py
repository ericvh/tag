#!/usr/bin/env python3
"""Makes native/audio/clips: the calls of the game and the stock lines, said by a computer voice, for a headset
that has no text-to-speech voice of its own. Run from the repository root after changing the lines in site/cast.js
(and after `node test/export-native.mjs`):

    python3 tools/clips/make.py        needs espeak-ng and ffmpeg

A clip is 16 kHz mono. index.json says which words each file holds; the game looks a line up by its words.
To use a person's voice instead, replace a file with a recording of the same words and keep its name."""
import json, os, subprocess, sys, tempfile

OUT = 'native/audio/clips'
# voice, pitch (0 to 99), words a minute, for each way of speaking (the styles of site/cast.js)
STYLES = {
    'price': ('en-gb+m7', 8, 105), 'vamp': ('en-gb+m7', 14, 118), 'human': ('en-us+f3', 72, 205), 'scream': ('en-us+f4', 92, 215),
    'hero': ('en-gb+m3', 42, 150), 'ghost': ('en-us+whisperf', 70, 120), 'plain': ('en-us+m3', 50, 170),
}

def say(name, text, style):
    voice, pitch, speed = STYLES[style]
    with tempfile.TemporaryDirectory() as d:
        raw = os.path.join(d, 'a.wav')
        subprocess.run(['espeak-ng', '-v', voice, '-p', str(pitch), '-s', str(speed), '-a', '180', '-w', raw, text], check=True)
        # the silent ends off, the loudest moment near full, and nothing kept that would differ from run to run
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', raw, '-af',
                        'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,'
                        'speechnorm=p=0.9:e=4,apad=pad_dur=0.05', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '-fflags', '+bitexact', '-flags:a', '+bitexact',
                        '-map_metadata', '-1', os.path.join(OUT, name + '.wav')], check=True)

def main():
    lines = json.load(open('native/data/cast.json'))['lines']
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.wav'): os.remove(os.path.join(OUT, f))
    index = {}
    def add(name, text, style, also=()):
        say(name, text, style)
        for t in (text, *also): index[t] = {'file': name, 'style': style}
    for l in lines:
        texts = [l['text']] if isinstance(l['text'], str) else l['text']
        for i, t in enumerate(texts):
            # the call is written "The game, is afoot!" where it is spoken, for the pause
            if l['key'] == 'call': add('call', 'The game, is afoot!', l['style'], also=(t,))
            else: add(l['key'] if i == 0 else f"{l['key']}{i}", t, l['style'])
    add('count-vampire', 'Vampire count!', 'plain'); add('count-human', 'Human count!', 'plain')
    for n in range(1, 15):
        add(f'v{n}', f'{n}.', 'vamp'); index[f'{n}!'] = {'file': f'v{n}', 'style': 'vamp', 'human': f'h{n}'}
        say(f'h{n}', f'{n}!', 'human')
    del index[f'14.']
    for n in range(1, 14): del index[f'{n}.']
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=1, sort_keys=True)
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'{len([f for f in os.listdir(OUT) if f.endswith(".wav")])} clips, {size // 1024} KB')

if __name__ == '__main__':
    sys.exit(main())
