#!/usr/bin/env python3
"""
Focus OS v12 — Multi-Instrument Study Audio Loop Generator (Ogg Opus)
Composes 15 genuinely distinct, seamless 32-48 second stereo Opus loops across
4 genres using MIDI + FluidSynth (General MIDI soundfont) + NumPy/SciPy DSP
+ ffmpeg loudnorm (64 kbps libopus, 48 kHz, <= 50 MB library budget).

Usage:
    python3 scripts/build_audio.py
    python3 scripts/build_audio.py --only rainy_rhodes,nocturne_cm
    python3 scripts/build_audio.py --bitrate 64k
"""

import argparse
import os
import random
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import mido
import numpy as np
from mido import Message, MetaMessage, MidiFile, MidiTrack
from scipy.signal import butter, sosfiltfilt

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "audio"
SAMPLE_RATE = 48000
TICKS_PER_BEAT = 480
MAX_LIBRARY_MB = 50.0

SOUNDFONT_CANDIDATES = [
    "/usr/share/sounds/sf2/FluidR3_GM.sf2",
    "/usr/share/sounds/sf2/FluidR3_GM2-2.sf2",
    "/usr/share/sounds/sf2/TimGM6mb.sf2",
    "/usr/share/sounds/sf2/default-GM.sf2",
]

# General MIDI drum notes (channel 9)
DRUM_KICK = 36
DRUM_KICK_SOFT = 35
DRUM_RIM = 37
DRUM_SNARE = 38
DRUM_SNARE_BRUSH = 40
DRUM_HAT_CLOSED = 42
DRUM_HAT_PEDAL = 44
DRUM_HAT_OPEN = 46
DRUM_RIDE = 51
DRUM_RIDE_CUP = 53
DRUM_SHAKER = 70
DRUM_WOOD_LOW = 77


def find_soundfont() -> str:
    for path in SOUNDFONT_CANDIDATES:
        if os.path.exists(path):
            return path
    raise FileNotFoundError(
        "No General MIDI soundfont found. Install fluid-soundfont-gm."
    )


def beat_to_tick(beats: float) -> int:
    return int(round(beats * TICKS_PER_BEAT))


class MidiBuilder:
    """Helper that stores absolute-tick events and writes a clean multi-track MIDI."""

    def __init__(self, bpm: float, time_sig=(4, 4)):
        self.bpm = bpm
        self.time_sig = time_sig
        self.channels = {}  # ch -> list of (tick, msg)
        self.programs = {}  # ch -> (program, pan, volume, reverb, chorus)

    def setup_channel(self, ch: int, program: int, pan: int = 64, vol: int = 100,
                      reverb: int = 55, chorus: int = 12):
        self.programs[ch] = (program, pan, vol, reverb, chorus)
        self.channels.setdefault(ch, [])

    def note(self, ch: int, pitch: int, start_beat: float, dur_beat: float,
             vel: int = 80, humanize_ms: float = 0.0, rng: random.Random = None):
        pitch = max(0, min(127, int(pitch)))
        vel = max(1, min(127, int(vel)))
        jitter_beats = 0.0
        if humanize_ms > 0 and rng is not None:
            jitter_sec = rng.uniform(-humanize_ms, humanize_ms) / 1000.0
            jitter_beats = jitter_sec * (self.bpm / 60.0)
        start_t = max(0, beat_to_tick(start_beat + jitter_beats))
        end_t = max(start_t + 10, beat_to_tick(start_beat + jitter_beats + max(0.05, dur_beat)))
        ev = self.channels.setdefault(ch, [])
        ev.append((start_t, Message("note_on", channel=ch, note=pitch, velocity=vel, time=0)))
        ev.append((end_t, Message("note_off", channel=ch, note=pitch, velocity=0, time=0)))

    def chord(self, ch: int, pitches, start_beat: float, dur_beat: float,
              vel: int = 72, strum_beat: float = 0.0, rng: random.Random = None,
              humanize_ms: float = 6.0):
        for i, p in enumerate(pitches):
            v = vel + (rng.randint(-5, 5) if rng else 0)
            self.note(ch, p, start_beat + i * strum_beat, dur_beat - i * strum_beat * 0.5,
                      v, humanize_ms=humanize_ms, rng=rng)

    def cc(self, ch: int, control: int, value: int, beat: float):
        t = max(0, beat_to_tick(beat))
        ev = self.channels.setdefault(ch, [])
        ev.append((t, Message("control_change", channel=ch, control=control,
                                value=max(0, min(127, int(value))), time=0)))

    def write(self, path: Path, total_beats: float):
        mid = MidiFile(ticks_per_beat=TICKS_PER_BEAT)
        meta = MidiTrack()
        mid.tracks.append(meta)
        meta.append(MetaMessage("set_tempo", tempo=mido.bpm2tempo(self.bpm), time=0))
        meta.append(MetaMessage(
            "time_signature",
            numerator=self.time_sig[0],
            denominator=self.time_sig[1],
            time=0,
        ))
        meta.append(MetaMessage("end_of_track", time=beat_to_tick(total_beats)))

        for ch, events in sorted(self.channels.items()):
            tr = MidiTrack()
            mid.tracks.append(tr)
            if ch in self.programs:
                prog, pan, vol, rev, cho = self.programs[ch]
                if ch != 9:
                    tr.append(Message("program_change", channel=ch, program=prog, time=0))
                tr.append(Message("control_change", channel=ch, control=10, value=pan, time=0))
                tr.append(Message("control_change", channel=ch, control=7, value=vol, time=0))
                tr.append(Message("control_change", channel=ch, control=91, value=rev, time=0))
                tr.append(Message("control_change", channel=ch, control=93, value=cho, time=0))

            # Sort: note_off before note_on at identical tick for clean re-articulation
            def sort_key(item):
                tick, msg = item
                order = 0 if msg.type == "control_change" else (1 if msg.type == "note_off" else 2)
                return (tick, order)

            events_sorted = sorted(events, key=sort_key)
            prev_tick = 0
            for tick, msg in events_sorted:
                delta = max(0, tick - prev_tick)
                tr.append(msg.copy(time=delta))
                prev_tick = tick
            tr.append(MetaMessage("end_of_track", time=max(0, beat_to_tick(total_beats) - prev_tick)))

        mid.save(str(path))


# ==============================================================================
# GENRE 1 — CHILLHOP & LO-FI (4 TRACKS)
# ==============================================================================

def compose_rainy_rhodes(rng: random.Random):
    """Fmaj7-Em7-Dm7-Cmaj7, 74 BPM, 12 bars (38.92s). Rhodes + brushed drums + bass."""
    bpm = 74.0
    bars = 12
    total_beats = bars * 4
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 4, pan=58, vol=98, reverb=62, chorus=22)   # Electric Piano 1
    mb.setup_channel(1, 33, pan=64, vol=92, reverb=18, chorus=0)   # Electric Bass (finger)
    mb.setup_channel(2, 4, pan=74, vol=72, reverb=78, chorus=28)   # Rhodes melody voice
    mb.setup_channel(9, 0, pan=64, vol=78, reverb=34, chorus=0)    # Brushed kit

    # Fmaj7 - Em7 - Dm7 - Cmaj7 cycled 3 times with slight voicing evolution
    prog = [
        (41, [53, 57, 60, 64, 67]),  # Fmaj9
        (40, [52, 55, 59, 62, 67]),  # Em7(add11-ish)
        (38, [50, 53, 57, 60, 64]),  # Dm9
        (36, [48, 52, 55, 59, 62]),  # Cmaj9
    ]
    mel_notes = [
        [(0.5, 76, 1.2), (2.25, 74, 0.75), (3.0, 72, 1.0)],
        [(0.75, 71, 1.0), (2.5, 72, 0.75), (3.25, 74, 0.75)],
        [(0.0, 72, 1.5), (1.75, 69, 0.75), (2.75, 72, 1.1)],
        [(0.5, 71, 1.25), (2.0, 67, 1.25), (3.5, 69, 0.5)],
    ]
    swing = 0.09

    for b in range(bars):
        t0 = b * 4.0
        bass, chord = prog[b % 4]
        cycle = b // 4

        # Warm rolled Rhodes chord on beat 1 + gentle anticipation stab on beat 3.5
        mb.chord(0, chord, t0, 3.3, vel=64 + cycle * 4, strum_beat=0.055, rng=rng, humanize_ms=9)
        if b % 2 == 1:
            mb.chord(0, chord[1:4], t0 + 3.48, 0.45, vel=44, strum_beat=0.03, rng=rng, humanize_ms=8)
        elif cycle >= 1:
            mb.chord(0, chord[2:], t0 + 2.5, 1.1, vel=48, strum_beat=0.04, rng=rng, humanize_ms=8)

        # Warm finger bass
        mb.note(1, bass, t0, 2.2, vel=76, humanize_ms=5, rng=rng)
        mb.note(1, bass + 7 if b % 4 != 3 else bass + 5, t0 + 2.5 + swing * 0.4, 0.9, vel=60, humanize_ms=6, rng=rng)
        if b % 4 == 3:
            mb.note(1, 38, t0 + 3.5, 0.45, vel=52, humanize_ms=5, rng=rng)  # gentle pickup

        # Lyrical sparse Rhodes top line (enters subtly in bar 2+, blooms in cycle 2)
        if b >= 1 and (b % 4 != 0 or cycle >= 1):
            for offset, pitch, dur in mel_notes[b % 4]:
                if rng.random() > 0.15 or cycle == 1:
                    shift = 12 if (cycle == 2 and pitch < 72) else 0
                    mb.note(2, pitch + shift, t0 + offset, dur, vel=54 + rng.randint(-6, 8),
                            humanize_ms=10, rng=rng)

        # Soft brushed lo-fi drum groove
        mb.note(9, DRUM_KICK_SOFT, t0, 0.3, vel=64, humanize_ms=5, rng=rng)
        if b % 2 == 1:
            mb.note(9, DRUM_KICK_SOFT, t0 + 1.75 + swing * 0.5, 0.25, vel=40, humanize_ms=7, rng=rng)
        mb.note(9, DRUM_KICK_SOFT, t0 + 2.5 + swing * 0.4, 0.3, vel=54, humanize_ms=6, rng=rng)
        mb.note(9, DRUM_SNARE_BRUSH, t0 + 1.0, 0.3, vel=46, humanize_ms=9, rng=rng)
        mb.note(9, DRUM_SNARE_BRUSH, t0 + 3.0, 0.3, vel=50, humanize_ms=9, rng=rng)
        for e in range(8):
            ht = t0 + e * 0.5 + (swing if e % 2 == 1 else 0.0)
            vel = 28 if e % 2 == 0 else 19
            if e == 6 and b % 4 == 3:
                mb.note(9, DRUM_HAT_OPEN, ht, 0.4, vel=24, humanize_ms=7, rng=rng)
            else:
                mb.note(9, DRUM_HAT_CLOSED, ht, 0.15, vel=vel + rng.randint(-3, 4), humanize_ms=7, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.0, "chillhop_warm"


def compose_tokyo_midnight(rng: random.Random):
    """D minor, 80 BPM, 12 bars (36.00s). E-Piano + muted jazz guitar + boom-bap."""
    bpm = 80.0
    bars = 12
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 5, pan=50, vol=92, reverb=54, chorus=26)   # Electric Piano 2
    mb.setup_channel(1, 28, pan=82, vol=86, reverb=64, chorus=14)  # Muted Electric Guitar
    mb.setup_channel(2, 32, pan=64, vol=96, reverb=20, chorus=0)   # Acoustic Bass
    mb.setup_channel(9, 0, pan=64, vol=84, reverb=32, chorus=0)    # Boom-bap drums

    # 4-bar D minor nocturnal jazz turnaround
    prog = [
        (38, [50, 53, 57, 60, 64]),  # Dm9
        (43, [50, 53, 57, 58, 62]),  # Gm9
        (36, [48, 52, 55, 58, 62]),  # C9
        (41, [48, 53, 57, 60, 64]),  # Fmaj7 -> wait resolve nicely
    ]
    prog2 = [
        (46, [50, 53, 57, 60, 65]),  # Bbmaj7
        (40, [52, 55, 58, 62, 67]),  # Em7b5
        (45, [49, 55, 58, 61, 64]),  # A7b9
        (38, [50, 53, 57, 60, 64]),  # Dm9
    ]
    swing = 0.08

    for b in range(bars):
        t0 = b * 4.0
        section = b % 8
        bass, chord = prog[section] if section < 4 else prog2[section - 4]

        # Syncopated Rhodes comping
        mb.chord(0, chord, t0, 2.1, vel=62, strum_beat=0.035, rng=rng, humanize_ms=8)
        mb.chord(0, chord[1:], t0 + 2.5 + swing * 0.4, 1.35, vel=50, strum_beat=0.03, rng=rng, humanize_ms=8)

        # Muted jazz guitar cool late-night licks
        lick_pattern = [
            (0.5 + swing, 2), (1.0, 4), (1.75, 3), (2.75, 2), (3.5 + swing, 4)
        ] if b % 2 == 0 else [
            (0.75, 3), (1.5 + swing, 4), (2.0, 2), (3.0, 1), (3.5, 3)
        ]
        for off, idx in lick_pattern:
            if rng.random() > 0.18:
                p = chord[idx % len(chord)] + 12
                mb.note(1, p, t0 + off, 0.52, vel=58 + rng.randint(-8, 10), humanize_ms=9, rng=rng)

        # Bass line with octave pulse
        mb.note(2, bass, t0, 1.5, vel=82, humanize_ms=5, rng=rng)
        mb.note(2, bass + 12, t0 + 1.5 + swing * 0.4, 0.45, vel=54, humanize_ms=6, rng=rng)
        mb.note(2, bass, t0 + 2.5 + swing * 0.4, 0.9, vel=72, humanize_ms=5, rng=rng)
        mb.note(2, bass + (2 if b % 2 == 0 else -1), t0 + 3.5, 0.45, vel=58, humanize_ms=6, rng=rng)

        # Boom-bap groove (punchy soft kick, snappy rim/snare, swung hats)
        mb.note(9, DRUM_KICK, t0, 0.25, vel=80, humanize_ms=4, rng=rng)
        mb.note(9, DRUM_KICK, t0 + 1.75, 0.2, vel=46, humanize_ms=6, rng=rng)
        mb.note(9, DRUM_KICK, t0 + 2.5 + swing * 0.4, 0.25, vel=72, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_SNARE, t0 + 1.0, 0.22, vel=64, humanize_ms=8, rng=rng)
        mb.note(9, DRUM_RIM, t0 + 1.0, 0.2, vel=48, humanize_ms=8, rng=rng)
        mb.note(9, DRUM_SNARE, t0 + 3.0, 0.22, vel=68, humanize_ms=8, rng=rng)
        mb.note(9, DRUM_RIM, t0 + 3.0, 0.2, vel=50, humanize_ms=8, rng=rng)
        for e in range(8):
            ht = t0 + e * 0.5 + (swing if e % 2 == 1 else 0.0)
            mb.note(9, DRUM_HAT_CLOSED, ht, 0.12, vel=36 if e % 2 == 0 else 22, humanize_ms=7, rng=rng)
        if b % 4 == 3:
            mb.note(9, DRUM_SHAKER, t0 + 3.5 + swing, 0.2, vel=32, humanize_ms=6, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.0, "tokyo_tape"


def compose_coffeehouse_jazz(rng: random.Random):
    """Bb major, 86 BPM, 12 bars (33.49s). Vibraphone + upright bass + ride swing."""
    bpm = 86.0
    bars = 12
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 11, pan=56, vol=98, reverb=62, chorus=16)  # Vibraphone
    mb.setup_channel(1, 32, pan=68, vol=98, reverb=22, chorus=0)   # Upright Acoustic Bass
    mb.setup_channel(2, 4, pan=82, vol=64, reverb=52, chorus=14)   # Sparse Rhodes comp
    mb.setup_channel(9, 0, pan=64, vol=72, reverb=42, chorus=0)    # Jazz ride swing

    # 12-bar Bb major coffeehouse progression
    chords = [
        ([46, 38, 41, 45], [58, 62, 65, 69, 72]),  # Bbmaj9
        ([43, 46, 50, 48], [55, 58, 62, 65, 69]),  # Gm9
        ([48, 43, 46, 42], [55, 58, 62, 63, 67]),  # Cm9
        ([41, 45, 48, 44], [53, 57, 60, 63, 67]),  # F9
        ([46, 41, 43, 45], [58, 62, 65, 69, 72]),  # Bbmaj9
        ([50, 45, 48, 44], [57, 60, 62, 65, 69]),  # Dm7
        ([43, 47, 50, 46], [53, 59, 62, 64, 67]),  # G13
        ([48, 43, 41, 45], [55, 58, 62, 63, 67]),  # Cm9
        ([41, 45, 48, 47], [53, 57, 60, 63, 67]),  # F9
        ([46, 43, 41, 40], [58, 62, 65, 69, 72]),  # Bbmaj9
        ([48, 43, 46, 45], [55, 58, 62, 63, 67]),  # Cm9
        ([41, 43, 45, 44], [53, 57, 60, 63, 67]),  # F9 -> loops to Bb
    ]
    swing = 0.165  # classic jazz triplet swing feel on skip note

    for b in range(bars):
        t0 = b * 4.0
        walk, vo = chords[b]

        # Walking upright bass (quarter notes with slight swing breath)
        for q, bn in enumerate(walk):
            mb.note(1, bn - (12 if bn > 47 else 0), t0 + q, 0.92, vel=76 if q in (0, 2) else 66,
                    humanize_ms=6, rng=rng)

        # Vibraphone gentle melody + chordal swells
        mb.chord(0, vo[1:4], t0 + 0.02, 1.8, vel=54, strum_beat=0.04, rng=rng, humanize_ms=7)
        # Sparkling top line
        mel_steps = [
            (0.0, vo[4] + 12 if b % 3 == 0 else vo[3] + 12, 1.2),
            (1.5 + swing, vo[2] + 12, 0.8),
            (2.5 + swing, vo[4], 0.9),
            (3.5 + swing, vo[1] + 12, 0.5),
        ]
        for off, pitch, dur in mel_steps:
            if rng.random() > 0.2:
                mb.note(0, pitch, t0 + off, dur, vel=62 + rng.randint(-8, 8), humanize_ms=9, rng=rng)

        # Sparse Rhodes comping (classic jazz "Charleston" rhythm)
        mb.chord(2, vo[:4], t0 + 0.0, 1.0, vel=46, strum_beat=0.025, rng=rng, humanize_ms=8)
        if b % 2 == 0:
            mb.chord(2, vo[1:], t0 + 1.5 + swing, 0.8, vel=40, strum_beat=0.02, rng=rng, humanize_ms=8)
        else:
            mb.chord(2, vo[1:], t0 + 2.5 + swing, 0.9, vel=42, strum_beat=0.02, rng=rng, humanize_ms=8)

        # Jazz ride swing pattern: ding, ding-a, ding, ding-a
        mb.note(9, DRUM_RIDE, t0 + 0.0, 0.6, vel=42, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_RIDE, t0 + 1.0, 0.5, vel=46, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_RIDE, t0 + 1.5 + swing, 0.3, vel=28, humanize_ms=6, rng=rng)
        mb.note(9, DRUM_RIDE, t0 + 2.0, 0.6, vel=42, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_RIDE, t0 + 3.0, 0.5, vel=46, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_RIDE, t0 + 3.5 + swing, 0.3, vel=28, humanize_ms=6, rng=rng)
        # Hi-hat foot chick on 2 & 4
        mb.note(9, DRUM_HAT_PEDAL, t0 + 1.0, 0.15, vel=30, humanize_ms=5, rng=rng)
        mb.note(9, DRUM_HAT_PEDAL, t0 + 3.0, 0.15, vel=32, humanize_ms=5, rng=rng)
        # Subtle cross-stick
        if b % 2 == 1:
            mb.note(9, DRUM_RIM, t0 + 2.5 + swing, 0.2, vel=32, humanize_ms=9, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.0, "coffee_jazz"


def compose_cassette_nostalgia(rng: random.Random):
    """G major, 70 BPM, 10 bars (34.29s). Warm synth keys + soft sub bass + vinyl warmth."""
    bpm = 70.0
    bars = 10
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 89, pan=56, vol=90, reverb=82, chorus=38)   # Warm Pad
    mb.setup_channel(1, 4, pan=72, vol=76, reverb=74, chorus=32)    # Rhodes shimmer keys
    mb.setup_channel(2, 38, pan=64, vol=86, reverb=16, chorus=0)    # Synth Bass 1 (soft)

    prog = [
        (43, [55, 59, 62, 66, 69]),  # Gmaj9
        (40, [52, 55, 59, 62, 66]),  # Em9
        (36, [48, 52, 55, 59, 62]),  # Cmaj9
        (38, [50, 54, 57, 62, 64]),  # Dadd9
        (47, [54, 59, 62, 66, 69]),  # Bm7
        (40, [52, 55, 59, 62, 67]),  # Em7
        (45, [52, 57, 60, 64, 67]),  # Am7
        (38, [50, 55, 57, 60, 64]),  # D9sus4
        (36, [48, 52, 55, 59, 64]),  # Cmaj7
        (38, [50, 54, 57, 60, 64]),  # D9 -> Gmaj9
    ]

    for b in range(bars):
        t0 = b * 4.0
        bass, chord = prog[b]
        mb.chord(0, chord, t0, 4.15, vel=58, strum_beat=0.06, rng=rng, humanize_ms=10)
        # Warm soft Rhodes arpeggio flutter
        arp = [chord[1], chord[3], chord[2], chord[4], chord[3]]
        for idx, p in enumerate(arp):
            mb.note(1, p + 12, t0 + 0.35 + idx * 0.72, 1.35, vel=48 + rng.randint(-6, 6),
                    humanize_ms=14, rng=rng)
        # Soft sustained sub bass
        mb.note(2, bass - 12 if bass > 42 else bass, t0, 3.85, vel=72, humanize_ms=4, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.5, "cassette_vinyl"


# ==============================================================================
# GENRE 2 — PIANO & CLASSICAL (4 TRACKS)
# ==============================================================================

def compose_nocturne_cm(rng: random.Random):
    """C minor, 62 BPM, 10 bars (38.71s). Solo Acoustic Grand Piano, arpeggiated LH + lyrical RH."""
    bpm = 62.0
    bars = 10
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 0, pan=60, vol=102, reverb=84, chorus=10)   # Grand Piano LH
    mb.setup_channel(1, 0, pan=68, vol=108, reverb=84, chorus=10)   # Grand Piano RH

    lh_prog = [
        [36, 43, 48, 51, 55, 51, 48, 43],  # Cm
        [32, 39, 44, 48, 51, 48, 44, 39],  # Ab
        [34, 41, 46, 50, 53, 50, 46, 41],  # Bb (or Eb/Bb)
        [39, 46, 51, 55, 58, 55, 51, 46],  # Eb
        [41, 48, 53, 56, 60, 56, 53, 48],  # Fm
        [38, 44, 50, 53, 56, 53, 50, 44],  # Ddim/G color
        [31, 38, 43, 47, 53, 47, 43, 38],  # G7
        [36, 43, 48, 51, 55, 51, 48, 43],  # Cm
        [32, 39, 44, 48, 51, 53, 51, 48],  # Abmaj7
        [31, 38, 43, 48, 50, 53, 50, 47],  # G7sus4 -> G7
    ]
    rh_mel = [
        [(0.0, 72, 1.8, 72), (2.0, 75, 1.2, 78), (3.25, 74, 0.75, 68)],
        [(0.0, 72, 2.2, 74), (2.5, 68, 0.75, 62), (3.25, 70, 0.75, 66)],
        [(0.0, 74, 1.75, 76), (2.0, 77, 1.0, 82), (3.0, 75, 1.0, 70)],
        [(0.0, 79, 2.4, 84), (2.5, 77, 0.75, 72), (3.25, 75, 0.75, 68)],
        [(0.0, 77, 1.8, 80), (2.0, 72, 1.1, 72), (3.25, 74, 0.75, 66)],
        [(0.0, 75, 1.4, 74), (1.5, 74, 1.0, 70), (2.5, 72, 1.4, 68)],
        [(0.0, 71, 2.0, 72), (2.25, 74, 1.0, 74), (3.25, 72, 0.75, 66)],
        [(0.0, 72, 2.5, 70), (2.75, 75, 1.2, 74)],
        [(0.0, 79, 1.75, 78), (2.0, 77, 1.0, 72), (3.0, 75, 1.0, 68)],
        [(0.0, 74, 2.0, 70), (2.25, 72, 0.8, 62), (3.1, 71, 0.9, 60)],
    ]

    for b in range(bars):
        t0 = b * 4.0
        # Hold sustain pedal per bar for authentic piano wash
        mb.cc(0, 64, 110, t0 + 0.02)
        mb.cc(1, 64, 110, t0 + 0.02)
        mb.cc(0, 64, 0, t0 + 3.92)
        mb.cc(1, 64, 0, t0 + 3.92)

        for i, p in enumerate(lh_prog[b]):
            v = 60 if i == 0 else (44 + int(8 * np.sin(i / 7.0 * np.pi)))
            mb.note(0, p, t0 + i * 0.5, 0.85, vel=v, humanize_ms=11, rng=rng)
        for off, p, dur, v in rh_mel[b]:
            mb.note(1, p, t0 + off, dur, vel=v, humanize_ms=13, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 5.0, "classical_hall"


def compose_gymnopedie_drift(rng: random.Random):
    """D major, 68 BPM, 3/4 waltz, 16 bars (42.35s). Felt-style slow waltz piano."""
    bpm = 68.0
    bars = 16
    mb = MidiBuilder(bpm, (3, 4))
    mb.setup_channel(0, 0, pan=62, vol=98, reverb=90, chorus=8)    # Felt Piano LH
    mb.setup_channel(1, 0, pan=66, vol=98, reverb=90, chorus=8)    # Felt Piano RH

    # Satie-inspired wide open floating waltz voicings (Gmaj7 <-> Dmaj7)
    waltz = [
        (43, [54, 59, 62]),  # Gmaj7
        (38, [54, 57, 61]),  # Dmaj7
        (43, [54, 59, 62]),  # Gmaj7
        (38, [54, 57, 61]),  # Dmaj7
        (40, [55, 59, 62]),  # Em7
        (35, [50, 54, 57]),  # Bm7
        (40, [55, 59, 62]),  # Em7
        (33, [52, 55, 61]),  # A7
        (38, [54, 57, 61]),  # Dmaj7
        (43, [54, 59, 62]),  # Gmaj7
        (42, [52, 57, 61]),  # F#m7
        (35, [50, 54, 57]),  # Bm7
        (40, [55, 59, 62]),  # Em7
        (33, [52, 57, 62]),  # A9sus4
        (33, [52, 55, 61]),  # A7
        (38, [54, 57, 61]),  # Dmaj7
    ]
    mel = {
        1: (0.0, 78, 2.8), 2: (0.0, 81, 1.8), 2.5: (2.0, 79, 0.9),
        3: (0.0, 78, 2.8), 4: (0.0, 73, 2.8), 5: (0.0, 71, 2.8),
        6: (0.0, 73, 1.9), 7: (0.0, 74, 2.7), 8: (0.0, 69, 2.8),
        10: (0.0, 78, 2.5), 11: (0.0, 76, 1.8), 12: (0.0, 74, 2.7),
        13: (0.0, 73, 2.6), 14: (0.0, 69, 2.7), 15: (0.0, 73, 2.8),
    }

    for b in range(bars):
        t0 = b * 3.0
        bass, chd = waltz[b]
        mb.cc(0, 64, 118, t0 + 0.02)
        mb.cc(0, 64, 0, t0 + 2.94)
        mb.cc(1, 64, 118, t0 + 0.02)
        mb.cc(1, 64, 0, t0 + 2.94)

        mb.note(0, bass, t0, 2.7, vel=54, humanize_ms=12, rng=rng)
        mb.chord(0, chd, t0 + 1.0, 1.9, vel=46, strum_beat=0.045, rng=rng, humanize_ms=10)
        if b in mel:
            off, p, dur = mel[b]
            mb.note(1, p, t0 + off, dur, vel=58 + rng.randint(-4, 5), humanize_ms=14, rng=rng)
        if b == 2:
            mb.note(1, 79, t0 + 2.0, 0.95, vel=52, humanize_ms=12, rng=rng)
        if b == 6:
            mb.note(1, 76, t0 + 2.0, 0.95, vel=52, humanize_ms=12, rng=rng)
        if b == 11:
            mb.note(1, 74, t0 + 2.0, 0.95, vel=50, humanize_ms=12, rng=rng)

    return mb, bars * 3 * 60.0 / bpm, 5.0, "felt_piano"


def compose_cello_keys(rng: random.Random):
    """A minor, 58 BPM, 10 bars (41.38s). Sustained solo cello over sparse piano chords."""
    bpm = 58.0
    bars = 10
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 42, pan=56, vol=104, reverb=88, chorus=12)  # Solo Cello
    mb.setup_channel(1, 0, pan=72, vol=86, reverb=86, chorus=8)     # Acoustic Grand Piano

    prog = [
        (45, [57, 60, 64, 67]),  # Am7
        (41, [53, 57, 60, 64]),  # Fmaj7
        (36, [48, 55, 60, 64]),  # C
        (43, [50, 55, 59, 62]),  # G
        (38, [50, 53, 57, 60]),  # Dm7
        (45, [52, 57, 60, 64]),  # Am/E
        (41, [53, 57, 60, 64]),  # Fmaj7
        (40, [52, 57, 59, 64]),  # E7sus4
        (38, [50, 53, 57, 62]),  # Dm7
        (40, [52, 56, 59, 64]),  # E7
    ]
    cello = [
        [(0.0, 57, 3.8)],
        [(0.0, 60, 2.5), (2.5, 59, 1.4)],
        [(0.0, 55, 3.8)],
        [(0.0, 59, 2.2), (2.25, 57, 1.65)],
        [(0.0, 53, 2.4), (2.5, 57, 1.4)],
        [(0.0, 60, 3.8)],
        [(0.0, 64, 2.6), (2.6, 62, 1.3)],
        [(0.0, 59, 3.8)],
        [(0.0, 57, 2.3), (2.3, 55, 1.6)],
        [(0.0, 56, 2.4), (2.5, 59, 1.4)],
    ]

    for b in range(bars):
        t0 = b * 4.0
        bass, chd = prog[b]
        mb.cc(1, 64, 114, t0 + 0.02)
        mb.cc(1, 64, 0, t0 + 3.92)
        mb.note(1, bass, t0, 3.8, vel=58, humanize_ms=10, rng=rng)
        mb.chord(1, chd, t0 + 0.12, 3.7, vel=50, strum_beat=0.07, rng=rng, humanize_ms=11)

        # Expressive cello bowing swell via CC11
        mb.cc(0, 11, 68, t0)
        mb.cc(0, 11, 108, t0 + 1.4)
        mb.cc(0, 11, 88, t0 + 3.4)
        for off, p, dur in cello[b]:
            mb.note(0, p, t0 + off, dur, vel=76, humanize_ms=10, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 5.0, "classical_hall"


def compose_glass_music_box(rng: random.Random):
    """E major, 76 BPM, 12 bars (37.89s). Celesta + Harp minimalist repeating patterns."""
    bpm = 76.0
    bars = 12
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 8, pan=50, vol=94, reverb=82, chorus=16)   # Celesta
    mb.setup_channel(1, 46, pan=78, vol=94, reverb=80, chorus=12)  # Orchestral Harp

    # Hypnotic Emaj7 - C#m9 - Amaj9 - Badd11
    prog = [
        [52, 56, 59, 63, 66],  # Emaj9
        [49, 52, 56, 59, 63],  # C#m9
        [45, 49, 52, 56, 59],  # Amaj9
        [47, 52, 54, 59, 63],  # Badd11
    ]
    # Interlocking minimalist triplet-like / 8th-note ostinatos
    cel_pat = [0, 2, 4, 2, 3, 1, 4, 2]
    harp_pat = [0, 1, 2, 3, 2, 1]

    for b in range(bars):
        t0 = b * 4.0
        ch = prog[b % 4]
        cycle = b // 4

        # Celesta 8th-note delicate shimmer
        for i, idx in enumerate(cel_pat):
            pitch = ch[idx % len(ch)] + (24 if i in (2, 6) and cycle >= 1 else 12)
            v = 62 if i % 4 == 0 else (48 + rng.randint(-5, 5))
            mb.note(0, pitch, t0 + i * 0.5, 0.7, vel=v, humanize_ms=5, rng=rng)

        # Harp flowing 3-against-4 interlocking arpeggio
        step = 4.0 / 6.0
        for i, idx in enumerate(harp_pat):
            p = ch[idx % len(ch)] + (0 if i == 0 else 12 if cycle == 2 and i == 3 else 0)
            mb.note(1, p, t0 + i * step, 1.35, vel=66 if i == 0 else 54, humanize_ms=6, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.5, "music_box"


# ==============================================================================
# GENRE 3 — ACOUSTIC & WORLD (3 TRACKS)
# ==============================================================================

def compose_kyoto_koto(rng: random.Random):
    """D pentatonic, 66 BPM, 10 bars (36.36s). Koto plucks + soft shakuhachi swells."""
    bpm = 66.0
    bars = 10
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 107, pan=54, vol=100, reverb=82, chorus=8)   # Koto
    mb.setup_channel(1, 77, pan=74, vol=82, reverb=92, chorus=10)    # Shakuhachi
    mb.setup_channel(2, 46, pan=64, vol=64, reverb=84, chorus=0)     # Soft low harp drone support

    # D major pentatonic: D E F# A B
    d_penta = [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78]
    koto_phrases = [
        [(0.0, 5), (0.5, 7), (1.0, 8), (2.0, 7), (2.75, 5), (3.5, 3)],
        [(0.0, 4), (0.75, 5), (1.5, 7), (2.5, 9), (3.25, 8)],
        [(0.0, 8), (0.5, 7), (1.0, 5), (2.0, 4), (3.0, 5), (3.5, 7)],
        [(0.0, 9), (1.0, 10), (1.5, 8), (2.5, 7), (3.25, 5)],
        [(0.0, 5), (0.5, 3), (1.25, 5), (2.0, 7), (2.5, 8), (3.5, 5)],
    ]
    shaku = {
        0: (0.5, 62, 3.0),
        2: (0.5, 66, 2.8),
        4: (0.25, 69, 3.2),
        6: (0.5, 71, 2.5),
        8: (0.5, 66, 3.1),
    }

    for b in range(bars):
        t0 = b * 4.0
        # Gentle open fifth root drone pluck on D/A
        drone_p = 38 if b % 2 == 0 else 45
        mb.note(2, drone_p, t0, 3.6, vel=62, humanize_ms=6, rng=rng)
        mb.note(2, drone_p + 7, t0 + 0.08, 3.2, vel=46, humanize_ms=8, rng=rng)

        # Koto rhythmic pentatonic phrases + occasional graceful glissando
        for off, idx in koto_phrases[b % len(koto_phrases)]:
            mb.note(0, d_penta[idx], t0 + off, 1.35, vel=72 + rng.randint(-8, 10),
                    humanize_ms=9, rng=rng)
        if b in (3, 7):
            for g in range(4):
                mb.note(0, d_penta[5 + g], t0 + 3.1 + g * 0.14, 0.9, vel=52 + g * 6,
                        humanize_ms=4, rng=rng)

        # Shakuhachi breathy flute swells on alternate bars
        if b in shaku:
            off, p, dur = shaku[b]
            mb.cc(1, 11, 40, t0 + off)
            mb.cc(1, 11, 102, t0 + off + dur * 0.45)
            mb.cc(1, 11, 35, t0 + off + dur)
            mb.note(1, p, t0 + off, dur, vel=68, humanize_ms=10, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.5, "kyoto_garden"


def compose_nylon_study(rng: random.Random):
    """G major, 78 BPM, 12 bars (36.92s). Fingerstyle nylon acoustic guitar arpeggios."""
    bpm = 78.0
    bars = 12
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 24, pan=58, vol=104, reverb=70, chorus=8)   # Nylon Guitar
    mb.setup_channel(1, 24, pan=72, vol=72, reverb=74, chorus=10)   # Soft high harmonic/melody

    # [bass, low-mid, mid, hi, top]
    prog = [
        [43, 50, 55, 59, 67],  # G
        [40, 47, 55, 59, 62],  # Em7
        [48, 52, 55, 59, 64],  # Cmaj7
        [38, 45, 54, 57, 62],  # D
        [47, 54, 59, 62, 66],  # Bm
        [40, 47, 52, 55, 62],  # Em7
        [45, 52, 55, 60, 64],  # Am7
        [38, 45, 55, 57, 60],  # D7sus4
        [43, 50, 55, 59, 67],  # G
        [42, 50, 54, 57, 62],  # D/F#
        [40, 47, 52, 55, 62],  # Em7
        [48, 52, 55, 59, 62],  # Cmaj9 -> G
    ]
    pick = [0, 2, 3, 1, 4, 3, 2, 1]

    for b in range(bars):
        t0 = b * 4.0
        g = prog[b]
        for step, idx in enumerate(pick):
            vel = 78 if step == 0 else (62 if step == 4 else 52 + rng.randint(-5, 6))
            dur = 2.0 if step == 0 else 1.25
            mb.note(0, g[idx], t0 + step * 0.5, dur, vel=vel, humanize_ms=9, rng=rng)
        # Sparse upper lyrical pluck every other bar
        if b % 2 == 0:
            mb.note(1, g[4] + 12 if g[4] < 65 else g[4], t0 + 1.5, 1.5, vel=54, humanize_ms=10, rng=rng)
        else:
            mb.note(1, g[3] + 12, t0 + 2.5, 1.4, vel=50, humanize_ms=10, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 4.0, "acoustic_room"


def compose_nordic_harp(rng: random.Random):
    """C Lydian, 60 BPM, 10 bars (40.00s). Concert harp + faint warm string pad."""
    bpm = 60.0
    bars = 10
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 46, pan=56, vol=100, reverb=90, chorus=12)  # Concert Harp
    mb.setup_channel(1, 49, pan=68, vol=54, reverb=96, chorus=20)   # Slow String Ensemble

    # C Lydian (bright dreamy #4 = F#)
    prog = [
        [48, 55, 59, 62, 66, 71],  # Cmaj9#11
        [48, 54, 57, 62, 66, 69],  # D/C
        [47, 54, 59, 62, 66, 71],  # Bm7
        [40, 47, 52, 55, 62, 66],  # Em9
        [45, 52, 55, 59, 64, 67],  # Am9
        [38, 45, 54, 57, 62, 66],  # Dmaj9
        [43, 50, 55, 59, 62, 66],  # Gmaj7
        [48, 55, 59, 62, 66, 71],  # Cmaj9#11
        [45, 52, 59, 64, 66, 71],  # Am13
        [43, 50, 54, 59, 62, 66],  # Gmaj7 -> C Lydian
    ]

    for b in range(bars):
        t0 = b * 4.0
        ch = prog[b]
        # Flowing harp waves up and gently down
        order = [0, 1, 2, 3, 4, 5, 3, 2]
        for i, idx in enumerate(order):
            mb.note(0, ch[idx], t0 + i * 0.5, 2.2, vel=64 if i == 0 else 50 + rng.randint(-4, 5),
                    humanize_ms=10, rng=rng)
        # Faint warm string pad underneath
        mb.cc(1, 11, 45, t0)
        mb.cc(1, 11, 88, t0 + 2.0)
        mb.cc(1, 11, 50, t0 + 3.9)
        mb.chord(1, ch[:4], t0, 4.15, vel=42, strum_beat=0.04, rng=rng, humanize_ms=8)

    return mb, bars * 4 * 60.0 / bpm, 5.0, "nordic_hall"


# ==============================================================================
# GENRE 4 — DEEP AMBIENT & SPACE (4 TRACKS)
# ==============================================================================

def compose_orbital_drift(rng: random.Random):
    """Eb Lydian, 50 BPM, 8 bars (38.40s). Slow evolving warm analog pads + deep fifths."""
    bpm = 50.0
    bars = 8
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 89, pan=52, vol=94, reverb=104, chorus=42)  # Warm Pad
    mb.setup_channel(1, 95, pan=76, vol=72, reverb=106, chorus=38)  # Sweep Pad
    mb.setup_channel(2, 91, pan=64, vol=54, reverb=110, chorus=30)  # Space Choir Pad

    prog = [
        [39, 46, 51, 55, 58, 62],  # Ebmaj9
        [44, 51, 56, 60, 63, 67],  # Abmaj9
        [36, 43, 48, 51, 55, 62],  # Cm9
        [34, 41, 46, 50, 53, 60],  # Bbadd9
    ]
    for b in range(bars):
        t0 = b * 4.0
        ch = prog[b % 4]
        mb.chord(0, ch[:4], t0, 4.4, vel=58, strum_beat=0.12, rng=rng, humanize_ms=15)
        mb.chord(1, ch[2:], t0 + 0.3, 4.1, vel=44, strum_beat=0.15, rng=rng, humanize_ms=15)
        if b % 2 == 0:
            mb.chord(2, [ch[0] + 12, ch[1] + 12], t0 + 0.1, 7.8, vel=40, strum_beat=0.2, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 5.5, "space_pad"


def compose_submerged_horizon(rng: random.Random):
    """F# minor, 54 BPM, 8 bars (35.56s). Low-pass filtered choir/pad wash."""
    bpm = 54.0
    bars = 8
    mb = MidiBuilder(bpm, (4, 4))
    mb.setup_channel(0, 52, pan=54, vol=88, reverb=110, chorus=36)  # Choir Aahs
    mb.setup_channel(1, 53, pan=74, vol=82, reverb=110, chorus=40)  # Voice Oohs
    mb.setup_channel(2, 89, pan=64, vol=84, reverb=105, chorus=32)  # Warm Pad

    prog = [
        [42, 49, 54, 57, 61],  # F#m
        [38, 45, 50, 54, 61],  # Dmaj7
        [45, 52, 57, 61, 64],  # A
        [40, 47, 52, 56, 63],  # Emaj7/add9
    ]
    for b in range(bars):
        t0 = b * 4.0
        ch = prog[b % 4]
        mb.chord(0, ch[1:], t0, 4.5, vel=54, strum_beat=0.1, rng=rng, humanize_ms=14)
        mb.chord(1, ch[2:], t0 + 0.4, 4.1, vel=46, strum_beat=0.12, rng=rng, humanize_ms=14)
        mb.chord(2, [ch[0], ch[1], ch[2]], t0, 4.5, vel=62, strum_beat=0.08, rng=rng)

    return mb, bars * 4 * 60.0 / bpm, 5.5, "submerged"


def synthesize_tibetan_resonance(rng: random.Random, loop_sec: float = 36.0):
    """Pure additive harmonic singing bowls + bell overtones (seamless 36s loop)."""
    tail_sec = 6.0
    total_n = int(round((loop_sec + tail_sec) * SAMPLE_RATE))
    t_full = np.arange(total_n, dtype=np.float64) / SAMPLE_RATE
    left = np.zeros(total_n, dtype=np.float64)
    right = np.zeros(total_n, dtype=np.float64)

    # Singing bowl strike schedule: (start_s, fundamental_hz, dur_s, pan, gain)
    strikes = [
        (0.0,  110.0, 14.0, -0.15, 0.34),  # A2 deep grounding bowl
        (3.5,  220.0, 11.5,  0.25, 0.22),  # A3
        (7.5,  164.8, 12.5, -0.30, 0.26),  # E3 fifth bowl
        (11.0, 329.6, 9.5,   0.35, 0.16),  # E4 bell overtone
        (14.5, 130.8, 13.5,  0.10, 0.28),  # C3
        (18.5, 261.6, 11.0, -0.25, 0.20),  # C4
        (22.0, 196.0, 12.5,  0.20, 0.25),  # G3
        (26.5, 146.8, 12.0, -0.20, 0.27),  # D3
        (30.5, 293.7, 9.5,   0.28, 0.17),  # D4
        (33.2, 220.0, 7.5,  -0.10, 0.16),  # warm bridge back to A2
    ]

    # Classic Tibetan bowl partial ratios + gentle beating detune
    partials = [
        (1.000, 1.00, 1.00),
        (2.756, 0.42, 0.72),
        (5.404, 0.18, 0.45),
        (8.930, 0.06, 0.28),
    ]

    for start_s, f0, dur_s, pan, gain in strikes:
        s0 = int(start_s * SAMPLE_RATE)
        n = min(total_n - s0, int(dur_s * SAMPLE_RATE))
        if n <= 0:
            continue
        t = np.arange(n, dtype=np.float64) / SAMPLE_RATE
        sig_l = np.zeros(n, dtype=np.float64)
        sig_r = np.zeros(n, dtype=np.float64)
        for ratio, amp, decay_scale in partials:
            beat = rng.uniform(0.6, 1.9)  # hypnotic acoustic shimmer
            atk = 0.04 if ratio == 1.0 else 0.015
            env = (1.0 - np.exp(-t / atk)) * np.exp(-t / (dur_s * 0.34 * decay_scale))
            w_l = np.sin(2.0 * np.pi * (f0 * ratio) * t) * env * amp
            w_r = np.sin(2.0 * np.pi * (f0 * ratio + beat) * t + rng.uniform(0, 1.0)) * env * amp
            sig_l += w_l
            sig_r += w_r

        # Soft resonant rim tone
        pl = np.sqrt(0.5 * (1.0 - pan))
        pr = np.sqrt(0.5 * (1.0 + pan))
        left[s0:s0 + n] += (sig_l * pl + sig_r * 0.25 * pr) * gain
        right[s0:s0 + n] += (sig_r * pr + sig_l * 0.25 * pl) * gain

    # Subtle continuous temple air drone (pure integer cycles for seamless loop)
    c1 = np.sin(2.0 * np.pi * 55.0 * t_full) * (0.08 + 0.03 * np.sin(2.0 * np.pi * (1.0 / loop_sec) * t_full))
    c2 = np.sin(2.0 * np.pi * 110.0 * t_full) * (0.04 + 0.015 * np.cos(2.0 * np.pi * (2.0 / loop_sec) * t_full))
    left += c1 + c2
    right += c1 + c2

    audio = np.stack([left, right], axis=1)
    return wrap_loop(audio, loop_sec, crossfade_sec=0.25)


def synthesize_gamma_40_pad(rng: random.Random, loop_sec: float = 36.0):
    """40 Hz Gamma Focus Pad: warm harmonic drone + exact 40Hz stereo binaural + gentle AM shimmer."""
    n = int(round(loop_sec * SAMPLE_RATE))
    t = np.arange(n, dtype=np.float64) / SAMPLE_RATE

    # Exact integer cycles over 36s so phase is 100% continuous at the seam
    # Left ear carrier = 200 Hz (7200 cycles), Right ear = 240 Hz (8640 cycles) -> 40 Hz binaural beat!
    binaural_l = 0.22 * np.sin(2.0 * np.pi * 200.0 * t)
    binaural_r = 0.22 * np.sin(2.0 * np.pi * 240.0 * t)

    # Gentle 40 Hz amplitude-modulated warm D major pad bed (integer multiples of 1/36 Hz)
    mod_40 = 0.80 + 0.20 * np.sin(2.0 * np.pi * 40.0 * t)
    slow_lfo1 = 0.72 + 0.28 * np.sin(2.0 * np.pi * (2.0 / loop_sec) * t)
    slow_lfo2 = 0.70 + 0.30 * np.cos(2.0 * np.pi * (3.0 / loop_sec) * t)

    # Quantize frequencies to exact multiples of 1/loop_sec for click-free seamless loop
    def qfreq(f):
        return round(f * loop_sec) / loop_sec

    pad_l = np.zeros(n, dtype=np.float64)
    pad_r = np.zeros(n, dtype=np.float64)
    # Warm D drone voicing: D2, A2, D3, F#3, A3
    for idx, f in enumerate([73.42, 110.0, 146.83, 185.0, 220.0]):
        amp = 0.14 / (1.0 + idx * 0.38)
        fl = qfreq(f - 0.15)
        fr = qfreq(f + 0.15)
        lfo = slow_lfo1 if idx % 2 == 0 else slow_lfo2
        pad_l += amp * np.sin(2.0 * np.pi * fl * t) * lfo
        pad_r += amp * np.sin(2.0 * np.pi * fr * t) * lfo
        # Soft warm 2nd harmonic
        pad_l += (amp * 0.24) * np.sin(2.0 * np.pi * (fl * 2.0) * t) * lfo
        pad_r += (amp * 0.24) * np.sin(2.0 * np.pi * (fr * 2.0) * t) * lfo

    # Very subtle pink-filtered room air bed
    white = rng.standard_normal(n) if hasattr(rng, "standard_normal") else np.random.default_rng(40).standard_normal(n)
    sos = butter(4, [90.0 / (SAMPLE_RATE / 2), 420.0 / (SAMPLE_RATE / 2)], btype="bandpass", output="sos")
    air = sosfiltfilt(sos, white)
    air = air / (np.max(np.abs(air)) + 1e-9) * 0.035

    left = binaural_l + pad_l * mod_40 + air
    right = binaural_r + pad_r * mod_40 + air
    audio = np.stack([left, right], axis=1)
    return wrap_loop(audio, loop_sec, crossfade_sec=0.08)


# ==============================================================================
# DSP & POST-PROCESSING UTILITIES
# ==============================================================================

def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        n_ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    if sr != SAMPLE_RATE:
        raise ValueError(f"Expected {SAMPLE_RATE} Hz, got {sr} Hz")
    if sw == 2:
        arr = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    elif sw == 4:
        arr = np.frombuffer(raw, dtype=np.int32).astype(np.float64) / 2147483648.0
    else:
        raise ValueError(f"Unsupported sample width: {sw}")
    arr = arr.reshape(-1, n_ch)
    if n_ch == 1:
        arr = np.repeat(arr, 2, axis=1)
    return arr[:, :2]


def write_wav(path: Path, audio: np.ndarray):
    peak = np.max(np.abs(audio))
    if peak > 0.96:
        audio = audio * (0.96 / peak)
    pcm = np.clip(audio * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


def lowpass(audio: np.ndarray, cutoff_hz: float, order: int = 3) -> np.ndarray:
    sos = butter(order, cutoff_hz / (SAMPLE_RATE / 2.0), btype="lowpass", output="sos")
    return sosfiltfilt(sos, audio, axis=0)


def highpass(audio: np.ndarray, cutoff_hz: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff_hz / (SAMPLE_RATE / 2.0), btype="highpass", output="sos")
    return sosfiltfilt(sos, audio, axis=0)


def add_stereo_reverb(audio: np.ndarray, wet: float = 0.22, decay_s: float = 1.8) -> np.ndarray:
    """Clean Schroeder-style parallel comb feedback tail for lush studio depth."""
    delays_ms = [29.7, 37.1, 41.1, 43.7]
    out = np.zeros_like(audio)
    for idx, d_ms in enumerate(delays_ms):
        d_n = int(round(d_ms * SAMPLE_RATE / 1000.0))
        fb = float(np.exp(-3.0 * (d_ms / 1000.0) / decay_s))
        ch_in = audio[:, idx % 2]
        buf = np.zeros(len(ch_in), dtype=np.float64)
        # Fast block comb approximation (zero per-sample Python loop)
        k = 1
        gain = fb
        while k * d_n < len(ch_in) and gain > 0.04:
            buf[k * d_n:] += ch_in[:len(ch_in) - k * d_n] * gain
            k += 1
            gain *= fb
        out[:, idx % 2] += buf * 0.28
        out[:, (idx + 1) % 2] += buf * 0.14
    out = lowpass(out, 4200.0, order=2)
    return audio * (1.0 - wet * 0.35) + out * wet


def add_vinyl_warmth(audio: np.ndarray, crackle_gain: float = 0.018, seed: int = 42) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = len(audio)
    crackle = np.zeros((n, 2), dtype=np.float64)
    # Soft analog hiss
    hiss = rng.standard_normal((n, 2))
    hiss = lowpass(highpass(hiss, 700.0), 3600.0) * (crackle_gain * 0.55)
    # Occasional gentle vinyl dust pops
    pops = rng.random((n, 2))
    pop_mask = pops > 0.99945
    crackle[pop_mask] = rng.uniform(-1.0, 1.0, size=np.sum(pop_mask)) * (crackle_gain * 3.8)
    return audio + hiss + crackle


def add_tape_wow(audio: np.ndarray, depth_ms: float = 1.6, rate_hz: float = 0.35) -> np.ndarray:
    n = len(audio)
    t = np.arange(n, dtype=np.float64) / SAMPLE_RATE
    # Exact cycle count so seam stays continuous
    cycles = max(1, round(rate_hz * (n / SAMPLE_RATE)))
    offset_samps = (depth_ms * SAMPLE_RATE / 1000.0) * np.sin(2.0 * np.pi * cycles * t / (n / SAMPLE_RATE))
    idx = np.arange(n, dtype=np.float64) - offset_samps
    idx = np.clip(idx, 0, n - 1.001)
    i0 = idx.astype(np.int64)
    frac = (idx - i0)[:, None]
    return audio[i0] * (1.0 - frac) + audio[i0 + 1] * frac


def apply_fx_profile(audio: np.ndarray, profile: str) -> np.ndarray:
    if profile == "chillhop_warm":
        audio = lowpass(audio, 7200.0, order=2)
        audio = np.tanh(audio * 1.18) / np.tanh(1.18)
        audio = add_vinyl_warmth(audio, crackle_gain=0.011, seed=101)
    elif profile == "tokyo_tape":
        audio = lowpass(audio, 6800.0, order=2)
        audio = np.tanh(audio * 1.25) / np.tanh(1.25)
        audio = add_vinyl_warmth(audio, crackle_gain=0.013, seed=202)
    elif profile == "coffee_jazz":
        audio = lowpass(audio, 10500.0, order=2)
        audio = add_stereo_reverb(audio, wet=0.14, decay_s=1.2)
    elif profile == "cassette_vinyl":
        audio = add_tape_wow(audio, depth_ms=1.5, rate_hz=0.32)
        audio = lowpass(audio, 4800.0, order=3)
        audio = np.tanh(audio * 1.28) / np.tanh(1.28)
        audio = add_vinyl_warmth(audio, crackle_gain=0.022, seed=404)
    elif profile == "felt_piano":
        audio = lowpass(audio, 3400.0, order=3)
        audio = add_stereo_reverb(audio, wet=0.28, decay_s=2.2)
    elif profile == "classical_hall":
        audio = lowpass(audio, 9600.0, order=2)
        audio = add_stereo_reverb(audio, wet=0.26, decay_s=2.4)
    elif profile == "music_box":
        audio = highpass(audio, 120.0, order=2)
        audio = add_stereo_reverb(audio, wet=0.30, decay_s=2.0)
    elif profile == "kyoto_garden":
        audio = add_stereo_reverb(audio, wet=0.32, decay_s=2.4)
    elif profile == "acoustic_room":
        audio = lowpass(audio, 9200.0, order=2)
        audio = add_stereo_reverb(audio, wet=0.18, decay_s=1.5)
    elif profile == "nordic_hall":
        audio = add_stereo_reverb(audio, wet=0.34, decay_s=2.6)
    elif profile == "space_pad":
        audio = highpass(audio, 65.0, order=2)
        audio = lowpass(audio, 2200.0, order=3)
        audio = add_stereo_reverb(audio, wet=0.42, decay_s=3.2)
        audio = audio * 0.45
    elif profile == "submerged":
        audio = highpass(audio, 70.0, order=2)
        audio = lowpass(audio, 1100.0, order=4)
        audio = add_stereo_reverb(audio, wet=0.46, decay_s=3.4)
        audio = audio * 0.45
    return audio


def wrap_loop(audio: np.ndarray, loop_sec: float, crossfade_sec: float = 0.14) -> np.ndarray:
    """Wrap reverb/decay tail cleanly into start of loop + gentle seam smoothing."""
    loop_n = int(round(loop_sec * SAMPLE_RATE))
    if len(audio) <= loop_n:
        out = audio[:loop_n].copy()
    else:
        out = audio[:loop_n].copy()
        tail = audio[loop_n:]
        tail_n = min(loop_n, len(tail))
        # Taper tail end gently so no discontinuity where tail ends
        fade_end = min(tail_n, int(0.15 * SAMPLE_RATE))
        t_win = np.ones(tail_n, dtype=np.float64)
        t_win[-fade_end:] = np.linspace(1.0, 0.0, fade_end)
        out[:tail_n] += tail[:tail_n] * t_win[:, None]

    # Gentle boundary crossfade check for click-free looping even under MP3 decode
    xf = min(int(round(crossfade_sec * SAMPLE_RATE)), loop_n // 10)
    if xf > 0 and len(audio) > loop_n + xf:
        t = np.linspace(0.0, 1.0, xf)[:, None]
        w_in = np.sin(t * np.pi * 0.5)
        w_out = np.cos(t * np.pi * 0.5)
        # Blend wrapped tail at head seamlessly into steady audio
        head_orig = audio[:xf]
        tail_edge = audio[loop_n:loop_n + xf]
        out[:xf] = head_orig * w_in + tail_edge * w_out

    return out


def render_midi_to_wav(midi_path: Path, wav_path: Path, soundfont: str):
    cmd = [
        "fluidsynth",
        "-ni",
        "-g", "0.85",
        "-R", "1",
        "-C", "1",
        "-r", str(SAMPLE_RATE),
        "-F", str(wav_path),
        soundfont,
        str(midi_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FluidSynth failed:\n{res.stderr}")


def encode_opus_loudnorm(wav_path: Path, opus_path: Path, bitrate: str = "64k", target_i: float = -16.0):
    """Normalize loudness and encode crisp seamless stereo Ogg Opus at 48 kHz."""
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(wav_path),
        "-af", f"loudnorm=I={target_i}:TP=-1.5:LRA=11",
        "-ar", str(SAMPLE_RATE),
        "-ac", "2",
        "-c:a", "libopus",
        "-b:a", bitrate,
        "-vbr", "on",
        "-compression_level", "10",
        "-application", "audio",
        "-map_metadata", "-1",
        str(opus_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed:\n{res.stderr}")


# Track registry (order matches UI)
TRACK_SPECS = [
    # Genre 1 — Chillhop & Lo-Fi
    ("rainy_rhodes",       "midi",  compose_rainy_rhodes,       101),
    ("tokyo_midnight",     "midi",  compose_tokyo_midnight,     202),
    ("coffeehouse_jazz",   "midi",  compose_coffeehouse_jazz,   303),
    ("cassette_nostalgia", "midi",  compose_cassette_nostalgia, 404),
    # Genre 2 — Piano & Classical
    ("nocturne_cm",        "midi",  compose_nocturne_cm,        505),
    ("gymnopedie_drift",   "midi",  compose_gymnopedie_drift,   606),
    ("cello_keys",         "midi",  compose_cello_keys,         707),
    ("glass_music_box",    "midi",  compose_glass_music_box,    808),
    # Genre 3 — Acoustic & World
    ("kyoto_koto",         "midi",  compose_kyoto_koto,         909),
    ("nylon_study",        "midi",  compose_nylon_study,        1010),
    ("nordic_harp",        "midi",  compose_nordic_harp,        1111),
    # Genre 4 — Deep Ambient & Space
    ("orbital_drift",      "midi",  compose_orbital_drift,      1212),
    ("submerged_horizon",  "midi",  compose_submerged_horizon,  1313),
    ("tibetan_resonance",  "synth", synthesize_tibetan_resonance, 1414),
    ("gamma_40_pad",       "synth", synthesize_gamma_40_pad,    1515),
]


def main():
    parser = argparse.ArgumentParser(description="Build Focus OS v12 Opus study loop library")
    parser.add_argument("--only", help="Comma-separated list of track IDs to render")
    parser.add_argument("--bitrate", default="64k", help="Target Opus bitrate (default: 64k)")
    args = parser.parse_args()

    for tool in ("fluidsynth", "ffmpeg"):
        if not shutil.which(tool):
            sys.exit(f"Missing required tool: {tool}")

    soundfont = find_soundfont()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    only_set = set(args.only.split(",")) if args.only else None

    print(f"Soundfont : {soundfont}")
    print(f"Output dir: {OUT_DIR}")
    print(f"Format    : Ogg Opus (libopus @ {SAMPLE_RATE} Hz, {args.bitrate})")
    print(f"Budget    : <= {MAX_LIBRARY_MB:.0f} MB (100-track ready)")
    print("-" * 64)

    total_bytes = 0
    with tempfile.TemporaryDirectory(prefix="focus_os_audio_") as tmp:
        tmp_dir = Path(tmp)
        for track_id, kind, fn, seed in TRACK_SPECS:
            if only_set and track_id not in only_set:
                continue
            rng = random.Random(seed)
            out_opus = OUT_DIR / f"{track_id}.opus"
            wav_raw = tmp_dir / f"{track_id}_raw.wav"
            wav_loop = tmp_dir / f"{track_id}_loop.wav"

            if kind == "midi":
                mb, loop_sec, tail_sec, fx_profile = fn(rng)
                total_beats = (loop_sec + tail_sec) * (mb.bpm / 60.0)
                midi_path = tmp_dir / f"{track_id}.mid"
                mb.write(midi_path, total_beats)
                render_midi_to_wav(midi_path, wav_raw, soundfont)
                audio = read_wav(wav_raw)
                audio = apply_fx_profile(audio, fx_profile)
                looped = wrap_loop(audio, loop_sec, crossfade_sec=0.14)
            else:
                loop_sec = 36.0
                looped = fn(rng, loop_sec=loop_sec)

            write_wav(wav_loop, looped)
            target_i = -17.0 if track_id in ("orbital_drift", "submerged_horizon") else -16.0
            encode_opus_loudnorm(wav_loop, out_opus, bitrate=args.bitrate, target_i=target_i)
            size_kb = out_opus.stat().st_size / 1024.0
            total_bytes += out_opus.stat().st_size
            seam_jump = float(np.max(np.abs(looped[0] - looped[-1])))
            print(f"  ✓ {track_id:<20} {loop_sec:5.2f}s  {size_kb:6.1f} KB  seamΔ={seam_jump:.4f}")

    print("-" * 64)
    all_opus = sorted(OUT_DIR.glob("*.opus"))
    grand_mb = sum(p.stat().st_size for p in all_opus) / (1024.0 * 1024.0)
    print(f"Library total: {len(all_opus)} Opus files, {grand_mb:.2f} MB / {MAX_LIBRARY_MB:.0f} MB budget")
    if grand_mb > MAX_LIBRARY_MB:
        sys.exit(f"ERROR: Library size {grand_mb:.2f} MB exceeds {MAX_LIBRARY_MB:.0f} MB budget!")


if __name__ == "__main__":
    main()
