# 測試與驗收

## 自動測試

開發測試需要 Node.js 22+，擴充功能執行時不需要 Node.js 或第三方套件。

```sh
npm ci
npx playwright install chromium
npm run check
npm test
```

Linux CI 使用 `npx playwright install --with-deps chromium`。Playwright 的 Chromium 與使用者瀏覽器設定檔隔離，沒有登入任何真實帳號。擴充功能測試以原始 production manifest 載入，透過瀏覽器的擴充功能資訊確認已啟用且無 manifest 錯誤，並開啟 popup 驗證本機儲存及 JSON 下載。測試方式依 [Playwright extension 文件](https://playwright.dev/docs/chrome-extensions)。

測試涵蓋：

- canonical URL、錯誤網域、非 HTTPS、media 連結、確切授權路徑。
- 合併長文字、候選內容、媒體提示、首次觀察時間與不確定標記。
- 兩輪差異的方向、空集合、未完成、未知底部與不得宣稱完整率。
- 捲動引擎的停止、平台錯誤、一直載入、步數上限與儲存失敗。
- 真實瀏覽器 DOM 中的重複連結、引用內容、截斷文字、模糊歸屬。
- 21 篇合成貼文、畫面僅 3 列、重複回收 DOM、非同步延遲載入及兩輪 ID 比對。
- production content adapter 的內層捲動容器、MutationObserver、批次儲存、停止、保留舊資料、中斷報告及寫入失敗。

content adapter 測試在攔截且完全由本機合成 HTML 回覆的 `https://www.threads.com/saved` 執行，使用記憶體 Chrome API 替身及縮短的等待時間。它沒有連到 Threads，也不等同真實帳號驗收。production 等待參數為每步 1.8 秒、底部穩定至少 12 秒；合成測試會縮短等待以測試狀態轉移。

## 真實帳號人工驗收（尚未執行）

僅在自己的獲授權帳號操作。不要將內容、匯出、帳號截圖或憑證附在公開 Issue／PR。

1. 安裝 `extension/`，開啟已登入的收藏頁面。記下已知第一篇、中間數篇、最後一篇的 ID，私下保存對照。
2. 點「從頭掃描兩次」，確認從頁首開始；觀察實際捲動區域每步有重疊，收藏不被取消、留言不被點開。
3. 保持分頁前景，核對歷史數量持續增加。確認兩輪報告的個別數量、ID 差異、`bottomEvidence`、結束原因。
4. 匯出後私下核對已知首／中／末篇及至少 10 篇抽樣；檢查文字、作者、日期、引用排除、圖片／影片提示及截斷標記。日期為頁面日期，不是收藏時間。
5. 測試慢速網路與延後載入。載入指示存在時不能結束；若延遲超過底部等待，結果仍僅為推定，應重掃核對。若看到限制訊息，確認停止，不重試施壓。
6. 掃描中按停止，確認報告 incomplete 且仍可匯出；重新開始保留舊資料並從頭掃描。
7. 掃描中重新整理／關閉分頁，再開啟 popup，確認顯示中斷，從頭重掃後保留中斷報告、補回未寫入批次。不要期待精確斷點續傳。
8. 測試同時在兩個收藏分頁開始，第二分頁應提示另一分頁掃描中。切換至非收藏路徑應停止。
9. DevTools 檢查擴充功能不使用 Cookie、憑證、storage.sync 或網路上傳。Threads 頁面本身載入內容的流量不由本工具新增 API 控制。
10. 在 Chrome 與 Edge 各自載入測試；查看擴充功能錯誤頁。不分享私人匯出。本機資料可由移除擴充功能清除。

若 DOM 沒有可辨識列、歸屬模糊、空集合或底部不確定，應回報 incomplete；不得把「沒有抓到」解讀為沒有收藏。記錄匿名化的結構問題即可，不要提供實際私人 DOM。
