# DODA TECH

Бухгалтерия для пяти компаний (ETY GLOBAL, KORUZ HOLDING, BM HOLDING, MK HOLDING, SOMOK): закупки ноутбуков и Dyson в Корее, чеки, корпоративные карты, склад, выдача работникам, продажи в USD, магазин, расходы и прибыль.

Три каталога выкладываются на сервер **копированием файлов в отдельные рабочие директории**. Общие имена модулей (`core`, `operations`, `actions`, …) должны оставаться импортируемыми: мини-приложение берёт `core.py` и часть модулей бота через `PYTHONPATH`.

## Каталоги

| Каталог | Куда попадает на сервере | Точка входа |
| --- | --- | --- |
| `bot/` | Каталог Telegram-бота | `bot/bot_v09.py` (файл называется v09, это версия 1.0) |
| `miniapp/` | Каталог мини-приложения | `miniapp/miniapp.py` — свой HTTP-сервер на `127.0.0.1:8765` |
| `excel/` | Каталог синхронизации Excel (раз в 60 с) | `excel/cloud_preview.py`, `excel/cloud_preview.sh`, `excel/bot_v09.py` |

Зависимости процесса на сервере, без веб-фреймворка: `openai`, `openpyxl`, `pillow`, `requests`, `httpx`, `pydantic`. Версии зафиксированы в `requirements.txt`. Для проверок в репозитории — `requirements-dev.txt` (`pytest`, `ruff`).

### Бот

`bot/bot_v09.py` принимает фото чека, отправляет его в OpenAI, проверяет поля и пишет в SQLite `doda_business_v100.db` (каталог задаётся `DODA_DATA`, по умолчанию `/var/lib/doda-tech-bot`).

Команды бота `/excel` и `/sync` вызывают существующий `excel/unified_workbook.py` в отдельном Python-процессе, используя ту же базу из `DODA_DATA`. Если каталоги развернуты отдельно, задайте `DODA_EXCEL_MODULES` (каталог `excel/`) и `DODA_UNIFIED_WORKBOOK_PATH` (актуальный файл книги). Логика импорта Excel → БД в этом вызове не меняется.

### Мини-приложение

`miniapp/miniapp.py` отдаёт `index.html`, `app.js` и `style.css` и JSON API (`/api/access`, `/api/view` и остальные чтения — это POST с Telegram `initData`). На сервере каталог бота добавлен в `PYTHONPATH`, поэтому `import core` резолвится в `bot/core.py`.

`operations.py`, `analytics.py` и `worker_access.py` в `miniapp/` — тонкие реэкспорты тех же файлов из каталога бота. Оба пути импорта остаются рабочими. Файл рядом с реэкспортом (например `legacy_prices.json`) по-прежнему ищется рядом с модулем, который импортировали.

`miniapp-v2/` — новая оболочка (React, TypeScript, Vite, `@tma.js/sdk-react`, `@telegram-apps/telegram-ui`). Старые `index.html`, `app.js` и `style.css` не меняются. `miniapp.py` отдаёт сборку отдельно по адресу `/v2/`. Сейчас там каркас: пять вкладок на узбекском (Bosh sahifa, Tovarlar, Savdo, Moliya, Ko‘proq), роль из `/api/bootstrap` и один экран чтения. Экраны действий ещё не перенесены.

Сборка:

```bash
cd miniapp-v2
npm ci
npm run build
```

Каталог `miniapp-v2/dist/` в git не входит. Пока сборки нет, `/v2/` отвечает 404, а `/`, `/app.js` и `/style.css` работают как раньше.

Локальный запуск против уже существующей SQLite. Мини-приложение файл базы не создаёт и Excel не вызывает. В каталоге `DODA_DATA` должен лежать `doda_business_v100.db`:

```bash
export DODA_DATA=/path/to/dir
export TELEGRAM_BOT_TOKEN=...
export ADMIN_ID=...
PYTHONPATH=bot python miniapp/miniapp.py
```

Сервер слушает `http://127.0.0.1:8765/`. Старое приложение — `/`, новая оболочка — `/v2/`. В обычном браузере без Telegram API отклонит запрос: сборка по умолчанию не содержит локальный вход.

Локальный вход без Telegram выключен, пока явно не заданы переменные ниже. На сервере их не ставить. Даже если флаг включён, такой вход принимается только с localhost, с заголовком Origin `http://127.0.0.1` или `http://localhost`, и не принимается для `https://app.mkhold.com`, при `X-Forwarded-Proto: https` и при чужом `X-Forwarded-For`.

```bash
# терминал 1 — API
export DODA_MINIAPP_DEV=1
PYTHONPATH=bot python miniapp/miniapp.py

# терминал 2 — оболочка с экраном выбора ID
cd miniapp-v2
VITE_DODA_DEV=1 npm run dev
```

Открыть `http://127.0.0.1:5173/v2/`. Роль читается из базы по введённому Telegram ID. Подписи Administrator 100, Biznes 203, Operatsiya 201, Ishchi 202, Do‘kon menejeri 204 и Analitika 205 совпадают только с пользователями из `miniapp/test_api_snapshot.py`. Для своей базы введите её ID.

`VITE_DODA_DEV=1 npm run build` нужен лишь чтобы открыть уже собранный `/v2/` в браузере на localhost; без `DODA_MINIAPP_DEV=1` сервер этот вход всё равно отвергает. Обычный `npm run build` собирает оболочку для Telegram.

### Excel

`excel/cloud_preview.py` скачивает xlsx с OneDrive, переносит правки из книги в базу и заливает книгу обратно. Логика записи Excel → база (`editable_workbook.py`, `direct_workbook.py`, `unified_workbook.py`) в этом изменении только отформатирована.

`excel/core.py` и `bot/core.py` **намеренно разные** и в этом PR не объединяются. Отличие — сопоставление карты в `card_candidates`:

- В боте сравниваются только цифры, видимые и на чеке, и в сохранённой маске. Полная 16-значная маска важнее отдельных фрагментов. Конфликт масок не сохраняется автоматически. Трёхзначный хвост без позиции проверяется и как `NNN*`, и как `*NNN`.
- В Excel видимые цифры тоже не додумываются. Трёхзначный хвост без позиции проверяется как `NNN*` и `*NNN`; при несовпадении хвоста карта может быть предложена только для ручного подтверждения, в том числе для Coupang.

Остальная схема SQLite и проводки в двух `core.py` совпадают. Соединения используют WAL и таймаут ожидания блокировки 20 секунд. У Excel свой набор книг (`company_workbook`, `compact_workbook`, `unified_workbook`).

## Схема базы

`core.ensure_schema(connection)` создаёт дополнительные таблицы (`CREATE TABLE IF NOT EXISTS`, тот же SQL, что раньше выполнялся внутри отдельных действий). Её вызывает `core.init()` при старте бота и Excel, а также мини-приложение в `if __name__ == "__main__"`. Старые точки по-прежнему вызывают её перед записью. Триггеры магазина по-прежнему создаются в `release.init()` при первой складской операции магазина, а не при старте.

## Тесты

Каждый каталог импортирует модули по имени (`import core`), поэтому pytest запускается **отдельно** по папкам, а не одним процессом на весь репозиторий:

```bash
python -m pip install -r requirements.txt -r requirements-dev.txt
python -m pytest bot
python -m pytest excel
PYTHONPATH=bot python -m pytest miniapp
ruff check bot excel miniapp
ruff format --check bot excel miniapp
```

Характеризующие тесты фиксируют чтение мини-приложения по ролям, проверку чека, сопоставление карт, деньги и даты, имена листов и заголовки книги. Они должны проходить и до, и после правок форматирования.

В git не коммитятся базы, xlsx, `legacy_prices.json`, `.env` и каталог `backups/`.
