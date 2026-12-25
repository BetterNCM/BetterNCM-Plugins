# 第三方来源与许可

本项目（`skyline-lyric/`）的**天际屏歌词渲染引擎**是以下作品的衍生作品：

- **MeloX** — <https://github.com/youshen2/MeloX>
- 作者：youshen2
- 许可：**GNU General Public License v3.0**

## 衍生关系

`renderer/` 下这几个文件逐段移植自 MeloX 的 SwiftUI 实现，保留原有符号名以便对照审计：

| 本仓库文件 | 来源 |
| --- | --- |
| `renderer/deterministic-random.js` | `DeterministicRandom.swift` |
| `renderer/ambient-field.js` | `SkylineAmbientLyricsView.swift` |
| `renderer/central-lyrics.js` | `SkylineCentralLyricsView.swift` |
| `renderer/skyline.js` | `SkylineLyricsView.swift` |
| `renderer/timing.js` | 上述文件里散落的 `Animation` 值，集中成 SwiftUI → CSS 的映射表 |

`renderer/lyric-format.js`、`renderer/accent.js`、`renderer/host-bridge.js` 以及
`overlay/` 下的宿主程序为本项目原创，同样以 GPL-3.0 发布。

## 许可

依 GPL-3.0 第 5 条，本衍生作品整体以 **GPL-3.0** 发布，全文见 `LICENSE`。
分发本项目的二进制或源码时，必须一并提供完整源码并保留本声明。
