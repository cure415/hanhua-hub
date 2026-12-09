<?php
/* ============================================================================
 * hanhua-hub · 访问触发入口（免费主机无 Cron 的替代方案）
 * ----------------------------------------------------------------------------
 * index.html 在页面加载后异步请求本文件；距上次同步满 3 小时才真正执行，
 * 否则立即返回 skipped。只同步核心数据文件，控制单次耗时。
 *
 * 返回 JSON：{ "status": "ok|skipped|busy|error", "changed": N, ... }
 * ==========================================================================*/
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

$GLOBALS['HANHUA_SILENT'] = true; // 不把日志打到网页输出里
require_once __DIR__ . '/sync.php';
// 只引入函数，不会输出（本文件才是入口）。文件缺失时降级，不影响原有触发同步。
$linksFile = __DIR__ . '/cpanel-links.php';
if (is_file($linksFile)) require_once $linksFile;

const MIN_INTERVAL = 10800; // 3 小时（秒）

// 每次页面访问都顺手清理过期的临时网盘链接（24 小时 TTL），成本极低
$linksPurged = function_exists('hanhuaLinksPurge') ? hanhuaLinksPurge() : 0;

/**
 * 当前数据版本：取 auto-data.js 的修改时间（秒）。
 * 前端把它作为脚本 URL 的 ?v= 参数，浏览器就不会再用旧缓存。
 * 每次响应都带上，无论本次是否真的同步（别人触发过、我这边缓存旧也要能更新）。
 */
function dataVersion(): string
{
    $root = getenv('HANHUA_ROOT') ?: dirname(__DIR__);
    if (!is_file($root . '/index.html') && is_file(__DIR__ . '/index.html')) $root = __DIR__;
    $f = $root . '/auto-data.js';
    return is_file($f) ? (string)@filemtime($f) : '';
}

$stateFile = __DIR__ . '/last-sync.json';
$now = time();
$last = 0;
if (is_file($stateFile)) {
    $j = json_decode((string)@file_get_contents($stateFile), true);
    if (is_array($j) && !empty($j['lastRun'])) {
        $t = strtotime($j['lastRun']);
        if ($t !== false) $last = $t;
    }
}

$age = $now - $last;
if ($last > 0 && $age < MIN_INTERVAL) {
    echo json_encode([
        'status'      => 'skipped',
        'reason'      => 'too_soon',
        'nextIn'      => MIN_INTERVAL - $age,
        'lastRun'     => date('c', $last),
        'version'     => dataVersion(),
        'linksPurged' => $linksPurged,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 仅同步核心数据文件（auto-data.js / data/auto.json / data/report.json / 单文件版）
$result = hanhuaSync(CORE_FILES);

if (!empty($result['error']) && $result['error'] === 'busy') {
    echo json_encode(['status' => 'busy', 'message' => '已有同步任务在运行', 'linksPurged' => $linksPurged, 'version' => dataVersion()], JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode(array_merge([
    'status'  => $result['failed'] > 0 ? 'partial' : 'ok',
    'version' => dataVersion(),   // 同步后重新取，确保前端拿到的是新文件的时间戳
    'linksPurged' => $linksPurged,
], $result), JSON_UNESCAPED_UNICODE);
