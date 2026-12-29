# 睿思電子簽約工具 V2.0（測試分支）

本目錄是跨年度簽約引擎。115 年度舊站仍由主分支保留。本分支使用虛擬資料；正式個別契約、薪資、簽名、公司印章與授權資料需留在公司受控位置。

## 舊版與新版

| 功能 | 115 舊版 | V2.0 |
|---|---|---|
| 契約內容 | 前端固定年度、文字與欄位，重新生成 PDF | 原始核定 PDF 和年度紀錄分離，簽名僅套印指定位置 |
| 個別授權 | 網頁共用 | 256-bit 專屬網址＋另行驗證碼、有效期限、撤銷、錯誤嘗試限制 |
| 薪資 | 前端欄位 | 固定在個人 PDF，無薪資輸入 API |
| 簽署 | 手寫簽名、預覽 | 主文及附表兩處各套印簽名和台灣實際簽署日期，送件前可下載後端製作的 PDF |
| 回傳 | 前端 no-cors 回傳 | 後端先驗證授權／版本／PDF 雜湊，再取得私有儲存讀回驗證及回執 |
| 重複／失敗 | 無法可靠確認儲存結果 | 固定預覽雜湊、序列化送件、Drive 預配檔案 ID、部分失敗可回復 |
| 續用 | 改寫年度頁面 | 換年度資料、PDF、簽署座標與版本即可，核心獨立 |

## 本機虛擬測試

需要 Node.js、pdf-lib 1.17.1、Python 3 與 PyMuPDF（fitz）。測試另需 Playwright、PNGJS，以及可啟動的 Chromium 或 Chrome。

```powershell
npm install
python -m pip install pymupdf
npm run demo
npm start
```

1. 開啟 `runtime/private/TEST-116-A.json`，取得專屬本機網址與驗證碼。輸入碼後確認契約、手寫簽名、預覽並送件。
2. `node admin.js status` 查看年度、契約版本、進度及已簽 PDF 路徑。私有年度目錄有簽署 PDF、證據 JSON 及預覽件。
3. `node admin.js revoke TEST-116-B` 撤銷該虛擬人員授權。新的測試可指定新的 RISIGN_ROOT 受控目錄再執行 demo，避免覆寫歷史。
4. `npm test` 執行本機 PDF、授權、完整性、重試、重複送件及手機尺寸測試；`npm run build:gas`、`npm run test:gas` 另外驗證 Apps Script 編譯套件及 Google 服務模擬。

本機網址僅在本機服務執行時可用。LOCAL_TEST 回執代表本機實際儲存及讀回，不表示 Google 自動回傳已完成。實際 LINE 手機內建瀏覽器須使用獨立雲端測試網址驗收。

## Apps Script 測試部署

- 使用獨立的測試 Apps Script 專案。舊站和既有 Drive 正式資料無須變更。
- 執行 `npm run build:gas`。在 `gas-build` 取得 `Core.gs`、`Mark.gs`、`Adapter.gs`、`PdfLib.gs`、`index.html`、`appsscript.json`、`TestSeed.gs`。固定版本的 PDF-lib 包在後端，不從第三方網站執行程式。請保留 THIRD_PARTY.txt。
- 清單啟用 Drive API v3，OAuth 限制為 `drive.file` 與 `script.external_request`。後者只用固定 Google Drive API 網址下載檔案內容驗證 SHA-256。由專案擁有者在核准後授權，無須取得所有 Drive 檔案權限。
- 測試專案 Script Properties 預設 TEST 模式。以擁有者在編輯器暫時執行 `seedRecords_()` 的方式建立 116、117 私有年度資料夾、原稿及預覽。若編輯器無法直接選取下劃線函式，可暫建公開名稱的 editor-only wrapper，初始化後必須移除 wrapper、儲存並讀回，才可部署測試 Web App。
- 僅將測試 Web App 以部署者身分執行、允許匿名進入空白驗證頁。頁面沒有任何人員或契約內容，必須提交有效授權才由後端載入資料。登入與送件使用 google.script.run 的成功／失敗回呼。
- 用本機 private JSON 裡的虛擬 token 與驗證碼，將網址起首換成測試 Web App /exec URL（保留 #token=...）。測試錯誤碼、異人 token、到期、撤銷、兩處簽署、失敗重送、同件重複送件。收到 GOOGLE_DRIVE_TEST 回執後，用實際 Drive 私有檔案 ID 與 SHA-256 查核 PDF／證據。
- 函式庫與大量測試資料在 Apps Script 編輯器可能需分段匯入，或使用公司已授權的 Apps Script 專案部署工具。授權範圍不得擴大至全 Drive。雲端服務成功回執必須實跑後才能認定通過。

## 年度更新 SOP（正式啟用須另行核准）

1. 公司完成年資、聘僱及薪資確認，再以每人核定、含主文與附件的單一 PDF 作為原始文件。任何未確認紀錄先暫緩。PDF 雜湊應保存，避免後續換檔。
2. 以不同的隨機授權 token 及獨立 12 位驗證碼配對每人，連結放 URL fragment。驗證碼經不同已核實通道提供。不要兩者同時貼在可轉傳的群組訊息或 GitHub。核對本人身分、授權送達、有效期間並留存行政紀錄。
3. 本機設定獨立的受控資料夾。不需變更核心或 HTML。以年度設定中的 year、version、id、name、pdf、expiresAt、slots 描述核定 PDF 與必要簽署格。簽署格以 PDF 點座標、左下角原點描述；使用兩個不同頁碼，每位老師的原始檔及版面須逐份核對。若日期有年、月、日三段欄位，使用 dateFields；若完整單欄則使用 date。日期依 Asia/Taipei 實際送件日。
4. 先於 TEST 模式新增虛擬年度及相同版面測試。正式部署獨立於測試專案，必須經使用者明確核准。核准後才以公司受控路徑設定 RISIGN_ROOT、RISIGN_MODE=PRODUCTION，準備個別 config，以 `node admin.js add <config.json>` 建立紀錄，再執行 build:gas。生成的 RecordSeed.gs 含私有資料，僅暫時進入受控正式 Apps Script 專案，初始化後移除原始種子內容。避免在 GitHub 及 GitHub Pages 存放文件、包含種子的輸出或明文授權。
5. 正式 Apps Script 專案單獨設 RISIGN_MODE=PRODUCTION，保留 drive.file，使用由 app 建立的年度私有資料夾。新增年度不改核心版本；重新匯入同一不可變紀錄會略過；有內容修改時撤銷舊 token，建立新紀錄 ID、新雜湊和版本。
6. 驗收後分別通知老師；授權頁用手寫簽名及明確電子簽署同意。確認老師端實際送件回執。每次已儲存的 PDF 與 evidence JSON 均有雜湊、日期、時間、來源與簽署版本、授權方式。這些是電子簽署流程之證據，並非憑證機構提供的數位簽章。
7. 管理端在年度私有 Drive 資料夾下載 signed.pdf、evidence.json，或由擁有者在未公開的編輯器執行 status_() 匯出／查進度。公司人工核對並用印至公司欄、另存完整雙方簽署副本，再透過已核實個別通道回傳並記錄日期。未確認聘僱資料時暫緩。撤銷由擁有者執行 revoke_(recordId)，仍保留歷史檔案及證據。同樣使用暫時 editor-only wrapper 時，必須於對外使用前移除或停止該版本，避免把維護函式暴露給簽署端。

### 設定欄位（虛擬示意）

```json
{
  "synthetic": true,
  "year": 117,
  "id": "TEST-117-D",
  "name": "TEST Teacher D",
  "version": "TEST-V117",
  "pdf": "D:/company-controlled/mock.pdf",
  "expiresAt": "2028-01-10T08:00:00+08:00",
  "slots": [
    {"page":4,"pageSize":[595.32,841.92],"signature":[340,320,110,30],"date":[410,287,90,14]},
    {"page":5,"pageSize":[595.32,841.92],"signature":[340,286,110,30],"dateFields":[[410,253,20,14],[440,253,20,14],[470,253,20,14]]}
  ]
}
```

## 116 上線前檢查

- [ ] 實際獨立 Apps Script Web App 從手寫簽名到私有 Drive 確認兩份檔案及雜湊，並驗證失敗重試、併發、重複送件。
- [ ] Android/iOS 實際 LINE 內建瀏覽器逐項驗收，尤其 PDF 開啟、觸控簽名及錯誤提示。
- [ ] 測試無匿名檔案權限、資料不得跨人員；舊版正式入口和歷史未受影響。
- [ ] 確認正式 V1.7.1 個別文件、適用日、實際可簽約人員與兩處座標；未確認者不開放。
- [ ] 另獲正式資料匯入、正式部署及通知核准。
- [ ] 驗收每份簽署 PDF 與證據、雙方簽署副本及公司用印/回傳作業。

## 維護限制

本機測試與 GAS 模擬已驗證核心流程。正式上線前仍需在 Google 真實執行環境及實體 LINE 裝置完成驗收。應觀察 Apps Script／Drive 配額、PDF 大小、執行時間及預覽檔案累積情形。預覽檔案保留於私有年度目錄，交件與備份完成後由公司依保存規則整理。若送件已部分成功但授權到期或被撤銷，由公司依原預覽雜湊與證據查核恢復，避免重簽與重複文件。
