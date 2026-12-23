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

所有改動都和歌詞的文字外觀有關：字型、大小、字重、間距與顏色。一開始只做**桌面歌詞**視窗，現在也涵蓋全螢幕歌詞、側欄與迷你播放器。預設值與上游相同：沒有動新設定之前，畫面不會有任何不同。

| 分支                                                                                          | 內容                                                                                                                             |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [`main`](https://github.com/swiftruru/WaveFlow/tree/main)                                     | 上游 `main` 的鏡像，沒有任何改動。                                                                                               |
| [`feat/lyrics-text-style`](https://github.com/swiftruru/WaveFlow/tree/feat/lyrics-text-style) | 桌面歌詞：字重、字距、行距；描邊顏色；第二行的大小與透明度；已唱部分的柔邊；可以儲存整套外觀的樣式組。                           |
| [`feat/lyrics-fonts`](https://github.com/swiftruru/WaveFlow/tree/feat/lyrics-fonts)           | 疊在上一個分支之上：從電腦已安裝的字型中選擇字型，選單依文字系統分類，並有即時預覽。                                             |
| [`feat/lyrics-surfaces`](https://github.com/swiftruru/WaveFlow/tree/feat/lyrics-surfaces)     | 疊在上一個分支之上：全螢幕歌詞、側欄與迷你播放器各自保存一組字型、大小、字重、間距與兩個顏色，在設定頁的同一張卡片裡以分頁切換。 |
| `fork-main`（目前這個分支）                                                                   | 以上三個功能分支，加上這份說明。                                                                                                 |

功能分支從上游的 `main` 切出，並會不定期 rebase 到上游最新版，因此它們的歷史可能被改寫。

## 畫面截圖

<p align="center">
  <img src="docs/fork/desktop-lyrics.gif" width="730" alt="桌面歌詞視窗：一行圓體中文歌詞隨著演唱逐字填上顏色，接著是一行英文逐字填色" />
  <br />
  <sub>桌面歌詞視窗，使用電腦上安裝的圓體中文字型</sub>
</p>

<p align="center">
  <img src="docs/fork/font-picker.gif" width="800" alt="字型選單：從設定預覽下方的字型列開啟，搜尋 round 並點選兩個英文圓體字型，歌詞預覽跟著變化；關閉後，字型列顯示選好的字型與它的字重；再次開啟並切到中文分頁，用名稱搜尋字型並選用" />
  <br />
  <sub>選擇字型：依文字系統分類、可用名稱搜尋，歌詞預覽會跟著選取的字型變化。選好的字型會顯示在設定預覽下方的字型列，並列出它的字重</sub>
</p>

<p align="center">
  <img src="docs/fork/font-samples.gif" width="800" alt="字型選單依序停在中文、英文、日文、韓文字型上：預覽的歌詞與字重樣本都用該字型所屬的文字繪製，中文是「永」、英文是 Aa、日文是「あ」、韓文是「가」" />
  <br />
  <sub>每個字型都用它所屬的文字來預覽，它有的每個字重也各自畫出來</sub>
</p>

<p align="center">
  <img src="docs/fork/presets.gif" width="800" alt="桌面歌詞的設定：點選三個樣式組，預覽的顏色、字重與間距隨之改變，選好的字型維持不變；接著逐一調整字重、字距與描邊的滑桿，字型列上標示的字重會跟著滑桿移動" />
  <br />
  <sub>樣式組一鍵換掉外觀，並保留選好的字型；字重、字距與描邊可以再逐項調整</sub>
</p>

<p align="center">
  <img src="docs/fork/lyrics-text.gif" width="800" alt="設定頁的「歌詞文字」卡片，每個歌詞畫面一個分頁：在全螢幕分頁拉動大小滑桿，預覽的歌詞跟著放大；側欄分頁是另一種字型與顏色，預覽是窄窄的一欄；迷你播放器分頁的每個欄位都顯示 Default，設定大小後出現數值，按箭頭又回到 Default；桌面歌詞分頁則是桌面歌詞的設定" />
  <br />
  <sub>一張卡片，每個歌詞畫面一個分頁：各自保存字型、大小、字重、間距與顏色，維持「預設」的欄位沿用外觀主題的樣子</sub>
</p>

<p align="center">
  <img src="docs/fork/full-screen-lyrics.gif" width="574" alt="全螢幕歌詞使用圓體中文字型，已唱的部分是粉紅色：一行中文逐字填上顏色，接著是一行英文逐字填色" />
  <br />
  <sub>全螢幕歌詞套用自己的樣式：圓體字型，已唱與未唱各一個顏色</sub>
</p>

畫面中的歌詞是這個 fork 作者自己的創作。錄製時使用英文介面；App 本身有繁體中文介面。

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
