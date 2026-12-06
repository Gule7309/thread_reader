# Threads Collector

本機優先的 Chrome / Edge 擴充功能，將自己有權查看的 Threads 已儲存貼文整理成 JSON，供 ChatGPT / Metis 閱讀。不使用非公開 Threads API，不讀取 Cookie、不要求密碼。預設不上傳；可選擇授權 Google Drive 同步，設定與限制見 [DRIVE_SETUP.md](DRIVE_SETUP.md)。

## 安裝（Windows / macOS / Linux）

1. 下載或 clone 此 repo；若下載 ZIP，先完整解壓縮。
2. Chrome 開啟 `chrome://extensions`（Edge 使用 `edge://extensions`）。
3. 開啟「開發人員模式」→「載入未封裝項目」→ 選擇 `extension/` 資料夾（內有 `manifest.json`）。
4. 開啟並登入 `https://www.threads.com/saved`，重新整理該頁面。
5. 點擴充功能圖示 →「從頭掃描兩次」。維持分頁開啟，最好放在前景，避免瀏覽器背景節流。掃描中不要手動滑動。
6. 看到「兩次掃描相符」或停止後，按「匯出 JSON」。將檔案上傳 ChatGPT，即可分析；不需上傳到 GitHub。

## 目前實作

- 從已儲存頁面 DOM 讀取目前載入的貼文，以 canonical post ID 去重。
- 每一步捲動約 45% 視窗高度，透過 MutationObserver 與定時快照擷取新載入內容；每批等待本機儲存成功才繼續。
- 從頁首掃到推定底部，重複完整掃描一次。比較兩次觀察到的 ID 集合，記錄差異與結束原因。只有兩次均達推定底部、無模糊列、非空且集合一致才標為 `consistent-observations`。
- 逐批保存於 `chrome.storage.local`；停止、分頁關閉或重新掃描時不刪除已收集紀錄。重新開始會從頭掃描、去重，而非復原精確捲動位置。
- JSON 匯出包含 `posts`、`reports`（最近 30 次）、`lastProgress`。每篇含 `id`、`author`、`url`、`dateLabel`、`rawText`、`textCandidates`、`mediaHints`、`extractionConfidence`、`firstSeenAt`、`lastSeenAt`。
- 只有使用者按下擴充功能時，才以 `activeTab` 與 `scripting` 注入指定分頁；執行前及掃描中均檢查精確的 `https://www.threads.com/saved` 路徑。沒有常駐網站權限。`storage` 與 `unlimitedStorage` 用於本機較大的收藏資料；不使用同步儲存。
- 同來源跨分頁鎖避免同時寫入。每步最多約 45% 視窗高度、至少等待 1.8 秒；底部位置、高度及 ID 數穩定至少 12 秒且無載入指示，才記錄為推定底部。每輪最多 5,000 步。

## 重要限制

- **v0.1 為尚未在真實帳號端到端測試的 MVP。** Threads 的 DOM 可能改版；引用貼文、僅有圖片的貼文、截斷文字、慢速載入等可能造成漏抓或內容不完整。
- 「兩次相符」不是官方完整性證明；Threads 並未提供可用的官方收藏總數，本工具只能比較觀察結果與推定底部。請核對第一篇、最後一篇、隨機抽樣及兩輪差異。
- `rawText` 可能包含 UI 文字；`textCandidates` 為候選文字，不保證純貼文全文。`dateLabel` 是頁面顯示的日期，不一定是儲存日期。圖片與影片只存提示，不下載或解析。
- 不會自動展開「顯示更多」、點開留言或取得私人／已刪除貼文。若帖子有多個引用連結，可能擷取失敗。
- 目前辨識 `article`、`role=article` 與 `data-pressable-container=true` 列。引用必須可由巢狀列／blockquote 辨識；若多個日期連結無法確定主貼文，會略過並標記該輪不完整。未辨識的 DOM 不會猜測貼文歸屬。這些結構尚未由真實 Threads 帳號確認。
- 不會自動撤銷收藏，也不會刪除之前已保存但後來取消收藏的貼文；本機資料為歷史觀察集合。
- 掃描中關閉分頁可能使最後尚未寫入的一批遺失，重新掃描可以補回。長期同步及 Drive 整合尚未完成。
- 本機資料未加密，瀏覽器設定檔及匯出 JSON 的持有人可讀取。共用瀏覽器或切換帳號時，歷史資料仍為聯集；請使用專用設定檔。移除擴充功能可清除本機封存，先確認是否需要保留匯出。
- 僅在自己登入且獲准查看的收藏頁面使用；遵守 Threads 使用條款與合理速率，發現平台限制即停止。不要分享私密貼文或第三方個人資料。

## 測試

```sh
npm ci
npx playwright install chromium
npm run check
npm test
```

擴充功能不需要第三方套件；開發測試使用 Playwright。已在隔離 Chromium 執行 MV3 載入、JSON 匯出、合成虛擬化 DOM、非同步載入、停止及儲存失敗測試；這不代表真實帳號驗收。重現方式及人工清單見 [TESTING.md](TESTING.md)。

匯出 schema v1 含 `posts` 陣列、最近 30 份 `reports`、`lastProgress` 及 `coverageProven: false`。每輪有 `ids`、`steps`、`uncertainRows`、`bottomEvidence`、`reason`；兩輪比對包含 `missingFromFirst`／`missingFromSecond`，歷史貼文總數與當輪數量分開看。只要停止、中斷、空集合、模糊列或未知底部，結果都是 `incomplete`。突然關頁的最新 checkpoint 保留 `running: true`，popup 會提示中斷，下次開始將其記為中斷報告。

## Roadmap

- [x] 本機 Manifest V3 擷取、ID 去重、兩輪覆蓋檢查、JSON 匯出
- [ ] 真實 Threads 帳號驗收、穩定 DOM 定位、慢速載入與引用貼文測試
- [ ] 匯出前篩選／移除敏感貼文、資料庫清理功能
- [ ] 精確斷點續傳與增量模式（新收藏 + 定期完整對帳）
- [ ] Google Drive 自願同步（僅在使用者明確授權後實作）
- [ ] Metis 分類、研究／求職／創業行動建議與增量分析

不把私人收藏、登入憑證或匯出資料提交到 GitHub。
