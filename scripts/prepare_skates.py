"""Build the three skate layers from mono signed 16-bit, 24 kHz WAV files.

Run with Python and NumPy. See docs/SKATER_3D.md for CC0 credits, source
file names and prep. The runtime only needs the packed output.
"""

import argparse
from pathlib import Path
import wave

import numpy as np


RATE = 24_000
# Start times in the source files (seconds). Each row produces one variant.
# Blade contact, edge, second ice texture, spring.
CUTS = (
    (0.1555, 0.29, 0.21, 0.6895),
    (1.0273, 1.23, 2.05, 1.697),
    (1.9404, 2.10, 3.38, 2.8994),
    (3.8117, 3.07, 4.76, 9.398),
)


def read(path):
    with wave.open(str(path), "rb") as wav:
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, RATE):
            raise ValueError(f"{path} needs mono 16-bit PCM at {RATE} Hz")
        return np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2") / 32768.0


def sample(data, offset, length, rate, fade, release, cutoff=180):
    t = np.arange(round(length * RATE)) / RATE
    if offset + t[-1] * rate > (len(data) - 1) / RATE:
        raise ValueError(f"Short source near {offset} s")
    x = np.interp(RATE * (offset + t * rate), np.arange(len(data)), data)
    freq = np.fft.rfftfreq(len(t), 1 / RATE)
    high_pass = 1 - np.exp(-((freq / cutoff) ** 4))
    low_pass = np.exp(-((freq / 9700) ** 4))
    filtered = np.fft.irfft(np.fft.rfft(x) * high_pass * low_pass)
    attack = np.sin(np.minimum(1, t / fade) * np.pi / 2) ** 2
    tail = np.sin(np.minimum(1, (length - t) / release) * np.pi / 2) ** 2
    return filtered * attack * tail


def unit(x):
    return x / np.max(np.abs(x))


def clap(index, spring, blade, snap, hit):
    top = unit(sample(spring, snap - 0.003, 0.16, 0.75, 0.001, 0.1, 300))
    heavy = unit(sample(spring, snap - 0.004, 0.16, 0.41, 0.002, 0.092, 245))
    tap = unit(sample(blade, hit - 0.005, 0.16, 1.34, 0.002, 0.10))
    attack = unit(np.tanh(2.2 * (0.73 * top + 0.68 * heavy + 0.87 * tap)))
    t = np.arange(len(attack)) / RATE
    # Short metal resonances and two early reflections for the boot closing.
    modes = sum(
        amp * np.sin(2 * np.pi * hz * (1 + 0.012 * index) * t) * np.exp(-t / decay)
        for amp, hz, decay in (
            (0.33, 472, 0.010),
            (0.19, 1055, 0.017),
            (0.11, 2387, 0.023),
            (0.10, 4113, 0.012),
        )
    )
    body = np.roll(modes, 110) + 0.39 * np.roll(modes, 363)
    y = unit(attack + body + 0.12 * np.roll(attack, 501) + 0.055 * np.roll(attack, 1019))
    noise = np.random.default_rng(index).normal(0, 1, len(y))
    impulse = noise * np.exp(-t / 0.038) * (t > 0.012)
    impulse = np.convolve(impulse, [0.28, 0.44, 0.28])[:len(y)]
    tail = np.convolve(y, impulse)[:len(y)]
    return unit(y + 0.165 * unit(tail) * np.minimum(1, (0.16 - t) / 0.03))


def pack(source, output):
    blade = read(source / "655958.wav")
    ice = read(source / "593623.wav")
    spring = read(source / "653109.wav")
    slides, claps, taps = [], [], []
    for i, (hit, edge, rip, snap) in enumerate(CUTS):
        scrape = sample(blade, edge, 0.34, 1.28, 0.032, 0.069)
        scrape += sample(ice, rip, 0.34, 1.21, 0.055, 0.089, 510) * 0.19
        slides.append(unit(np.tanh(0.205 * scrape / np.sqrt((scrape * scrape).mean()))))
        claps.append(clap(i, spring, blade, snap, hit))
        taps.append(unit(sample(blade, hit - 0.007, 0.10, 1, 0.003, 0.06)))

    # Ordering and lengths must match MIX.clips in src/config/raceSound.ts.
    pcm = np.concatenate(slides + claps + taps) * 0.96
    with wave.open(str(output), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", ""))
        wav.writeframes((np.clip(pcm, -1, 1) * 32766).astype("<i2").tobytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    pack(args.source, args.output)
