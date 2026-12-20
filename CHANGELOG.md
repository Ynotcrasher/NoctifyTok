# Changelog / История изменений

## [0.2.0](https://github.com/Ynotcrasher/NoctifyTok/releases/tag/v0.2.0)

- Компактный интерфейс приложения и отдельный расширенный веб-режим.
- Настоящий fullscreen (F11 / Esc), переключение вида (F10), настройки (Ctrl+,).
- Сохранение выбранного оформления.
- Исправлен тайм-аут запуска Electron: WebContentsView инициализируется перед CDP-командами.
- Windows CI: unit-тесты, проверка запуска упакованного EXE и полноэкранного режима.
- Публикация portable-архива и контрольной суммы SHA-256.

**Known limitations / Ограничения:** experimental web-based client; fresh feed and account sign-in in Russia without VPN are unverified. Бинарник не подписан.

## 0.1.0

- Первая экспериментальная Windows-сборка.
- Изолированная веб-сессия, профили языка и часового пояса, DNS-over-HTTPS.
- Локальная CDN-маршрутизация и экспорт диагностики.
