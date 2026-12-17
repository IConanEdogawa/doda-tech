# Следующая работа: части 1–7 — всё оставшееся до QA

Этот файл заменяет прежний NEXT_STEP 2a. Выполняйте части **по порядку**, каждую отдельным коммитом. После каждой части — сборка и самопроверка по её критериям. Если что-то не получилось, не переходите дальше: опишите в отчёте.

По просьбе владельца здесь сразу все оставшиеся шаги редизайна до QA владельца: исправления 2a, 2b, Moliya, Savdo, Bosh sahifa, Ko‘proq, отчёты.

## Общие правила (для всех частей)

- Менять только \`miniapp-v2/\`. Не трогать \`miniapp/\`, \`bot/\`, \`excel/\`, бэкенд и API, запись Excel→DB.
- API только существующий. Новых эндпоинтов не добавлять. Если данных в API нет — функцию не имитировать, а записать в отчёт.
- Интерфейс только на узбекском (латиница). Без технических надписей (ID, имена cmd, «keyingi qadam»).
- Дизайн — как в шагах B1 и 2a: \`components/ui.tsx\`, \`States.tsx\` (Loading/Empty/Error), \`FormSheet.tsx\`, \`SegmentedTabs.tsx\`, \`SearchBar.tsx\`, \`GoodsCard.tsx\`, \`goods.css\`. Цвета из темы, светлая и тёмная.
- Опасные действия (отмена, рефанд, возврат получения) — через шторку подтверждения.
- Действия отправлять \`api("action", { cmd, args, requestId: newRequestId() })\` (\`newRequestId\` из \`api.ts\`). Для одного нажатия «Saqlash» — один \`requestId\`; при повторе после ошибки сети использовать тот же.
- После успешного действия: тост \`✓ Saqlandi\` и перезагрузка затронутых данных. Ошибка сервера — показать её текст.
- Кнопки действий показывать только если у роли есть право (см. \`access.ts\`, \`session.rights\`; admin и business — всё).
- Автотесты не писать, не деплоить, ничего не удалять.
- Сборка (в каждой части): \`cd miniapp-v2 && VITE_DODA_DEV=1 npm run build\` — без ошибок TypeScript.
- Отчёт после каждой части: что сделано, что нет и почему, какие \`args\` использованы.

### Различия данных для сотрудника (operations)

- У operations название компании лежит в поле \`company\` (строка), у admin/business — в \`company_name\`. Использовать \`company_name ?? (typeof company === "string" ? company : "")\`.
- У operations в \`orders\`/\`stock\` нет \`cost\`, если нет права \`prices\`; нет \`canceled\`; \`order_id\` есть только с правом \`order_finance\`.
- \`pickup_history\` для operations отвечает 403.
- Даты приходят как \`2026-12-10T11:23:22+09:00\`. Показывать \`2026-12-10 11:23\`.

### Справочник команд (порядок args)

| cmd | args |
|---|---|
| pick | [lot id, soni] |
| undo_pick | [pickup event id] |
| cancel | [lot id, soni] |
| edit_product | [lot id, version, model, cpu, gpu, ram, ssd, display, os, color] |
| finance_edit_order | [order id, version, jami KRW, soni, sabab] |
| finance_cancel_order | [order id, version, sabab] |
| finance_refund_order | [order id, version, refund KRW, sana, bank tasdig'i/izoh] |
| pay | [bank id, summa KRW, sana] |
| deposit | [bank id, summa KRW, sana] |
| bank | [kompaniya, bank, "credit"/"debit", limit KRW (debit 0), boshlang'ich qarz/balans] |
| card | [bank id, egasi, birinchi 8, oxirgi 4] |
| edit_bank | [bank id, bank nomi, limit, boshlang'ich qarz/balans] |
| edit_card | [karta id, egasi, birinchi 8, oxirgi 4] |
| expense | [kompaniya, kim to'ladi, izoh, summa KRW, "personal"/"company", sana] |
| edit_expense | [xarajat id, versiya, kim to'ladi, izoh, summa KRW, manba, sana] (7 args) |
| reimburse | [kompaniya, xodim, summa KRW, sana] |
| merge_employee | [kompaniya, eski ism, asosiy ism] |
| company | [nomi] |
| companypay | [kompaniya, summa KRW, sana] |
| customer_v2_create | [mijoz, sana, payload, kurs] — payload как в старом приложении |
| customer_v2_pay | [mijoz id, summa USD, sana, kurs, valyuta, haqiqiy summa] |
| sales_edit_payment | [to'lov id, versiya, summa, kurs, haqiqiy, valyuta, sabab] (7 args) |
| sales_edit_line | [sotuv id, versiya, soni, narx, sabab] |
| export_exchange | [to'lov id, haqiqiy tushgan KRW, sana] |
| export_costs | [sotuv/partiya id, cargo KRW, boshqa KRW, izoh] |
| sale_return_safe | [sotuv id, soni, sana, sabab] |
| shop_transfer | [lot id, soni, sana] — порядок уточнить по app.js, если не сходится |
| shop_expense | [summa KRW, sana, izoh] |
| shop_sell | [mahsulot, soni, dona USD, 0, sana] |
| shop_credit_sell | [mahsulot, soni, dona USD, sana, mijoz] |
| shop_exchange | [sotuv id, KRW, sana] |
| shop_credit_pay | [sotuv id, USD, haqiqiy KRW, sana] |
| shop_company_pay | [kompaniya, summa KRW, sana, izoh] |
| shop_manager | [Telegram ID, ism, 1/0] |

Если порядок args для команды не указан полностью или непонятен, разрешено открыть **только** форму этой команды в \`miniapp/app.js\` (поиск по имени cmd) и повторить её порядок. Ничего там не менять.

---

## Часть 1. Исправления после 2a

**Файлы:** \`miniapp-v2/src/pages/GoodsPage.tsx\`, \`pages/OrderPage.tsx\`, \`components/GoodsCard.tsx\`, \`goods/api-types.ts\`, \`goods.css\`, \`format.ts\`, \`catalog.ts\`.

**Изменения:**
1. Название компании во всех разделах Tovarlar и на карточке заказа — по правилу \`company_name ?? company\` (см. выше). Поиск и чипы компаний тоже должны работать у operations.
2. Суммы: показывать ₩ только если \`cost\` — число. Никогда не показывать \`₩NaN\`.
3. Раздел Tarix: для роли operations без \`business_all\` не показывать вкладку (бэкенд отдаёт 403). Если 403 всё же пришёл — \`Bu bo‘limga ruxsat yo‘q.\`, без «Xatolik».
4. Все даты — в виде \`YYYY-MM-DD HH:MM\` (функция в \`format.ts\`).
5. Раскрытая карточка Ombor: параметры ломаются в узкую колонку, потому что \`.row-card { display: flex }\` из \`index.css\` идёт в сборке позже и перебивает \`.goods-card { display: grid }\`. Исправить селектором большей специфичности (например \`.row-card.goods-card\`), детали — под шапкой на всю ширину.
6. Карточка заказа: убрать дубль «‹ Orqaga» (оставить Telegram BackButton).

**Критерии:** у admin и у сотрудника operations (ID 9200872182 в локальном dev) компания видна везде, нет \`undefined\` и \`₩NaN\`, у сотрудника нет вкладки Tarix, даты читаемые, раскрытый Ombor показывает модель в одну строку и параметры ниже, на карточке заказа одна кнопка назад.

---

## Часть 2. Шаг 2b — действия в Tovarlar + глобальный поиск

**Файлы:** \`pages/GoodsPage.tsx\`, \`pages/OrderPage.tsx\`, \`pages/HomePage.tsx\`, \`components/GoodsCard.tsx\`, \`components/FormSheet.tsx\`, новые \`components/ActionSheet.tsx\` (форма по списку полей + подтверждение) и \`pages/SearchPage.tsx\`, \`goods.css\`, \`App.tsx\`, \`api.ts\`.

**Изменения:**
1. **Olinmagan:** на карточке кнопка \`Olindi\` (право \`pick\`) → шторка с количеством (по умолчанию \`remaining\`) → \`pick [lot id, soni]\`.
2. **Tarix:** у неотменённых получений кнопка \`Olinmagan yuklarga qaytarish\` → подтверждение → \`undo_pick [event id]\`.
3. **Карточка заказа** — видимые кнопки по правам и флагам \`order_finance\` (\`can_edit\`, \`can_cancel\`, \`can_refund\`):
   - \`Model va parametrlarni tahrirlash\` (право \`product_edit\`) → \`edit_product\`;
   - \`Xarid narxi / sonini tuzatish\` → \`finance_edit_order\`;
   - \`Butun buyurtmani bekor qilish\` → подтверждение с sabab → \`finance_cancel_order\`;
   - \`Tasdiqlangan karta refundi\` с подсказкой \`Refund — faqat bankda haqiqatan qaytgan pul\`, не больше \`remaining_refund\` → \`finance_refund_order\`.
   - Для operations без \`order_id\`/\`version\` кнопки финансов не показывать.
4. **Глобальный поиск с главной:** строка поиска на главной открывает \`/qidiruv?q=\`. Ищет на клиенте по уже загруженным данным: заказы и товары (\`orders\`, \`stock\`, \`pickup\`), клиенты (\`customers\`: имя), карты (последние 4 цифры из \`banks[].cards\`), сотрудники (\`expense_center\` → \`people\`). Загружать только те view, которые роль может открыть; ошибки прав молча пропускать. Правила поиска как в \`matchesQuery\` 2a. Результаты группами: \`Buyurtmalar\`, \`Ombor\`, \`Mijozlar\`, \`Kartalar\`, \`Xodimlar\`. Нажатие ведёт в карточку (заказ → \`/tovarlar/lot/:id\`, остальное → соответствующий раздел). Пусто: \`Hech narsa topilmadi\` + \`Model, buyurtma raqami yoki mijoz nomini tekshiring\`.

**Критерии:** кнопки видны только по правам; действие меняет данные и список обновляется; отмена и рефанд требуют подтверждения; поиск с главной находит заказ по номеру и модели, клиента по имени, карту по 4 цифрам; всё на узбекском; сборка без ошибок.

---

## Часть 3. Шаг 3 — Moliya

**Файлы:** \`App.tsx\` (маршруты \`moliya\`, \`moliya/:featureId\`), новые \`pages/FinancePage.tsx\`, \`finance/api-types.ts\`, \`finance.css\`, переиспользовать \`SegmentedTabs\`, \`SearchBar\`, \`ActionSheet\`, \`States\`.

**API (view):** \`banks\` (массив: id, company, bank, kind, limit_krw, opening, company_name, balance, available, cards[{id, holder, prefix, suffix}]); \`expenses\`; \`expense_center\` (start, end; companies[{total, debt, period_personal, people, entries, reimbursements}]); \`expense_balance\` (для operations); \`company_center\` (companies[{id, name, monthly, gross, refund, paid, debt, stock, pending, payments}]); \`profit\` (start, end; companies[{profit, settled, pending, results}], profit); \`customers\`.

**Изменения:**
1. Сегменты \`Banklar | Xarajatlar | Kompaniyalar | Foyda\` — только доступные роли (\`featuresFor("finance")\`). Последний раздел и компания запоминаются (\`localStorage\`), компания общая с Tovarlar (\`doda-goods-company\`).
2. **Сводка денег** вверху Moliya (по доступным данным): \`Mijozlar qarzi $\`, \`Kompaniyalarga qarz ₩\` (сумма положительных \`debt\`), \`Kartalar bo‘sh limiti ₩\`, \`Davr xarajati ₩\`, \`Foyda ₩\`.
3. **Banklar:** чипы компаний, карточка банка: тип (kredit/debet), limit, ishlatilgan, bo‘sh limit или balans, карты \`•••• 1234 · egasi\`. Кнопки: \`To‘lov kiritish\` (pay, для credit), \`Pul tashlash\` (deposit, для debit), \`Tahrirlash\` (edit_bank), у карты \`Tahrirlash\` (edit_card). \`+ Bank\`, \`+ Karta\`. Права: \`bank_pay\`, \`bank_edit\`.
4. **Xarajatlar:** выбор периода (Bugun / Shu oy / O‘tgan oy / свой), \`Tanlangan davrdagi jami xarajat\`, \`+ Yangi xarajat\` (expense), история с \`Tahrirlash\` (edit_expense), блок \`Xodimlar bilan hisob-kitob\`: \`Pul qaytarish\` (reimburse), объединение имён (merge_employee, admin).
5. **Kompaniyalar:** карточки компаний; внутри \`Kompaniya bilan hisob-kitob\` (xaridlar, refundlar, to‘lovlar, qoldiq) открыт сразу; \`+ Kompaniyaga to‘lov\` (companypay); \`+ Kompaniya\` (company) только admin.
6. **Foyda:** прибыль/убыток за период по компаниям и итог.
7. **Напоминания в приложении (блок \`Diqqat talab qiladi\` в Moliya):** клиенты с крупным долгом (balance > 0, показывать топ-3), кредитные банки со свободным лимитом меньше 20% лимита, неполученные грузы (если есть право). Если нечего — блок скрыт. Напоминания о дате платежа по карте не делать: данных нет в API.

**Критерии:** Moliya без заглушек; банки видны сразу (без глубоких переходов); платёж компании — не больше 2 нажатий; период по умолчанию текущий месяц; фильтр компании общий; для сотрудника видны только разрешённые разделы и кнопки; суммы не \`NaN\`; тёмная тема читаемая.

---

## Часть 4. Шаг 4 — Savdo

**Файлы:** \`App.tsx\` (маршруты \`savdo\`, \`savdo/:featureId\`, \`savdo/mijoz/:name\`), новые \`pages/SalesPage.tsx\`, \`pages/CustomerPage.tsx\`, \`sales/api-types.ts\`, \`sales.css\`.

**API:** \`customers\` (name, balance); \`sales\`; \`export_sales\`; \`sale_returns\`; \`shop\`; \`POST /api/customer_check\` (выписка клиента; при наличии \`check\` — сохранённый чек). Поля объектов посмотреть в ответе API локально, не выдумывать.

**Изменения:**
1. Сегменты \`Mijozlar | Eksport | Qaytarish | Do‘kon\` по правам.
2. **Mijozlar:** \`Mijozlarning umumiy qarzi\`, поиск клиента, \`+ Yangi mijoz / sotuv\` (customer_v2_create). Карточка: долг или предоплата.
3. **Экран клиента:** долг, \`+ To‘lov kiritish\` (customer_v2_pay), \`Rasm chek / hisob-kitob\` (показать выписку из \`customer_check\`; отправку PNG в бот делать только если API это позволяет без изменений — иначе отметить в отчёте), история платежей с \`To‘lovni tuzatish\` (sales_edit_payment). \`+ Yangi yuk berish\` — если нет понятной команды в API, не делать, записать в отчёт.
4. **Eksport:** партии; внутри \`Sotuvni tuzatish\` (sales_edit_line), \`Wonga almashtirish\` (export_exchange), \`Haqiqiy cargo va xarajat\` (export_costs), итог прибыли/убытка.
5. **Qaytarish:** \`Omborga qaytarish\` (sale_return_safe) с подтверждением.
6. **Do‘kon:** остаток, продажи, расходы, долги клиентов, расчёт с компаниями. Действия: shop_transfer, shop_expense, shop_sell, shop_credit_sell, shop_exchange, shop_credit_pay, shop_company_pay — по праву \`shop_manage\`. Права менеджера магазина — в части 6.

**Критерии:** Savdo без заглушек; платёж клиента не больше 2 нажатий; суммы USD с \`$\`, KRW с \`₩\`; права соблюдены; сборка без ошибок.

---

## Часть 5. Шаг 5 — Bosh sahifa

**Файлы:** \`pages/HomePage.tsx\`, \`components/SummaryCards.tsx\`, \`home.css\`, \`App.tsx\`.

**Изменения:**
1. Сверху блок \`Diqqat talab qiladi\` (как в части 3), каждая строка ведёт в нужный список. Если всё в порядке — скрыт.
2. Строка поиска открывает глобальный поиск из части 2.
3. Чипы фильтра компании (общий ключ).
4. Карточки: \`Omborda\`, \`Olinmagan\`, \`Mijozlar qarzi $\`, \`Kartalar bo‘sh limiti ₩\`, \`Davr xaridlari ₩\` с выбором периода (home принимает start/end). Каждая ведёт в свой список.
5. Быстрые действия открывают готовые шторки из частей 2–4: \`+ Xarajat\`, \`✓ Yuk olindi\` (список Olinmagan с кнопкой Olindi), \`+ Sotuv\`, \`+ Mijoz to‘lovi\`, \`Karta to‘lovi / to‘ldirish\` (выбор банка).
6. \`+ Yangi xarid\` не закрывает приложение: шторка \`Chek rasmlarini Telegram chatiga yuboring\` + кнопка перехода в чат бота.

**Критерии:** на главной нет заглушек; частые действия не больше 2 нажатий; период и компания работают; права соблюдены.

---

## Часть 6. Шаг 6 — Ko‘proq и права

**Файлы:** \`App.tsx\` (маршруты \`koproq\`, \`koproq/:featureId\`), новые \`pages/MorePage.tsx\`, \`pages/AnalyticsPage.tsx\`, \`pages/StaffPage.tsx\`, \`pages/ExcelPage.tsx\`, \`pages/ProfilePage.tsx\`, \`more.css\`.

**API:** \`POST /api/analytics\`; \`POST /api/operations_staff\` и \`POST /api/analytics_staff\` с \`{op: "list"}\` / \`{op: "save", ...}\`; \`shop_manager\`; view \`excel\` (\`{url}\`), \`set_excel_url [url]\`. Формат \`save\` взять из старого \`miniapp/app.js\` (только этот участок), ничего не менять.

**Изменения:**
1. Меню из карточек: \`Analitika\`, \`Xodimlar va ruxsatlar\` (admin), \`Excel\` (admin), \`Profil\`.
2. **Analitika:** поиск модели и параметров, история цен (таблица/простой график на SVG без библиотек), подсказка про поиск по фото через бота.
3. **Xodimlar va ruxsatlar:** один экран с вкладками \`Xodimlar\`, \`Analitika\`, \`Do‘kon manageri\`; список, включение/выключение, права и компании.
4. **Excel:** открыть ссылку, \`Havolani sozlash\`. Логику Excel→DB не трогать.
5. **Profil:** имя, роль на узбекском, \`Ma’lumotlarni yangilash\`. Telegram ID не показывать.

**Критерии:** Ko‘proq без заглушек; права в одном месте; не-admin не видит Xodimlar и Excel.

---

## Часть 7. Шаг 6b — отчёты

**Файлы:** \`pages/MorePage.tsx\`, новый \`pages/ReportPage.tsx\`, \`App.tsx\`.

**Изменения:**
1. \`Hisobot\` в Ko‘proq: отчёт за период (по умолчанию текущий месяц) из существующих view: закупки (\`home\`), расходы (\`expense_center\`), прибыль (\`profit\`), расчёты с компаниями (\`company_center\`), долг клиентов (\`customers\`). Только доступные роли блоки.
2. **Журнал изменений не делать:** таблица \`audit\` есть, но API её не отдаёт, а бэкенд менять нельзя. Отметить в отчёте как работу для бэкенда.

**Критерии:** отчёт открывается, период переключается, цифры совпадают с Moliya за тот же период; после части 7 в приложении нет заглушек (кроме явно отложенного).

---

## После всех частей
Владелец проверяет приложение (шаг 7, QA). Не деплоить и не переключать пользователей на v2 без владельца.
