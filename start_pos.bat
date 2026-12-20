@echo off
chcp 65001 >nul
title نظام محل الخضار والفاكهة - SQLite مسار ثابت
echo جاري تشغيل الخادم المحلي وربط قاعدة البيانات تلقائياً...
where python >nul 2>nul
if %errorlevel%==0 (
    python server.py
) else (
    where py >nul 2>nul
    if %errorlevel%==0 (
        py server.py
    ) else (
        echo [تنبيه] بايثون غير مثبت على هذا الجهاز.
        echo سيتم فتح النظام مباشرة في المتصفح مع خاصية تذكّر مسار ملف SQLite...
        start "" "%~dp0index.html"
        pause
    )
)
