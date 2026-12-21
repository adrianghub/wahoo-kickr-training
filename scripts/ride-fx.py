"""Rebuild ride-fx.mp3 with Python 3, ffmpeg and the extracted button-sounds 1.0.2 package.
Usage: python3 scripts/ride-fx.py path/to/package/assets public/ride-fx.mp3
"""
from array import array
from math import sin, cos, exp, pi, tau, tanh, sqrt
from random import Random
from pathlib import Path
import subprocess as sp
import sys

rate = 44100
rng = Random(23)
mix = [[0.] * (rate*13) for _ in range(2)]

def add(i, x, pan=0):
    mix[0][i] += x * sqrt(1-pan)
    mix[1][i] += x * sqrt(1+pan)

# Three variants per action. Bring the release closer to the press for a quick detent.
names = ['ps5-snappy','ps5-dull','guitar-toggle-on','guitar-toggle-off','lock-closed','lock-open','ps5-paddle']
for n,name in enumerate(names):
    raw = sp.check_output(['ffmpeg','-v','error','-i',str(Path(sys.argv[1])/(name+'.mp3')),
                            '-f','f32le','-ar',str(rate),'-ac','2','-'])
    samples = array('f',raw)
    for k in range(3):
        start = (1+k)*rate
        peak = max(map(abs,samples[2*start:2*(start+rate//2)]))
        dest = round((3*n+k)*.4*rate)
        for offset,delay,length,level in [(0,0,.16,1),(.2,.07,.29,.72)]:
            for j in range(round(length*rate)):
                gain = .36*level*min(1,(length*rate-j)/500)/peak
                for c in range(2):
                    mix[c][dest+round(delay*rate)+j] += gain*samples[2*(start+round(offset*rate)+j)+c]

def note(at, duration, freq, gain, pan=0, slide=0, decay=4, brass=0):
    phase = 0
    for j in range(round(rate*duration)):
        t = j/rate
        u = t/duration
        phase += tau*(freq+slide*u)/rate
        env = min(1,t/.008,(duration-t)/.045)*exp(-decay*u)
        wave = sin(phase)+brass*(.44*sin(2*phase)+.22*sin(3*phase)+.12*sin(4*phase))
        add(round(at*rate)+j,gain*env*wave,pan)

def rush(at, duration, gain, pan):
    low = high = 0
    for j in range(round(rate*duration)):
        u = j/(rate*duration)
        low += (.022+.23*u)*(rng.uniform(-1,1)-low)
        high += .018*(low-high)
        add(round(at*rate)+j,gain*sin(pi*u)**2*(low-high),pan*(2*u-1))

# Ignition, ascending turbine, gear catch and a crossfeed of filtered wind.
note(8.5,.32,155,.53,slide=-120,decay=3)
for p in [-1,1]:
    rush(8.5,.75,.49,p)
    rush(8.82,1.02,.37,p)
    note(8.51,.49,88+p,.16,p*.55,326,1.7,1)
    note(8.86,.87,198+p,.118,p*.55,850,2.4,.7)
note(8.87,.47,119,.44,slide=-80)
note(8.91,.54,740,.078,slide=1450)
# Finish: syncopated D major cadence with a kick, plucked brass and stereo bell echoes.
for t in [0,.32,.72,1.04]:
    note(10+t,.29,134,.31,slide=-93,decay=4)
    rush(10+t,.095,.35,0)
for k,(t,hz) in enumerate([(0,440),(.16,587.33),(.32,739.99),(.56,880),(.72,739.99),(1.04,1174.66)]):
    pan = (-1)**k*.32
    note(10+t,.55 if k<5 else 1.34,hz,.17,pan,brass=.8)
    note(10+t+.013,.43,hz*2.002,.054,-pan)
    note(10+t+.17,.52,hz,.045,-pan)
for t,bass in [(0,146.83),(.56,110),(1.04,146.83)]:
    note(10+t,1.32 if t>1 else .58,bass,.21,brass=.8)
for i,hz in enumerate([293.66,369.99,440,587.33]):
    note(11.04,1.46,hz,.107,(i-1.5)*.4,decay=3,brass=.55)
    note(11.14+i*.085,.92,hz*4,.055,(-1)**i*.7)
pcm = array('f',(tanh(x) for pair in zip(*mix) for x in pair))
sp.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(rate),'-ac','2','-i','-',
        '-codec:a','libmp3lame','-q:a','3',sys.argv[2]],input=pcm.tobytes(),check=True)
