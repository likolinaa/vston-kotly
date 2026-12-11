// Счётчик заходов на www.himtrust.com (Vercel Routing Middleware, сайт без фреймворка).
//
// Видит каждый запрос страницы на сервере, поэтому считает и людей, и ботов
// (Метрика и GA работают в браузере и ИИ-ботов не видят). Каждый заход уходит
// в GA4 «Artifact — AI bots» через Measurement Protocol, как у artifact-cis.com
// и market.artifact-cis.com. ХИМТРАСТ в отчётах отделяется по «Имени хоста»
// (www.himtrust.com), кто зашёл — по bot_name: имя ИИ-бота (ChatGPT-User,
// PerplexityBot…), поисковик (Googlebot, YandexBot…), Other-bot или Visitor.
// Сырой IP в GA не уходит: посетитель отличается по хэшу IP + браузер + день.
//
// Переменные окружения проекта Vercel vston-kotly (Production):
//   AI_BOT_GA_MEASUREMENT_ID, AI_BOT_GA_API_SECRET. Без них счётчик молчит.

export const config = {
  // Только страницы и файлы для ИИ; картинки, стили и скрипты мимо.
  matcher: ["/((?!_vercel/|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|map|woff2?|ttf|pdf|json)$).*)"],
};

const AI_BOTS = [
  ["gptbot", "GPTBot"], ["chatgpt-user", "ChatGPT-User"], ["oai-searchbot", "OAI-SearchBot"],
  ["claudebot", "ClaudeBot"], ["claude-user", "Claude-User"], ["claude-searchbot", "Claude-SearchBot"],
  ["anthropic-ai", "anthropic-ai"], ["perplexitybot", "PerplexityBot"], ["perplexity-user", "Perplexity-User"],
  ["google-cloudvertexbot", "Google-CloudVertexBot"], ["meta-externalagent", "Meta-ExternalAgent"],
  ["meta-externalfetcher", "Meta-ExternalFetcher"], ["applebot", "Applebot"], ["amazonbot", "Amazonbot"],
  ["bytespider", "Bytespider"], ["ccbot", "CCBot"], ["cohere-ai", "cohere-ai"], ["mistralai-user", "MistralAI-User"],
  ["duckassistbot", "DuckAssistBot"], ["youbot", "YouBot"], ["diffbot", "Diffbot"], ["ai2bot", "AI2Bot"],
  ["timpibot", "Timpibot"], ["omgili", "Omgili"], ["imagesiftbot", "ImagesiftBot"],
  ["shapbot", "ShapBot"], ["shap-user", "Shap-User"],
];
const SEARCH_BOTS = [
  ["googlebot", "Googlebot"], ["google-inspectiontool", "Googlebot"], ["bingbot", "Bingbot"],
  ["yandex", "YandexBot"], ["baiduspider", "Baiduspider"], ["duckduckbot", "DuckDuckBot"],
  ["petalbot", "PetalBot"], ["mail.ru", "Mail.RU_Bot"],
];
const GENERIC_BOT = /bot|crawl|spider|slurp|fetch|scan|preview|headless|curl|wget|python|go-http|java\/|axios|node-fetch|httpclient|monitor|vercel-/i;

function whoIs(userAgent) {
  const ua = userAgent.toLowerCase();
  for (const [needle, label] of AI_BOTS) if (ua.includes(needle)) return label;
  for (const [needle, label] of SEARCH_BOTS) if (ua.includes(needle)) return label;
  if (!ua || GENERIC_BOT.test(ua)) return "Other-bot";
  return "Visitor";
}

async function sha(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function report(request, who) {
  const measurementId = process.env.AI_BOT_GA_MEASUREMENT_ID;
  const apiSecret = process.env.AI_BOT_GA_API_SECRET;
  if (!measurementId || !apiSecret) return;

  const url = new URL(request.url);
  // Служебные адреса *.vercel.app не считаем, только сам сайт.
  if (!url.hostname.endsWith("himtrust.com")) return;

  const ua = request.headers.get("user-agent") || "";
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const clientId = who === "Visitor" ? `v.${await sha(`${ip}|${ua}|${day}`)}` : `bot.${who.toLowerCase()}`;
  const country = request.headers.get("x-vercel-ip-country");
  const referrer = request.headers.get("referer") || "";

  const endpoint = new URL("https://www.google-analytics.com/mp/collect");
  endpoint.searchParams.set("measurement_id", measurementId);
  endpoint.searchParams.set("api_secret", apiSecret);

  const body = {
    client_id: clientId,
    events: [{
      name: "page_view",
      params: {
        bot_name: who,
        page_location: (url.origin + url.pathname).slice(0, 100),
        page_title: url.pathname.slice(0, 100),
        ...(referrer && !referrer.startsWith(url.origin) ? { page_referrer: referrer.slice(0, 100) } : {}),
        session_id: String(Date.now()),
        engagement_time_msec: 1,
      },
    }],
  };
  if (country && /^[A-Z]{2}$/.test(country)) body.user_location = { country_id: country };

  try {
    await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    // Потерянный заход не стоит сломанной страницы.
  }
}

export default function middleware(request, context) {
  if (request.method === "GET") {
    const who = whoIs(request.headers.get("user-agent") || "");
    const job = report(request, who);
    if (context && typeof context.waitUntil === "function") context.waitUntil(job);
  }
  // То же, что next() из @vercel/functions: Vercel отдаёт страницу как обычно.
  return new Response(null, { headers: { "x-middleware-next": "1" } });
}
