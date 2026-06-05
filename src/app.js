const form = document.querySelector("#stockForm");
const queryInput = document.querySelector("#stockQuery");
const daysInput = document.querySelector("#daysInput");
const statusCard = document.querySelector("#statusCard");
const dashboard = document.querySelector("#dashboard");
const stockTitle = document.querySelector("#stockTitle");
const metricGrid = document.querySelector("#metricGrid");
const overallRisk = document.querySelector("#overallRisk");
const blackSwanRoot = document.querySelector("#blackSwanRoot");
const insightsRoot = document.querySelector("#insights");
const reportFrame = document.querySelector("#reportFrame");
const copyHtmlButton = document.querySelector("#copyHtml");
const downloadHtmlButton = document.querySelector("#downloadHtml");

let charts = [];
let latestReportHtml = "";

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await loadStock(queryInput.value, getSelectedDays());
});

copyHtmlButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(latestReportHtml);
  setStatus("HTML 報告已複製到剪貼簿。", "ready");
});

downloadHtmlButton.addEventListener("click", () => {
  const blob = new Blob([latestReportHtml], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "taiwan-stock-insight.html";
  anchor.click();
  URL.revokeObjectURL(url);
});

loadStock(queryInput.value, getSelectedDays());

async function loadStock(query, selectedDays) {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    setStatus("請先輸入台股名稱或代碼。", "error");
    return;
  }

  setLoading(true);
  setStatus(`正在查詢「${trimmedQuery}」並計算近 ${selectedDays} 天技術指標...`, "loading");

  try {
    const response = await fetch(`/api/stock?query=${encodeURIComponent(trimmedQuery)}`);
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || "查詢失敗。");
    }

    if (payload.prices.length < 30) {
      throw new Error("可用日線資料不足，至少需要 30 筆交易日資料。");
    }

    const analysis = analyzeStock(payload, selectedDays);
    renderDashboard(analysis);
    setStatus(`已完成 ${analysis.stock.name}（${analysis.stock.id}）近 ${analysis.selectedDays} 天分析，共使用 ${analysis.rows.length} 筆日線資料。`, "ready");
  } catch (error) {
    const demoPayload = createDemoPayload(trimmedQuery);
    const analysis = analyzeStock(demoPayload, selectedDays);
    renderDashboard(analysis);
    setStatus(`目前沒有連上 FinMind API，先顯示示範資料與圖表。部署 Netlify 並設定 FINMIND_TOKEN 後會改用真實資料。`, "demo");
  } finally {
    setLoading(false);
  }
}

function analyzeStock(payload, selectedDays = 90) {
  const fullRows = payload.prices.map((row, index, allRows) => ({
    ...row,
    ma5: movingAverage(allRows, index, 5),
    ma20: movingAverage(allRows, index, 20),
    rsi14: rsi(allRows, index, 14),
    kd: stochasticKd(allRows, index, 9),
  }));
  const rows = fullRows.slice(-selectedDays);

  const closes = rows.map((row) => row.close);
  const recentWindow = rows.slice(-Math.min(60, rows.length));
  const trend = linearTrend(recentWindow.map((row) => row.close));
  const last = rows.at(-1);
  const previous = rows.at(-2);
  const monthAgo = rows.at(-21) || rows[0];
  const quarterAgo = rows.at(-61) || rows[0];
  const latestK = last.kd?.k ?? null;
  const latestD = last.kd?.d ?? null;
  const tomorrowForecast = forecastTomorrow(rows, trend);
  const trendLine = rows.map((row, index) => {
    const windowOffset = index - (rows.length - recentWindow.length);
    return windowOffset >= 0 ? trend.intercept + trend.slope * windowOffset : null;
  });
  const blackSwan = buildBlackSwanDashboard(rows);
  const insights = buildInsights({
    stock: payload.stock,
    last,
    previous,
    monthAgo,
    quarterAgo,
    trend,
    latestK,
    latestD,
  });

  return {
    ...payload,
    rows,
    selectedDays,
    labels: rows.map((row) => row.date),
    closes,
    trendLine,
    latest: {
      close: last.close,
      change1d: percentChange(last.close, previous.close),
      change1m: percentChange(last.close, monthAgo.close),
      change3m: percentChange(last.close, quarterAgo.close),
      ma5: last.ma5,
      ma20: last.ma20,
      rsi14: last.rsi14,
      k: latestK,
      d: latestD,
      trendSlope: trend.slope,
      tomorrowForecast,
    },
    blackSwan,
    insights,
  };
}

function createDemoPayload(query) {
  const seed = Array.from(query).reduce((sum, character) => sum + character.charCodeAt(0), 0) || 2330;
  const prices = [];
  const today = new Date();
  let close = 780 + (seed % 90);

  for (let index = 150; index >= 0; index -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - index);

    if (date.getDay() === 0 || date.getDay() === 6) continue;

    const wave = Math.sin((prices.length + seed % 17) / 7) * 8;
    const drift = (prices.length - 60) * 0.45;
    const shock = prices.length === 92 ? -28 : prices.length === 116 ? 34 : 0;
    const open = close + Math.sin(prices.length / 5) * 4 + shock * 0.35;
    close = Math.max(80, open + wave * 0.34 + drift * 0.025 + shock * 0.65);
    const high = Math.max(open, close) + 5 + Math.abs(Math.sin(prices.length)) * 6;
    const low = Math.min(open, close) - 5 - Math.abs(Math.cos(prices.length)) * 5;
    const volume = 18000000 + Math.round((Math.abs(wave) + 2) * 1300000) + (shock ? 12000000 : 0);

    prices.push({
      date: formatDate(date),
      stock_id: query.match(/^\d+$/) ? query : "2330",
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume,
      trading_money: Math.round(volume * close),
    });
  }

  return {
    stock: {
      id: query.match(/^\d+$/) ? query : "2330",
      name: query || "台積電",
      type: "demo",
      industry: "示範資料",
      market: "DEMO",
    },
    range: {
      startDate: prices[0]?.date,
      endDate: prices.at(-1)?.date,
    },
    prices,
  };
}

function renderDashboard(analysis) {
  dashboard.classList.remove("hidden");
  stockTitle.textContent = `${analysis.stock.name}（${analysis.stock.id}）`;
  metricGrid.innerHTML = buildMetrics(analysis)
    .map((metric) => `
      <article class="metric-card">
        <p class="metric-label">${metric.label}</p>
        <p class="metric-value">${metric.value}</p>
        <p class="metric-note">${metric.note}</p>
      </article>
    `)
    .join("");

  insightsRoot.innerHTML = `<ul class="insight-list">${analysis.insights.map((item) => `<li>${item}</li>`).join("")}</ul>`;
  renderBlackSwanDashboard(analysis.blackSwan);
  renderCharts(analysis);

  latestReportHtml = buildReportHtml(analysis);
  reportFrame.srcdoc = latestReportHtml;
}

function renderBlackSwanDashboard(blackSwan) {
  overallRisk.textContent = `整體：${blackSwan.overall.icon} ${blackSwan.overall.level}`;
  overallRisk.className = `overall-risk ${blackSwan.overall.level.toLowerCase()}`;
  blackSwanRoot.innerHTML = `
    <div class="black-swan-status-grid">
      ${blackSwan.dimensions.map((dimension) => `
        <article class="risk-tile ${dimension.level.toLowerCase()}">
          <div class="risk-tile-top">
            <span class="risk-icon">${dimension.icon}</span>
            <strong>${dimension.title}</strong>
          </div>
          <span class="risk-level">${dimension.level}</span>
          <p>${dimension.summary}</p>
        </article>
      `).join("")}
    </div>
    <div class="black-swan-detail-grid">
      ${blackSwan.dimensions.map((dimension) => `
        <section class="risk-detail">
          <span class="risk-icon">${dimension.icon}</span>
          <div>
            <h4>${dimension.name}</h4>
            <p>${dimension.description}</p>
            <p class="risk-data">${dimension.data}</p>
          </div>
        </section>
      `).join("")}
    </div>
    <div class="risk-summary">
      <strong>${blackSwan.overall.icon} 整體等級：取四維中最高者 → 整體：${blackSwan.overall.level}（${blackSwan.overall.label}）</strong>
      <p>${blackSwan.overall.note}</p>
    </div>
  `;
}

function renderCharts(analysis) {
  charts.forEach((chart) => chart.destroy());
  charts = [];

  if (typeof Chart === "undefined") {
    renderCanvasFallbackCharts(analysis);
    return;
  }

  const sharedOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { labels: { color: "#17201b", boxWidth: 14, font: { weight: "700" } } },
      tooltip: { backgroundColor: "#17201b", padding: 12 },
    },
    scales: {
      x: { ticks: { maxTicksLimit: 8, color: "#5f6b62" }, grid: { color: "rgba(23,32,27,0.08)" } },
      y: { ticks: { color: "#5f6b62" }, grid: { color: "rgba(23,32,27,0.08)" } },
    },
  };

  charts.push(new Chart(document.querySelector("#priceChart"), {
    type: "line",
    data: {
      labels: analysis.labels,
      datasets: [
        lineDataset("Close", analysis.rows.map((row) => row.close), "#1f5a45", 2.8),
        lineDataset("MA5", analysis.rows.map((row) => row.ma5), "#d98d30", 2),
        lineDataset("MA20", analysis.rows.map((row) => row.ma20), "#5c8aa8", 2),
        lineDataset("Trend", analysis.trendLine, "#b9513c", 2, [8, 6]),
      ],
    },
    options: sharedOptions,
  }));

  charts.push(new Chart(document.querySelector("#kdChart"), {
    type: "line",
    data: {
      labels: analysis.labels,
      datasets: [
        lineDataset("K", analysis.rows.map((row) => row.kd?.k ?? null), "#d98d30", 2),
        lineDataset("D", analysis.rows.map((row) => row.kd?.d ?? null), "#1f5a45", 2),
      ],
    },
    options: indicatorOptions(sharedOptions),
  }));

  charts.push(new Chart(document.querySelector("#rsiChart"), {
    type: "line",
    data: {
      labels: analysis.labels,
      datasets: [lineDataset("RSI 14", analysis.rows.map((row) => row.rsi14), "#b9513c", 2.4)],
    },
    options: indicatorOptions(sharedOptions),
  }));
}

function renderCanvasFallbackCharts(analysis) {
  drawLineChart(document.querySelector("#priceChart"), [
    { label: "Close", values: analysis.rows.map((row) => row.close), color: "#1f5a45" },
    { label: "MA5", values: analysis.rows.map((row) => row.ma5), color: "#d98d30" },
    { label: "MA20", values: analysis.rows.map((row) => row.ma20), color: "#5c8aa8" },
    { label: "Trend", values: analysis.trendLine, color: "#b9513c" },
  ]);
  drawLineChart(document.querySelector("#kdChart"), [
    { label: "K", values: analysis.rows.map((row) => row.kd?.k ?? null), color: "#d98d30" },
    { label: "D", values: analysis.rows.map((row) => row.kd?.d ?? null), color: "#1f5a45" },
  ], 0, 100);
  drawLineChart(document.querySelector("#rsiChart"), [
    { label: "RSI 14", values: analysis.rows.map((row) => row.rsi14), color: "#b9513c" },
  ], 0, 100);
}

function drawLineChart(canvas, datasets, forcedMin = null, forcedMax = null) {
  const context = canvas.getContext("2d");
  const width = canvas.clientWidth || 800;
  const height = Number(canvas.getAttribute("height")) || 260;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  context.scale(ratio, ratio);
  context.clearRect(0, 0, width, height);

  const padding = { top: 28, right: 24, bottom: 34, left: 54 };
  const values = datasets.flatMap((dataset) => dataset.values).filter(Number.isFinite);
  const min = forcedMin ?? Math.min(...values);
  const max = forcedMax ?? Math.max(...values);
  const range = max - min || 1;
  const longest = Math.max(...datasets.map((dataset) => dataset.values.length));

  context.strokeStyle = "rgba(23,32,27,0.12)";
  context.lineWidth = 1;
  for (let index = 0; index <= 4; index += 1) {
    const y = padding.top + ((height - padding.top - padding.bottom) * index) / 4;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(width - padding.right, y);
    context.stroke();
  }

  datasets.forEach((dataset) => {
    context.beginPath();
    context.strokeStyle = dataset.color;
    context.lineWidth = 2.4;
    dataset.values.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      const x = padding.left + ((width - padding.left - padding.right) * index) / Math.max(1, longest - 1);
      const y = height - padding.bottom - ((value - min) / range) * (height - padding.top - padding.bottom);
      if (index === 0 || !Number.isFinite(dataset.values[index - 1])) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();
  });

  context.fillStyle = "#5f6b62";
  context.font = "700 12px Plus Jakarta Sans, sans-serif";
  datasets.forEach((dataset, index) => {
    context.fillStyle = dataset.color;
    context.fillRect(padding.left + index * 92, 10, 12, 12);
    context.fillStyle = "#17201b";
    context.fillText(dataset.label, padding.left + 18 + index * 92, 20);
  });
}

function buildMetrics(analysis) {
  const latest = analysis.latest;
  const forecast = latest.tomorrowForecast;
  return [
    {
      label: "最新收盤",
      value: formatNumber(latest.close),
      note: `1 日 ${formatPercent(latest.change1d)}，1 個月 ${formatPercent(latest.change1m)}`,
    },
    {
      label: "MA5 / MA20",
      value: `${formatNumber(latest.ma5)} / ${formatNumber(latest.ma20)}`,
      note: latest.ma5 >= latest.ma20 ? "短均站上中均，動能偏強。" : "短均低於中均，需觀察轉強訊號。",
    },
    {
      label: "RSI 14",
      value: formatNumber(latest.rsi14),
      note: latest.rsi14 >= 70 ? "短線偏熱。" : latest.rsi14 <= 30 ? "短線偏弱或可能醞釀反彈。" : "位於中性區間。",
    },
    {
      label: "KD",
      value: `K ${formatNumber(latest.k)} / D ${formatNumber(latest.d)}`,
      note: latest.k >= latest.d ? "K 值高於 D 值，短線買盤較積極。" : "K 值低於 D 值，短線動能偏保守。",
    },
    {
      label: "明日漲跌預測",
      value: `${forecast.direction} ${formatPercent(forecast.changePercent)}`,
      note: `${forecast.confidence} 信心。${forecast.reason}`,
    },
  ];
}

function buildInsights({ stock, last, previous, monthAgo, quarterAgo, trend, latestK, latestD }) {
  const signals = [];
  const oneDay = percentChange(last.close, previous.close);
  const oneMonth = percentChange(last.close, monthAgo.close);
  const threeMonth = percentChange(last.close, quarterAgo.close);

  signals.push(`${stock.name} 最新收盤價為 ${formatNumber(last.close)}，近 1 個月報酬 ${formatPercent(oneMonth)}，近 3 個月報酬 ${formatPercent(threeMonth)}。這提供了短中期相對強弱的初步輪廓。`);

  if (last.ma5 && last.ma20) {
    signals.push(last.ma5 >= last.ma20
      ? `MA5 位於 MA20 之上，且最近一日漲跌幅為 ${formatPercent(oneDay)}；若價格能持續守在 MA20 上方，趨勢延續機率較高。`
      : `MA5 仍低於 MA20，代表短線修復尚未完全確認；若後續重新站回 MA20 並放量，才較適合把它視為趨勢轉強。`);
  }

  if (last.rsi14 !== null) {
    signals.push(last.rsi14 >= 70
      ? `RSI 14 已達 ${formatNumber(last.rsi14)}，屬於偏熱區，適合留意追價風險與回檔後的支撐表現。`
      : last.rsi14 <= 30
        ? `RSI 14 僅 ${formatNumber(last.rsi14)}，短線賣壓偏重；若 KD 開始低檔轉折，可能形成反彈觀察點。`
        : `RSI 14 為 ${formatNumber(last.rsi14)}，仍在中性區，後續方向更需要搭配均線與成交量確認。`);
  }

  if (latestK !== null && latestD !== null) {
    signals.push(latestK > latestD
      ? `KD 目前 K 值 ${formatNumber(latestK)} 高於 D 值 ${formatNumber(latestD)}，短線動能偏正向；若 K、D 同步上行會更有說服力。`
      : `KD 目前 K 值 ${formatNumber(latestK)} 低於 D 值 ${formatNumber(latestD)}，短線動能偏整理；需等待交叉或價格突破。`);
  }

  signals.push(trend.slope >= 0
    ? `最近 60 個交易日線性趨勢斜率為正，代表中期價格結構偏向上；較佳策略是等待回測均線不破，而非盲目追高。`
    : `最近 60 個交易日線性趨勢斜率為負，代表中期結構仍偏修正；若要布局，應先設定停損與分批進場條件。`);

  signals.push("前瞻結論：此頁屬技術分析輔助工具，不構成投資建議。建議再搭配基本面、產業循環、外資籌碼、法說展望與自身風險承受度判斷。");

  return signals;
}

function buildBlackSwanDashboard(rows) {
  const statistical = buildStatisticalRisk(rows);
  const dimensions = [
    statistical,
    {
      key: "news",
      icon: "📰",
      title: "新聞情緒",
      name: "第二維：新聞情緒掃描",
      level: "INFO",
      summary: "待串接新聞 API；預設顯示為資訊狀態。",
      description: "爬取近 72 小時新聞標題，比對負面關鍵字清單（中英文共 40+ 詞），計算情緒分數。",
      data: "目前尚未設定新聞來源 API，因此不產生假情緒分數。",
    },
    {
      key: "macro",
      icon: "🌍",
      title: "宏觀環境",
      name: "第三維：宏觀環境監控",
      level: "WARNING",
      summary: "宏觀風險需外部資料源確認，暫列注意等級。",
      description: "VIX 恐慌指數、美債殖利率倒掛、Fed 利率決策、地緣政治事件評分。",
      data: "目前尚未串接 VIX、殖利率、Fed 與地緣政治資料，先以 WARNING 提醒需人工確認。",
    },
    {
      key: "ai",
      icon: "🤖",
      title: "AI 整合解讀",
      name: "第四維：AI 整合解讀",
      level: "INFO",
      summary: "待串接 Groq 後生成 200 字風險摘要。",
      description: "將前三維數據送入 Groq（llama-3.3-70b），生成 200 字風險摘要，給出 0–10 風險評分。",
      data: "目前尚未設定 GROQ_API_KEY，因此不呼叫模型、不產生假 AI 分數。",
    },
  ];
  const overall = dimensions.reduce((highest, dimension) => (
    riskRank(dimension.level) > riskRank(highest.level) ? dimension : highest
  ), dimensions[0]);

  return {
    dimensions,
    overall: {
      level: overall.level,
      icon: riskIcon(overall.level),
      label: riskLabel(overall.level),
      note: "整體等級採四維中最高風險者。若任何一維達 WARNING 或 CRITICAL，應先檢查部位曝險、停損與市場系統性風險。",
    },
  };
}

function forecastTomorrow(rows, trend) {
  const last = rows.at(-1);
  const previous = rows.at(-2);
  const fiveDaysAgo = rows.at(-6) || rows[0];
  const twentyDaysAgo = rows.at(-21) || rows[0];
  const recentRows = rows.slice(-21);
  const returns20 = recentRows.slice(1).map((row, index) => percentChange(row.close, recentRows[index].close)).filter(Number.isFinite);
  const oneDayMomentum = percentChange(last.close, previous.close) || 0;
  const fiveDayMomentum = percentChange(last.close, fiveDaysAgo.close) || 0;
  const twentyDayMomentum = percentChange(last.close, twentyDaysAgo.close) || 0;
  const rsiBias = Number.isFinite(last.rsi14) ? (50 - last.rsi14) / 50 : 0;
  const trendPercent = previous.close ? (trend.slope / previous.close) * 100 : 0;
  const volatility = standardDeviation(returns20);
  const rawForecast = (
    oneDayMomentum * 0.16
    + fiveDayMomentum * 0.12
    + twentyDayMomentum * 0.05
    + trendPercent * 7
    + rsiBias * 0.42
  );
  const cap = Math.max(1.2, Math.min(6, volatility * 1.35 || 2.2));
  const changePercent = clamp(rawForecast, -cap, cap);
  const direction = changePercent > 0.15 ? "上漲" : changePercent < -0.15 ? "下跌" : "震盪";
  const confidenceScore = Math.min(0.78, Math.abs(changePercent) / Math.max(1.6, volatility || 1.6));
  const confidence = confidenceScore >= 0.48 ? "中" : confidenceScore >= 0.24 ? "低中" : "低";
  const reason = direction === "震盪"
    ? "動能訊號接近中性，明日方向不明。"
    : `${direction}機率來自短線動能、趨勢斜率與 RSI 均值回歸綜合估算。`;

  return { changePercent, direction, confidence, reason };
}

function buildStatisticalRisk(rows) {
  const recentRows = rows.slice(-61);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const returns = recentRows.slice(1).map((row, index) => percentChange(row.close, recentRows[index].close));
  const latestReturn = percentChange(latest.close, previous.close);
  const returnZ = zScore(latestReturn, returns);
  const volumes = rows.slice(-60).map((row) => row.volume).filter(Number.isFinite);
  const volumeZ = zScore(latest.volume, volumes);
  const gapPercent = percentChange(latest.open, previous.close);
  const maxAbsZ = Math.max(Math.abs(returnZ || 0), Math.abs(volumeZ || 0));
  const hasGap = Math.abs(gapPercent || 0) >= 3;
  const level = maxAbsZ >= 4 || Math.abs(gapPercent || 0) >= 5
    ? "CRITICAL"
    : maxAbsZ >= 3 || hasGap
      ? "WARNING"
      : maxAbsZ >= 2
        ? "WATCH"
        : "INFO";

  return {
    key: "statistical",
    icon: "📊",
    title: "統計異常",
    name: "第一維：統計異常偵測",
    level,
    summary: `價格 Z ${formatSigned(returnZ)}，成交量 Z ${formatSigned(volumeZ)}，跳空 ${formatPercent(gapPercent)}。`,
    description: "Z-Score 計算近期價格/成交量偏離程度。3σ = 警告、4σ = 重大異常。跳空缺口自動偵測。",
    data: `近 60 日基準；價格報酬 Z-Score ${formatSigned(returnZ)}，成交量 Z-Score ${formatSigned(volumeZ)}，今日開盤相對昨日收盤跳空 ${formatPercent(gapPercent)}。`,
  };
}

function zScore(value, samples) {
  const cleanSamples = samples.filter(Number.isFinite);
  if (!Number.isFinite(value) || cleanSamples.length < 3) return 0;
  const sampleMean = average(cleanSamples);
  const variance = average(cleanSamples.map((sample) => (sample - sampleMean) ** 2));
  const standardDeviation = Math.sqrt(variance);
  if (standardDeviation === 0) return 0;
  return (value - sampleMean) / standardDeviation;
}

function riskRank(level) {
  return { INFO: 0, WATCH: 1, WARNING: 2, CRITICAL: 3 }[level] ?? 0;
}

function riskIcon(level) {
  return {
    INFO: "ℹ️",
    WATCH: "👀",
    WARNING: "⚠️",
    CRITICAL: "🚨",
  }[level] || "ℹ️";
}

function riskLabel(level) {
  return {
    INFO: "資訊",
    WATCH: "觀察",
    WARNING: "注意風險",
    CRITICAL: "重大異常",
  }[level] || "資訊";
}

function buildReportHtml(analysis) {
  const metrics = buildMetrics(analysis);
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(analysis.stock.name)}（${analysis.stock.id}）台股洞察報告</title>
  <style>
    body { margin: 0; padding: 32px; color: #17201b; font-family: "Noto Serif TC", "Microsoft JhengHei", serif; background: #f7f0df; }
    article { max-width: 920px; margin: auto; background: #fffaf0; border: 1px solid rgba(23,32,27,.14); border-radius: 24px; padding: 32px; }
    h1 { margin: 0 0 8px; font-size: 40px; }
    .meta { color: #5f6b62; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin: 24px 0; }
    .card { padding: 18px; border-radius: 18px; background: #f1ead9; }
    .label { margin: 0 0 8px; color: #5f6b62; font-weight: 700; }
    .value { margin: 0; font-size: 26px; font-weight: 900; }
    .score-scale { display: grid; grid-template-columns: 1.1fr 2.2fr 1.2fr 1.1fr; overflow: hidden; margin: 20px 0; border-radius: 18px; }
    .score-scale div { padding: 18px 12px; color: #fffaf0; font-weight: 900; text-align: center; }
    .score-scale span { display: block; margin-top: 4px; font-size: 13px; }
    .sell { background: #b9513c; }
    .hold { color: #17201b !important; background: #d8cdae; }
    .watch { background: #d98d30; }
    .buy { background: #1f5a45; }
    .rule-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .rule-box { padding: 18px; border-radius: 18px; background: #f1ead9; }
    .rule-box ul { margin: 0; padding: 0; list-style: none; }
    .rule-box li { display: grid; grid-template-columns: 42px 1fr; gap: 10px; margin: 0 0 10px; line-height: 1.65; }
    .rule-box strong { display: inline-grid; place-items: center; min-height: 32px; border-radius: 10px; color: #fffaf0; background: #1f5a45; }
    .rule-box.bear strong { background: #b9513c; }
    .decision-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 18px 0; }
    .decision { padding: 16px; border-radius: 16px; background: #f1ead9; }
    .decision b, .decision span { display: block; }
    .decision span { width: fit-content; margin: 8px 0; padding: 5px 9px; border-radius: 999px; color: #fffaf0; font-size: 13px; font-weight: 900; }
    .note { padding: 14px 16px; border-radius: 14px; background: #f1ead9; color: #5f6b62; line-height: 1.7; }
    .risk-overall { display: inline-block; margin: 8px 0 18px; padding: 10px 14px; border-radius: 999px; color: #fffaf0; background: #d98d30; font-weight: 900; }
    .risk-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
    .risk-card { padding: 16px; border-radius: 16px; background: #f1ead9; }
    .risk-card b, .risk-card span { display: block; }
    .risk-card span { width: fit-content; margin: 10px 0; padding: 5px 9px; border-radius: 999px; color: #fffaf0; background: #5c8aa8; font-size: 13px; font-weight: 900; }
    .risk-card span.watch { background: #d98d30; }
    .risk-card span.warning { background: #b9513c; }
    .risk-card span.critical { background: #842f2c; }
    li { margin: 0 0 12px; line-height: 1.8; }
    footer { margin-top: 28px; color: #5f6b62; font-size: 14px; }
    @media (max-width: 720px) { body { padding: 16px; } .grid, .rule-columns, .decision-grid, .score-scale, .risk-grid { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <article>
    <p class="meta">FinMind 技術面 HTML 報告</p>
    <h1>${escapeHtml(analysis.stock.name)}（${analysis.stock.id}）</h1>
    <p class="meta">產生時間：${new Date().toLocaleString("zh-TW")}｜分析時間軸：近 ${analysis.selectedDays} 天｜產業：${escapeHtml(analysis.stock.industry || "未提供")}｜市場：${escapeHtml(analysis.stock.market || "未提供")}</p>
    <section class="grid">
      ${metrics.map((metric) => `
      <div class="card">
        <p class="label">${escapeHtml(metric.label)}</p>
        <p class="value">${escapeHtml(metric.value)}</p>
        <p>${escapeHtml(metric.note)}</p>
      </div>`).join("")}
    </section>
    ${buildSignalRulesReportHtml()}
    ${buildBlackSwanReportHtml(analysis.blackSwan)}
    <h2>前瞻洞察</h2>
    <ul>${analysis.insights.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
    <footer>資料來源：FinMind TaiwanStockInfo / TaiwanStockPrice。此報告僅供研究參考，非投資建議。</footer>
  </article>
</body>
</html>`;
}

function buildBlackSwanReportHtml(blackSwan) {
  return `
    <h2>黑天鵝四維偵測儀表板</h2>
    <p class="risk-overall">整體：${blackSwan.overall.icon} ${blackSwan.overall.level}（${blackSwan.overall.label}）</p>
    <section class="risk-grid">
      ${blackSwan.dimensions.map((dimension) => `
      <div class="risk-card">
        <b>${dimension.icon} ${escapeHtml(dimension.title)}</b>
        <span class="${dimension.level.toLowerCase()}">${escapeHtml(dimension.level)}</span>
        <p>${escapeHtml(dimension.summary)}</p>
      </div>`).join("")}
    </section>
    <p class="note">${escapeHtml(blackSwan.overall.note)}</p>`;
}

function buildSignalRulesReportHtml() {
  return `
    <h2>買賣訊號評分規準</h2>
    <p class="meta">總分最高 +12 分 / 最低 -12 分。加分代表看多訊號，扣分代表看空訊號。</p>
    <section class="score-scale">
      <div class="sell">SELL<span>≤ -8</span></div>
      <div class="hold">HOLD<span>-7 ~ +3</span></div>
      <div class="watch">WATCH<span>+4 ~ +7</span></div>
      <div class="buy">BUY<span>≥ +8</span></div>
    </section>
    <section class="rule-columns">
      <div class="rule-box">
        <h3>🟢 加分 = 看多訊號</h3>
        <ul>
          <li><strong>+3</strong><span>MACD 柱狀體由負轉正（趨勢反轉買進訊號）</span></li>
          <li><strong>+3</strong><span>KD 黃金交叉（K 從下穿越 D，低位更強）</span></li>
          <li><strong>+2</strong><span>RSI 從超賣區（&lt;30）回升</span></li>
          <li><strong>+2</strong><span>價格站上布林中軌</span></li>
          <li><strong>+2</strong><span>布林帶寬收縮後放大（爆發前兆）</span></li>
          <li><strong>+1</strong><span>MACD DIF 在 0 軸以上</span></li>
        </ul>
      </div>
      <div class="rule-box bear">
        <h3>🔴 扣分 = 看空訊號</h3>
        <ul>
          <li><strong>-3</strong><span>MACD 柱狀體由正轉負（趨勢反轉賣出訊號）</span></li>
          <li><strong>-3</strong><span>KD 死亡交叉（K 從上穿越 D，高位更危）</span></li>
          <li><strong>-2</strong><span>RSI 進入超買區（&gt;70）且開始下彎</span></li>
          <li><strong>-2</strong><span>價格跌破布林下軌</span></li>
          <li><strong>-2</strong><span>RSI 或 MACD 出現頂背離訊號</span></li>
          <li><strong>-1</strong><span>MACD DIF 在 0 軸以下</span></li>
        </ul>
      </div>
    </section>
    <section class="decision-grid">
      <div class="decision"><b>✅ BUY</b><span class="buy">≥ +8 分</span><p>多頭訊號強烈，技術面全面走強；可考慮建倉，搭配停損設定。</p></div>
      <div class="decision"><b>👀 WATCH</b><span class="watch">+4 ~ +7</span><p>偏多但尚未確認，需等待突破；加入觀察清單，等更強訊號。</p></div>
      <div class="decision"><b>⏸ HOLD</b><span class="hold">-7 ~ +3</span><p>訊號混沌或偏空但未確認；維持現倉不加碼，持倉者考慮設好停損。</p></div>
      <div class="decision"><b>🔴 SELL</b><span class="sell">≤ -8 分</span><p>空頭訊號強烈，技術面全面轉弱；考慮減碼或出場，觀察止損。</p></div>
    </section>
    <p class="note">⚠️ 評分系統是輔助工具，不是絕對指令。HOLD 範圍較寬代表「不確定就不動」的保守原則；BUY 訊號出現時，也應確認大盤是否同步處於多頭格局。</p>`;
}

function movingAverage(rows, index, period) {
  if (index + 1 < period) return null;
  const slice = rows.slice(index + 1 - period, index + 1);
  return average(slice.map((row) => row.close));
}

function rsi(rows, index, period) {
  if (index < period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = index - period + 1; i <= index; i += 1) {
    const diff = rows[i].close - rows[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const averageGain = gains / period;
  const averageLoss = losses / period;
  if (averageLoss === 0) return 100;
  const rs = averageGain / averageLoss;
  return 100 - (100 / (1 + rs));
}

function stochasticKd(rows, index, period) {
  if (index + 1 < period) return null;
  const slice = rows.slice(index + 1 - period, index + 1);
  const high = Math.max(...slice.map((row) => row.high));
  const low = Math.min(...slice.map((row) => row.low));
  const rsv = high === low ? 50 : ((rows[index].close - low) / (high - low)) * 100;

  const previous = rows[index - 1]?.kd || { k: 50, d: 50 };
  const k = previous.k * (2 / 3) + rsv * (1 / 3);
  const d = previous.d * (2 / 3) + k * (1 / 3);
  return { k, d };
}

function linearTrend(values) {
  const n = values.length;
  const sumX = values.reduce((sum, _value, index) => sum + index, 0);
  const sumY = values.reduce((sum, value) => sum + value, 0);
  const sumXY = values.reduce((sum, value, index) => sum + index * value, 0);
  const sumXX = values.reduce((sum, _value, index) => sum + index * index, 0);
  const denominator = n * sumXX - sumX * sumX;
  const slope = denominator === 0 ? 0 : (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

function lineDataset(label, data, borderColor, borderWidth, borderDash = []) {
  return {
    label,
    data,
    borderColor,
    borderWidth,
    borderDash,
    pointRadius: 0,
    tension: 0.32,
    spanGaps: false,
  };
}

function indicatorOptions(sharedOptions) {
  return {
    ...sharedOptions,
    scales: {
      ...sharedOptions.scales,
      y: {
        min: 0,
        max: 100,
        ticks: { color: "#5f6b62" },
        grid: { color: "rgba(23,32,27,0.08)" },
      },
    },
  };
}

function percentChange(current, previous) {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values) {
  const cleanValues = values.filter(Number.isFinite);
  if (cleanValues.length < 2) return 0;
  const valueMean = average(cleanValues);
  const variance = average(cleanValues.map((value) => (value - valueMean) ** 2));
  return Math.sqrt(variance);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getSelectedDays() {
  const parsedDays = Number.parseInt(daysInput.value, 10);
  if (!Number.isFinite(parsedDays)) {
    daysInput.value = "90";
    return 90;
  }

  const selectedDays = Math.round(clamp(parsedDays, 30, 430));
  daysInput.value = String(selectedDays);
  return selectedDays;
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "-";
  return new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 }).format(value);
}

function formatPercent(value) {
  if (!Number.isFinite(value)) return "-";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function formatSigned(value) {
  if (!Number.isFinite(value)) return "-";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function setLoading(isLoading) {
  form.querySelector("button").disabled = isLoading;
}

function setStatus(message, state) {
  statusCard.dataset.state = state;
  statusCard.querySelector("p").textContent = message;
}
