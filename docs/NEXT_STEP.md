# Следующий шаг: 2a — Tovarlar, списки, поиск внутри раздела и карточка заказа (только просмотр)

> Для ИИ-исполнителя. Прочитай только этот файл и файлы из списка ниже. Не сканируй репозиторий. Старое приложение \`miniapp/app.js\` и бэкенд не читай: всё нужное об API написано здесь.

Шаг B1 выполнен, все его проверки пройдены, доделок нет. Шаг 2 (Tovarlar) разделён на две части:
- **2a (этот файл):** настоящие списки Olinmagan, Ombor, Xaridlar, Tarix и карточка заказа, только просмотр.
- **2b (позже):** действия — \`Olindi\`, отмена получения, правка модели, правка цены, отмена заказа, рефанд, **и глобальный поиск с главной** (перенесён из 2a, чтобы уложиться в один заход).

Цель редизайна: приложение удобное **и** умное, логичное (см. \`docs/miniapp-v2-redesign.md\`, раздел 2a). В 2a «умная» часть — рабочий поиск внутри раздела, разумный раздел по умолчанию и запоминание выбора.

## Цель
Вкладка Tovarlar должна показывать реальные данные из существующего API: четыре раздела переключателем сверху, карточки товаров и заказов, карточку заказа с финансами, рабочий поиск внутри раздела. Ничего не сохранять и не менять в базе. Главную (\`HomePage.tsx\`) в этом шаге не трогать: её поиск — в 2b.

## Что читать (и только это)
| Файл | Зачем |
|---|---|
| \`miniapp-v2/src/App.tsx\` (78 строк) | маршруты |
| \`miniapp-v2/src/catalog.ts\` | \`featuresFor\`, \`findFeature\`, \`featurePath\`, права функций |
| \`miniapp-v2/src/access.ts\` | \`canSee\`, \`Session\` (\`role\`, \`rights\`) |
| \`miniapp-v2/src/api.ts\` | \`api<T>(path, body)\` |
| \`miniapp-v2/src/format.ts\` | \`won()\`, \`messageOf()\` |
| \`miniapp-v2/src/components/States.tsx\` | \`LoadingState\`, \`EmptyState\`, \`ErrorState\` |
| \`miniapp-v2/src/components/SummaryCards.tsx\` | образец загрузки данных (\`useEffect\`, состояния loading/error) |
| \`miniapp-v2/src/pages/FeaturePage.tsx\` | сейчас заглушка |
| \`miniapp-v2/src/home.css\` | стили B1; новые стили добавлять сюда или в новый \`goods.css\` |

## Что создать / изменить
- Создать: \`src/pages/GoodsPage.tsx\`, \`src/pages/OrderPage.tsx\`, \`src/goods/api-types.ts\` (типы ниже), \`src/components/GoodsCard.tsx\`, \`src/components/SegmentedTabs.tsx\`, \`src/components/SearchBar.tsx\`, при желании \`src/goods.css\`.
- Изменить: \`src/App.tsx\` (маршруты), \`src/home.css\` или новый css.
- \`ProofCard.tsx\` не используется. Не удалять без владельца.

## Маршруты (\`App.tsx\`)
- \`tovarlar\` → \`GoodsPage\`. Раздел по умолчанию: последний выбранный пользователем (из \`localStorage\`, ключ \`doda-goods-tab\`), если он доступен роли. Иначе \`pending\`, если там есть грузы, иначе первый доступный из \`stock\`, \`orders\`, \`history\`.
- \`tovarlar/:featureId\` → если \`featureId\` один из \`pending\`, \`stock\`, \`orders\`, \`history\`, то \`GoodsPage\` с этим разделом; \`order\` → перенаправить на \`/tovarlar/orders\`; иначе прежний \`FeaturePage\`.
- \`tovarlar/lot/:lotId\` → \`OrderPage\` (карточка заказа).
- Раздел, на который у роли нет права (\`featuresFor("goods", session)\`), не показывать в переключателе. При прямом заходе показать \`Bu bo‘limga ruxsat yo‘q.\`.

## API (существующий, не менять)
Все запросы — \`POST /api/view\` через \`api("view", { view: "..." })\`, ответ — массив.
| Раздел | view | Поля элемента |
|---|---|---|
| Olinmagan | \`pickup\` | \`id\` (lot), \`model\`, \`remaining\`, \`company_name\`, \`store\`, \`number\`, \`recipient\`, \`address\`, \`phone\`, \`postcode\`; у operations ещё \`can_pick\` |
| Ombor | \`stock\` | \`id\` (lot), \`model\`, \`cpu\`, \`gpu\`, \`ram\`, \`ssd\`, \`display\`, \`os\`, \`color\`, \`available\`, \`cost\`, \`company_name\`, \`number\`, \`pickups[]\` |
| Xaridlar | \`orders\` | \`id\` (lot), \`order_id\`, \`model\`, параметры как у stock, \`qty\`, \`cost\`, \`canceled\`, \`dt\`, \`number\`, \`store\`, \`company_name\`, \`recipient\`, \`version\` |
| Tarix | \`pickup_history\` | \`id\` (событие), \`lot\`, \`model\`, \`qty\`, \`worker\`, \`dt\`, \`number\`, \`company_name\`, \`reversed\`, \`can_undo\` |
| Финансы заказа | \`POST /api/order_finance\`, \`api("order_finance", { order: String(order_id) })\` | \`id\`, \`version\`, \`charge\`, \`refunded\`, \`remaining_refund\`, \`can_edit\`, \`can_cancel\`, \`can_refund\` |

Цены (\`cost\`, финансы) показывать только если \`session.role\` = admin/business или \`session.rights\` содержит \`prices\` / \`order_finance\`. Если \`order_finance\` вернул ошибку доступа, блок финансов просто скрыть.

## Экраны

### \`GoodsPage\`
1. Заголовок \`Tovarlar\`.
2. \`SegmentedTabs\`: \`Olinmagan | Ombor | Xaridlar | Tarix\` (только доступные). Переключение меняет адрес (\`navigate("/tovarlar/<id>", { replace: true })\`).
3. \`SearchBar\` внутри раздела — **рабочий поиск**. Placeholder \`Model, buyurtma raqami, kompaniya…\`, кнопка очистки \`×\`. Фильтр на клиенте по уже загруженному списку, новых запросов не нужно:
   - искать по \`model\`, \`number\`, \`company_name\`, \`store\`, \`recipient\`, \`worker\` (Tarix) и параметрам \`cpu\`, \`gpu\`, \`ram\`, \`ssd\`, \`display\`, \`os\`, \`color\`;
   - без учёта регистра, \`NFKC\`, несколько слов через пробел = все слова должны найтись (в любых полях);
   - номер заказа искать и с \`#\`, и без него;
   - пустой результат: \`Hech narsa topilmadi\`;
   - поиск работает вместе с чипом компании (оба условия сразу).
4. Чипы компаний \`Barchasi\` + названия из загруженных данных (поле \`company_name\`). Последний выбранный чип запоминать в \`localStorage\` (\`doda-goods-company\`) и восстанавливать. Если такой компании в данных нет, показать \`Barchasi\`.
5. Список карточек \`GoodsCard\`. Загрузка — \`LoadingState\`, пусто — \`EmptyState\` (\`Hozircha ma’lumot yo‘q.\`), ошибка — \`ErrorState\` с \`Qayta urinish\`. Показывать первые 30, дальше кнопка \`Yana ko‘rsatish\`.

Карточка \`GoodsCard\` (props: \`title\`, \`subtitle\`, \`amount?\`, \`chips?\`, \`onClick?\`):
- **Olinmagan:** \`model\`; подпись \`company_name · store\`, \`#number\`; справа \`Qolgan: N dona\`. Кнопку \`Olindi\` пока не делать (часть 2b).
- **Ombor:** группировать по \`model\`: заголовок модели, \`N dona\`, сумма \`won(cost × available)\` если цены разрешены. Нажатие раскрывает позиции: параметры \`cpu / gpu / ram / ssd / display / os / color\` (пустые пропустить), \`Omborda: N dona\`, компания.
- **Xaridlar:** \`model\`; \`company_name · sana dt\`, \`#number\`; \`qty dona\`; сумма \`won(cost)\` если разрешено; чип \`Bekor qilingan\`, если \`canceled > 0\`. Нажатие → \`/tovarlar/lot/<id>\`.
- **Tarix:** \`model\`; \`worker · dt\`, \`#number\`; \`qty dona\`; чип \`Qaytarilgan\`, если \`reversed\`.

### \`OrderPage\` (\`/tovarlar/lot/:lotId\`)
- Данные: найти элемент с этим \`id\` в \`view: orders\`.
- Показать: \`model\`, параметры, \`#number\`, \`company_name\`, \`store\`, \`dt\`, \`qty\`, чип \`Bekor qilingan\` при \`canceled > 0\`.
- Блок \`Moliya\`: загрузить \`order_finance\` по \`order_id\`: \`Karta to‘lovi: won(charge)\`, \`Qaytgan: won(refunded)\`.
- Кнопки действий пока не делать. Вместо них ничего не писать.

## Стиль
Как в B1: карточки \`row-card\`/\`card\`, цвета из CSS-переменных (\`--surface\`, \`--line\`, \`--accent\`), светлая и тёмная тема. Сегменты — горизонтальная полоса кнопок, активный выделен. Текст только на узбекском.

## Проверка (дёшево)
\`\`\`
cd miniapp-v2 && VITE_DODA_DEV=1 npm run build
\`\`\`
\`npm ci\` — только если нет \`node_modules\`. Тесты не запускать и не писать.

## Что проверит владелец кликами
1. Tovarlar открывается с переключателем \`Olinmagan | Ombor | Xaridlar | Tarix\`, а не списком заглушек. Нет текста «tez orada».
2. Каждый раздел показывает реальные данные или \`Hozircha ma’lumot yo‘q.\`.
3. Поиск внутри раздела находит товар по модели, номеру заказа (с \`#\` и без), компании и параметру; несколько слов сужают результат; \`×\` очищает. Чипы компаний фильтруют список и работают вместе с поиском.
3a. После перезагрузки открывается последний выбранный раздел и компания.
4. Карточка Ombor → карточка главной «Ombor», Xaridlar — «Buyurtmalar», Olinmagan — «Olinmagan» с главной открывают нужный раздел.
5. Нажатие на заказ в Xaridlar открывает карточку заказа с параметрами и финансами; «‹ Orqaga» возвращает к списку.
6. Под сотрудником без права \`prices\` суммы не видны; без права на раздел его нет в переключателе.
7. Тёмная тема читаемая. Русского текста нет.

## Нельзя
- Никаких тестов, новых зависимостей, деплоя.
- Не менять \`miniapp/\`, \`excel/\`, бэкенд и API; не трогать Excel→DB write-back.
- Не вызывать \`/api/action\` (никаких записей) — действия будут в 2b.
- Не добавлять русский в интерфейс. Не выводить секреты и реальные данные.
- Не трогать экраны Moliya, Savdo, Ko‘proq и главную (\`HomePage.tsx\`): глобальный поиск с главной будет в 2b.
- Не пушить в \`main\`, не делать force-push, не сливать PR.

## Результат
Коммит (или git patch) и короткий отчёт в 3–5 строк: что сделано, прошла ли сборка, что не удалось.
