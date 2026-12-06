# Google Drive 同步設定

預設關閉。開啟後，已寫入本機的完整封存（包括私人文字、作者、連結與報告）會傳送至你授權的 Google Drive；不會上傳 GitHub，不會建立公開分享權限。本機副本與手動 JSON 匯出仍可使用。

## 設定 Google OAuth（需本人完成）

1. 在 Google Cloud 專案啟用 Google Drive API，設定 OAuth 同意畫面；個人測試時把自己的 Google 帳號加入測試使用者。
2. 在 Chrome 擴充功能頁查看此擴充功能 ID。建立 **Chrome Extension** 類型的 OAuth 用戶端，指定該 ID。僅要求 `https://www.googleapis.com/auth/drive.file`。
3. 在專案根目錄執行 `node scripts/configure-drive.cjs YOUR_CLIENT_ID.apps.googleusercontent.com`（以完整真實用戶端 ID 取代）。這會修改本機 manifest 的 oauth2 設定。不要提供 client secret、密碼或 token，也不要提交個人設定至 GitHub。
4. 在 Chrome 重新載入擴充功能並重新整理收藏頁。點「授權並啟用同步」，在 Google 畫面自行確認帳號及授權；這會允許向 Google 傳送封存。
5. 完成一次本機掃描，點「立即同步」，確認最後成功時間。Drive 根目錄應出現 `Threads 收藏封存.json`。私下確認內容與本機一致。

## 行為與限制

- 本機資料變更後約一分鐘合併上傳，失敗每五分鐘重試；瀏覽器必須運作，背景計時可能延後。授權過期需點「立即同步」重新授權，背景不彈登入畫面。
- 同一雲端檔案持續更新，以預先保存的檔案 ID 防止重試建立重複檔。若已建立的檔案無法存取或被移至垃圾桶，會停止同步並提示處理。
- 停用後停止後續上傳，已送出的請求可能完成。停用不刪除本機／雲端資料，也不撤銷 Google 授權；可在 Google 帳號的第三方連線設定撤銷。
- 目前簡易上傳上限 5 MB；超過會保留本機並提示，不截斷資料。大型檔案的續傳尚未實作。
- 開啟同步且收藏頁已授權注入時，每分鐘保存目前渲染的新內容，不自動捲動。**不是在任意 Threads 分頁按收藏就能即時得知**；需要收藏頁載入該貼文。重新整理後需再次點擴充功能授權當前頁面；歷史完整擷取仍需手動兩輪掃描。
- ChatGPT／Metis 必須各自連接同一個 Drive 帳號並選取該 JSON；能否索引／自動重新讀取取決於各產品，不會由本工具自動設定。必要時從 Drive 下載後手動匯入。
- 切換 Google 或 Threads 帳號前先停用，使用獨立 Chrome 設定檔避免混合不同帳號的歷史集合。
- 新版兩輪掃描會在第一輪結束後自動重載同一收藏頁，以避開僅能向前載入的虛擬清單。真實帳號驗收結果與資料應只保留於私人工作環境，不放進公開文件。

參考：[Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity)、[Drive 最小權限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Drive 上傳](https://developers.google.com/workspace/drive/api/guides/manage-uploads)。
