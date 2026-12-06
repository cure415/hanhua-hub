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

const MIN_INTERVAL = 10800; // 3 小时（秒）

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
        'status'   => 'skipped',
        'reason'   => 'too_soon',
        'nextIn'   => MIN_INTERVAL - $age,
        'lastRun'  => date('c', $last),
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 仅同步核心数据文件（auto-data.js / data/auto.json / data/report.json / 单文件版）
$result = hanhuaSync(CORE_FILES);

if (!empty($result['error']) && $result['error'] === 'busy') {
    echo json_encode(['status' => 'busy', 'message' => '已有同步任务在运行'], JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode(array_merge(['status' => $result['failed'] > 0 ? 'partial' : 'ok'], $result), JSON_UNESCAPED_UNICODE);
