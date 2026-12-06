<?php
/* ============================================================================
 * hanhua-hub · cPanel 自动同步核心（PHP 8.x，零依赖）
 * ----------------------------------------------------------------------------
 * 两种用法：
 *   1) CLI / cron：  php /home/<user>/public_html/_sync/sync.php
 *   2) 访问触发：    index.html 异步请求 _sync/trigger.php
 *
 * 源地址自动回退：raw.githubusercontent.com → fastly.jsdelivr → cdn.jsdelivr
 * 先写临时文件、校验通过再原子替换；失败保留旧文件；flock 防重叠。
 * ==========================================================================*/
declare(strict_types=1);

const REPO    = 'cure415/hanhua-hub';
const BRANCH  = 'main';
const UA      = 'Mozilla/5.0 (compatible; hanhua-hub-sync/1.0)';
const TIMEOUT = 30;
const LOG_MAX = 524288;

$SOURCES = [
    'https://raw.githubusercontent.com/' . REPO . '/' . BRANCH . '/',
    'https://fastly.jsdelivr.net/gh/' . REPO . '@' . BRANCH . '/',
    'https://cdn.jsdelivr.net/gh/' . REPO . '@' . BRANCH . '/',
];

$FILES = [
    'auto-data.js'          => ['auto-data.js',          100000, 'js_auto'],
    'data/auto.json'        => ['data/auto.json',        100000, 'json_auto'],
    'index-standalone.html' => ['index-standalone.html', 100000, 'html_standalone'],
    'data.js'               => ['data.js',               10000,  'js_data'],
    'overrides.js'          => ['overrides.js',          100,    'js_ov'],
    'data/overrides.json'   => ['data/overrides.json',   100,    'json_any'],
    'data/report.json'      => ['data/report.json',      1000,   'json_report'],
    'data/cache.json'       => ['data/cache.json',       100,    'json_any'],
    'data/pending.json'     => ['data/pending.json',     2,      'json_any'],
    'index.html'            => ['index.html',            5000,   'html_any'],
    'editor.html'           => ['editor.html',           10000,  'html_any'],
    'styles.css'            => ['styles.css',            5000,   'css_any'],
    'app.js'                => ['app.js',                10000,  'js_any'],
    'fingerprint.js'        => ['fingerprint.js',        500,    'js_any'],
];

/** 仅数据文件（访问触发时用，避免拉 14 个文件耗时过长） */
const CORE_FILES = ['auto-data.js', 'data/auto.json', 'data/report.json', 'index-standalone.html'];

$GLOBALS['HANHUA_SILENT'] = false;
$GLOBALS['HANHUA_LOG']    = __DIR__ . '/sync.log';

function logLine(string $s): void
{
    $log = $GLOBALS['HANHUA_LOG'];
    $line = '[' . date('Y-m-d H:i:s P') . '] ' . $s . PHP_EOL;
    if (!$GLOBALS['HANHUA_SILENT']) echo $line;
    @file_put_contents($log, $line, FILE_APPEND | LOCK_EX);
    if (@filesize($log) > LOG_MAX) {
        $tail = @file_get_contents($log);
        if ($tail !== false) {
            @file_put_contents($log, '[...日志已轮转...]' . PHP_EOL . substr($tail, -intval(LOG_MAX / 2)), LOCK_EX);
        }
    }
}

function validate(string $type, string $body, int $min): ?string
{
    $len = strlen($body);
    if ($len < $min) return "内容过短 ($len < $min)";
    if (preg_match('/^\s*<(!doctype|html)/i', $body) && $type !== 'html_any' && $type !== 'html_standalone') {
        return '返回的是 HTML 页面而非数据文件';
    }
    switch ($type) {
        case 'js_auto':
            if (strpos($body, 'window.HANHUA_AUTO') === false) return '缺少 window.HANHUA_AUTO 标记';
            break;
        case 'js_data':
            if (strpos($body, 'window.HANHUA') === false) return '缺少 window.HANHUA 标记';
            break;
        case 'js_ov':
            if (strpos($body, 'HANHUA_OVERRIDES') === false) return '缺少 HANHUA_OVERRIDES 标记';
            break;
        case 'html_standalone':
            if (stripos($body, '<html') === false || strpos($body, 'HANHUA') === false) return '不是完整的单文件版';
            break;
        case 'html_any':
            if (stripos($body, '<html') === false) return '不是 HTML 页面';
            break;
        case 'css_any':
            if (strpos($body, '{') === false || strpos($body, '}') === false) return '不是 CSS 文件';
            break;
        case 'json_auto':
            $j = json_decode($body, true);
            if (!is_array($j) || empty($j['items']) || !is_array($j['items']) || count($j['items']) < 100) {
                return 'JSON 结构异常（items 不足 100 条）';
            }
            break;
        case 'json_report':
            $j = json_decode($body, true);
            if (!is_array($j) || (!isset($j['generatedAt']) && !isset($j[0]))) return 'report 结构异常';
            break;
        case 'json_any':
            json_decode($body, true);
            if (json_last_error() !== JSON_ERROR_NONE) return 'JSON 解析失败：' . json_last_error_msg();
            break;
        case 'js_any':
            if (strlen($body) < 100) return 'JS 文件过短';
            break;
    }
    return null;
}

function fetch(string $url): string
{
    if (!function_exists('curl_init')) throw new RuntimeException('PHP 未启用 curl 扩展');
    $sep = (strpos($url, '?') === false) ? '?' : '&';
    $url .= $sep . 'v=' . time() . '-' . bin2hex(random_bytes(4));
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS      => 5,
        CURLOPT_TIMEOUT        => TIMEOUT,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_USERAGENT      => UA,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER     => ['Accept: */*', 'Cache-Control: no-cache'],
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    if ($err !== '') throw new RuntimeException('curl：' . $err);
    if ($code !== 200) throw new RuntimeException('HTTP ' . $code);
    return (string)$body;
}

/**
 * 执行一次同步，返回统计数组。
 * @param array|null $only 只同步这些远程路径；null 表示全部
 */
function hanhuaSync(?array $only = null): array
{
    global $ROOT, $FILES, $SOURCES;

    $lockFile = sys_get_temp_dir() . '/hanhua-sync.lock';
    $lock = @fopen($lockFile, 'c');
    if ($lock === false) { logLine('无法创建锁文件'); return ['ok' => 0, 'failed' => 1, 'changed' => 0, 'error' => 'lock']; }
    if (!flock($lock, LOCK_EX | LOCK_NB)) { logLine('已有同步任务在运行，本次跳过'); return ['ok' => 0, 'failed' => 0, 'changed' => 0, 'skipped' => 100, 'error' => 'busy']; }

    logLine('===== 开始同步，站点目录：' . $ROOT . ' =====');
    $okCount = 0; $failCount = 0; $skipCount = 0; $changed = 0;
    $list = ($only === null) ? $FILES : array_intersect_key($FILES, array_flip($only));

    foreach ($list as $remote => $spec) {
        [$local, $min, $type] = $spec;
        $target = $ROOT . '/' . $local;
        $dir = dirname($target);
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        if (!is_writable($dir)) { logLine("跳过 $local：目录不可写"); $skipCount++; continue; }

        $body = ''; $lastErr = ''; $sourceUsed = '';
        foreach ($SOURCES as $base) {
            try {
                $body = fetch($base . $remote);
                $err = validate($type, $body, $min);
                if ($err !== null) { $lastErr = $err; continue; }
                $sourceUsed = $base;
                break;
            } catch (Throwable $e) {
                $lastErr = $e->getMessage();
            }
            $body = '';
        }
        if ($body === '') { logLine("失败 $local：$lastErr"); $failCount++; continue; }

        $old = @file_get_contents($target);
        if ($old !== false && $old === $body) { $skipCount++; continue; }

        $tmp = $target . '.sync-tmp';
        if (@file_put_contents($tmp, $body, LOCK_EX) === false) { logLine("失败 $local：临时文件写入失败"); $failCount++; continue; }
        if (!@rename($tmp, $target)) { logLine("失败 $local：替换失败"); @unlink($tmp); $failCount++; continue; }
        @chmod($target, 0644);
        $changed++;
        $okCount++;
        logLine("更新 $local（" . strlen($body) . " 字节）← " . parse_url($sourceUsed, PHP_URL_HOST));
    }

    $state = [
        'lastRun' => date('c'), 'changed' => $changed, 'ok' => $okCount,
        'failed' => $failCount, 'skipped' => $skipCount, 'repo' => REPO . '@' . BRANCH,
    ];
    @file_put_contents(__DIR__ . '/last-sync.json', json_encode($state, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX);
    logLine("===== 完成：更新 $changed / 未变 $skipCount / 失败 $failCount =====");
    flock($lock, LOCK_UN);
    fclose($lock);
    return $state;
}

/* ---------- 根目录推断 ---------- */
$ROOT = getenv('HANHUA_ROOT') ?: dirname(__DIR__);
if (!is_file($ROOT . '/index.html') && is_file(__DIR__ . '/index.html')) $ROOT = __DIR__;

/* ---------- CLI 直接运行时才自动执行 ---------- */
if (PHP_SAPI === 'cli' && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $result = hanhuaSync(null);
    exit($result['failed'] > 0 ? 1 : 0);
}
