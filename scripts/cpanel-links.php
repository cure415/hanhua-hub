<?php
/* ============================================================================
 * hanhua-hub · 临时网盘链接（24 小时自动删除）
 * ----------------------------------------------------------------------------
 * 设计原则：
 *   1) 抓取器仍然不采集、不落盘任何网盘链接 / 提取码；这里只提供「管理员在
 *      原发布页核对后手动补录」的临时通道，且仅限学习交流使用。
 *   2) 每条记录 createdAt + 24h 到期；任何一次 list / purge / 页面访问都会
 *      清理过期条目，过期数据不返回给前端。
 *   3) 公开访问只能读取有效条目；新增 / 删除需要管理口令（hash_equals 校验）。
 *
 * 管理口令二选一：
 *   - 环境变量 HANHUA_LINK_TOKEN
 *   - _sync/links-token.php，内容：<?php return '你的口令';
 * 未配置或仍为 CHANGE_ME 时，公开读取正常，但所有管理操作被拒绝。
 *
 * 数据存储：默认 _sync/links-data.json；可用环境变量 HANHUA_LINK_STORE 改路径。
 * 建议把 _sync/.htaccess 一起上传，禁止直接下载存储文件。
 * ==========================================================================*/
declare(strict_types=1);

const LINK_TTL    = 86400; // 24 小时
const LINK_MAX    = 200;   // 最多同时存在的临时条目
const LINK_TOKEN_PLACEHOLDER = 'CHANGE_ME';

/** 供 trigger.php 复用：返回当前有效条目（顺手清理过期项） */
function hanhuaLinksLoad(): array
{
    $f = hanhuaLinksStore();
    if (!is_file($f)) return [];
    $raw = (string)@file_get_contents($f);
    $j = json_decode($raw, true);
    if (!is_array($j) || !isset($j['items']) || !is_array($j['items'])) return [];

    $now = time();
    $kept = [];
    foreach ($j['items'] as $it) {
        if (!is_array($it)) continue;
        $exp = isset($it['expiresAt']) ? (int)$it['expiresAt'] : 0;
        if ($exp <= $now) continue;
        $kept[] = $it;
    }
    if (count($kept) !== count($j['items'])) hanhuaLinksSave($kept);
    return $kept;
}

/** 清理过期条目，返回删除数量（trigger.php 每次页面访问可调用） */
function hanhuaLinksPurge(): int
{
    $f = hanhuaLinksStore();
    if (!is_file($f)) return 0;
    $j = json_decode((string)@file_get_contents($f), true);
    if (!is_array($j) || !isset($j['items']) || !is_array($j['items'])) return 0;
    $now = time();
    $kept = [];
    foreach ($j['items'] as $it) {
        if (is_array($it) && isset($it['expiresAt']) && (int)$it['expiresAt'] > $now) $kept[] = $it;
    }
    $removed = count($j['items']) - count($kept);
    if ($removed > 0) hanhuaLinksSave($kept);
    return $removed;
}

function hanhuaLinksStore(): string
{
    $env = getenv('HANHUA_LINK_STORE');
    return ($env !== false && $env !== '') ? $env : __DIR__ . '/links-data.json';
}

function hanhuaLinksSave(array $items): bool
{
    $f = hanhuaLinksStore();
    $tmp = $f . '.tmp';
    $json = json_encode(['items' => array_values($items)], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    if ($json === false) return false;
    if (@file_put_contents($tmp, $json, LOCK_EX) === false) return false;
    if (!@rename($tmp, $f)) { @unlink($tmp); return false; }
    @chmod($f, 0600);
    return true;
}

function hanhuaLinksToken(): string
{
    $env = getenv('HANHUA_LINK_TOKEN');
    if ($env !== false && trim($env) !== '') return trim($env);
    $cfg = __DIR__ . '/links-token.php';
    if (is_file($cfg)) {
        $v = @include $cfg;
        if (is_string($v)) return trim($v);
    }
    return '';
}

function hanhuaLinksTokenReady(): bool
{
    $t = hanhuaLinksToken();
    return strlen($t) >= 8 && $t !== LINK_TOKEN_PLACEHOLDER;
}

function hanhuaLinksTokenOk(string $given): bool
{
    if (!hanhuaLinksTokenReady() || $given === '') return false;
    return hash_equals(hanhuaLinksToken(), $given);
}

function hanhuaLinksClean($v, int $max): string
{
    $s = is_scalar($v) ? (string)$v : '';
    $s = preg_replace('/[\x00-\x1F\x7F]/u', '', $s) ?? '';
    $s = trim($s);
    if (function_exists('mb_substr')) return mb_substr($s, 0, $max, 'UTF-8');
    return substr($s, 0, $max);
}

/** 只允许常见网盘域名，且必须是 https；不接收 ROM / ISO 直链 */
function hanhuaLinksValidUrl(string $u): bool
{
    if (!preg_match('#^https://[^\s<>"\']+$#i', $u)) return false;
    $host = strtolower((string)parse_url($u, PHP_URL_HOST));
    if ($host === '') return false;
    $domains = [
        'pan.baidu.com', 'yun.baidu.com', 'pan.quark.cn', 'quark.cn',
        'lanzou.com', 'lanzou.io', 'lanzoui.com', 'lanzousee.com', 'lanzoux.com',
        '123pan.com', '123pan.cn', 'aliyundrive.com', 'alipan.com', 'xunlei.com',
    ];
    foreach ($domains as $d) {
        if ($host === $d || substr($host, -strlen($d) - 1) === '.' . $d) return true;
    }
    return false;
}

function hanhuaLinksPublic(array $it): array
{
    return [
        'id' => (string)($it['id'] ?? ''),
        'n'  => (string)($it['n'] ?? ''),
        'p'  => (string)($it['p'] ?? ''),
        'type' => (string)($it['type'] ?? ''),
        'url' => (string)($it['url'] ?? ''),
        'code' => (string)($it['code'] ?? ''),
        'note' => (string)($it['note'] ?? ''),
        'createdAt' => (int)($it['createdAt'] ?? 0),
        'expiresAt' => (int)($it['expiresAt'] ?? 0),
    ];
}

function hanhuaLinksJson(array $data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

/* ---------- 仅在直接访问本文件时作为 HTTP 接口运行；被 include 时只提供函数 ---------- */
$scriptSelf = isset($_SERVER['SCRIPT_FILENAME']) ? realpath($_SERVER['SCRIPT_FILENAME']) : '';
if (PHP_SAPI === 'cli' || !$scriptSelf || ($scriptSelf !== __FILE__ && basename($scriptSelf) !== basename(__FILE__))) {
    return;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$body = [];
if ($method !== 'GET') {
    $raw = (string)@file_get_contents('php://input');
    $decoded = json_decode($raw, true);
    if (is_array($decoded)) $body = $decoded;
}
$action = (string)($body['action'] ?? $_GET['action'] ?? 'list');
$token  = (string)($body['token'] ?? '');

if ($action === 'list') {
    $items = array_map('hanhuaLinksPublic', hanhuaLinksLoad());
    usort($items, function ($a, $b) { return $b['createdAt'] <=> $a['createdAt']; });
    hanhuaLinksJson([
        'ok' => true, 'mode' => 'server', 'admin' => hanhuaLinksTokenOk($token),
        'adminConfigured' => hanhuaLinksTokenReady(), 'ttl' => LINK_TTL,
        'now' => time(), 'items' => $items,
    ]);
}

if ($action === 'purge') {
    hanhuaLinksJson(['ok' => true, 'removed' => hanhuaLinksPurge()]);
}

if (!hanhuaLinksTokenOk($token)) {
    hanhuaLinksJson(['ok' => false, 'error' => hanhuaLinksTokenReady() ? '管理口令不正确' : '服务器尚未配置管理口令'], 403);
}

if ($action === 'add') {
    $url = hanhuaLinksClean($body['url'] ?? '', 500);
    $name = hanhuaLinksClean($body['n'] ?? '', 80);
    if ($name === '') hanhuaLinksJson(['ok' => false, 'error' => '请填写游戏名'], 400);
    if (!hanhuaLinksValidUrl($url)) hanhuaLinksJson(['ok' => false, 'error' => '链接必须是常见网盘的 https 地址'], 400);

    $now = time();
    $item = [
        'id'        => bin2hex(random_bytes(8)),
        'n'         => $name,
        'p'         => strtoupper(hanhuaLinksClean($body['p'] ?? '', 16)),
        'type'      => hanhuaLinksClean($body['type'] ?? '', 20),
        'url'       => $url,
        'code'      => hanhuaLinksClean($body['code'] ?? '', 20),
        'note'      => hanhuaLinksClean($body['note'] ?? '', 120),
        'createdAt' => $now,
        'expiresAt' => $now + LINK_TTL,
    ];
    $items = hanhuaLinksLoad();
    array_unshift($items, $item);
    if (count($items) > LINK_MAX) $items = array_slice($items, 0, LINK_MAX);
    if (!hanhuaLinksSave($items)) hanhuaLinksJson(['ok' => false, 'error' => '写入失败，请检查 _sync 目录权限'], 500);
    hanhuaLinksJson(['ok' => true, 'item' => hanhuaLinksPublic($item)]);
}

if ($action === 'delete') {
    $id = hanhuaLinksClean($body['id'] ?? '', 40);
    $items = hanhuaLinksLoad();
    $kept = array_values(array_filter($items, function ($it) use ($id) { return (string)($it['id'] ?? '') !== $id; }));
    if (count($kept) === count($items)) hanhuaLinksJson(['ok' => false, 'error' => '条目不存在或已过期'], 404);
    hanhuaLinksSave($kept);
    hanhuaLinksJson(['ok' => true, 'removed' => 1]);
}

hanhuaLinksJson(['ok' => false, 'error' => '未知操作'], 400);
