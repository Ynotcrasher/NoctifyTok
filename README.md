<div align="center">

<img src="docs/banner.svg" alt="NoctifyTok — independent desktop client" width="100%">

[![Windows build](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml/badge.svg)](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml)
![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-554b86?style=flat-square)
![Version](https://img.shields.io/badge/version-0.2.0-b9a9ff?style=flat-square)
![Portable](https://img.shields.io/badge/portable-no%20installer-5f8b80?style=flat-square)

**Независимый клиент TikTok для Windows с минималистичным интерфейсом и сетевой диагностикой.**

[Скачать](#скачать) · [Возможности](#возможности) · [Разработка](#разработка) · [English](README.en.md)

</div>

## Скачать

**[⬇ NoctifyTok 0.2.0 — Windows x64 (.zip)](https://github.com/Ynotcrasher/NoctifyTok/releases/download/v0.2.0/NoctifyTok-Windows-x64.zip)**

[Все релизы](https://github.com/Ynotcrasher/NoctifyTok/releases) · [Сборки GitHub Actions](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml) · [Контрольная сумма SHA-256](https://github.com/Ynotcrasher/NoctifyTok/releases/download/v0.2.0/SHA256SUMS.txt)

1. Скачай ZIP и полностью распакуй его в отдельную папку.
2. Запусти `NoctifyTok.exe` внутри неё. Остальные файлы нужны для работы.
3. Установка и права администратора не требуются. Бинарник пока не имеет цифровой подписи.

> [!IMPORTANT]
> Проект экспериментальный. NoctifyTok использует официальную веб-версию TikTok внутри Electron. Работа свежей ленты и авторизации в РФ без VPN пока не подтверждена. Это не Android-мод и не официальный продукт TikTok.

## Возможности

| Интерфейс | Подключение |
| :--- | :--- |
| Компактный режим приложения без адресной строки | Системный DNS или DNS-over-HTTPS |
| Полноэкранный просмотр с клавиатуры | Локальный CDN-ретранслятор без внешнего прокси |
| Сетевые настройки по требованию | Региональные настройки языка и часового пояса |
| Сохранение оформления и сессии | Локальный экспорт диагностического журнала |

| Клавиши | Действие |
| :--- | :--- |
| **F11** | Полноэкранный режим |
| **Esc** | Выход из fullscreen |
| **F10** | Компактный / расширенный интерфейс |
| **Ctrl + ,** | Настройки |

## Подключение и приватность

Приложение не поднимает системный VPN, не меняет внешний IP, не отключает проверку TLS-сертификатов и не отправляет cookies разработчику. Умный CDN использует локальный loopback-ретранслятор для разрешённых CDN-доменов. При DoH домены передаются выбранным DNS-провайдерам. Смена DNS и часового пояса не гарантирует обход региональных ограничений.

Если видео не загружаются, открой настройки, сравни режимы DNS и CDN и сохрани диагностический журнал, предварительно проверив его. Ошибки авторизации во встроенном браузере пока возможны.

[Подробная техническая документация и сценарий диагностики](docs/technical.ru.md)

## Разработка

Требуется Node.js 24 LTS и npm.

```bash
npm ci
npm run check
npm start
```

Сборка portable:

```bash
npm run build:win
```

Результат: `dist/NoctifyTok-win32-x64/NoctifyTok.exe`. CI запускает unit-тесты и проверяет упакованное приложение, включая полноэкранный режим, без обращения к TikTok.

**[Журнал изменений](CHANGELOG.md)** · **[Сообщить об ошибке](https://github.com/Ynotcrasher/NoctifyTok/issues/new/choose)**

---

<div align="center">

Разработка — **[Ynotcrasher](https://github.com/Ynotcrasher)** · NoctifyTok

<sub>Независимый проект, не аффилированный с TikTok или ByteDance.</sub>

</div>
