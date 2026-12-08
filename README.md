# 善意榜

為身邊善良的人留個名字。匿名提名、公開投票、只記錄善事。

## 功能

- **公開榜單**：按票數排序，前三名有金銀銅標記，可展開全文。
- **自由投稿**：姓名／稱呼、班別（可留空）、一件具體善事、相片（自動壓縮至 640px JPEG）。投稿即時公開。
- **投票**：每個裝置每則提名只能投一次（裝置碼存在本機，不含個人資料）。
- **要求移除**：任何卡片右上角「⋯」可提出下架申請，申請會排在管理台最前。
- **管理台**（隱藏入口）：連續點按左上角標誌 7 次，或到「我的」連點版本號 5 次。
  - 隱藏／公開、刪除、直接修改票數、匯出全部資料 JSON。
- 單一 HTML 檔為核心，無框架、無 CDN，可離線使用（service worker）。

## 管理密碼

- 示範（本機）模式預設：`kindness2026`（可在 `js/backend.js` 的 `LocalDB.adminAuth` 修改）
- 雲端模式：設定於 `sql/setup.sql` 的 `board_secrets` 表。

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
