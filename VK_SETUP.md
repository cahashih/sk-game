# Развёртывание «Лёд и Секунды» (*Speed Skating Pro*) для VK Games

## 1. Контуры на VPS (`82.147.74.187` / `vps-82`)
- **Продакшен (только внутри ВКонтакте):** `https://sk-game.pblaze.ru/`
  - Веб-директория: `/var/www/sk-game/`
  - Runtime-конфиг: `/etc/sk-game-runtime.json` (`{"env":"prod","allowDirectAccess":false,"vkAppId":""}`)
  - Конфиг Nginx (`infra/nginx/sk-game.pblaze.ru.conf`) отдаёт продакшен напрямую без `authelia-authrequest.conf`, поэтому ручная правка `/etc/authelia/configuration.yml` не требуется, а iframe ВК открывается без окна входа Authelia.
  - При прямом открытии `https://sk-game.pblaze.ru/` вне ВКонтакте срабатывает экран `VkOnlyGate` («Только ВКонтакте» + кнопка перехода в игру).
- **Тестовый контур (за Authelia):** `https://sk-test.pblaze.ru/`
  - Веб-директория: `/var/www/sk-game-staging/`
  - Runtime-конфиг: `/etc/sk-game-staging-runtime.json` (`{"env":"staging","allowDirectAccess":true,"vkAppId":""}`)
  - Защищён периметром Authelia (`one_factor`), после авторизации в `auth.pblaze.ru` разрешает прямой запуск и тестирование без iframe ВК.
- **Иконка VK 256×256 PNG:** `https://sk-game.pblaze.ru/vk-icon-256.png`
- **Заголовок `Content-Security-Policy`:** разрешает `frame-ancestors` для `vk.com`, `m.vk.com`, `vk.ru`, `vkplay.ru`, `ok.ru`.

## 2. Подключение в Кабинете разработчика ВКонтакте (`dev.vk.com`)
1. Создайте приложение типа **Игра (HTML5 / Direct Games)** на `@vkontakte/vk-bridge`.
2. В разделе **Настройки -> Адрес игры**:
   - **Основной (HTTPS) и мобильный URL:** `https://sk-game.pblaze.ru/`
   - *При необходимости загрузки архивом в ВК:* `npm run build:vk` -> `release/speed-skating-pro-vk.zip`.
3. После получения **ID приложения** (`vkAppId`) пропишите его на сервере в `/etc/sk-game-runtime.json`:
   ```bash
   ssh vps-82 'echo "{\"env\":\"prod\",\"allowDirectAccess\":false,\"vkAppId\":\"ВАШ_APP_ID\"}" | sudo tee /etc/sk-game-runtime.json'
   ```
   Кнопка «Войти через ВКонтакте» на экране `VkOnlyGate` начнёт автоматически вести на `https://vk.com/app<ВАШ_APP_ID>`. Деплой CI не перезаписывает существующий `/etc/sk-game-runtime.json`.

## 3. Автодеплой через GitHub Actions
Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
- **Push в `staging`** -> `npm ci && npm run typecheck && npm test && npm run build:vk && npm run build:yandex` -> деплой на `sk-test.pblaze.ru` + проверка 302/401 от Authelia.
- **Push в `main`** -> прогон всех проверок -> деплой на `sk-game.pblaze.ru` + проверка HTTP 200, CSP `frame-ancestors` и `/sk-runtime.json`.

Секреты в настройках репозитория GitHub (`Settings -> Secrets and variables -> Actions`):
- `VPS_USER` = `agent`
- `VPS_SSH_KEY` = приватный SSH-ключ деплоя (`github_actions_pawn_auction`, публичная часть добавлена в `/home/agent/.ssh/authorized_keys`)
- `VPS_HOST` (опционально, по умолчанию `82.147.74.187`)
- `VPS_PORT` (опционально, по умолчанию `22`)

## 4. Локальная разработка и сборка
```bash
npm run dev          # http://127.0.0.1:5173 (localhost не блокируется VkOnlyGate)
npm run typecheck
npm test
npm run build:vk     # -> dist-vk/ + release/speed-skating-pro-vk.zip
npm run build:yandex # -> dist/ + release/speed-skating-pro-yandex.zip
```
