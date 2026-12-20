<?php
/**
 * api_db.php - خادم حفظ وقراءة ملف SQLite في مسار ثابت تلقائياً
 * يعمل على: Serv00 / AlwaysData / InfinityFree / XAMPP / Laragon
 */

// =========================================================
// إعدادات المسار الثابت والأمان (عدّل هنا حسب حاجتك)
// =========================================================
// المسار الثابت لملف قاعدة البيانات (يمكن تغييره لأي مسار ثابت على السيرفر)
define('DB_FIXED_PATH', __DIR__ . '/data/fruit_veg_store.db');

// اختياري: ضع كلمة سر هنا لحماية الاتصال بالـ API (اتركها فارغة '' للتشغيل المباشر بدون مفتاح)
define('API_SECRET_KEY', '');

header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

// التحقق من مفتاح الأمان إن تم تفعيله
if (API_SECRET_KEY !== '') {
    $providedKey = $_SERVER['HTTP_X_POS_KEY'] ?? ($_GET['key'] ?? '');
    if (!hash_equals(API_SECRET_KEY, $providedKey)) {
        http_response_code(401);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => false, 'error' => 'مفتاح الأمان (API Key) غير صحيح'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

$action = $_GET['action'] ?? 'ping';
$dbDir = dirname(DB_FIXED_PATH);

// إنشاء مجلد البيانات وحمايته تلقائياً إن لم يكن موجوداً
if (!is_dir($dbDir)) {
    @mkdir($dbDir, 0750, true);
}
$htaccessPath = $dbDir . '/.htaccess';
if (!file_exists($htaccessPath)) {
    @file_put_contents($htaccessPath, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
}

// 1. فحص الاتصال وإرجاع المسار الثابت
if ($action === 'ping') {
    header('Content-Type: application/json; charset=utf-8');
    $exists = file_exists(DB_FIXED_PATH);
    echo json_encode([
        'ok' => true,
        'mode' => 'php',
        'path' => basename(dirname(DB_FIXED_PATH)) . '/' . basename(DB_FIXED_PATH),
        'exists' => $exists,
        'size' => $exists ? filesize(DB_FIXED_PATH) : 0,
        'updated_at' => $exists ? date('c', filemtime(DB_FIXED_PATH)) : null
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. تحميل ملف SQLite من المسار الثابت
if ($action === 'load') {
    if (!file_exists(DB_FIXED_PATH) || filesize(DB_FIXED_PATH) === 0) {
        http_response_code(204); // لا يوجد ملف بعد، سينشئه المتصفح ويرفعه تلقائياً
        exit;
    }
    header('Content-Type: application/octet-stream');
    header('Content-Length: ' . filesize(DB_FIXED_PATH));
    readfile(DB_FIXED_PATH);
    exit;
}

// 3. حفظ ملف SQLite في المسار الثابت (بكتابة ذرية آمنة + نسخة احتياطية .bak)
if ($action === 'save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    header('Content-Type: application/json; charset=utf-8');
    $raw = file_get_contents('php://input');

    // التحقق أن البيانات المرسلة هي ملف SQLite 3 سليم
    if ($raw === false || strlen($raw) < 100 || substr($raw, 0, 16) !== "SQLite format 3\0") {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'الملف المرسل ليس قاعدة بيانات SQLite 3 صالحة'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $lockFile = DB_FIXED_PATH . '.lock';
    $fpLock = fopen($lockFile, 'c+');
    if (!$fpLock || !flock($fpLock, LOCK_EX)) {
        http_response_code(503);
        echo json_encode(['ok' => false, 'error' => 'تعذر قفل ملف قاعدة البيانات مؤقتاً'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    try {
        if (file_exists(DB_FIXED_PATH)) {
            @copy(DB_FIXED_PATH, DB_FIXED_PATH . '.bak');
        }

        $tmpPath = DB_FIXED_PATH . '.tmp.' . getmypid();
        if (file_put_contents($tmpPath, $raw, LOCK_EX) === false) {
            throw new Exception('فشل الكتابة في المسار الثابت؛ تأكد من صلاحيات المجلد data');
        }
        if (!rename($tmpPath, DB_FIXED_PATH)) {
            @unlink($tmpPath);
            throw new Exception('فشل تحديث ملف قاعدة البيانات');
        }

        echo json_encode([
            'ok' => true,
            'size' => strlen($raw),
            'path' => basename(dirname(DB_FIXED_PATH)) . '/' . basename(DB_FIXED_PATH),
            'saved_at' => date('c')
        ], JSON_UNESCAPED_UNICODE);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
    } finally {
        flock($fpLock, LOCK_UN);
        fclose($fpLock);
    }
    exit;
}

http_response_code(400);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['ok' => false, 'error' => 'طلب غير معروف'], JSON_UNESCAPED_UNICODE);
