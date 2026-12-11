/* ============================================================================
 * 复古汉化发布台 · 抓取源配置
 * 新增源只需往 SOURCES 里加一项，并在 fetch.js 的 dispatch 里复用已有 kind。
 * 所有 URL 都是发布者 / 论坛的公开页面；不采集网盘、ROM、ISO 直链。
 * ==========================================================================*/
"use strict";

const SOURCES = [
  {
    id: "bili-daily", kind: "bili", enabled: true,
    name: "B站《汉化情报汇总》每日专栏（自动抓取）", type: "社区汇总 · 自动",
    url: "https://space.bilibili.com/419762769/dynamic",
    desc: "作者「紫琥珀姐姐」每天发布一篇按平台逐条列出的汉化情报汇总。通过作者动态流发现最新专栏，再解析正文里的【平台】游戏名、汉化发布者、发布日期与原始视频地址。",
    mid: 419762769, maxOpus: 3, lookbackDays: 12
  },
  {
    id: "youxi360-auto", kind: "youxi360", enabled: false,
    name: "全游网 · 模拟资讯「汉化情报」栏目（已停用：HTTP 418）", type: "资讯站 · 自动",
    url: "https://www.youxi360.net/news/emu/34-1.html",
    desc: "原按日更新的「汉化情报」新闻栏目。站方对定时抓取返回 HTTP 418（反爬风控），已改用同站 /roms 仓库作为替代源；解析器保留以便风控解除后恢复。",
    maxPages: 2, maxPosts: 24, lookbackDays: 7
  },
  {
    id: "youxi360-roms-auto", kind: "youxi360Roms", enabled: true,
    name: "全游网 · ROM 仓库中文收录（自动抓取）", type: "ROM 仓库 · 自动",
    url: "https://www.youxi360.net/roms",
    desc: "同站的中文 ROM 仓库更新页。只取「最新更新」列表里的中文标题、机种标签、原名、年份与收录时间，标为存量清单；链接指向站内详情页，不采集 ROM / 下载直链，也不冒充汉化发布动态。",
    maxItems: 20
  },
  {
    id: "laojiku-catalog", kind: "laojikuCatalog", enabled: true,
    name: "老机库 · 各机种中文游戏全集（自动抓取）", type: "ROM 仓库 · 自动",
    url: "https://laojiku.com/",
    desc: "爱好者自建整理库，按机种维护「中文游戏全集」清单，格式规范（游戏名 + 语言 + 汉化者 + 版本 + 大小）。解析清单行里的游戏名、汉化者与版本，标为存量清单；链接指向站内清单页，不采集网盘地址或镜像。每机种均匀取样，避免单个仓库淹没发布流。",
    maxItems: 40,
    pages: [
      { id: 8, platform: "3DS" }, { id: 22, platform: "GB" }, { id: 24, platform: "GBC" },
      { id: 26, platform: "GBA" }, { id: 31, platform: "NDS" }, { id: 36, platform: "NGPC" },
      { id: 39, platform: "PSP" }, { id: 44, platform: "PSV" }, { id: 47, platform: "WSC" },
      { id: 73, platform: "Wii" }, { id: 74, platform: "PS3" }, { id: 77, platform: "PS1" },
      { id: 80, platform: "DC" }, { id: 81, platform: "NGC" }, { id: 84, platform: "SS" },
      { id: 87, platform: "FC" }, { id: 89, platform: "MD" }, { id: 92, platform: "N64" },
      { id: 94, platform: "SFC" }, { id: 97, platform: "PS2" }, { id: 98, platform: "WiiU" },
      { id: 104, platform: "XBOX360" }, { id: 106, platform: "WS" }
    ]
  },
  {
    id: "a9vg-index-auto", kind: "forumIndex", enabled: true,
    name: "A9VG · PS2综合讨论区汉化发布帖（自动发现）", type: "论坛 · 自动",
    url: "https://bbs.a9vg.com/archiver/?fid-19.html",
    desc: "从 PS2 综合讨论区的 Archiver 版块索引里筛出新的「汉化发布 / 中文补丁」主题帖，逐帖解析标题中的机型与游戏名、发帖日期和 AI 说明。",
    titleInclude: /汉化发布|汉化版发布|简体中文补丁|中文补丁|中文化|汉化测试/,
    titleExclude: /汇总|总结|工具|管理器|金手指|模拟器|存档|FMCB|HDL|LaunchELF|系统|教程|求助|请问|合集|中文版，菜单|黑屏|解决办法|无法运行|怎么|出错|报错|失败|问题|有没有/,
    threadUrl: /tid-\d+\.html/, maxThreads: 8, platform: "PS2",
    postParser: "releaseThread"
  },
  {
    id: "stage1st-index-auto", kind: "forumIndex", enabled: true,
    name: "Stage1st · 游戏论坛汉化补丁帖（自动发现）", type: "论坛 · 自动",
    url: "https://stage1st.com/2b/forum-4-1.html",
    desc: "抓取游戏论坛版块索引里含「汉化 / 简体中文补丁」的新主题，逐帖解析。该版发布频率较低，抓不到新帖属正常。",
    titleInclude: /汉化发布|简体中文补丁|中文补丁|中文化|汉化版|补丁 v\d/,
    titleExclude: /汇总|总结|求助|请问|转载/,
    threadUrl: /thread-\d+/, maxThreads: 5, platform: "PS2",
    postParser: "releaseThread"
  },
  {
    id: "gmerago-sfc-auto", kind: "summaryThread", enabled: true,
    name: "遊戲年代 GO ·《SFC 新汉化汇总》长帖（增量）", type: "论坛清单 · 自动",
    url: "https://www.gmerago.com/archiver?tid-10404.html",
    desc: "按「《游戏名》（汉化组：X）——说明」逐行解析的长帖；每次运行只把新增行（与已有索引去重后）写进结果。",
    platform: "SFC"
  },
  {
    id: "gmerago-ps2-auto", kind: "summaryThread", enabled: true,
    name: "遊戲年代 GO ·《PS2 汉化游戏汇总》长帖（增量）", type: "论坛清单 · 自动",
    url: "https://www.gmerago.com/forum.php?mod=viewthread&tid=10458",
    desc: "PS2 汉化汇总长帖，按行解析新增条目；Archiver 版可读性更好时会自动回退。",
    platform: "PS2",
    fallbackUrl: "https://www.gmerago.com/archiver?tid-10458.html"
  },
  {
    id: "cheatmaker-auto", kind: "summaryThread", enabled: true,
    name: "CheatMaker ·《MD / SS 汉化游戏汇总》长帖（增量）", type: "论坛清单 · 自动",
    url: "https://www.cheatmaker.org/archiver/showtopic-32981.aspx",
    desc: "按「游戏名 —— 汉化者 —— 说明」逐行解析，并依据帖内「MD / Master System / 土星 SS」小标题自动切换机型。",
    platform: "MD"
  },
  {
    id: "quanjizhong-auto", kind: "logThread", enabled: true,
    name: "全机种社区 ·《汉化游戏更新日志》长帖（增量）", type: "论坛清单 · 自动",
    url: "https://www.quanjizhong.top/thread-675-1-1.html",
    desc: "按「机种N：平台（增加X款）」分段、逐行解析带版本 / 语言 / 汉化者标记的条目，每月更新一次的长帖。",
    platform: "其他"
  },

  /* ---- 狼窝论坛：与「游戏年代 GO」同源但独立发布的 2025—2026 平台汇总系列 ---- */
  {
    id: "acgwolf-psp-auto", kind: "summaryThread", enabled: true,
    name: "狼窝论坛 ·《PSP 汉化游戏汇总（2025—2026）》", type: "论坛清单 · 自动",
    url: "https://acgwolf.com/discuz/viewthread.php?tid=58999",
    desc: "按「游戏名 —— 汉化者 —— 说明」逐行解析的 PSP 平台长帖，约 50 条；与游戏年代 GO 的汇总独立维护，互为备份。",
    platform: "PSP"
  },
  {
    id: "acgwolf-ps1-auto", kind: "summaryThread", enabled: true,
    name: "狼窝论坛 ·《PS1 汉化游戏汇总（2025—2026）》", type: "论坛清单 · 自动",
    url: "https://acgwolf.com/discuz/viewthread.php?tid=59000",
    desc: "PS1 汉化汇总长帖，补齐冷门日版 RPG / 恐怖冒险等条目，不采集站内下载区。",
    platform: "PS1"
  },
  {
    id: "acgwolf-ps2-auto", kind: "summaryThread", enabled: true,
    name: "狼窝论坛 ·《PS2 汉化游戏汇总（2025—2026）》", type: "论坛清单 · 自动",
    url: "https://acgwolf.com/discuz/viewthread.php?tid=59001",
    desc: "PS2 汉化汇总长帖，按行提取游戏名、汉化者与一句话说明；与 A9VG / 3DM 的 PS2 帖交叉去重。",
    platform: "PS2"
  },
  {
    id: "acgwolf-md-auto", kind: "summaryThread", enabled: true,
    name: "狼窝论坛 ·《MD 汉化游戏汇总（2025—2026）》", type: "论坛清单 · 自动",
    url: "https://acgwolf.com/discuz/viewthread.php?tid=59002",
    desc: "MD 汉化汇总长帖，覆盖战棋 / RPG / 格斗等类型，重复条目按「平台 + 游戏名」自动合并。",
    platform: "MD"
  },
  {
    id: "acgwolf-3ds-auto", kind: "summaryThread", enabled: true,
    name: "狼窝论坛 ·《3DS 汉化游戏汇总（2025—2026）》", type: "论坛清单 · 自动",
    url: "https://acgwolf.com/discuz/viewthread.php?tid=59003",
    desc: "3DS 汉化汇总长帖，约 45 条，含 AI 汉化与官译移植标注；正文来自论坛公开页。",
    platform: "3DS"
  },

  /* ---- 遊戲年代 GO：新增 GBA / NDS / MD 三个清单帖（两种特殊行格式） ---- */
  {
    id: "gmerago-gba-auto", kind: "pipeCatalog", enabled: true,
    name: "遊戲年代 GO ·《2026 年 GBA 汉化游戏汇总》（增量）", type: "论坛清单 · 自动",
    url: "https://gmerago.com/archiver/?tid-10388.html",
    desc: "51 款 GBA 汉化清单，行格式为「游戏名｜汉化者｜版本：说明」；按类型分段，逐行提取并按版本标注 AI。",
    platform: "GBA"
  },
  {
    id: "gmerago-nds-auto", kind: "authorFirstCatalog", enabled: true,
    name: "遊戲年代 GO ·《NDS 汉化游戏汇总（2025—2026）》（增量）", type: "论坛清单 · 自动",
    url: "https://www.gmerago.com/archiver/?tid-10476.html",
    desc: "NDS 清单的行序是「汉化者 —— 游戏名（可多款）—— 说明」，解析时先交换字段再按顿号拆成单款，避免把汉化者当游戏名。",
    platform: "NDS"
  },
  {
    id: "gmerago-md-auto", kind: "summaryThread", enabled: true,
    name: "遊戲年代 GO ·《MD 汉化游戏汇总（2025—2026）》（增量）", type: "论坛清单 · 自动",
    url: "https://www.gmerago.com/archiver/?tid-10461.html",
    desc: "MD 汉化汇总长帖，与 CheatMaker / 狼窝论坛的 MD 帖内容重叠但独立发布，仅用于交叉发现新增条目。",
    platform: "MD"
  },

  /* ---- 全机种社区：按平台维护的「汉化游戏全集」目录（只取目录行，不碰网盘区） ---- */
  {
    id: "qzz-fc-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《FC 汉化游戏精选》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-19-1-1.html",
    desc: "按「游戏名 (版本) (语言) [汉化组]」逐行解析的 FC 汉化目录；原表近千款，均匀取样 60 条避免挤压最新发布流。",
    platform: "FC", maxItems: 60
  },
  {
    id: "qzz-gb-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《GB 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-35-1-1.html",
    desc: "GB 平台汉化目录，紧贴主帖「以下是游戏目录列表」之后解析，回复区与网盘提示一律跳过。",
    platform: "GB", maxItems: 60
  },
  {
    id: "qzz-gbc-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《GBC 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-40-1-1.html",
    desc: "GBC 平台汉化目录，均匀取样 60 条；版本、语言与汉化署名保留在备注里，链接不在索引落地。",
    platform: "GBC", maxItems: 60
  },
  {
    id: "qzz-gba-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《GBA 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-45-1-1.html",
    desc: "GBA 平台汉化目录，与遊戲年代 GBA 竖线清单互补；同名同平台条目自动去重。",
    platform: "GBA", maxItems: 60
  },
  {
    id: "qzz-nds-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《NDS 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-56-1-1.html",
    desc: "NDS 平台汉化目录，原表上千行，均匀取样 60 条；不采集回帖里的网盘分享区。",
    platform: "NDS", maxItems: 60
  },
  {
    id: "qzz-n64-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《N64 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-28-1-1.html",
    desc: "N64 是原索引薄弱平台（此前仅 3 条），此目录可一次性补齐代表性汉化条目。",
    platform: "N64", maxItems: 60
  },
  {
    id: "qzz-ngc-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《NGC 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-81-1-1.html",
    desc: "NGC 平台汉化目录，补齐生化危机 4、银河战士等冷门官中 / 民间汉化版本。",
    platform: "NGC", maxItems: 60
  },
  {
    id: "qzz-ss-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《SS 土星汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-126-1-1.html",
    desc: "土星 SS 汉化目录，按行提取游戏名与汉化组；多碟版本按「平台 + 游戏名」合并为一条。",
    platform: "SS", maxItems: 60
  },
  {
    id: "qzz-wii-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《Wii 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-226-1-1.html",
    desc: "Wii 汉化目录（原帖 132 款），逐行解析版本 / 语言 / 汉化组，跳过附件与回帖提示。",
    platform: "WII", maxItems: 60
  },
  {
    id: "qzz-wiiu-catalog", kind: "bracketCatalog", enabled: true,
    name: "全机种社区 ·《WiiU 汉化游戏全集》目录", type: "平台目录 · 自动",
    url: "https://www.quanjizhong.top/thread-248-1-1.html",
    desc: "WiiU 汉化目录，原表约 200 行，均匀取样 60 条，与现有 WiiU 日志条目交叉去重。",
    platform: "WiiU", maxItems: 60
  }
];

/** 页面「数据源」面板要展示的字段 */
function sourceDescriptor(s, generatedAt) {
  return {
    id: s.id, name: s.name, type: s.type, url: s.url,
    updated: generatedAt ? generatedAt.slice(0, 10) + " 自动" : "待首次抓取",
    desc: s.desc
  };
}

module.exports = { SOURCES: SOURCES, sourceDescriptor: sourceDescriptor };
