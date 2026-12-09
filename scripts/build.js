/* ============================================================================
 * 把源码版打包成可离线双击 / 直接转发的单文件版 index-standalone.html
 * 每次抓取后都要跑一次，让单文件版也带上最新的自动条目。
 *
 * 兼容 index.html 的两种脚本加载方式：
 *   1) document.write 动态注入带 ?v= 版本号的脚本（新版，绕开浏览器缓存）
 *   2) 静态 <script src="xxx.js"></script>（老版）
 * 单文件版本身自包含，不需要版本号与访问触发同步，统一内联成静态脚本。
 * ==========================================================================*/
"use strict";

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

function read(file) { return fs.readFileSync(path.join(ROOT, file), "utf8"); }
function inlineScript(code) { return "<script>\n" + String(code).replace(/<\/script/gi, "<\\/script") + "\n</script>"; }
function inlineAll(files) { return files.map(function (f) { return inlineScript(read(f)); }).join("\n"); }

let html = read("index.html");

/* ---- 1. 样式内联（两种模式都需要） ---- */
const cssTag = '<link rel="stylesheet" href="styles.css">';
if (html.indexOf(cssTag) < 0) throw new Error("index.html 里找不到样式引用：" + cssTag);
html = html.replace(cssTag, "<style>\n" + read("styles.css") + "\n</style>");

/* ---- 2. 脚本内联 ---- */
const SCRIPTS = ["fingerprint.js", "data.js", "auto-data.js", "overrides.js", "app.js"];
const VERSIONED_MARKER = "/* HANHUA_VERSIONED_SCRIPTS";
const ACCESS_MARKER = "/* HANHUA_ACCESS_SYNC";

// 用标记找到整段 <script>...</script>，避免误伤其它脚本块
function replaceScriptBlock(haystack, marker, replacement) {
  const m = haystack.indexOf(marker);
  if (m < 0) return null;
  const start = haystack.lastIndexOf("<script>", m);
  const close = haystack.indexOf("</script>", m);
  if (start < 0 || close < 0 || close < start) throw new Error("脚本块边界异常：" + marker);
  return haystack.slice(0, start) + replacement + haystack.slice(close + "</script>".length);
}

const versioned = replaceScriptBlock(html, VERSIONED_MARKER, inlineAll(SCRIPTS));
if (versioned !== null) {
  html = versioned;
  // 单文件版自包含，去掉访问触发同步脚本（file:// 下 fetch 无意义）
  const noAccess = replaceScriptBlock(html, ACCESS_MARKER, "");
  if (noAccess !== null) html = noAccess;
} else {
  // 兼容老版：逐个替换静态标签
  SCRIPTS.forEach(function (f) {
    const tag = '<script src="' + f + '"></script>';
    if (html.indexOf(tag) < 0) throw new Error("index.html 里找不到引用：" + tag);
    html = html.replace(tag, inlineScript(read(f)));
  });
}

if (/<script src=|<link[^>]+href="styles\.css"/.test(html)) throw new Error("仍有未内联的外部资源");
if (!html.includes("window.HANHUA_AUTO")) throw new Error("单文件版缺少自动数据");

fs.writeFileSync(path.join(ROOT, "index-standalone.html"), html, "utf8");
console.log("已生成 index-standalone.html（" + Buffer.byteLength(html) + " 字节）");
