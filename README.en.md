<div align="center">

<img src="docs/banner.svg" alt="NoctifyTok — independent desktop client" width="100%">

[![Windows build](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml/badge.svg)](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml)
![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-554b86?style=flat-square)
![Version](https://img.shields.io/badge/version-0.2.0-b9a9ff?style=flat-square)

**An independent desktop TikTok client for Windows, with minimal chrome and network diagnostics.**

[Download](#download) · [Features](#features) · [Development](#development) · [Русский](README.md)

</div>

## Download

**[⬇ NoctifyTok 0.2.0 — Windows x64 (.zip)](https://github.com/Ynotcrasher/NoctifyTok/releases/download/v0.2.0/NoctifyTok-Windows-x64.zip)**

[Releases](https://github.com/Ynotcrasher/NoctifyTok/releases) · [CI builds](https://github.com/Ynotcrasher/NoctifyTok/actions/workflows/windows.yml) · [SHA-256 checksum](https://github.com/Ynotcrasher/NoctifyTok/releases/download/v0.2.0/SHA256SUMS.txt)

Extract the entire archive and run `NoctifyTok.exe` from the extracted directory. No installation or administrator privileges are required. The executable is currently unsigned.

> [!IMPORTANT]
> This is experimental software wrapping the official TikTok website in Electron. Fresh recommendations and sign-in from Russia without a VPN have not been verified. This is not an Android mod or an official TikTok product.

## Features

- Minimal desktop mode without an address bar or technical footer.
- Fullscreen viewing, optional settings drawer and remembered presentation preferences.
- System DNS or DNS-over-HTTPS, with optional local CDN routing.
- Time zone and language preferences.
- Local diagnostics export.

| Shortcut | Action |
| :--- | :--- |
| F11 | Fullscreen |
| Esc | Exit fullscreen |
| F10 | Switch compact / expanded view |
| Ctrl + , | Network settings |

## Network & privacy

NoctifyTok does not install a system VPN, change your public IP, disable TLS certificate verification, or send account cookies to the developer. The optional CDN relay listens on loopback and routes only allowlisted CDN hosts. DNS-over-HTTPS sends queried domain names to the chosen DNS providers. DNS and locale changes do not guarantee access around regional restrictions. Embedded browser sign-in may fail.

## Development

Requires Node.js 24 LTS and npm.

```bash
npm ci
npm run check
npm start
npm run build:win
```

Windows build: `dist/NoctifyTok-win32-x64/NoctifyTok.exe`. CI runs unit tests and a packaged Electron smoke test without TikTok traffic.

[Changelog](CHANGELOG.md) · [Report a bug](https://github.com/Ynotcrasher/NoctifyTok/issues/new/choose)

---

<div align="center">

Created by **[Ynotcrasher](https://github.com/Ynotcrasher)**

<sub>Not affiliated with TikTok or ByteDance.</sub>

</div>
