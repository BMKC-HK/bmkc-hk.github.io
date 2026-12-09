# 善意榜

為身邊善良的人留個名字。匿名提名、公開投票、只記錄善事。

線上網址：https://bmkc-hk.github.io/ （帳號 `BMKC-HK`，repo `bmkc-hk.github.io`）

## 功能

- **公開榜單**：按票數排序，前三名有金銀銅標記，可展開全文。
- **自由投稿**：姓名／稱呼、班別（可留空）、一件具體善事、相片（自動壓縮至 640px JPEG）。投稿即時公開。
- **投票**：每個裝置每則提名只能投一次（裝置碼存在本機，不含個人資料）。
- **要求移除**：任何卡片右上角「⋯」可提出下架申請，**必須附一張自拍照**（核對身份用），申請會排在管理台最前。
  - 自拍照存在獨立資料表 `removal_requests`，公開 API 讀不到，只有管理員經密碼驗證後才取得。
  - 管理台可按「自拍照」查看，按「已核對，刪除自拍」清除，或按「駁回」連同自拍照一併刪除並取消標記。
- **管理台**（隱藏入口）：連續點按左上角標誌 7 次，或到「我的」連點版本號 5 次。
  - 隱藏／公開、刪除、**直接修改他人發布的文字與相片**、直接修改票數、查看自拍照、駁回申請、匯出全部資料 JSON。
- **免責聲明**：首次開啟強制彈出，須停留 3 秒方可關閉；同意後記錄於本機，可在「我的」重新查看。條款列明內容由發布者自負，與管理員及創建者無關。
- 單一 HTML 檔為核心，無框架、無 CDN，可離線使用（service worker）。
- 網址加 `?local=1` 可強制本機示範模式（不讀寫雲端），用於測試。

## 管理密碼

- 雲端模式：存於 Supabase `board_secrets` 表（`k = 'admin_pass'`），本機副本在 `.adminpass.txt`（已 gitignore，不會上載）。
- 修改方法：Supabase SQL Editor 執行
  `update public.board_secrets set v = '新密碼' where k = 'admin_pass';`
- 本機示範模式：預設 `kindness2026`（`js/backend.js` 內 `LocalDB.adminAuth`）。

## 已接上的後台

- Supabase 專案：`gctfofsribrjewqcgqij`（Asia-Pacific，Free）
- 前端用 publishable key（可公開，受 RLS 保護）；`service_role` 從未出現在前端。
- 資料表：`entries`、`votes_log`、`board_secrets`。
- 資料庫密碼：`.dbpass.txt`（本機，已 gitignore）。如曾外洩，請在 Dashboard → Project Settings → Database → Reset database password 重設。


## 接上雲端（讓所有人看到同一份榜單）

1. 建立 Supabase 專案（免費）。
2. 在 SQL Editor 執行 `sql/setup.sql`（先把 `<ADMIN_PASSWORD>` 換成你的密碼）。
3. 把 Project URL 與 anon key 填入 `js/backend.js` 最上方的 `CONFIG`：

```js
const CONFIG = {
  url: 'https://xxxx.supabase.co',
  anon: 'eyJhbGciOi...',
};
```

4. 重新部署。未填寫時自動以「本機示範模式」運作，畫面會顯示提示。

## 資料表

`entries`（提名）、`votes_log`（每裝置每項一票）、`board_secrets`（管理密碼，anon 不可讀）。
所有寫入都經 REST RPC，anon 沒有 table 層寫入權限。
