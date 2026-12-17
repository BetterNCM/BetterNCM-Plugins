# Third-party code and references

MiniLyrics is distributed under GPL-3.0-or-later; see LICENSE.

## Dependencies and reviewed references

- InfLink-rs: historical reference for song metadata, playback state, timeline and controls; no runtime dependency since 0.7.0. The 0.7.8 player initialization order also references InfLink V3.
- RefinedNowPlayingNext: https://github.com/SUlTlUS/refined-now-playing-netease-next — historical lyric provider through 0.8.3 and a reference for the NetEase lyric endpoint. MiniLyrics fetches and parses lyrics independently since 0.8.4. The measured lyric groups, 200 ms layout lookahead, 50 ms stagger, 500 ms position transitions, four motion curves and float-word timing from 0.5.0 were adapted from the installed RNPNext implementation (3.0.2+locallyrics.2).
- RefinedNowPlayingNext 3.0.2+locallyrics.2 also informed the cloud lyric endpoint, its query parameters, and string-valued lyric fields in 0.8.13.
- LyricBarNext: https://github.com/GlassesMita/LyricBarNext — original project reference and earlier bridge/store-discovery research; no runtime dependency in 0.3.0.
- Taskbar-Lyrics: https://github.com/BetterNCM/BetterNCM-Plugins/tree/master/plugins-data/Taskbar-Lyrics — plugin/external-native-process structure and BetterNCM app.exec usage. No binary reused.

MiniLyrics does not claim complete visual equivalence with RefinedNowPlayingNext. Direct2D, DirectWrite, WIC and WinHTTP are Windows system components.

0.6.6 ports the RNPNext seek-position transition rules (500 ms transform duration, direction-aware 50 ms stagger and the existing timing curves) to native lyric flights. Full-track geometry is lightweight; native text layouts remain virtualized around the viewport. The source reference is src/lyrics.js and src/lyrics.scss at revision 167bffe62b57bd276fc6aa34237c4a197f56fa7d.

0.6.2 adapts RNPNext's Interlude component and CSS: integer thirds of the interlude duration, per-dot opacity/scale, the two-second group breath, and delayed entrance/exit fades. Reference revision: 167bffe62b57bd276fc6aa34237c4a197f56fa7d, src/lyrics.js and src/lyrics.scss. RNP's isInterlude marker is preserved by the bridge. MiniLyrics retains its compact lyric layout and uses native Direct2D circles at the selected 30/60 FPS.

## Windows scheduling references

- https://learn.microsoft.com/en-us/windows/win32/api/synchapi/nf-synchapi-createwaitabletimerexw
- https://learn.microsoft.com/en-us/windows/win32/api/d2d1/ne-d2d1-d2d1_present_options

## 0.6.0 background visual reference

RNPNext background.js/background.scss informed the cover-based fluid visual direction. MiniLyrics implements its own native warped color fields and cached Direct2D bitmap rendering; it does not embed RNP's DOM/CSS/SVG fluid renderer or a physical fluid solver.
