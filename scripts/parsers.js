/* ============================================================================
 * 复古汉化发布台 · 各来源解析器
 * 全部是纯函数（输入 HTML / JSON 字符串或对象，输出条目数组），便于离线自测。
 * 输出字段与 data.js 一致，额外带 confidence 供质量闸门使用。
 * ==========================================================================*/
"use strict";

const L = require("./lib");
const {
  tidy, cleanName, textOf, linesOf, toISODate, detectAI, detectVersion,
  detectPlatform, safeIndexUrl, sanitizeNote, absoluteUrl, extractIssue, scoreItem, validItem
} = L;

const BAD_FORUM_LINE = /发表于|最后由|编辑|版权|登录|注册|回复|引用|举报|积分|威望|沙发|板凳|楼层|禁止|免责|谢谢|感谢以下|提取码|pan\.|http|www\.|Powered|Discuz|Archiver|返回列表|上一页|下一页|只看该作者|复制链接|当前离线|设为首页|快捷导航|汉化游戏更新日志|统计（|建议大家到|本信息根据|完整模拟器汉化游戏信息|APP下载|夸克链接|百度链接|热门游戏|专区|导航|点此|点击|收藏|社区|论坛首页|Processed in|queries|second\(s\)|Gzip|页面执行/;
const LANG_TAG = /^(?:简|繁|英|日|韩|多语|官中|美版|日版|欧版|亚版|简体|繁体|中文语音|国语配音|简&|繁&|[\d.]+)/;

function tsToDate(ts) {
  const n = Number(ts || 0);
  if (!n) return "";
  try { return new Date(n * 1000).toISOString().slice(0, 10); } catch (e) { return ""; }
}

/** 巨型目录帖的单源条目上限：均匀取样，既覆盖全表，又不让一个站点淹没最新发布流 */
function limitLines(lines, n) {
  n = Number(n) || 0;
  if (!n || lines.length <= n) return lines;
  const out = [];
  for (let i = 0; i < n; i++) out.push(lines[Math.floor(i * (lines.length - 1) / (n - 1))]);
  return out;
}

function baseItem(raw, ctx) {
  const it = {
    n: tidy(raw.n), p: String(raw.p || "").toUpperCase(),
    d: toISODate(raw.d || ""), t: raw.t || "",
    g: tidy(raw.g || ""), ai: raw.ai === true ? true : null,
    v: String(raw.v || "").trim().slice(0, 20), k: raw.k === "catalog" ? "catalog" : "release",
    src: raw.src || "", u: safeIndexUrl(raw.u), dl: "",
    note: sanitizeNote(tidy(raw.note || "").slice(0, 220))
  };
  const issue = extractIssue(raw.issue);
  if (issue) it.issue = issue;
  if (it.d && !it.t) it.t = "pub";
  if (!it.d) it.t = "";
  it.confidence = scoreItem(it, ctx || {});
  return validItem(it) ? it : null;
}

/* ------------------------------ B站：作者动态流 ------------------------------ */
/** 从 /x/polymer/web-dynamic/v1/feed/space 里挑出「汉化情报汇总」专栏 */
function parseBiliFeed(json) {
  if (!json || json.code !== 0 || !json.data || !Array.isArray(json.data.items)) return [];
  const out = [];
  json.data.items.forEach(function (it) {
    const mod = it.modules || {};
    const major = (mod.module_dynamic || {}).major || {};
    const opus = major.opus || major.article || null;
    if (!opus || !opus.title) return;
    if (!/汉化情报汇总/.test(opus.title)) return;
    const author = mod.module_author || {};
    const id = it.id_str || (String(opus.jump_url || "").match(/\d{15,}/) || [])[0];
    if (!id) return;
    const title = tidy(opus.title);
    // 汇总标题自带日期（如「2026-11-25 汉化情报汇总」），比动态时间戳更可靠
    const td = (title.match(/(20\d{2}-\d{1,2}-\d{1,2})/) || [])[1];
    out.push({
      id: id,
      rid: (it.basic || {}).rid_str || "",
      title: title,
      issue: extractIssue(title),
      date: td ? toISODate(td) : tsToDate(author.pub_ts),
      url: "https://www.bilibili.com/opus/" + id
    });
  });
  const seen = {};
  return out.filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; });
}

/** 解析每日专栏正文：<h3>【平台】游戏名（作者）</h3> + 字段块 + 原始视频地址 */
function parseBiliOpus(html, meta) {
  meta = meta || {};
  let body = String(html || "");
  const start = body.indexOf("<h3");
  if (start < 0) return [];
  body = body.slice(start);
  // 正文之后的初始状态 JSON / 评论区会重复出现标题，先截断
  ["__INITIAL_STATE__", "<script", "opus-detail-footer", "comment-module"].forEach(function (mark) {
    const i = body.indexOf(mark);
    if (i > 0) body = body.slice(0, i);
  });
  const heads = Array.from(body.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g));
  const out = [];
  heads.forEach(function (hm, i) {
    const end = i + 1 < heads.length ? heads[i + 1].index : body.length;
    const section = body.slice(hm.index + hm[0].length, end).split("<script")[0];
    const heading = tidy(textOf(hm[1]));
    const secText = textOf(section);
    if (!heading || heading.length > 120) return;

    const explicit = /[【\[][^】\]]{1,14}[】\]]/.test(heading);
    const p = detectPlatform(heading, meta.platform || "其他");

    let h = heading.replace(/[【\[][^】\]]{1,14}[】\]]/g, " ");
    let parenAuthor = "";
    const pm = h.match(/[（(]([^）)]{1,36})[）)]\s*$/);
    if (pm) { parenAuthor = tidy(pm[1]); h = h.slice(0, pm.index); }
    const n = cleanName(h);
    if (!n) return;

    const am = secText.match(/汉化发布者[：:]\s*([^\n]{1,40})/);
    const g = tidy(am ? am[1] : parenAuthor).replace(/^汉化组[：:]\s*/, "");

    const dm = secText.match(/发布日期[：:]\s*(20\d{2}-\d{1,2}-\d{1,2})/);
    const date = dm ? toISODate(dm[1]) : "";

    const vm = section.match(/https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
    const u = vm ? "https://www.bilibili.com/video/" + vm[1] : safeIndexUrl(meta.url);

    // 视频简介：跳过字段行，取前若干句作为备注
    const lines = secText.split("\n").map(function (x) { return tidy(x); }).filter(Boolean);
    const bodyLines = lines.filter(function (x) {
      return !/^(英文名|英文名[：:]|开发商|发行商|汉化发布者|消息提供|发布日期|原始地址|【视频简介】|https?:)/.test(x) &&
        !/^\d+\s*[.、]$/.test(x) && x.length > 2;
    });
    let note = sanitizeNote(bodyLines.slice(0, 8).join(" ")).slice(0, 200).replace(/［[^\]]*$/, "");
    if (note) note = "视频简介：" + note;
    if (!note && parenAuthor) note = "每日汉化情报汇总收录条目，原始地址见发布页。";

    const ai = detectAI(secText);
    const item = baseItem({
      n: n, p: p, d: date || meta.date || "", t: date ? "pub" : "list",
      g: g, ai: ai, v: detectVersion(heading + " " + secText.slice(0, 600)),
      k: "release", src: meta.src, u: u, note: note, issue: meta.issue || ""
    }, { permalink: !!vm, explicitPlatform: explicit });
    if (item) out.push(item);
  });
  return out;
}

/**
 * 备用的专栏列表接口 /x/space/article：比动态流稳定，直接给出 cv 号与标题。
 * 动态流被 -352 风控时靠它继续发现每日汇总。
 */
function parseBiliArticles(json) {
  if (!json || json.code !== 0 || !json.data || !Array.isArray(json.data.articles)) return [];
  const out = [];
  json.data.articles.forEach(function (a) {
    const title = tidy(a.title || "");
    if (!/汉化情报汇总/.test(title) || !a.id) return;
    const td = (title.match(/(20\d{2}-\d{1,2}-\d{1,2})/) || [])[1];
    out.push({
      id: String(a.id), rid: String(a.id), title: title,
      issue: extractIssue(title),
      date: td ? toISODate(td) : tsToDate(a.publish_time),
      url: "https://www.bilibili.com/read/cv" + a.id
    });
  });
  const seen = {};
  return out.filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; });
}

/* ------------------------------ 资讯站：全游网「汉化情报」 ------------------------------ */
/**
 * 栏目页 /news/emu/34-N.html 主列表：每条是一个 <div class="content-item clearfix">，
 * 内含分类标签「汉化情报」、文章标题链接、精确到秒的发布时间和一段摘要。
 * 侧栏「热门资讯」是 2009—2019 年的旧新闻，按主列表块解析即可天然避开。
 */
function parseYx360List(html, meta) {
  meta = meta || {};
  const s = String(html || "");
  const blocks = s.split(/(?=<div\s+class="content-item clearfix">)/i)
    .filter(function (b) { return /^<div\s+class="content-item clearfix">/i.test(b); });
  const out = [];
  const minYear = new Date().getUTCFullYear() - 1;
  blocks.forEach(function (b) {
    const cat = (b.match(/<div\s+class="detail-title"[^>]*>[\s\S]{0,200}?<span[^>]*>([^<]{1,12})<\/span>/i) || [])[1];
    if (!cat || !/汉化情报/.test(cat)) return;
    const hm = b.match(/href="([^"]*\/news\/detail\/(20\d{6})\/\d+\.html)"/i);
    if (!hm) return;
    const title = tidy(textOf((b.match(/<a[^>]*title="([^"]*)"/i) || [])[1] || ""));
    const tm = (b.match(/class="list-time"[^>]*>[\s\S]{0,160}?(20\d{2}-\d{2}-\d{2})/i) || [])[1];
    const date = toISODate(tm || hm[2] || "");
    // 栏目改版或误抓到早年存档时，直接丢掉过期条目
    if (!date || Number(date.slice(0, 4)) < minYear) return;
    const pm = (b.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || "";
    const excerpt = tidy(textOf(pm)).slice(0, 400);
    const url = absoluteUrl(hm[1], meta.url || "https://www.youxi360.net/");
    if (!title || !url || out.some(function (x) { return x.url === url; })) return;
    out.push({ title: title, url: url, date: date, excerpt: excerpt });
  });
  return out;
}

/** 标题形如「中文MD32X游戏 三国志4中文版 发布」；32X 单独成一类机型 */
const YX360_PLATFORM = {
  MD32X: "MD32X", "32X": "MD32X", PS2: "PS2", PS1: "PS1", PS: "PS1", PSP: "PSP",
  PS3: "PS3", PSV: "PSV", SFC: "SFC", SNES: "SFC", FC: "FC", NES: "FC",
  MD: "MD", GENESIS: "MD", SS: "SS", GBA: "GBA", GBC: "GBC", GB: "GB",
  NDS: "NDS", "3DS": "3DS", N64: "N64", NGC: "NGC", DC: "DC", PCE: "PCE",
  WSC: "WSC", WS: "WS", NEOGEO: "NGCD", WIIU: "WiiU", WII: "Wii", PC: "PC"
};
function yx360Platform(tok) {
  const t = String(tok || "").toUpperCase();
  return YX360_PLATFORM[t] || L.normalizePlatform(t) || detectPlatform(t, "其他");
}
function parseYx360Title(title, meta) {
  meta = meta || {};
  const t = tidy(title);
  const hm = t.match(/^中文\s*([A-Za-z0-9+]{2,10})\s*游戏\s+(.+)$/i);
  const p = hm ? yx360Platform(hm[1]) : detectPlatform(t, "其他");
  let raw = hm ? hm[2] : t;
  raw = raw
    .replace(/\s*(?:正式)?(?:发布|放出|上线|更新)\s*$/i, " ")
    .replace(/(?:简体中文版|繁体中文版|完整汉化版|简繁中文版|中文版|汉化版|简体中文|繁体中文|中文|汉化)\s*$/i, " ")
    .replace(/\s*[（(【\[][^）)】\]]{0,20}[）)】\]]\s*$/g, " ")
    .replace(/\s+(?:V|v)?\d+(?:\.\d+){1,3}\s*$/i, " ");
  const n = cleanName(raw);
  if (!n || n.length < 2) return null;

  const excerpt = String(meta.excerpt || "");
  const am = excerpt.match(/(?:汉化作者|汉化发布者|汉化组|汉化者|翻译|润色)\s*[：:]\s*([^，,；;。\s（(]{2,30})/);
  let g = "";
  if (am) {
    // 摘要常把署名和后文连写（如 "SamwiseTheBrave1992年…"），只取署名本身
    const head = am[1].match(/^[A-Za-z0-9_.\-]+/) || am[1].match(/^[\u3400-\u9fff]{2,8}/);
    g = tidy(head ? head[0] : am[1])
      .replace(/(?:又是|又一组|第一个|的作品|等作品|作品|经典|发布|提供|制作).*$/, "")
      .replace(/(?:19|20)\d{2}$/, "")
      .slice(0, 24);
    if (/^(?:编号|作者|未知|暂无|汉化组|翻译|破解|测试|来源|发布|整理|备注|说明)$/.test(g)) g = "";
  }
  // 该栏目大量出现「破解: CHATGPT5.6」这类写法，通用正则的 \bGPT 不会命中
  const ai = detectAI(excerpt) || (/CHAT\s?GPT|GPT-?\d|AI工具|大模型/i.test(excerpt) ? true : null);
  const plain = tidy(excerpt
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/发布来源\s*[：:]/g, " ")
    .replace(/[（(][^）)]*$/, " ")
  ).slice(0, 150);
  const note = "全游网汉化情报" + (meta.date ? "（资讯发布日 " + meta.date + "）" : "") + "：" + plain;
  return baseItem({
    n: n, p: p, d: meta.date || "", t: meta.date ? "list" : "",
    g: g, ai: ai, v: detectVersion(t + " " + excerpt.slice(0, 300)),
    k: "release", src: meta.src, u: meta.url, note: note
  }, { permalink: true, explicitPlatform: !!p && p !== "其他" });
}

/* ------------------------------ 论坛：新版列表 ------------------------------ */
function parseForumIndex(html, cfg) {
  const base = cfg.url;
  const links = Array.from(String(html || "").matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g));
  const out = [];
  links.forEach(function (l) {
    const title = tidy(textOf(l[2]));
    if (title.length < 5 || title.length > 90) return;
    if (!cfg.titleInclude.test(title)) return;
    if (cfg.titleExclude && cfg.titleExclude.test(title)) return;
    const abs = absoluteUrl(l[1], base);
    if (!abs || !cfg.threadUrl.test(abs)) return;
    if (out.some(function (x) { return x.url === abs; })) return;
    out.push({ title: title, url: abs });
  });
  return out.slice(0, cfg.maxThreads || 8);
}

/** 单个「汉化发布」主题帖 → 一条索引 */
function parseReleaseThread(html, meta) {
  const cfg = meta.cfg || {};
  const s = String(html || "");
  const tm = s.match(/<title>([\s\S]*?)<\/title>/i);
  const rawTitle = tidy(meta.title || (tm ? textOf(tm[1]) : ""));
  const title = tidy(rawTitle.replace(/\s*[-–—|]\s*[^|]*?(?:论坛|社区|A9VG|Stage1st|Powered|电玩部落).*$/i, ""));
  if (!title) return [];

  const explicit = /[【\[][^】\]]{1,14}[】\]]/.test(title) || detectPlatform(title, "") !== "其他";
  const p = detectPlatform(title, cfg.platform || "其他");
  const book = title.match(/《([^》]{1,50})》/);
  let n;
  if (book) n = cleanName(book[1]);
  else {
    n = cleanName(title
      .replace(/[【\[][^】\]]{0,16}[】\]]/g, " ")
      .replace(/(?:PS2|PS1|PSP|PS3|PSV|SFC|FC|MD|SS|GBA|GBC|NDS|3DS|N64|NGC|DC|NS|Switch)\s*游戏/gi, " ")
      .replace(/(?:简体中文|繁体中文|简中|繁中|汉化|中文)?\s*(?:补丁|版)?\s*(?:发布|测试版|公测版|正式版)?\s*(?:v?\d+(?:\.\d+)+)?\s*$/i, " "));
  }
  if (!n || n.length < 2) return [];

  const txt = textOf(s);
  let date = "";
  const dm = txt.match(/发表于[^0-9]{0,8}(20\d{2}[-/]\d{1,2}[-/]\d{1,2})/) ||
             s.match(/"datePublished"\s*:\s*"(20\d{2}-\d{2}-\d{2})/) ||
             s.match(/authorposton[^>]*>\s*发表于[^0-9]{0,8}(20\d{2}[-/]\d{1,2}[-/]\d{1,2})/);
  if (dm) date = toISODate(dm[1]);
  const ai = detectAI(txt.slice(0, 16000));
  const all = linesOf(s);
  const marker = all.findIndex(function (x) { return /发表于\s*20\d{2}[-/]|發表於\s*20\d{2}[-/]/.test(x); });
  const pool = marker >= 0 ? all.slice(marker + 1, marker + 14) : all;
  const bodyLines = pool.filter(function (x) {
    return x.length > 8 && x.length < 200 && !BAD_FORUM_LINE.test(x) &&
      x !== title && x !== rawTitle && !rawTitle.includes(x) &&
      !/[›»]/.test(x) && !/^<|iframe|^https?:|论坛首页|返回列表|快捷导航|当前离线|只看该作者/.test(x);
  });
  let note = (bodyLines.find(function (x) { return /GPT|汉化|测试|发布|补丁|中文|字库|文本/.test(x); }) || bodyLines[0] || "").slice(0, 170);
  if (date) note = "论坛发布帖（发帖日 " + date + "）：" + (note || tidy(title));
  const isRelease = /发布|补丁|汉化/.test(title);
  const item = baseItem({
    n: n, p: p, d: date, t: date ? (isRelease ? "pub" : "list") : "",
    g: tidy(cfg.author || ""), ai: ai,
    v: detectVersion(title), k: "release", src: meta.src, u: meta.url,
    note: note || tidy(title)
  }, { permalink: true, explicitPlatform: explicit });
  return item ? [item] : [];
}

/* ------------------------------ 论坛：汇总长帖（逐行） ------------------------------ */
function parseSummaryThread(html, cfg) {
  const lines = linesOf(html);
  let plat = cfg.platform || "其他";
  const out = [];
  function push(name, author, desc) {
    const n = cleanName(name);
    if (!n || n.length < 2) return;
    const line = name + " " + author + " " + desc;
    const item = baseItem({
      n: n, p: plat, d: "", t: "",
      g: tidy(String(author).replace(/^汉化组[：:]\s*/, "")),
      ai: detectAI(line), v: detectVersion(line), k: "catalog", src: cfg.id,
      u: cfg.url, note: tidy(desc).slice(0, 170)
    }, { permalink: false, explicitPlatform: !!cfg.platform });
    if (item) out.push(item);
  }
  lines.forEach(function (raw) {
    const line = tidy(raw);
    if (line.length < 6 || line.length > 120) return;
    if (/汉化游戏汇总|新汉化游戏汇总|^平台[：:]|^机种\d+/.test(line) && !line.includes("《")) {
      const p = detectPlatform(line, "");
      if (p && p !== "其他") plat = p;
      return;
    }
    if (BAD_FORUM_LINE.test(line)) return;
    let m = line.match(/^《([^》]{1,50})》\s*[（(]?\s*汉化组[：:]\s*([^）)]{1,40})[）)]?\s*[——\-–]{1,}\s*(.*)$/);
    if (m) { push(m[1], m[2], m[3]); return; }
    m = line.match(/^(.{2,45}?)\s+——\s+(.{2,45}?)\s+——\s*(.*)$/);
    if (m) { push(m[1], m[2], m[3]); return; }
    m = line.match(/^《([^》]{1,50})》\s*[——\-–]{1,}\s*(.*)$/);
    if (m) { push(m[1], "", m[2]); return; }
  });
  return out;
}

/* ------------------------------ 论坛：机种更新日志 ------------------------------ */
function parseLogThread(html, cfg) {
  const lines = linesOf(html);
  let plat = cfg.platform || "其他";
  const out = [];
  lines.forEach(function (raw) {
    const line = tidy(raw);
    if (/^机种\d+[：:]/.test(line)) {
      const p = detectPlatform(line, "");
      if (p && p !== "其他") plat = p;
      return;
    }
    if (line.length < 4 || line.length > 100 || BAD_FORUM_LINE.test(line)) return;
    if (/更新日志|^（更新\d+款）$|^\d{4}[.\/年]/.test(line)) return;
    // 没有「机种」小标题统领的行通常是导航或残留文本，直接丢弃
    if (!plat || plat === "其他") return;
    // 日志行必有版本 / 语言 / 汉化者标记，借此过滤导航与小标题
    if (!/[（(\[][^）)\]]{1,30}[）)\]]/.test(line)) return;

    const groups = Array.from(line.matchAll(/[（(\[]([^）)\]]*)[）)\]]/g)).map(function (m) { return tidy(m[1]); });
    let author = "";
    const authorCands = groups.filter(function (g) {
      return g.length >= 2 && !LANG_TAG.test(g) && !/^v?\d+(\.\d+)*$/.test(g) && /[A-Za-z\u3400-\u9fff]/.test(g);
    });
    if (authorCands.length) author = authorCands.sort(function (a, b) { return b.length - a.length; })[0];
    let n = line.replace(/\s*[（(\[][^）)\]]*[）)\]]\s*/g, " ").replace(/_/g, " ")
      .replace(/\s+v?\d+(?:\.\d+)+[a-zA-Z]?\s*$/i, " ")
      .replace(/\s*\.[A-Za-z0-9]{2,5}\s*$/i, " ");
    n = cleanName(n);
    if (!n || n.length < 2) return;
    const item = baseItem({
      n: n, p: plat, d: "", t: "",
      g: author, ai: detectAI(line), v: detectVersion(line), k: "catalog",
      src: cfg.id, u: cfg.url, note: "论坛机种更新日志条目；原帖按月追加，未逐条标注发布日期。"
    }, { permalink: false, explicitPlatform: !!plat && plat !== "其他" });
    if (item) out.push(item);
  });
  return out;
}

/* ------------------------------ 汇总帖：竖线分隔清单 ------------------------------ */
/**
 * 遊戲年代《2026 年 GBA 汉化游戏汇总》用全角竖线：
 *   《游戏名》｜汉化者｜版本/说明：简介
 * 分类小标题（如「动作角色扮演」）与统计行直接跳过。
 */
function parsePipeCatalog(html, cfg) {
  cfg = cfg || {};
  const out = [];
  const lines = limitLines(linesOf(html).filter(function (x) {
    return x.length >= 8 && x.length <= 200 && !BAD_FORUM_LINE.test(x) &&
      !/统计|更新至|目录|提示|感谢|发表于|Powered|Archiver/.test(x);
  }), cfg.maxItems);
  lines.forEach(function (raw) {
    const parts = raw.split(/[｜|]/).map(function (x) { return tidy(x); }).filter(Boolean);
    if (parts.length < 2) return;
    const n = cleanName(parts[0]);
    if (!n || n.length < 2) return;
    let author = parts[1], tail = parts.slice(2).join(" ");
    const ci = author.search(/[：:]/);
    if (ci > 1) { tail = tidy(author.slice(ci + 1)) + " " + tail; author = tidy(author.slice(0, ci)); }
    if (/^(?:暂无|未知|无)$/.test(author)) author = "";
    const item = baseItem({
      n: n, p: cfg.platform || "其他", d: "", t: "",
      g: tidy(author).slice(0, 30), ai: detectAI(raw), v: detectVersion(tail),
      k: "catalog", src: cfg.id, u: cfg.url,
      note: tidy(tail).slice(0, 170) || "竖线清单条目；版本与说明见原帖。"
    }, { permalink: false, explicitPlatform: !!cfg.platform });
    if (item) out.push(item);
  });
  return out;
}

/* ------------------------------ 汇总帖：汉化者在前 ------------------------------ */
/**
 * 遊戲年代 NDS 汇总帖的顺序是「汉化者 —— 游戏名（可多个、顿号分隔） —— 说明」，
 * 与常见的「游戏名 —— 汉化者 —— 说明」相反，需要单独处理，否则会把汉化者当游戏名。
 */
function parseAuthorFirstCatalog(html, cfg) {
  cfg = cfg || {};
  const out = [];
  const lines = linesOf(html).filter(function (x) {
    return x.length >= 8 && x.length <= 200 && !BAD_FORUM_LINE.test(x) &&
      !/Hidden Message|^链接[：:]|感谢以下|发表于|Powered|Archiver/.test(x);
  });
  limitLines(lines, cfg.maxItems).forEach(function (raw) {
    const parts = raw.split(/\s+——\s+/);
    if (parts.length < 3) return;
    const author = tidy(parts[0]);
    const names = parts[1];
    const desc = parts.slice(2).join(" —— ");
    if (!author || /^(?:暂无|未知|无)$/.test(author)) return;
    names.split(/[、,，]/).forEach(function (one) {
      const n = cleanName(one);
      if (!n || n.length < 2) return;
      const item = baseItem({
        n: n, p: cfg.platform || "其他", d: "", t: "",
        g: author.slice(0, 30), ai: detectAI(raw), v: detectVersion(raw),
        k: "catalog", src: cfg.id, u: cfg.url, note: tidy(desc).slice(0, 170)
      }, { permalink: false, explicitPlatform: !!cfg.platform });
      if (item) out.push(item);
    });
  });
  return out;
}

/* ------------------------------ 平台目录：方括号清单 ------------------------------ */
/** 全机种社区《XX汉化游戏全集》行如「游戏名 (版本) (简) [汉化组][日版汉化].md」 */
const CATALOG_TAG = /^(?:简|繁|简中|繁中|简繁|简&繁|国行简中|台版官中|官方繁中|官方简中|日版汉化|中文|汉化版|测试版|体验版|公测版|AI|AI翻译|未知|未汉化|原版|待补|Disc\s*\d+|[（(]?\d+(?:\.\d+)?\s*(?:Mb|GB|KB)[）)]?|Japan|USA|Europe|En|简中语音|STG|ACT|RPG|SRPG|SLG|AVG|PUZ|SPG|FT|TBG|ETC|RAC|CARD|ADV|ARC|SIM|RTS|FPS|横版|动作|冒险|策略|竞速|射击|角色扮演)/i;
function catalogAuthor(line) {
  const groups = [];
  (String(line).match(/[\[【]([^】\]]{2,30})[】\]]/g) || []).forEach(function (x) {
    groups.push({ tag: x.slice(1, -1), bracket: true });
  });
  (String(line).match(/[（(]([^()（）]{2,30})[）)]/g) || []).forEach(function (x) {
    groups.push({ tag: x.slice(1, -1), bracket: false });
  });
  const cands = groups.filter(function (g) {
    const t = tidy(g.tag);
    return t.length >= 2 && t.length <= 24 && !CATALOG_TAG.test(t) &&
      !/^\d+(?:\.\d+)*$/.test(t) && !/^(?:v|V)?\d+\.\d+/.test(t) && /[A-Za-z\u3400-\u9fff]/.test(t);
  });
  if (!cands.length) return "";
  cands.sort(function (a, b) {
    const score = function (g) {
      const t = tidy(g.tag);
      let s = t.length >= 3 ? 1 : 0;
      if (/汉化组|小组|Team|字幕组|组$/.test(t)) s += 3;
      if (/汉化|翻译|修正|润色/.test(t)) s += 2;
      if (g.bracket) s += 2;
      return s;
    };
    return score(b) - score(a);
  });
  return tidy(cands[0].tag).slice(0, 30);
}
function parseBracketCatalog(html, cfg) {
  cfg = cfg || {};
  let s = String(html || "");
  // 只看楼主主帖，回复区常有「感谢分享」与广告，不能混进目录
  const i = s.indexOf("postmessage_");
  if (i >= 0) {
    const j = s.indexOf("postmessage_", i + 20);
    s = s.slice(i, j > 0 ? j : i + 300000);
  }
  let lines = L.linesOf(s);
  const listAt = lines.findIndex(function (x) { return /以下是游戏目录列表|游戏目录列表/.test(x); });
  if (listAt >= 0) lines = lines.slice(listAt + 1);
  const STOP = /^(?:游客|资源采用|QQ群|QQ\d|发表于|回复|举报|沙发|板凳|地板|积分|楼主|电梯直达|本主题由|下载附件|Processed in|感谢|官方QQ)|Hidden Message|^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/;
  const candidates = [];
  for (const raw of lines) {
    const line = tidy(raw);
    if (STOP.test(line)) break;
    if (line.length < 3 || line.length > 110) continue;
    if (BAD_FORUM_LINE.test(line)) continue;
    if (!/[\[【（(]/.test(line)) continue;
    candidates.push(line);
  }
  const out = [];
  limitLines(candidates, cfg.maxItems).forEach(function (line) {
    const n = cleanName(String(line)
      .replace(/\.(?:bin|md|iso|zip|chd|cue|rar|7z|nsp|nes|gb|gbc|gba|nds|z64|wua|wbfs|elf|srm|sav|rom|img|ccd|toc|mdf|mds|fba)\b/gi, " ")
      .replace(/[\[【][^】\]]{0,32}[】\]]/g, " ")
      .replace(/[（(][^()（）]{0,32}[）)]/g, " ")
      .replace(/(?:CD|Disc|碟|盘)\s*\d+\s*$/i, " "));
    if (!n || n.length < 2 || n.length > 60) return;
    let v = detectVersion(line);
    if (/^\d+(?:\.\d+)?\s*(?:Mb|GB|KB)$/i.test(v)) v = ""; // 文件大小不是版本号
    const item = baseItem({
      n: n, p: cfg.platform || "其他", d: "", t: "",
      g: catalogAuthor(line), ai: detectAI(line), v: v,
      k: "catalog", src: cfg.id, u: cfg.url,
      note: "全机种社区平台目录条目；版本 / 语言 / 汉化署名见原帖。"
    }, { permalink: false, explicitPlatform: !!cfg.platform });
    if (item) out.push(item);
  });
  return out;
}

/* ------------------------------ 全游网：ROM 仓库中文收录 ------------------------------ */
/**
 * https://www.youxi360.net/roms 是「中文 ROM 仓库」的更新列表，不是汉化发布动态。
 * 这里只取「最新更新」列表里的机种 / 原名 / 年份 / 收录时间等元数据，
 * 一律标为 catalog（存量清单），u 指向站内详情页，绝不采任何 ROM / 下载直链。
 */
function parseYx360Roms(html, cfg) {
  cfg = cfg || {};
  const s = String(html || "");
  const base = cfg.url || "https://www.youxi360.net/roms";
  const out = [];
  const seen = {};
  function add(raw) {
    if (!raw.u || seen[raw.u]) return;
    seen[raw.u] = 1;
    const item = baseItem(Object.assign({
      k: "catalog", src: cfg.src || "youxi360-roms-auto"
    }, raw), { permalink: true, explicitPlatform: true });
    if (item) out.push(item);
  }

  // 主列表：每条 content-item 含机种、原名、年份、出品公司与收录时间
  Array.from(s.matchAll(/<div class="content-item clearfix">([\s\S]*?)<\/li>/g)).forEach(function (m) {
    const b = m[1];
    const hm = b.match(/href="([^"]*\/roms\/detail\/\d+)"/i);
    if (!hm) return;
    const u = absoluteUrl(hm[1], base);
    if (!u) return;
    const tm = b.match(/<a[^>]*title="([^"]+)"/i);
    const name = tidy(tm ? tm[1] : "");
    if (!name) return;
    const en = (b.match(/<h3[^>]*title="([^"]*)"/i) || [])[1] || "";
    const mach = (b.match(/所属机种：([^<]+)/) || [])[1] || "";
    const genre = (b.match(/游戏类型：([^<]+)/) || [])[1] || "";
    const emu = (b.match(/模拟软件：([^<]+)/) || [])[1] || "";
    const year = (b.match(/出品年份：\s*((?:19|20)\d{2})/) || [])[1] || "";
    const company = (b.match(/出品公司：([^<]+)/) || [])[1] || "";
    const upd = (b.match(/class="list-time"[^>]*>[\s\S]*?(20\d{2}-\d{2}-\d{2})/) || [])[1] || "";
    const p = detectPlatform(mach.replace(/^中文/, ""), "") || "其他";
    const bits = [];
    if (en && en !== name) bits.push("原名 " + tidy(en));
    if (genre) bits.push("类型 " + tidy(genre));
    if (emu) bits.push("模拟软件 " + tidy(emu));
    if (year) bits.push("出品年份 " + year);
    if (company) bits.push("出品 " + tidy(company));
    bits.push("ROM仓库收录条目，非汉化发布动态；仅索引元数据，下载请到原页面自行判断");
    add({ n: name, p: p, d: upd, t: upd ? "list" : "", g: "", v: "",
          k: "catalog", u: u, note: bits.join("；") });
  });

  // 顶部「最新更新」轮播：补上主列表里没有的条目，字段较少
  Array.from(s.matchAll(/<a class="games-list-update-item[^>]*href="([^"]*\/roms\/detail\/\d+)"[^>]*title="([^"]*)"[\s\S]*?<\/a>/gi)).forEach(function (m) {
    const u = absoluteUrl(m[1], base);
    if (!u || seen[u]) return;
    const pm = m[0].match(/class="update-item-type2">([^<]+)</i);
    const p = detectPlatform((pm ? pm[1] : "").replace(/^中文/, ""), "") || "其他";
    add({ n: tidy(m[2]), p: p, d: "", t: "", g: "", v: "", k: "catalog", u: u,
          note: "ROM仓库最新更新条目（轮播区），非汉化发布动态；仅索引元数据，下载请到原页面" });
  });
  return out;
}

/* ------------------------------ 老机库：平台中文全集清单 ------------------------------ */
// 单行样例：
//   0001 - SD高达G世纪A[Advance汉化组](v1.4)(简)(144Mb)
//   003 - 超级机器人大战F[简][v1.0Fix][WGF]
//   0004 - Love Plus爱相随 文本汉化版(繁)(JP)(akairyusei)(2047.99Mb)
//   001 - 超级马里奥世界 (繁)(汉化修正版20190816)(Nokoh)(6Mb)
const LANG_TOKEN = /^(?:简|繁|简体|繁体|简中|繁中|英|日|韩|多语|中文|简&繁|繁&简|简繁|日英|汉化|国行)(?:菜单|语音|字幕)?$/i;
const REGION_TOKEN = /^(?:JP|US|CN|EU|KR|HK|TW|AS|日版|美版|欧版|国行|亚版|日|美|欧)$/i;
const SIZE_TOKEN = /^[\d.]+\s*(?:MB|GB|KB|M|G|Kb|Mb|Gb)$/i;
const TYPE_TOKEN = /^(?:ACT|RPG|STG|SLG|FTG|PUZ|RAC|ETC|TAB|AVG|SPG|SIM|SRT|ARPG|FPS|CAG|MUG|PNZ|BET|PZL|CARD|BCD|EDU|HACK)$/i;

/** 从老机库的一行清单里抽出游戏名 / 汉化者 / 版本。括号里位置不固定，按 token 性质分类。 */
function parseLaojikuLine(line) {
  let s = String(line || "").trim().replace(/^\d{2,5}\s*[-－—、.]\s*/, "");
  if (!s || s.length < 2 || s.length > 120) return null;
  const brackets = [];
  s = s.replace(/[\[\(（]([^\[\]()（）]{1,32})[\]\)）]/g, function (all, inner) {
    const t = String(inner).trim();
    if (!t) return all;
    brackets.push(t);
    return " ";
  });
  const name = tidy(s.replace(/\s+/g, " ")).replace(/[\s\-–—]$/, "");
  if (!name || name.length < 2) return null;
  let g = "", v = "";
  const groups = [];
  brackets.forEach(function (b) {
    if (LANG_TOKEN.test(b) || REGION_TOKEN.test(b) || SIZE_TOKEN.test(b) || TYPE_TOKEN.test(b)) return;
    groups.push(b);
  });
  // 版本：只接受以 v 开头、且版本主体在前的 token，避免把「1.1动画修复版+纯净字幕」整段当版本
  for (let i = 0; i < groups.length; i++) {
    const t = groups[i];
    if (!/^v\d/i.test(t)) continue;
    const m = t.match(/^v\d+(?:[.\-_]\d+)*(?:[A-Za-z]{1,6})?/i);
    v = m ? m[0] : t.slice(0, 20);
    groups.splice(i, 1);
    break;
  }
  // 汉化者：排除纯版本 / 纯日期 / 纯数字 / 描述性短语。注意「XX汉化组」是正常汉化者名，不能一刀切排除「汉化」
  const desc = /^(?:汉化版|汉化至|中文版|修正版|补完版|测试版|完全版|典藏版|终极版|加强版|纪念版|重置版|复刻版|移植版|新dump|动画修复|纯净字幕|美版|日版|欧版|完整汉化|未汉化|非汉化|DLC|汉化[Vv]?\d)/i;
  for (let i = 0; i < groups.length; i++) {
    const t = groups[i];
    if (/^\d{4,8}$/.test(t) || /^\d+$/.test(t)) continue;
    if (/^(?:[A-Za-z]{1,8})?汉化[Vv]?\d/.test(t) || /^v\d/i.test(t) || SIZE_TOKEN.test(t)) continue;
    if (desc.test(t)) continue;
    if (/[版修正确定说明至话关卡]/i.test(t) && t.length > 11 && !/汉化组|汉化社|小组|工作室/i.test(t)) continue;
    if (t.length <= 20) { g = t; groups.splice(i, 1); break; }
  }
  return { n: name, g: g.slice(0, 30), v: v.slice(0, 20) };
}

/** 老机库单平台清单页：解析「0001 - 游戏名(简)[汉化组](JP)(类型)(大小)」形式的行。 */
function parseLaojikuCatalog(html, cfg) {
  cfg = cfg || {};
  const src = cfg.src || "laojiku-catalog";
  const url = cfg.url || "";
  const platform = String(cfg.platform || "").toUpperCase();
  const lines = linesOf(html);
  const out = [];
  const seen = {};
  lines.forEach(function (line) {
    if (!/^\d{2,5}\s*[-－—、.]\s*\S/.test(line)) return;
    const r = parseLaojikuLine(line);
    if (!r) return;
    const key = (r.n + "|" + platform).toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    const it = baseItem({
      n: r.n, p: platform, d: "", t: "", g: r.g, v: r.v, k: "catalog",
      src: src, u: url,
      note: "老机库《" + platform + "中文游戏全集》收录条目；存量清单，非发布动态，仅索引元数据"
    }, { permalink: !!url, explicitPlatform: !!platform });
    if (it) out.push(it);
  });
  return limitLines(out, Number(cfg.maxItems) || 0);
}

module.exports = {
  parseBiliFeed, parseBiliArticles, parseBiliOpus, parseYx360List, parseYx360Title,
  parseYx360Roms, parseLaojikuLine, parseLaojikuCatalog,
  parseForumIndex, parseReleaseThread, parseSummaryThread, parseLogThread,
  parsePipeCatalog, parseAuthorFirstCatalog, parseBracketCatalog,
  tsToDate, baseItem
};
