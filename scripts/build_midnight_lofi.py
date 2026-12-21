#!/usr/bin/env python3
"""
Focus OS v14 — "Midnight Study" 27-Track Original Lo-Fi Generator + Manifest Builder

Composes 27 genuinely distinct, original late-night chillhop/lo-fi study tracks
(90-120s each, 66-84 BPM, lush jazzy progressions, humanized velocity, swing,
laid-back snare 20-35ms behind the beat, multi-section arrangements) using:
  - Python MIDI composition (`mido`)
  - FluidSynth (`FluidR3_GM.sf2`)
  - ffmpeg mastering: warm low-pass rolloff (3.8-5.5 kHz), subtle pink/brown
    tape/room warmth bed, gentle stereo widening, seamless 2.5s loop crossfade
    (`acrossfade`), `loudnorm` (-16 LUFS), encoded to 64 kbps Ogg Opus (48 kHz).

Outputs:
  - assets/audio/midnight/<id>.opus  (27 original tracks)
  - assets/audio/tracks.json         (manifest of 7 kept + 27 new = 34 music tracks)

Usage:
    python3 scripts/build_midnight_lofi.py
    python3 scripts/build_midnight_lofi.py --only midnight_window_rain,midnight_warm_tea
    python3 scripts/build_midnight_lofi.py --manifest-only
"""

import argparse
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import mido
from mido import Message, MetaMessage, MidiFile, MidiTrack

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "assets" / "audio"
MIDNIGHT_DIR = AUDIO_DIR / "midnight"
MANIFEST_PATH = AUDIO_DIR / "tracks.json"

SAMPLE_RATE = 48000
TICKS_PER_BEAT = 480
MAX_FILE_MB = 10.0

SOUNDFONT_CANDIDATES = [
    "/usr/share/sounds/sf2/FluidR3_GM.sf2",
    "/usr/share/sounds/sf2/FluidR3_GM2-2.sf2",
    "/usr/share/sounds/sf2/TimGM6mb.sf2",
    "/usr/share/sounds/sf2/default-GM.sf2",
]

# General MIDI drum notes (channel 9)
DRUM_KICK_SOFT = 35
DRUM_KICK = 36
DRUM_RIM = 37
DRUM_SNARE = 38
DRUM_SNARE_BRUSH = 40
DRUM_HAT_CLOSED = 42
DRUM_HAT_PEDAL = 44
DRUM_HAT_OPEN = 46
DRUM_RIDE = 51
DRUM_SHAKER = 70
DRUM_TAMB = 54

# Kept existing tracks (7 curated tracks requested by user)
KEPT_TRACKS = [
    {
        "id": "rainy_rhodes",
        "title": "Rainy Rhodes",
        "genre": "chillhop",
        "bpm": 74,
        "key": "F major",
        "src": "./assets/audio/rainy_rhodes.opus",
        "sub": "Fmaj7–Cmaj7 · 74 BPM · Electric piano & brushes",
        "tags": ["rhodes", "chillhop", "lofi", "brushes", "rain"],
    },
    {
        "id": "coffeehouse_jazz",
        "title": "Coffeehouse Jazz",
        "genre": "chillhop",
        "bpm": 86,
        "key": "B♭ major",
        "src": "./assets/audio/coffeehouse_jazz.opus",
        "sub": "B♭ major · 86 BPM · Vibraphone, upright bass & ride",
        "tags": ["jazz", "vibraphone", "upright bass", "swing"],
    },
    {
        "id": "nocturne_cm",
        "title": "Nocturne in C Minor",
        "genre": "classical",
        "bpm": 62,
        "key": "C minor",
        "src": "./assets/audio/nocturne_cm.opus",
        "sub": "C minor · 62 BPM · Solo grand piano arpeggios",
        "tags": ["piano", "classical", "nocturne", "calm"],
    },
    {
        "id": "nylon_study",
        "title": "Nylon Study",
        "genre": "world",
        "bpm": 78,
        "key": "G major",
        "src": "./assets/audio/nylon_study.opus",
        "sub": "G major · 78 BPM · Fingerstyle acoustic guitar",
        "tags": ["guitar", "nylon", "acoustic", "fingerstyle"],
    },
    {
        "id": "nordic_harp",
        "title": "Nordic Harp",
        "genre": "world",
        "bpm": 60,
        "key": "C Lydian",
        "src": "./assets/audio/nordic_harp.opus",
        "sub": "C Lydian · 60 BPM · Concert harp & soft strings",
        "tags": ["harp", "lydian", "strings", "calm"],
    },
    {
        "id": "submerged_horizon",
        "title": "Submerged Horizon",
        "genre": "ambient",
        "bpm": 54,
        "key": "F♯ minor",
        "src": "./assets/audio/submerged_horizon.opus",
        "sub": "F♯ minor · 54 BPM · Filtered choir & pad wash",
        "tags": ["ambient", "choir", "pad", "deep"],
    },
    {
        "id": "tibetan_resonance",
        "title": "Tibetan Resonance",
        "genre": "ambient",
        "bpm": 0,
        "key": "A drone",
        "src": "./assets/audio/tibetan_resonance.opus",
        "sub": "Harmonic bowls · Slow beating bell overtones",
        "tags": ["bowls", "meditation", "ambient", "resonance"],
    },
]

# Pitch class roots (MIDI octave 3 bass = 36 + offset, clamp cleanly to 33..47)
PC = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4,
    "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9,
    "A#": 10, "Bb": 10, "B": 11,
}

# Rich jazzy chord formulas (semitone intervals from root)
CHORD_TYPES = {
    "maj9":    [0, 4, 7, 11, 14],
    "maj7":    [0, 4, 7, 11, 16],
    "6/9":     [0, 4, 7, 9, 14],
    "m9":      [0, 3, 7, 10, 14],
    "m7":      [0, 3, 7, 10, 15],
    "m6":      [0, 3, 7, 9, 14],
    "m11":     [0, 3, 7, 10, 17],
    "dom9":    [0, 4, 7, 10, 14],
    "dom13":   [0, 4, 10, 14, 21],
    "9sus4":   [0, 5, 7, 10, 14],
    "7sus4":   [0, 5, 7, 10, 12],
    "sus2":    [0, 2, 7, 12, 14],
}

# 27 genuinely distinct original tracks:
# (id, title, key_label, root_pc, bpm, bars, prog_A, prog_B, keys_gm, lead_gm, bass_gm, pad_gm, groove, swing, snare_lag_ms, lpf_hz, warmth_db, stereo_m, tags)
# Each prog entry is (root_offset_semitones, chord_type)
MIDNIGHT_SPECS = [
    (
        "midnight_window_rain", "Window Rain at 1 AM", "F major", "F", 68, 32,
        [(0, "maj9"), (11, "m7"), (9, "m9"), (5, "m6")],
        [(2, "m9"), (7, "9sus4"), (0, "maj9"), (5, "m6")],
        4, 73, 33, 89, "lazy_bap", 0.095, 28, 4200, -39, 1.22,
        ["rhodes", "flute", "borrowed-iv", "late-night"],
    ),
    (
        "midnight_amber_desk", "Amber Desk Lamp", "D minor", "D", 72, 32,
        [(0, "m9"), (5, "m9"), (10, "dom9"), (8, "maj7")],
        [(5, "m9"), (10, "9sus4"), (3, "maj9"), (7, "7sus4")],
        5, 28, 32, 91, "swung_rim", 0.11, 24, 4400, -40, 1.20,
        ["wurlitzer", "guitar", "upright", "jazzy"],
    ),
    (
        "midnight_warm_tea", "Warm Tea & Margins", "G major", "G", 70, 32,
        [(0, "maj9"), (5, "m9"), (4, "m7"), (2, "sus2")],
        [(9, "m9"), (5, "m6"), (4, "m9"), (7, "9sus4")],
        0, 11, 32, 89, "soft_brush", 0.085, 26, 4000, -41, 1.24,
        ["felt-piano", "vibraphone", "warm", "cozy"],
    ),
    (
        "midnight_sodium_street", "Sodium Streetlight", "E♭ major", "Eb", 74, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        [(5, "maj9"), (4, "m7"), (9, "m9"), (7, "dom9")],
        4, 89, 38, 90, "double_kick", 0.09, 30, 4100, -38, 1.26,
        ["rhodes", "synth-bass", "analog", "midnight"],
    ),
    (
        "midnight_notebook_ink", "Notebook Ink", "C minor", "C", 66, 30,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(3, "maj9"), (8, "maj9"), (5, "m11"), (7, "7sus4")],
        0, 24, 33, 89, "halftime_brush", 0.08, 32, 3900, -40, 1.20,
        ["felt-piano", "nylon", "slow", "study"],
    ),
    (
        "midnight_paper_lantern", "Paper Lantern", "A major", "A", 76, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "dom9")],
        [(2, "m9"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        11, 4, 32, 91, "triplet_hat", 0.125, 22, 4600, -42, 1.22,
        ["vibraphone", "rhodes", "swing", "lantern"],
    ),
    (
        "midnight_last_train", "Last Train Home", "B♭ major", "Bb", 78, 32,
        [(0, "maj9"), (5, "m9"), (4, "m7"), (7, "9sus4")],
        [(9, "m9"), (2, "m9"), (5, "m6"), (7, "dom9")],
        5, 28, 32, 89, "pocket_bap", 0.10, 27, 4500, -39, 1.21,
        ["wurlitzer", "jazz-guitar", "chillhop", "night"],
    ),
    (
        "midnight_velvet_vinyl", "Velvet Vinyl Dust", "F♯ minor", "F#", 69, 32,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(3, "maj9"), (10, "dom9"), (5, "m9"), (7, "7sus4")],
        4, 91, 38, 89, "dusty_sparse", 0.085, 34, 3850, -37, 1.25,
        ["rhodes", "vinyl", "analog-pad", "deep"],
    ),
    (
        "midnight_ceiling_fan", "Slow Ceiling Fan", "D♭ major", "Db", 67, 30,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "dom9")],
        [(4, "m7"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        0, 75, 33, 89, "lazy_brush", 0.075, 31, 4050, -39, 1.23,
        ["felt-piano", "pan-flute", "calm", "slow"],
    ),
    (
        "midnight_blue_margin", "Blue Highlighter", "E minor", "E", 75, 32,
        [(0, "m9"), (5, "m9"), (8, "maj9"), (7, "7sus4")],
        [(3, "maj9"), (5, "m9"), (8, "6/9"), (7, "7sus4")],
        24, 4, 33, 91, "synco_rim", 0.095, 25, 4800, -41, 1.22,
        ["nylon", "rhodes", "focus", "groove"],
    ),
    (
        "midnight_quiet_balcony", "Quiet Balcony", "C major", "C", 71, 32,
        [(0, "maj9"), (5, "maj9"), (5, "m6"), (7, "sus2")],
        [(9, "m9"), (2, "m9"), (5, "m6"), (7, "9sus4")],
        11, 24, 32, 89, "shaker_brush", 0.105, 26, 4700, -42, 1.20,
        ["vibraphone", "nylon", "balcony", "breeze"],
    ),
    (
        "midnight_library_aisle", "Empty Library Aisle", "A♭ major", "Ab", 73, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "dom9")],
        [(2, "m9"), (5, "m6"), (0, "6/9"), (7, "9sus4")],
        4, 71, 32, 89, "mellow_bap", 0.09, 29, 4150, -40, 1.24,
        ["rhodes", "clarinet", "library", "warm"],
    ),
    (
        "midnight_side_b_flip", "Side B Flip", "G minor", "G", 80, 32,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(10, "maj9"), (5, "m9"), (3, "maj7"), (7, "7sus4")],
        5, 28, 33, 90, "classic_bap", 0.115, 23, 4900, -38, 1.22,
        ["wurlitzer", "guitar", "cassette", "headnod"],
    ),
    (
        "midnight_fog_glass", "Fog on the Glass", "B minor", "B", 70, 32,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(5, "m11"), (3, "maj9"), (8, "maj9"), (7, "7sus4")],
        0, 89, 32, 91, "sleepy_brush", 0.07, 33, 3850, -39, 1.26,
        ["felt-piano", "pad", "fog", "nocturnal"],
    ),
    (
        "midnight_chalk_dust", "Chalk Dust & Quiet", "D major", "D", 77, 32,
        [(0, "maj9"), (5, "m6"), (4, "m7"), (2, "sus2")],
        [(9, "m9"), (5, "maj9"), (5, "m6"), (7, "9sus4")],
        24, 73, 33, 89, "crisp_rim", 0.10, 21, 5000, -42, 1.20,
        ["nylon", "flute", "acoustic", "study"],
    ),
    (
        "midnight_porch_sway", "Porch Light Sway", "B♭ minor", "Bb", 68, 30,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(3, "maj9"), (8, "maj9"), (10, "dom9"), (7, "7sus4")],
        4, 11, 38, 89, "sub_pocket", 0.09, 30, 3950, -39, 1.25,
        ["rhodes", "vibraphone", "synth-bass", "deep"],
    ),
    (
        "midnight_attic_tape", "Attic Reel Tape", "E major", "E", 74, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        [(4, "m7"), (9, "m9"), (2, "m9"), (7, "dom9")],
        5, 8, 32, 90, "warm_brush", 0.095, 27, 4300, -38, 1.22,
        ["wurlitzer", "celesta", "reel", "nostalgic"],
    ),
    (
        "midnight_neon_puddle", "Neon Puddle", "A minor", "A", 82, 36,
        [(0, "m9"), (5, "m9"), (8, "maj9"), (7, "7sus4")],
        [(3, "maj9"), (5, "m9"), (10, "dom9"), (7, "7sus4")],
        4, 28, 33, 89, "bouncy_chillhop", 0.11, 20, 5200, -40, 1.21,
        ["rhodes", "jazz-guitar", "chillhop", "rain"],
    ),
    (
        "midnight_thermos_steam", "Thermos Steam", "F minor", "F", 71, 32,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(8, "maj9"), (3, "maj9"), (5, "m9"), (7, "7sus4")],
        0, 71, 32, 91, "halftime_pocket", 0.085, 31, 4100, -40, 1.24,
        ["felt-piano", "clarinet", "cozy", "warm"],
    ),
    (
        "midnight_graph_paper", "Graph Paper Calm", "G♭ major", "Gb", 73, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        [(5, "maj9"), (4, "m7"), (9, "m9"), (7, "dom9")],
        24, 89, 33, 90, "laidback_hat", 0.09, 26, 4600, -41, 1.23,
        ["nylon", "analog-pad", "math", "calm"],
    ),
    (
        "midnight_dim_hallway", "Dim Hallway", "E♭ minor", "Eb", 66, 30,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(5, "m11"), (8, "maj9"), (3, "maj9"), (7, "7sus4")],
        11, 73, 38, 91, "sparse_brush", 0.075, 35, 3800, -39, 1.27,
        ["vibraphone", "flute", "ambient-lofi", "late"],
    ),
    (
        "midnight_wool_blanket", "Wool Blanket", "F major", "F", 79, 32,
        [(0, "maj9"), (5, "m6"), (4, "m7"), (2, "sus2")],
        [(9, "m9"), (5, "maj9"), (5, "m6"), (7, "9sus4")],
        5, 24, 32, 89, "cozy_bap", 0.12, 24, 4750, -40, 1.20,
        ["wurlitzer", "nylon", "warm", "cozy"],
    ),
    (
        "midnight_coffee_ring", "Coffee Ring Stain", "A♭ minor", "Ab", 72, 32,
        [(0, "m9"), (5, "m9"), (8, "maj7"), (7, "7sus4")],
        [(3, "maj9"), (5, "m9"), (8, "6/9"), (7, "7sus4")],
        4, 75, 33, 89, "swung_rim", 0.105, 28, 4250, -39, 1.22,
        ["rhodes", "pan-flute", "coffee", "study"],
    ),
    (
        "midnight_two_am_glow", "2 AM Screen Glow", "B major", "B", 76, 32,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "9sus4")],
        [(2, "m9"), (9, "m9"), (5, "m6"), (7, "dom9")],
        0, 11, 32, 91, "dusty_snare", 0.09, 25, 4450, -40, 1.24,
        ["felt-piano", "vibraphone", "late-night", "desk"],
    ),
    (
        "midnight_loose_leaf", "Loose-Leaf Notes", "C♯ minor", "C#", 81, 36,
        [(0, "m9"), (5, "m9"), (8, "maj9"), (7, "7sus4")],
        [(5, "m9"), (10, "dom9"), (3, "maj9"), (7, "7sus4")],
        5, 28, 33, 89, "crisp_swing", 0.13, 21, 5150, -41, 1.20,
        ["wurlitzer", "jazz-guitar", "notes", "groove"],
    ),
    (
        "midnight_rooftop_breeze", "Rooftop Breeze", "D major", "D", 83, 36,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (7, "dom9")],
        [(4, "m7"), (5, "maj9"), (5, "m6"), (7, "9sus4")],
        4, 8, 32, 90, "upbeat_chillhop", 0.105, 22, 5350, -42, 1.22,
        ["rhodes", "celesta", "rooftop", "breeze"],
    ),
    (
        "midnight_first_light", "Before First Light", "G major", "G", 84, 36,
        [(0, "maj9"), (9, "m9"), (5, "m6"), (2, "sus2")],
        [(5, "maj9"), (4, "m7"), (5, "m6"), (7, "9sus4")],
        0, 73, 33, 89, "sunrise_groove", 0.095, 23, 5450, -42, 1.23,
        ["felt-piano", "flute", "dawn", "focus"],
    ),
]


def find_soundfont() -> str:
    for path in SOUNDFONT_CANDIDATES:
        if os.path.exists(path):
            return path
    raise FileNotFoundError("No General MIDI soundfont found. Install fluid-soundfont-gm.")


def beat_to_tick(beats: float) -> int:
    return int(round(beats * TICKS_PER_BEAT))


def ms_to_beats(ms: float, bpm: float) -> float:
    return (ms / 1000.0) * (bpm / 60.0)


def voice_chord(root_pc_num: int, offset: int, ctype: str):
    """Build smooth warm mid-register piano/rhodes voicing + bass root."""
    bass = 36 + ((root_pc_num + offset) % 12)
    if bass > 45:
        bass -= 12
    if bass < 34:
        bass += 12
    intervals = CHORD_TYPES[ctype]
    chord_base = 48 + ((root_pc_num + offset) % 12)
    if chord_base > 56:
        chord_base -= 12
    notes = [chord_base + iv for iv in intervals]
    # Keep top notes cozy and never shrill
    notes = [n - 12 if n > 74 else n for n in notes]
    return bass, sorted(set(notes))


class MidiBuilder:
    def __init__(self, bpm: float):
        self.bpm = bpm
        self.channels = {}
        self.programs = {}

    def setup_channel(self, ch: int, program: int, pan: int = 64, vol: int = 100,
                      reverb: int = 58, chorus: int = 16):
        self.programs[ch] = (program, pan, vol, reverb, chorus)
        self.channels.setdefault(ch, [])

    def note(self, ch: int, pitch: int, start_beat: float, dur_beat: float,
             vel: int = 75, jitter_ms: float = 0.0, delay_ms: float = 0.0,
             rng: random.Random = None):
        pitch = max(0, min(127, int(pitch)))
        vel = max(1, min(127, int(vel)))
        shift_ms = delay_ms + (rng.uniform(-jitter_ms, jitter_ms) if (jitter_ms > 0 and rng) else 0.0)
        sb = start_beat + ms_to_beats(shift_ms, self.bpm)
        start_t = max(0, beat_to_tick(sb))
        end_t = max(start_t + 12, beat_to_tick(sb + max(0.06, dur_beat)))
        ev = self.channels.setdefault(ch, [])
        ev.append((start_t, Message("note_on", channel=ch, note=pitch, velocity=vel, time=0)))
        ev.append((end_t, Message("note_off", channel=ch, note=pitch, velocity=0, time=0)))

    def chord(self, ch: int, pitches, start_beat: float, dur_beat: float,
              vel: int = 64, strum_beat: float = 0.04, jitter_ms: float = 10.0,
              rng: random.Random = None):
        for i, p in enumerate(pitches):
            v = vel + (rng.randint(-6, 6) if rng else 0)
            self.note(ch, p, start_beat + i * strum_beat, dur_beat - i * strum_beat * 0.4,
                      v, jitter_ms=jitter_ms, rng=rng)

    def cc(self, ch: int, control: int, value: int, beat: float):
        t = max(0, beat_to_tick(beat))
        self.channels.setdefault(ch, []).append(
            (t, Message("control_change", channel=ch, control=control,
                        value=max(0, min(127, int(value))), time=0))
        )

    def write(self, path: Path, total_beats: float):
        mid = MidiFile(ticks_per_beat=TICKS_PER_BEAT)
        meta = MidiTrack()
        mid.tracks.append(meta)
        meta.append(MetaMessage("set_tempo", tempo=mido.bpm2tempo(self.bpm), time=0))
        meta.append(MetaMessage("time_signature", numerator=4, denominator=4, time=0))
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

            events.sort(key=lambda item: (item[0], 0 if item[1].type == "control_change" else (1 if item[1].type == "note_off" else 2)))
            prev_tick = 0
            for tick, msg in events:
                tr.append(msg.copy(time=max(0, tick - prev_tick)))
                prev_tick = tick
            tr.append(MetaMessage("end_of_track", time=max(0, beat_to_tick(total_beats) - prev_tick)))

        mid.save(str(path))


def add_drum_bar(mb: MidiBuilder, groove: str, b: int, t0: float, swing: float,
                 snare_lag_ms: float, rng: random.Random):
    """Distinct humanized lo-fi drum patterns with laid-back snare (20-35 ms)."""
    v_j = lambda base, span=6: base + rng.randint(-span, span)
    kick_note = DRUM_KICK_SOFT if groove in ("soft_brush", "halftime_brush", "lazy_brush", "warm_brush", "sparse_brush", "sleepy_brush") else DRUM_KICK
    snare_note = DRUM_SNARE_BRUSH if "brush" in groove else (DRUM_RIM if "rim" in groove else DRUM_SNARE)

    # Kick placements
    mb.note(9, kick_note, t0, 0.25, v_j(72, 6), jitter_ms=5, rng=rng)
    if groove in ("double_kick", "pocket_bap", "bouncy_chillhop", "upbeat_chillhop", "sunrise_groove"):
        mb.note(9, kick_note, t0 + 1.75 + swing * 0.35, 0.22, v_j(48, 6), jitter_ms=7, rng=rng)
        mb.note(9, kick_note, t0 + 2.5 + swing * 0.45, 0.25, v_j(64, 6), jitter_ms=6, rng=rng)
    elif groove in ("halftime_brush", "halftime_pocket", "sparse_brush", "dusty_sparse"):
        if b % 2 == 1:
            mb.note(9, kick_note, t0 + 2.75, 0.22, v_j(52, 6), jitter_ms=8, rng=rng)
    elif groove in ("classic_bap", "lazy_bap", "mellow_bap", "cozy_bap", "crisp_swing"):
        mb.note(9, kick_note, t0 + 2.5 + swing * 0.4, 0.25, v_j(62, 6), jitter_ms=7, rng=rng)
        if b % 2 == 1:
            mb.note(9, kick_note, t0 + 1.5 + swing, 0.2, v_j(42, 5), jitter_ms=8, rng=rng)
        if b % 4 == 3:
            mb.note(9, kick_note, t0 + 3.75, 0.2, v_j(45, 5), jitter_ms=7, rng=rng)
    else:
        mb.note(9, kick_note, t0 + 2.5 + swing * 0.4, 0.24, v_j(56, 6), jitter_ms=8, rng=rng)

    # Laid-back snare (20-35ms behind beat!)
    if groove in ("halftime_brush", "halftime_pocket", "sparse_brush"):
        mb.note(9, snare_note, t0 + 2.0, 0.28, v_j(52, 6), jitter_ms=6, delay_ms=snare_lag_ms, rng=rng)
        if b % 4 == 3:
            mb.note(9, DRUM_RIM, t0 + 3.5 + swing, 0.2, v_j(34, 5), jitter_ms=7, delay_ms=snare_lag_ms, rng=rng)
    else:
        mb.note(9, snare_note, t0 + 1.0, 0.26, v_j(52, 6), jitter_ms=6, delay_ms=snare_lag_ms, rng=rng)
        mb.note(9, snare_note, t0 + 3.0, 0.26, v_j(56, 6), jitter_ms=6, delay_ms=snare_lag_ms, rng=rng)
        # Subtle ghost rim notes
        if b % 2 == 0 and rng.random() > 0.35:
            mb.note(9, DRUM_RIM, t0 + 2.5 + swing, 0.15, v_j(28, 4), jitter_ms=9, delay_ms=snare_lag_ms, rng=rng)

    # Hi-hat / shaker / ride textures
    if groove == "triplet_hat":
        for e in range(12):
            if e % 3 != 1 or rng.random() > 0.45:
                mb.note(9, DRUM_HAT_CLOSED, t0 + e * (1.0 / 3.0), 0.12,
                        v_j(29 if e % 3 == 0 else 19, 4), jitter_ms=7, rng=rng)
    elif groove == "shaker_brush":
        for e in range(8):
            ht = t0 + e * 0.5 + (swing if e % 2 == 1 else 0.0)
            mb.note(9, DRUM_SHAKER, ht, 0.14, v_j(26 if e % 2 == 0 else 18, 4), jitter_ms=8, rng=rng)
            if e % 2 == 0:
                mb.note(9, DRUM_HAT_CLOSED, ht, 0.12, v_j(22, 3), jitter_ms=8, rng=rng)
    elif groove in ("dusty_sparse", "sleepy_brush", "sparse_brush"):
        for q in range(4):
            mb.note(9, DRUM_RIDE if q % 2 == 0 else DRUM_HAT_CLOSED, t0 + q, 0.25,
                    v_j(24, 4), jitter_ms=10, rng=rng)
        if b % 2 == 1:
            mb.note(9, DRUM_HAT_OPEN, t0 + 3.5 + swing, 0.35, v_j(20, 3), jitter_ms=8, rng=rng)
    else:
        for e in range(8):
            ht = t0 + e * 0.5 + (swing if e % 2 == 1 else 0.0)
            hat = DRUM_HAT_OPEN if (e == 6 and b % 4 == 3) else DRUM_HAT_CLOSED
            mb.note(9, hat, ht, 0.28 if hat == DRUM_HAT_OPEN else 0.12,
                    v_j(31 if e % 2 == 0 else 20, 4), jitter_ms=8, rng=rng)
        if groove in ("sunrise_groove", "upbeat_chillhop") and b % 2 == 0:
            mb.note(9, DRUM_TAMB, t0 + 3.0, 0.18, v_j(22, 4), jitter_ms=8, delay_ms=snare_lag_ms * 0.6, rng=rng)


def compose_midnight_track(spec, rng: random.Random):
    (
        tid, title, key_label, root_pc, bpm, bars, prog_a, prog_b,
        keys_gm, lead_gm, bass_gm, pad_gm, groove, swing, snare_lag_ms,
        lpf_hz, warmth_db, stereo_m, tags
    ) = spec

    root_num = PC[root_pc]
    mb = MidiBuilder(bpm)

    # Channel palette with warm stereo staging
    mb.setup_channel(0, keys_gm, pan=54, vol=98, reverb=66, chorus=24)   # Main keys
    mb.setup_channel(1, lead_gm, pan=74, vol=74, reverb=82, chorus=18)   # Lead voice
    mb.setup_channel(2, bass_gm, pan=64, vol=94, reverb=16, chorus=0)    # Warm bass
    mb.setup_channel(3, pad_gm, pan=62, vol=46, reverb=96, chorus=34)    # Gentle analog pad
    mb.setup_channel(9, 0, pan=64, vol=76, reverb=34, chorus=0)          # Lo-fi drums

    # Multi-section form: Intro(4) -> A(8) -> A'(8) -> B_Bridge(4) -> A_Return(remaining)
    for b in range(bars):
        t0 = b * 4.0
        if b < 4:
            section = "intro"
            prog = prog_a
        elif b < 12:
            section = "a1"
            prog = prog_a
        elif b < 20:
            section = "a2"
            prog = prog_a
        elif b < 24:
            section = "bridge"
            prog = prog_b
        else:
            section = "outro"
            prog = prog_b if (b >= bars - 4 and bars >= 32) else prog_a

        off, ctype = prog[b % len(prog)]
        bass_p, chord_p = voice_chord(root_num, off, ctype)

        # Sustain pedal warmth for acoustic/felt piano
        if keys_gm == 0:
            mb.cc(0, 64, 112, t0 + 0.02)
            mb.cc(0, 64, 0, t0 + 3.92)

        # Keys comping (varied rhythm by section)
        if section == "intro":
            mb.chord(0, chord_p, t0, 3.8, vel=54, strum_beat=0.065, jitter_ms=12, rng=rng)
        elif section == "bridge":
            mb.chord(0, chord_p, t0, 3.85, vel=50, strum_beat=0.075, jitter_ms=14, rng=rng)
        else:
            first_dur = 2.2 if b % 2 == 0 else 2.6
            mb.chord(0, chord_p, t0, first_dur, vel=62, strum_beat=0.05, jitter_ms=11, rng=rng)
            if rng.random() > 0.25:
                stab_t = t0 + (2.5 + swing * 0.45 if b % 2 == 0 else 3.0 + swing * 0.2)
                mb.chord(0, chord_p[1:4], stab_t, 1.15, vel=46, strum_beat=0.035, jitter_ms=12, rng=rng)
            if b % 4 == 3:
                mb.chord(0, chord_p[2:], t0 + 3.5 + swing * 0.3, 0.48, vel=40, strum_beat=0.025, jitter_ms=10, rng=rng)

        # Gentle analog pad bed (enters softly in A1/bridge/outro)
        if section in ("intro", "a2", "bridge", "outro"):
            mb.cc(3, 11, 46, t0)
            mb.cc(3, 11, 86 if section == "bridge" else 74, t0 + 2.0)
            mb.chord(3, [chord_p[0], chord_p[2], chord_p[3]], t0, 4.15, vel=38, strum_beat=0.09, jitter_ms=14, rng=rng)

        # Bass line (rests slightly on first 2 intro bars for organic breathing)
        if b >= 2:
            mb.note(2, bass_p, t0, 1.9 if section != "bridge" else 3.6, vel=76 if section != "bridge" else 64, jitter_ms=6, rng=rng)
            if section != "bridge":
                mb.note(2, bass_p + (7 if rng.random() > 0.35 else 5), t0 + 2.5 + swing * 0.4, 0.95, vel=58, jitter_ms=7, rng=rng)
                if b % 2 == 1:
                    next_off, _ = prog[(b + 1) % len(prog)]
                    target_bass = 36 + ((root_num + next_off) % 12)
                    if target_bass > 45:
                        target_bass -= 12
                    approach = target_bass - 1 if rng.random() > 0.5 else target_bass + 2
                    mb.note(2, approach, t0 + 3.5 + swing * 0.3, 0.42, vel=48, jitter_ms=7, rng=rng)

        # Expressive sparse lead voice (enters in A1, blooms in A2, breathes in bridge)
        if section in ("a1", "a2", "bridge", "outro"):
            is_wind = lead_gm in (71, 73, 75)
            motif_pool = chord_p[1:]
            count = 3 if section in ("a2", "outro") else 2
            beat_slots = sorted(rng.sample([0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5], count))
            for i, bs in enumerate(beat_slots):
                if section == "bridge" and i > 1:
                    continue
                pitch = rng.choice(motif_pool) + (12 if lead_gm in (8, 11, 24, 28, 73, 75) else 0)
                if pitch > 81:
                    pitch -= 12
                if pitch < 58:
                    pitch += 12
                t_note = t0 + bs + (swing * 0.5 if int(bs * 2) % 2 == 1 else 0.0)
                dur = rng.uniform(0.75, 1.9) if not is_wind else rng.uniform(1.4, 2.6)
                vel = rng.randint(46, 66) if section != "bridge" else rng.randint(40, 56)
                if is_wind:
                    mb.cc(1, 11, 38, t_note)
                    mb.cc(1, 11, 96, t_note + dur * 0.45)
                    mb.cc(1, 11, 32, t_note + dur)
                mb.note(1, pitch, t_note, dur, vel=vel, jitter_ms=13, rng=rng)

        # Drums (quiet intro bars 0-1, full pocket in A/outro, minimal ride in bridge)
        if b >= 2 and section != "bridge":
            add_drum_bar(mb, groove, b, t0, swing, snare_lag_ms, rng)
        elif section == "bridge" and b % 2 == 0:
            mb.note(9, DRUM_HAT_CLOSED, t0, 0.16, 20, jitter_ms=10, rng=rng)
            mb.note(9, DRUM_HAT_CLOSED, t0 + 2.0, 0.16, 18, jitter_ms=10, rng=rng)

    loop_sec = bars * 4 * 60.0 / bpm
    return mb, loop_sec


def render_midi_to_wav(midi_path: Path, wav_path: Path, soundfont: str):
    cmd = [
        "fluidsynth", "-ni", "-g", "0.85", "-R", "1", "-C", "1",
        "-r", str(SAMPLE_RATE), "-F", str(wav_path), soundfont, str(midi_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FluidSynth failed:\n{res.stderr}")


def master_to_opus(wav_path: Path, opus_path: Path, loop_sec: float,
                   lpf_hz: int, warmth_db: int, stereo_m: float, bitrate: str = "64k"):
    """
    Master via ffmpeg:
      1) Warm low-pass rolloff (3.8-5.5 kHz)
      2) Gentle stereo widening (extrastereo)
      3) Subtle analog pink/brown room warmth noise bed
      4) Seamless 2.5s loop crossfade via acrossfade (tail folded onto start)
      5) EBU R128 loudnorm (-16 LUFS) -> 64 kbps stereo libopus @ 48 kHz
    """
    xf = 2.5
    trim_end = f"{loop_sec + xf:.3f}"
    body_start = f"{xf:.3f}"
    body_end = f"{loop_sec:.3f}"
    tail_start = f"{loop_sec:.3f}"
    warm_gain = 10 ** (warmth_db / 20.0)

    fc = (
        # Trim exact render and split into [head(0..xf), body(xf..loop), tail(loop..loop+xf)]
        f"[0:a]atrim=0:{trim_end},asetpts=PTS-STARTPTS,"
        f"highpass=f=36,lowpass=f={lpf_hz}:p=2,"
        f"extrastereo=m={stereo_m:.2f}[dry];"
        # Subtle analog pink noise warmth bed
        f"anoisesrc=color=pink:sample_rate={SAMPLE_RATE}:duration={trim_end}:amplitude={warm_gain:.6f},"
        f"highpass=f=140,lowpass=f=3200,aformat=channel_layouts=stereo[nz];"
        f"[dry][nz]amix=inputs=2:duration=first:weights=1 1:normalize=0,asplit=3[s1][s2][s3];"
        f"[s1]atrim=0:{xf},asetpts=PTS-STARTPTS[head];"
        f"[s2]atrim={body_start}:{body_end},asetpts=PTS-STARTPTS[body];"
        f"[s3]atrim={tail_start}:{trim_end},asetpts=PTS-STARTPTS[tail];"
        # Crossfade tail into head so loop wrap is 100% click-free, then append body
        f"[tail][head]acrossfade=d={xf}:c1=tri:c2=tri[seam];"
        f"[seam][body]concat=n=2:v=0:a=1,"
        f"loudnorm=I=-16:TP=-1.5:LRA=11[out]"
    )

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(wav_path),
        "-filter_complex", fc,
        "-map", "[out]",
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
        raise RuntimeError(f"ffmpeg failed for {opus_path.name}:\n{res.stderr}")


def probe_duration(path: Path) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path),
    ], text=True).strip()
    return round(float(out), 2)


def write_manifest():
    tracks = []
    for item in KEPT_TRACKS:
        fpath = ROOT / item["src"].lstrip("./")
        dur = probe_duration(fpath) if fpath.exists() else 0.0
        tracks.append({
            "id": item["id"],
            "title": item["title"],
            "genre": item["genre"],
            "bpm": item["bpm"],
            "key": item["key"],
            "durationSec": dur,
            "src": item["src"],
            "sub": item["sub"],
            "tags": item["tags"],
        })

    for spec in MIDNIGHT_SPECS:
        tid, title, key_label, _rpc, bpm, _bars, *_rest, tags = spec
        rel = f"./assets/audio/midnight/{tid}.opus"
        fpath = ROOT / rel.lstrip("./")
        dur = probe_duration(fpath) if fpath.exists() else 0.0
        # Descriptive short subtitle (key · BPM · tags)
        lead_desc = tags[0].replace("-", " ").title()
        second_desc = tags[1].replace("-", " ") if len(tags) > 1 else "lofi"
        tracks.append({
            "id": tid,
            "title": title,
            "genre": "midnight",
            "bpm": bpm,
            "key": key_label,
            "durationSec": dur,
            "src": rel,
            "sub": f"{key_label} · {bpm} BPM · {lead_desc} & {second_desc}",
            "tags": tags,
        })

    manifest = {
        "version": 1,
        "format": "opus",
        "sampleRate": SAMPLE_RATE,
        "tracks": tracks,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Wrote {MANIFEST_PATH} with {len(tracks)} tracks ({len(KEPT_TRACKS)} kept + {len(MIDNIGHT_SPECS)} midnight).")


def main():
    parser = argparse.ArgumentParser(description="Build 27 original Midnight Study Opus tracks + tracks.json")
    parser.add_argument("--only", help="Comma-separated track IDs to regenerate")
    parser.add_argument("--bitrate", default="64k", help="Target Opus bitrate (default: 64k)")
    parser.add_argument("--manifest-only", action="store_true", help="Only rebuild tracks.json")
    args = parser.parse_args()

    if args.manifest_only:
        write_manifest()
        return

    for tool in ("fluidsynth", "ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            sys.exit(f"Missing required tool: {tool}")

    soundfont = find_soundfont()
    MIDNIGHT_DIR.mkdir(parents=True, exist_ok=True)
    only_set = set(args.only.split(",")) if args.only else None

    print(f"Soundfont : {soundfont}")
    print(f"Output dir: {MIDNIGHT_DIR}")
    print(f"Format    : Ogg Opus (libopus @ {SAMPLE_RATE} Hz, {args.bitrate})")
    print("-" * 72)

    with tempfile.TemporaryDirectory(prefix="focus_os_midnight_") as tmp:
        tmp_dir = Path(tmp)
        for idx, spec in enumerate(MIDNIGHT_SPECS):
            tid = spec[0]
            if only_set and tid not in only_set:
                continue
            lpf_hz, warmth_db, stereo_m = spec[15], spec[16], spec[17]
            rng = random.Random(202600 + idx * 97)
            mb, loop_sec = compose_midnight_track(spec, rng)

            # Render loop_sec + 3.5s tail so 2.5s acrossfade has clean harmonic tail
            total_beats = (loop_sec + 3.5) * (mb.bpm / 60.0)
            midi_path = tmp_dir / f"{tid}.mid"
            wav_path = tmp_dir / f"{tid}.wav"
            opus_path = MIDNIGHT_DIR / f"{tid}.opus"

            mb.write(midi_path, total_beats)
            render_midi_to_wav(midi_path, wav_path, soundfont)
            master_to_opus(wav_path, opus_path, loop_sec, lpf_hz, warmth_db, stereo_m, bitrate=args.bitrate)

            size_mb = opus_path.stat().st_size / (1024 * 1024)
            if size_mb > MAX_FILE_MB:
                sys.exit(f"ERROR: {tid}.opus is {size_mb:.2f} MB (> {MAX_FILE_MB} MB limit)")
            dur = probe_duration(opus_path)
            print(f"  ✓ [{idx+1:02d}/27] {tid:<24} {spec[4]} BPM  {spec[2]:<9} {dur:6.2f}s  {opus_path.stat().st_size/1024:6.1f} KB")

    write_manifest()


if __name__ == "__main__":
    main()
