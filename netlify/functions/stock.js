const FINMIND_BASE_URL = "https://api.finmindtrade.com/api/v4/data";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Only GET requests are supported." });
  }

  const token = process.env.FINMIND_TOKEN;
  if (!token) {
    return jsonResponse(500, {
      error: "Missing FINMIND_TOKEN. Set it in Netlify environment variables.",
    });
  }

  const query = (event.queryStringParameters?.query || "").trim();
  if (!query) {
    return jsonResponse(400, { error: "請輸入台股名稱或股票代碼。" });
  }

  try {
    const stocks = await fetchDataset("TaiwanStockInfo", { token });
    const matchedStock = findStock(stocks, query);

    if (!matchedStock) {
      return jsonResponse(404, {
        error: `找不到「${query}」。請嘗試輸入完整股票代碼，例如 2330。`,
      });
    }

    const endDate = formatDate(new Date());
    const startDate = formatDate(new Date(Date.now() - 430 * ONE_DAY_MS));
    const prices = await fetchDataset("TaiwanStockPrice", {
      data_id: matchedStock.stock_id,
      start_date: startDate,
      end_date: endDate,
      token,
    });

    const normalizedPrices = prices
      .map((item) => ({
        date: item.date,
        stock_id: item.stock_id,
        open: Number(item.open),
        high: Number(item.max),
        low: Number(item.min),
        close: Number(item.close),
        volume: Number(item.Trading_Volume ?? item.trading_volume ?? 0),
        trading_money: Number(item.Trading_money ?? item.trading_money ?? 0),
      }))
      .filter((item) => Number.isFinite(item.close))
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    return jsonResponse(200, {
      stock: {
        id: matchedStock.stock_id,
        name: matchedStock.stock_name,
        type: matchedStock.type,
        industry: matchedStock.industry_category,
        market: matchedStock.market,
      },
      range: { startDate, endDate },
      prices: normalizedPrices,
    });
  } catch (error) {
    return jsonResponse(502, {
      error: "FinMind API 查詢失敗，請稍後再試或確認 token 權限。",
      detail: error.message,
    });
  }
};

async function fetchDataset(dataset, params) {
  const url = new URL(FINMIND_BASE_URL);
  url.searchParams.set("dataset", dataset);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`FinMind HTTP ${response.status}`);
  }

  const payload = await response.json();
  if (payload.status !== 200) {
    throw new Error(payload.msg || `FinMind status ${payload.status}`);
  }

  return payload.data || [];
}

function findStock(stocks, query) {
  const compactQuery = query.replace(/\s+/g, "").toLowerCase();

  return stocks.find((stock) => String(stock.stock_id) === compactQuery)
    || stocks.find((stock) => String(stock.stock_name).toLowerCase() === compactQuery)
    || stocks.find((stock) => String(stock.stock_name).toLowerCase().includes(compactQuery))
    || stocks.find((stock) => compactQuery.includes(String(stock.stock_name).toLowerCase()));
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(body),
  };
}
