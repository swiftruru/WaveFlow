<!-- markdownlint-disable MD033 MD041 -->

<h1 align="center">WaveFlow 的非官方 fork</h1>

<p align="center">
  <a href="README.md">English</a> · <b>繁體中文</b>
</p>

> [!IMPORTANT]
> 這個倉庫是 [**InstaZDLL/WaveFlow**](https://github.com/InstaZDLL/WaveFlow) 的個人、非官方 fork。
> 它與 WaveFlow 專案沒有隸屬關係，也沒有獲得該專案的背書或支援。
>
> WaveFlow 由 [InstaZDLL](https://github.com/InstaZDLL) 創作並維護。這個 App、它的設計，以及這裡幾乎所有的程式碼，都是原作者與[專案貢獻者](https://github.com/InstaZDLL/WaveFlow/graphs/contributors)的成果。
>
> **想找這個 App？** 官方網站是 [waveflow.app](https://waveflow.app)，官方下載在[上游的 Releases 頁面](https://github.com/InstaZDLL/WaveFlow/releases/latest)。這個 fork 不提供任何安裝檔。

## 這個 fork 改了什麼

所有改動都和**桌面歌詞**視窗的外觀有關。預設值與上游相同：沒有動新設定之前，畫面不會有任何不同。

| 分支                                                                                          | 內容                                                                                         |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [`main`](https://github.com/swiftruru/WaveFlow/tree/main)                                     | 上游 `main` 的鏡像，沒有任何改動。                                                           |
| [`feat/lyrics-text-style`](https://github.com/swiftruru/WaveFlow/tree/feat/lyrics-text-style) | 字重、字距、行距；描邊顏色；第二行的大小與透明度；已唱部分的柔邊；可以儲存整套外觀的樣式組。 |
| [`feat/lyrics-fonts`](https://github.com/swiftruru/WaveFlow/tree/feat/lyrics-fonts)           | 疊在上一個分支之上：從電腦已安裝的字型中選擇字型，選單依文字系統分類，並有即時預覽。         |
| `fork-main`（目前這個分支）                                                                   | 以上兩個功能分支，加上這份說明。                                                             |

功能分支從上游的 `main` 切出，並會不定期 rebase 到上游最新版，因此它們的歷史可能被改寫。

## 畫面截圖

<p align="center">
  <img src="docs/fork/desktop-lyrics-window.jpg" width="730" alt="桌面歌詞視窗：一行圓體中文歌詞，前幾個字隨著演唱填上顏色，下方是一行英文" />
  <br />
  <sub>桌面歌詞視窗，使用電腦上安裝的圓體中文字型</sub>
</p>

<p align="center">
  <img src="docs/fork/desktop-lyrics-settings.jpg" width="800" alt="桌面歌詞的設定：文字預覽、樣式組、字型，以及大小、字重、字距、行距與描邊的滑桿" />
  <br />
  <sub>設定畫面：即時預覽、樣式組，以及新增的字重、間距與描邊設定</sub>
</p>

<p align="center">
  <img src="docs/fork/font-picker.jpg" width="800" alt="字型選單：建議、中文、日文、韓文、英文與全部的分頁，每個字型家族用自己的字型顯示範例，旁邊是兩行歌詞的預覽" />
  <br />
  <sub>字型選單：依文字系統分類，每個字型都有範例字，旁邊即時預覽歌詞</sub>
</p>

圖中的歌詞是這個 fork 作者自己的創作。截圖取自英文介面；App 本身有繁體中文介面。

## 目前狀態

- 仍在開發中，自 2026 年 12 月開始，只在 macOS（Apple Silicon）上測試過。Windows 與 Linux 沒有測試。
- 這些改動都沒有經過 WaveFlow 專案的審查或接受。改動刻意拆成小塊，方便分段提供給上游；其中是否有適合放進 WaveFlow 的部分，由原作者決定。

## 問題該回報到哪裡

- **官方 WaveFlow 的問題**：請先確認在官方發行版上也會發生，再回報到[上游的 issue 區](https://github.com/InstaZDLL/WaveFlow/issues)。
- **只在這個 fork 的改動中才出現的問題**：這不是 WaveFlow 專案的責任，不應回報給上游。這個 fork 沒有開啟 Issues，可以透過作者的 [GitHub 個人頁面](https://github.com/swiftruru)聯絡。

## 授權與致謝

- WaveFlow 的著作權屬於 InstaZDLL（Copyright (C) 2026 InstaZDLL），以 [GNU 通用公共授權條款第 3 版（GPL-3.0-only）](LICENSE)授權。這個 fork 以相同的授權條款散布，並保留上游所有的著作權與授權聲明。
- 上表各分支的改動由 RuRu（[@swiftruru](https://github.com/swiftruru)）自 2026 年 12 月起撰寫，同樣以 GPL-3.0-only 提供。執行 `git log upstream/main..` 可以看到與上游的確切差異。
- 第三方聲明沿用上游的 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **商標**：WaveFlow 的標誌是 InstaZDLL 的商標，上游 README 的[商標說明](README.md#trademark)在這裡同樣適用。標誌只出現在上游自己的 README 內容中，用途是指稱 WaveFlow。從這個 fork 建置的版本必須使用自己的圖示，也不得讓人以為是官方版本。

## 關於 WaveFlow 本身

WaveFlow 是一款本機音樂播放器，支援 Windows、macOS 與 Linux。完整的功能介紹、安裝方式與文件，請看原專案的說明：

- [README（英文）](README.md#why-waveflow)，上游原文，未經修改
- [README（简体中文）](README.zh-CN.md)，上游提供的翻譯，未經修改
- [上游倉庫](https://github.com/InstaZDLL/WaveFlow)

這兩份文件中的「本倉庫」指的是 [InstaZDLL/WaveFlow](https://github.com/InstaZDLL/WaveFlow)；其中的下載連結、徽章、發行流程與社群連結都屬於上游專案。
