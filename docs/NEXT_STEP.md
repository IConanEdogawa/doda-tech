# Следующий шаг: B1 — оболочка «как приложение» + главная-дашборд

> Для ИИ-исполнителя. Прочитай только этот файл и файлы из списка ниже. Не сканируй репозиторий, не читай \`miniapp/app.js\` и старое приложение.

## Цель
Закончить шаг B из \`docs/miniapp-v2-redesign.md\`: убрать вид «список настроек» и отладочные надписи, сделать главную дашбордом (сводка + быстрые действия + строка поиска).
Данные брать только из уже используемых запросов. Бэкенд не менять. Шаги 2–6 (настоящие экраны Tovarlar, Moliya и т.д.) в этот шаг **не входят**.

## Что читать (и только это)
| Файл | Зачем |
|---|---|
| \`miniapp-v2/src/components/Shell.tsx\` (70 строк) | шапка |
| \`miniapp-v2/src/pages/SectionPage.tsx\` (43) | страницы вкладок |
| \`miniapp-v2/src/pages/FeaturePage.tsx\` (51) | страница-заглушка функции |
| \`miniapp-v2/src/components/ProofCard.tsx\` (235) | сводка на главной и её запросы |
| \`miniapp-v2/src/catalog.ts\` (308) | вкладки, функции, \`featuresFor\`, \`featurePath\`, \`findFeature\` |
| \`miniapp-v2/src/components/ui.tsx\` (101) | \`Button\`, \`Field\` |
| \`miniapp-v2/src/index.css\` | только через поиск по имени класса (\`grep -n '\.hero\\|\.stat\\|\.row-card\\|\.section' index.css\`), целиком не читать |
| \`miniapp-v2/src/dev/runtime.ts\`, строки 36–40 и 106–121 | тёмная тема в dev (см. п. 6) |

## Что менять / создавать
- Изменить: \`Shell.tsx\`, \`SectionPage.tsx\`, \`FeaturePage.tsx\`, \`index.css\`, \`dev/runtime.ts\` (п. 6).
- Создать: \`miniapp-v2/src/pages/HomePage.tsx\`, \`miniapp-v2/src/components/SummaryCards.tsx\` (перенести туда содержимое \`ProofCard.tsx\`), \`miniapp-v2/src/components/Icons.tsx\`.
- Удалить: \`ProofCard.tsx\` после переноса.
- В \`App.tsx\` маршрут \`index\` заменить \`SectionPage tab="home"\` → \`HomePage\`.

## Изменения

### 1. Шапка (\`Shell.tsx\`)
- Убрать строку с ролью, именем и \`ID …\`. Оставить значок «D» и \`DODA TECH\`.
- Dev-кнопки \`Tungi\`/\`Kunduzgi\` и \`Almashtirish\` и dev-баннер оставить как есть (они только в локальной сборке).

### 2. Главная \`HomePage.tsx\` (сверху вниз)
1. **Строка поиска** (пока не работает): \`<input readOnly placeholder="Qidiruv: buyurtma, model, mijoz, karta…">\`, класс \`.search-bar\`. Показывать, только если \`canSee\` для функции \`search\` (tab \`home\`). По нажатию переходить на \`/bosh/search\`.
2. **Сводка** — \`SummaryCards\`: перенести логику \`ProofCard\` без изменений запросов:
   - admin / business: \`api("view", { view: "home" })\` → \`purchases\`, \`order_count\`, \`stock\`, \`pending\`, \`companies\`, \`start\`, \`end\`;
   - operations: \`api("view", { view: "staff_home" })\`; manager: \`api("view", { view: "shop" })\`; analytics: \`api("analytics", { filters: {} })\`.
   - Убрать заголовок \`API\` и \`aria-label="API"\`. Кнопку \`Yangilash\` оставить маленькой справа над сводкой.
   - Карточки сделать кликабельными, если у роли есть нужная функция: Ombor → \`/tovarlar/stock\`, Olinmagan → \`/tovarlar/pending\`, Buyurtmalar → \`/tovarlar/orders\`, Kompaniyalar → \`/moliya/companies\`. Проверять через \`findFeature\` + \`canSee\` (\`canSee\` экспортируется из \`src/access.ts\`).
3. **Tezkor amallar** — сетка 3 колонки, кнопки с иконкой и подписью, класс \`.action-grid\` / \`.action-btn\`:
   | Подпись | Ведёт на | Функция для проверки права (tab \`home\`) |
   |---|---|---|
   | \`+ Xarajat\` | \`/bosh/expense\` | \`expense\` |
   | \`✓ Yuk olindi\` | \`/bosh/pick\` | \`pick\` |
   | \`+ Sotuv\` | \`/bosh/sale\` | \`sale\` |
   | \`+ Mijoz to‘lovi\` | \`/bosh/customer-pay\` | \`customer-pay\` |
   | \`Karta to‘lovi\` | \`/bosh/card-pay\` | \`card-pay\` |
   | \`+ Yangi xarid\` | \`/bosh/new-purchase\` | \`new-purchase\` |
   Показывать только функции, которые вернул \`featuresFor("home", session)\`. Если их нет, скрыть весь блок.
4. Список функций главной (\`Qidiruv\`, \`Ombor\`… с «Keyingi qadam») на главной **не показывать**.

### 3. Остальные вкладки (\`SectionPage.tsx\`)
- Убрать \`ProofCard\`, подпись \`Keyingi qadam\` и нижний текст \`Bu ro‘yxat keyingi qadamda ekranlarga aylanadi.\`.
- Строки оставить карточками \`.row-card\`, но вместо буквы — иконка из \`Icons.tsx\` (простые SVG 24×24, по одной на функцию; если иконки нет — общая).
- Для \`goods\`, \`sales\`, \`finance\`: пункты — это разделы вкладки. В подзаголовке ничего не писать или писать короткое \`Tez orada\` мелким серым. Лучше без подзаголовка.

### 4. Страница функции (\`FeaturePage.tsx\`)
- Убрать \`Eski funksiyalar: …\`, \`Bu ekran keyingi qadamda ulanadi.\` и кнопку/шторку \`Forma namunasi\`.
- Показать заголовок функции и \`EmptyState\` с текстом \`Bu bo‘lim tez orada tayyor bo‘ladi.\`.

### 5. \`Icons.tsx\`
Экспорт \`FeatureIcon({ id }: { id: string })\`: один \`<svg viewBox="0 0 24 24">\` с \`stroke="currentColor"\`, выбор path по \`id\` функции. Без библиотек иконок.

### 6. Тёмная тема
Проверено: при переключении вкладок тема **не** сбрасывается. Она сбрасывается только после перезагрузки страницы в локальном dev, потому что \`let scheme = "light"\` хранится в памяти. Исправление: в \`dev/runtime.ts\` читать начальное \`scheme\` из \`sessionStorage.getItem("doda-dev-scheme")\` и сохранять его в \`toggleDevScheme\`. В Telegram тема приходит от клиента, там ничего менять не нужно.

## Проверка (дёшево)
\`\`\`
cd miniapp-v2 && VITE_DODA_DEV=1 npm run build
\`\`\`
\`npm ci\` запускать, только если нет \`node_modules\`. Тесты не запускать и не писать.

## Что проверит владелец кликами
1. В шапке нет роли и ID, над сводкой нет «API».
2. Главная: строка поиска, крупные карточки сводки, сетка «Tezkor amallar». Списка «Keyingi qadam» нет.
3. Нажатие на карточку сводки и на быстрое действие открывает нужный экран, «‹ Orqaga» возвращает.
4. Tovarlar, Savdo, Moliya, Ko‘proq: карточки с иконками, без «Keyingi qadam» и без нижнего текста.
5. Страница функции: заголовок и «Bu bo‘lim tez orada tayyor bo‘ladi.», без технических надписей.
6. Тёмная тема читаемая, после перезагрузки в dev остаётся тёмной.
7. Под ролями operations / manager / analytics не видно кнопок и карточек без прав (если есть возможность войти под ними).
8. В интерфейсе нет русского текста.

## Нельзя
- Никаких тестов, новых зависимостей, деплоя.
- Не менять \`miniapp/\`, \`excel/\`, бэкенд и API; не трогать Excel→DB write-back.
- Не добавлять русский в интерфейс. Не выводить секреты и реальные данные.
- Не делать настоящие экраны Tovarlar / Moliya / Savdo / Ko‘proq, глобальный поиск и формы — это следующие шаги.
- Не пушить в \`main\`, не делать force-push, не сливать PR. Работать в ветке \`miniapp-v2-owner-changes\` или в новой ветке от неё.

## Результат
Коммит (или git patch) с изменениями и короткий отчёт в 3–5 строк: что изменено, прошла ли сборка, что не удалось.
