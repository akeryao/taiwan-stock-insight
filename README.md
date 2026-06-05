# 台股前瞻洞察儀表板

輸入台股名稱或代碼，即可透過 FinMind API 產出：

- KD 指標
- RSI 14
- MA5 / MA20
- 最近 60 個交易日線性趨勢線
- 未來投資標的前瞻洞察
- 可複製與下載的 HTML 報告

## 架構

- `index.html`：靜態入口頁
- `src/app.js`：前端互動、技術指標計算、圖表與 HTML 報告生成
- `src/styles.css`：頁面視覺樣式
- `netlify/functions/stock.js`：Netlify Function，代理 FinMind API 並保護 token
- `netlify.toml`：Netlify 部署設定與 `/api/stock` redirect

## FinMind Token 設定

請不要把 FinMind token 寫進前端 JS 或提交到 Git。

本機開發可建立 `.env`：

```bash
FINMIND_TOKEN=你的_FinMind_Token
```

Netlify 部署後，請到：

```text
Site configuration -> Environment variables
```

新增：

```text
FINMIND_TOKEN=你的_FinMind_Token
```

## 本機開發

若環境有 npm：

```bash
npm install
npm run dev
```

開啟 Netlify Dev 顯示的網址，通常是：

```text
http://localhost:8888
```

## 部署到 Netlify

### 方法一：Netlify 網頁介面

1. 將此資料夾推到 GitHub。
2. Netlify 選擇 `Add new site -> Import an existing project`。
3. Build settings 保持：
   - Build command：留空
   - Publish directory：`.`
   - Functions directory：`netlify/functions`
4. 設定環境變數 `FINMIND_TOKEN`。
5. Deploy。

### 方法二：Netlify CLI

若環境已有 npm 與 Netlify 登入狀態：

```bash
npm install
npx netlify login
npx netlify deploy --build
npx netlify deploy --build --prod
```

首次部署時依提示建立新 site 或連結既有 site。

## 注意事項

- 本工具是技術分析輔助，不構成投資建議。
- FinMind API 使用 `TaiwanStockInfo` 與 `TaiwanStockPrice` dataset。
- 指標計算在前端完成，資料抓取由 Netlify Function 完成。
