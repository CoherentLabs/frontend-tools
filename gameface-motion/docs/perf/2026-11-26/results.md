# Gameface animation bench — results

Generated 2026-11-26T16:19:53.005Z from 132 runs (0 failed), cohtml 3.2.0.12, 1920×1080, vsync on.
All times are milliseconds per frame (steady state, non-trigger frames), median across repeats.

- **main** is the main thread's frame: `Coherent_Advance` (script, animation ticking) plus `Coherent_WaitPendingStyle`, where it
  blocks on the styling worker pool. `Advance` alone hides CSS animation cost, which runs inside styling.
- The Player ran at ~32 fps for some runs and ~65 fps for others; **main** is shown for each regime separately (runs in brackets).
  Rankings agree between regimes; absolute values are ~35% lower at 65 fps.
- **worker** is styling-pool time (`Styling` + `StylingFinalizer`); it overlaps the main thread's wait.
- **paint** (Rendering thread) and **gpu** run in parallel with the main thread; they matter once they approach the frame budget.
- **trigger main** is the main-thread frame on a trigger frame or the one after (newer runs only; `–` for runs recorded before it existed).
  **trigger frame** is `Advance` alone on the same frames, which misses styling spikes. **trigger JS** is the in-page time of the trigger call.

## color — background-color

### 100 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CSS keyframes | – | 0.278 (3) | 0.029 | 0.174 | 0.000 | 0.053 | 0.159 | 0.930 | 0.170 | – | 0.074 | 0.09 | 90 |
| gameface-motion 0.1 | – | 0.360 (3) | 0.154 | 0.139 | 0.000 | 0.052 | 0.183 | 0.718 | 0.573 | – | 0.388 | 0.45 | 1553 |

### 500 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CSS keyframes | – | 0.952 (3) | 0.035 | 0.842 | 0.000 | 0.084 | 0.799 | 4.258 | 0.682 | – | 0.311 | 0.08 | 78 |
| gameface-motion 0.1 | – | 1.251 (3) | 0.527 | 0.654 | 0.000 | 0.085 | 0.643 | 2.176 | 1.423 | – | 0.561 | 1.77 | 5892 |

## concurrent — 4 concurrent timelines (move, then rotate)

### 100 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 0.238 (3) | 0.063 | 0.104 | 0.000 | 0.075 | 0.175 | 0.290 | 0.101 | – | 0.002 | 0.10 | 142 |
| CSS keyframes | – | 0.256 (3) | 0.029 | 0.140 | 0.000 | 0.073 | 0.186 | 0.447 | 0.090 | – | 0.028 | 0.10 | 90 |
| Anime.js + Typed OM | – | 0.276 (3) | 0.078 | 0.105 | 0.000 | 0.073 | 0.189 | 0.424 | 0.261 | – | 0.138 | 0.11 | 178 |
| Anime.js | – | 0.360 (3) | 0.188 | 0.107 | 0.000 | 0.075 | 0.196 | 0.902 | 0.772 | – | 0.599 | 0.85 | 2396 |
| gameface-motion 0.1 | – | 0.371 (3) | 0.179 | 0.111 | 0.000 | 0.073 | 0.184 | 0.614 | 0.426 | – | 0.163 | 0.93 | 2875 |

### 500 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Anime.js + Typed OM | – | 0.823 (3) | 0.190 | 0.547 | 0.000 | 0.191 | 0.759 | 1.072 | 0.453 | – | 0.167 | 0.12 | 176 |
| rAF + Typed OM | – | 0.857 (3) | 0.184 | 0.589 | 0.000 | 0.190 | 0.838 | 0.902 | 0.274 | – | 0.002 | 0.10 | 68 |
| CSS keyframes | – | 0.914 (3) | 0.037 | 0.763 | 0.000 | 0.193 | 0.855 | 1.874 | 0.251 | – | 0.093 | 0.10 | 86 |
| gameface-motion 0.1 | – | 1.371 (3) | 0.707 | 0.563 | 0.000 | 0.194 | 0.658 | 1.772 | 1.169 | – | 0.204 | 2.62 | 10214 |
| Anime.js | – | 1.441 (3) | 0.763 | 0.564 | 0.000 | 0.188 | 0.715 | 3.822 | 3.260 | – | 2.326 | 2.07 | 10663 |

## interrupt — interrupt halfway (reverse to start)

### 100 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CSS keyframes | – | 0.319 (3) | 0.030 | 0.195 | 0.000 | 0.134 | 0.212 | 1.098 | 0.170 | 0.200 | 0.106 | 0.10 | 90 |
| rAF + Typed OM | – | 0.330 (3) | 0.072 | 0.163 | 0.000 | 0.135 | 0.212 | 0.406 | 0.152 | 0.122 | 0.004 | 0.09 | 57 |
| Anime.js + Typed OM | – | 0.387 (3) | 0.080 | 0.171 | 0.000 | 0.132 | 0.205 | 0.555 | 0.334 | 0.150 | 0.268 | 0.10 | 172 |
| Anime.js | – | 0.395 (3) | 0.129 | 0.164 | 0.000 | 0.172 | 0.194 | 1.658 | 1.367 | 0.258 | 1.222 | 0.37 | 1181 |
| gameface-motion 0.1 | – | 0.493 (3) | 0.225 | 0.161 | 0.000 | 0.143 | 0.211 | 1.030 | 0.868 | 0.420 | 0.373 | 0.89 | 3033 |

### 500 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 1.120 (3) | 0.203 | 0.796 | 0.000 | 0.636 | 1.280 | 1.161 | 0.367 | 0.372 | 0.004 | 0.10 | 60 |
| Anime.js + Typed OM | – | 1.150 (3) | 0.223 | 0.816 | 0.000 | 0.611 | 1.136 | 1.498 | 0.684 | 0.421 | 0.358 | 0.10 | 166 |
| CSS keyframes | – | 1.183 (3) | 0.040 | 1.016 | 0.000 | 0.634 | 1.227 | 5.641 | 0.589 | 0.730 | 0.459 | 0.10 | 78 |
| Anime.js | – | 1.374 (3) | 0.455 | 0.790 | 0.000 | 0.647 | 1.463 | 6.789 | 5.921 | 0.925 | 5.644 | 0.92 | 5111 |
| gameface-motion 0.1 | – | 1.848 (3) | 0.937 | 0.802 | 0.000 | 0.625 | 0.972 | 3.101 | 2.292 | 1.868 | 0.543 | 3.06 | 9982 |

## multitrack — multiple tracks (move + rotate + scale)

### 100 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 0.255 (3) | 0.060 | 0.100 | 0.000 | 0.073 | 0.199 | 0.316 | 0.092 | – | 0.004 | 0.10 | 137 |
| CSS keyframes | – | 0.256 (3) | 0.029 | 0.139 | 0.000 | 0.074 | 0.222 | 0.912 | 0.144 | – | 0.075 | 0.09 | 83 |
| Anime.js + Typed OM | – | 0.283 (3) | 0.074 | 0.100 | 0.000 | 0.075 | 0.203 | 0.576 | 0.449 | – | 0.327 | 0.12 | 109 |
| gameface-motion 0.1 | – | 0.376 (3) | 0.180 | 0.104 | 0.000 | 0.077 | 0.215 | 0.883 | 0.737 | – | 0.412 | 1.05 | 3178 |
| Anime.js | – | 0.476 (3) | 0.285 | 0.119 | 0.000 | 0.072 | 0.205 | 4.780 | 4.660 | – | 4.336 | 0.92 | 3846 |

### 500 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 0.757 (3) | 0.144 | 0.512 | 0.000 | 0.201 | 0.805 | 0.781 | 0.227 | – | 0.004 | 0.10 | 62 |
| Anime.js + Typed OM | – | 0.760 (3) | 0.163 | 0.528 | 0.000 | 0.209 | 0.913 | 1.183 | 0.630 | – | 0.404 | 0.13 | 100 |
| CSS keyframes | – | 0.890 (3) | 0.037 | 0.752 | 0.000 | 0.198 | 0.843 | 4.499 | 0.693 | – | 0.306 | 0.09 | 96 |
| gameface-motion 0.1 | – | 1.342 (3) | 0.708 | 0.527 | 0.000 | 0.202 | 0.960 | 2.429 | 1.814 | – | 0.427 | 3.38 | 9798 |
| Anime.js | – | 2.012 (3) | 1.231 | 0.697 | 0.000 | 0.247 | 0.843 | 42.580 | 41.740 | – | 40.667 | 2.59 | 18367 |

## xform — transform + opacity

### 100 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 0.335 (3) | 0.073 | 0.171 | 0.000 | 0.142 | 0.212 | 0.365 | 0.119 | – | 0.004 | 0.10 | 140 |
| CSS keyframes | – | 0.346 (3) | 0.032 | 0.209 | 0.000 | 0.140 | 0.176 | 1.001 | 0.171 | – | 0.078 | 0.10 | 88 |
| Anime.js + Typed OM | – | 0.365 (3) | 0.086 | 0.190 | 0.000 | 0.147 | 0.211 | 0.584 | 0.355 | – | 0.202 | 0.09 | 168 |
| Anime.js | – | 0.402 (3) | 0.130 | 0.170 | 0.000 | 0.140 | 0.200 | 1.524 | 1.358 | – | 1.758 | 0.52 | 1079 |
| gameface-motion 0.1 | – | 0.487 (3) | 0.230 | 0.170 | 0.000 | 0.140 | 0.199 | 0.972 | 0.826 | – | 0.362 | 0.82 | 3022 |

### 500 elements

| candidate | main @32fps | main @65fps | script | worker | layout | paint | gpu | trigger main | trigger frame | interrupt frame | trigger JS | GC ms/s | alloc KB/s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rAF + Typed OM | – | 1.114 (3) | 0.204 | 0.802 | 0.000 | 0.629 | 0.982 | 1.207 | 0.347 | – | 0.004 | 0.10 | 64 |
| Anime.js + Typed OM | – | 1.149 (3) | 0.223 | 0.797 | 0.000 | 0.628 | 1.063 | 1.526 | 0.662 | – | 0.331 | 0.10 | 110 |
| CSS keyframes | – | 1.236 (3) | 0.039 | 1.061 | 0.000 | 0.639 | 1.557 | 5.875 | 0.772 | – | 0.331 | 0.09 | 76 |
| Anime.js | – | 1.389 (3) | 0.452 | 0.804 | 0.000 | 0.628 | 1.645 | 6.903 | 6.164 | – | 5.742 | 1.07 | 4662 |
| gameface-motion 0.1 | – | 1.888 (3) | 0.947 | 0.827 | 0.000 | 0.625 | 0.856 | 3.294 | 2.425 | – | 0.563 | 3.01 | 10077 |

## Library load (cold, static `<script>`)

| library | size kB | median ms | min | max |
|---|---|---|---|---|
| none | 0.0 | 0.03 | 0.02 | 0.07 |
| gsap | 71.2 | 6.45 | 5.75 | 6.68 |
| anime | 115.3 | 8.65 | 5.46 | 33.59 |

## Init (building N=100 tiles + adapter setup)

| candidate | init ms @100 |
|---|---|
| Anime.js | 7.50 |
| Anime.js + Typed OM | 0.49 |
| gameface-motion 0.1 | 0.31 |
| rAF + Typed OM | 0.15 |
| CSS keyframes | 0.05 |

