# DODA TECH mini-app: план редизайна

Источник: IConanEdogawa/doda-tech, mine/main = 87640bf (после PR #4). Код не менялся.
Файлы: miniapp/index.html (30 строк), app.js (3194), style.css (1244), miniapp.py (1030), модули API: customer_v2, export_sales, finance_admin, sales_admin, shop_credit, release, receipt_png.
Баги смотри в issue #2, здесь их нет.


## Статус (17.12.2026, после шага B1)

**Следующий шаг:** [NEXT_STEP.md](NEXT_STEP.md) (шаг 2a: Tovarlar — списки и карточка заказа).

Обозначения: ✅ сделано · 🟡 частично · ⬜ не начато. Подробнее по шагам: [miniapp-v2-redesign.md](miniapp-v2-redesign.md).

**Проблемы навигации (§2):**

| № | Проблема | Статус | Комментарий |
|---|---|---|---|
| 1 | Банки спрятаны | ⬜ | Вкладка Moliya есть, внутри только заглушка «Banklar va kartalar» |
| 2 | Расход за 4 тапа | 🟡 | Кнопка «+ Xarajat» есть на главной в 1 нажатие, но открывает заглушку |
| 3 | Нет глобального поиска | 🟡 | Строка поиска есть на главной, сам поиск ещё не работает |
| 4 | Финансы заказа глубоко | ⬜ | Заглушка «Buyurtma kartochkasi» |
| 5 | Нет кнопки «назад» | ✅ | Telegram BackButton + «‹ Orqaga» на вложенных экранах |
| 6 | «Yangi xarid» закрывает приложение | ⬜ | Заглушка |
| 7 | Дубли и разнобой названий | 🟡 | Структура из 5 вкладок задана, но экраны ещё заглушки |
| 8 | Права в трёх местах | ⬜ | Заглушка «Xodimlar va ruxsatlar» |
| 9 | Отдельный рендерер operations | 🟡 | В v2 один интерфейс для всех ролей, фильтр по правам есть; экраны ещё заглушки |
| 10 | Платёж компании спрятан | ⬜ | Заглушка «Kompaniya to‘lovi» |

**Фазы (§5):**

| Фаза | Статус | Комментарий |
|---|---|---|
| 0. Каркас | ✅ | Роутер, BackButton, api.ts, шторка, 5 вкладок, роли и права. Владелец заменил telegram-ui своими компонентами и CSS |
| 1. Tovarlar и Moliya | ⬜ | Только списки-заглушки |
| 2. Savdo | ⬜ | Только заглушки |
| 3. Bosh sahifa | 🟡 | Дашборд: сводка (кликабельная), строка поиска, «Tezkor amallar». Сам поиск, фильтр компании и формы действий ещё не сделаны |
| 4. Ko‘proq | ⬜ | Только заглушки |
| 5. QA и переключение | ⬜ | — |

**Чего не хватает (§6):** пункты 1–7 ⬜. Пункт 8: русский язык не нужен (решение владельца); тёмная тема ✅ — есть, сохраняется при переходах и после перезагрузки.

**Чек-лист (§3):** перенесён только экран «Нет доступа» с копированием ID (✅) и частично главная сводка (🟡). Остальное ⬜, функции работают только в старом приложении.

## 1. Инвентаризация

### Роли (miniapp.py:922-945 bootstrap, app.js:1943-1990 boot)
| Роль | Стартовый экран | Навигация |
|---|---|---|
| admin | home | нижнее меню и плитки на home, плюс «Boshqaruv» |
| business (full) | home | как у admin, но без Boshqaruv, Excel и OWNER_ONLY-команд (miniapp.py:739-756) |
| operations (сотрудник) | staff_home | отдельный рендерер showOperations (app.js:2743-3125), плитки по правам (operationsLabels, app.js:2578) |
| manager (магазин) | shop | нижнего меню нет, есть только shop |
| analytics | analytics | нижнего меню нет, есть только поиск и аналитика |
| denied | сообщение с Telegram ID | — |

### Экраны (titles в app.js:412; маршрутизация в show(), app.js:1757)
| Экран | Рендер | Где вход |
|---|---|---|
| home (Asosiy) | show (app.js:1830-1853), период в renderPurchasePeriod:535 | нижнее меню |
| company_center | renderCompanyCenter:1092 | плитка на home |
| banks | renderCompanyBanks:474, bankCard:319 | только через компанию или Boshqaruv |
| orders (Xaridlar) | renderGrouped:688 (поиск :690) | через компанию или Boshqaruv |
| pickup (Olinmagan) | show:1858 | нижнее меню, плитка, stat-tile, компания |
| stock (Ombor) | renderGrouped | плитка, stat-tile, компания |
| pickup_history | show:1891 | кнопка в pickup и stock |
| expenses | renderExpenses:925 | через компанию или Boshqaruv |
| customers (Mijozlar) | renderExport → renderCustomers:1497 | нижнее меню и плитка |
| sales (экспорт) | renderExport:1464 | кнопка внутри customers |
| sale_returns | renderReturns:2552 | кнопка внутри customers и sales |
| analytics (Qidiruv) | renderAnalytics:1992, график :2197 | нижнее меню и плитка |
| profit | renderProfit:2312 | плитка |
| shop (Do‘kon) | renderShop:2370, долги :3127, клиенты :3158 | плитка |
| settings (Boshqaruv) | renderSettings:2301 | плитка, только admin |
| excel | renderExcel:1163 | Boshqaruv |
| operations_staff | operationsPanel:2601 | Boshqaruv; кнопка «Xodimlar ruxsati» в analytics:1996 |
| staffPanel (доступ к аналитике) | staffPanel:2118 | operationsPanel → «Oldingi…» → «Analitika ruxsatlari» |
| staff_home и под-экраны operations | showOperations:2743 | роль operations |

### Действия (cmd → где вызывается)
| Функция | cmd / API | Где сейчас (app.js) |
|---|---|---|
| Добавить банк / карту | bank, card | renderCompanyBanks:495/509; ops:2954/2970 |
| Редактировать банк / карту | edit_bank, edit_card | bankCard:391/355; ops:3081/3104 |
| Оплата кредита / пополнение дебета | pay / deposit | bankCard:376; ops:3065 |
| Правка модели и параметров | edit_product | financialMenu «⋯»:774; ops:3019 |
| Финансы заказа on-demand | /api/order_finance | financeOnDemand:669 |
| Исправить цену и количество заказа | finance_edit_order | «⋯»:800 |
| Отменить заказ | finance_cancel_order | «⋯»:809 |
| Рефанд по карте | finance_refund_order | «⋯»:818 |
| Отметить груз полученным | pick | pickup:1875; ops:3003 |
| Отменить получение | undo_pick | pickupDetails:290 |
| Новый расход | expense; staff_expense (ops) | renderExpenses:971; ops:2901 |
| Вернуть деньги сотруднику | reimburse | :1008; ops:2933 |
| Объединить сотрудников | merge_employee | :1026 |
| Редактировать расход | edit_expense | :1056; ops:3029 |
| Новая компания | company | :1105 |
| Платёж компании | companypay | :1149 (свёрнутый блок) |
| Ссылка на Excel | set_excel_url | :1178 |
| Новая экспорт-продажа и клиент | customer_v2_create | exportDraft:1183 |
| Исправить строку продажи | sales_edit_line | exportBatch:1375 |
| Обмен USD → KRW | export_exchange | :1405 |
| Фактический карго и расходы | export_costs | :1426 |
| Платёж клиента | customer_v2_pay | customerPay:1627 |
| Исправить платёж | sales_edit_payment | :1576 |
| Чек-картинка и отправка в бот | customer_check(_send) | customerCheck:1685 |
| Возврат продажи | sale_return_safe | renderReturns:2562 |
| Магазин: передача, расход, продажа, продажа в долг, KRW-выручка, менеджер | shop_transfer, shop_expense, shop_sell, shop_credit_sell, shop_exchange, shop_manager | renderShop:2386-2539 |
| Магазин: платёж по себестоимости, оплата долга клиента | shop_company_pay, shop_credit_pay | :3142, :3177 |
| Права сотрудников | /api/operations_staff | operationsPanel:2609/2688 |
| Права на аналитику | /api/analytics_staff | staffPanel:2144-2177 |
| Поиск товара и история цен | /api/analytics | renderAnalytics:2033 |
| Прибыль за период | view profit | renderProfit:2312 |
| Период закупок на home | view home + start/end | :535 |
| «Yangi xarid» | tg.close() | :1851 (закрывает приложение) |

## 2. Текущая навигация: ключевые проблемы
Клики считаются от home. «1 тап» значит одно нажатие кнопки.

1. **Банки и карты спрятаны.** В index.html банки были в нижнем меню, но boot (:1969) заменяет меню, и банки пропадают. Сейчас путь такой: Kompaniyalar → компания → Banklar, это **3 тапа**, и показан только один банк компании. Admin может пройти Boshqaruv → Barcha banklar → выбор компании, тоже 3 тапа. У business-роли общего списка банков нет вообще.
2. **Добавить расход: 4 тапа и форма.** Путь: Kompaniyalar → компания → Xarajatlar → «Yangi xarajat». Быстрого действия нет.
3. **Найти заказ: 3 тапа.** Путь: Kompaniyalar → компания → Xaridlar, поиск работает только внутри одной компании. Для admin есть «Barcha xaridlar» в Boshqaruv. Глобального поиска по заказам, клиентам и картам нет. «Qidiruv» в нижнем меню ищет только модели и цены (аналитика).
4. **Финансы заказа на 3 уровнях вложенности.** Группа модели → конфигурация → «⋯» → правка, отмена или рефанд, это 5–6 тапов. Функции почти невидимы.
5. **Нет кнопки «назад».** Telegram BackButton не используется. Местами есть «‹», но в pickup_history, sales, sale_returns, excel и orders из Boshqaruv его нет. Нижнее меню (mainNav, :1749) сбрасывает выбранную компанию и клиента, и контекст теряется.
6. **Тупик «Yangi xarid».** Кнопка просто закрывает приложение (:1851), а покупка вносится только фото в бот.
7. **Дубли и разнобой в названиях.** «Olinmagan yuklar» доступен из 4 мест. Поиск называется по-разному: «Qidiruv», «Mahsulot qidirish», «Mahsulotlar analitikasi». Продажи спрятаны в «Mijozlar → Eksport sotuvlari», возвраты там же.
8. **Три разные системы прав в трёх местах.** Права операционных сотрудников: Boshqaruv → Xodimlar, 2 тапа. Права на аналитику: там же → «Oldingi…» → «Analitika ruxsatlari», 4 тапа, плюс кнопка из аналитики. Менеджер магазина: Do‘kon → «Manager ruxsati».
9. **У роли operations свой рендерер.** showOperations (~380 строк) копирует экраны банков, расходов и pickup со своими формами. Поведение расходится, и баги приходится чинить дважды.
10. **Платёж компании спрятан** в свёрнутом «Kompaniya bilan hisob-kitob» внутри карточки компании, это 4 тапа.

## 3. Новая структура (IA)

Нижнее меню из 5 вкладок, одинаковое для всех ролей. Вкладки без прав скрыты.

\`\`\`
🏠 Bosh sahifa (Главная)
   ├ Глобальный поиск: заказ №, модель, клиент, карта (последние 4 цифры), сотрудник
   ├ Карточки: Omborda / Olinmagan / Долг клиентов $ / Свободный лимит карт ₩ / Покупки за период
   ├ Быстрые действия: + Расход, ✓ Груз получен, + Продажа, + Платёж клиента, + Пополнение/оплата карты
   └ Фильтр компании (чип «Все / A / B…»), действует во всех вкладках
📦 Tovarlar (Товары)
   ├ Olinmagan → «Olindi», отмена получения
   ├ Ombor (группировка по моделям)
   ├ Xaridlar (все заказы + фильтр компании) → карточка заказа: правка, отмена, рефанд, параметры
   └ Tarix (история получений)
💵 Savdo (Продажи)
   ├ Mijozlar → карточка клиента: долг, платёж, новый груз, чек, история
   ├ Eksport sotuvlari (партии: правка, обмен, карго)
   ├ Qaytarish (возвраты)
   └ Do‘kon (магазин: продажа, в долг, расходы, долги перед компанией, KRW-выручка)
🏦 Moliya (Финансы)
   ├ Banklar va kartalar (все, фильтр компании) → оплата, пополнение, правка
   ├ Xarajatlar → + расход, правка, возврат сотруднику, объединение
   ├ Kompaniyalar → расчёт с компанией, + платёж, + компания
   └ Foyda / zarar
⋯ Ko‘proq (Ещё)
   ├ Analitika / narxlar (поиск модели, графики, Excel-цены)
   ├ Xodimlar va ruxsatlar (один экран: операционные права + аналитика + менеджер магазина, вкладками)
   ├ Excel (ссылка)
   └ Profil / Telegram ID
\`\`\`

Различия по ролям: admin видит всё. Business видит всё, кроме прав, Excel и OWNER_ONLY. Operations получает тот же интерфейс, но экраны и кнопки фильтруются по правам (rights). Manager видит только Savdo → Do‘kon. Analytics видит только Ko‘proq → Analitika. Отдельный рендерер для operations убирается.

Сквозные правила UX:
- Telegram BackButton и стек истории; переход по вкладке не сбрасывает фильтр компании.
- Формы открываются нижней шторкой (bottom sheet), а не в начале страницы.
- MainButton служит кнопкой «Saqlash».
- Единые названия.

### Чек-лист «старая функция → новое место»
| Старая функция | Новое место |
|---|---|
| home: период закупок, stat-tiles | 🏠 карточки и фильтр периода |
| Kompaniyalar (выбор, месяц, сумма) | 🏦 Kompaniyalar + фильтр компании на 🏠 |
| + Kompaniya | 🏦 Kompaniyalar |
| companypay, расчёт с компанией | 🏦 Kompaniyalar → компания |
| Банки: bank, card, edit_bank, edit_card, pay, deposit | 🏦 Banklar va kartalar; pay/deposit также в быстрых действиях 🏠 |
| orders и поиск по заказам | 📦 Xaridlar + глобальный поиск |
| edit_product, finance_edit/cancel/refund_order, order_finance | 📦 карточка заказа (кнопки сразу, без «⋯») |
| pickup, pick | 📦 Olinmagan + быстрое действие 🏠 |
| pickup_history, undo_pick | 📦 Tarix |
| stock | 📦 Ombor |
| expenses, expense, staff_expense, edit_expense, reimburse, merge_employee | 🏦 Xarajatlar; «+ Расход» на 🏠 |
| customers, customer_v2_create, customer_v2_pay, sales_edit_payment, customer_check(_send) | 💵 Mijozlar → клиент |
| sales, sales_edit_line, export_exchange, export_costs | 💵 Eksport sotuvlari |
| sale_returns, sale_return_safe | 💵 Qaytarish |
| shop: shop_transfer, shop_expense, shop_sell, shop_credit_sell, shop_exchange, shop_company_pay, shop_credit_pay | 💵 Do‘kon |
| shop_manager | ⋯ Xodimlar (вкладка «Менеджер») |
| operations_staff (права и компании) | ⋯ Xodimlar |
| analytics_staff (staffPanel) | ⋯ Xodimlar (вкладка «Аналитика») |
| analytics (поиск, графики, Excel-цены, «поиск по фото → бот») | ⋯ Analitika |
| profit | 🏦 Foyda / zarar |
| excel, set_excel_url | ⋯ Excel |
| «Yangi xarid» (tg.close) | 🏠 «+ Покупка»: подсказка и deep-link в бот, а не закрытие приложения |
| refresh ↻ | pull-to-refresh и ↻ в шапке |
| denied: показ Telegram ID | экран «Нет доступа» с кнопкой «Скопировать ID» |

## 4. UX-глюки в коде (кратко)
- **form() (:208):** все поля текстовые, без type=number/date и inputmode, поэтому на телефоне для сумм открывается не та клавиатура. Все поля обязательные, даже необязательные. Аргументы позиционные.
- **Где появляется форма.** Форма вставляется в начало страницы (root.prepend). Если пользователь прокрутил вниз, он её не видит. Несколько форм могут открыться одновременно.
- **Где видны ошибки.** Ошибки и «✓ Saqlandi» выводятся в #status наверху страницы, при прокрутке их не видно.
- **Загрузка.** Есть только текст «Yuklanmoqda…», скелетонов нет. Пустое состояние показано не везде: проверка !d.length есть только для массивов.
- **Кэш.** Кэш view держится VIEW_CACHE_MS и сбрасывается только после action, поэтому данные от бота и Excel могут быть устаревшими.
- **Остатки старой разметки.** Нижнее меню в index.html устарело, его переписывает boot. Атрибут data-view навешивается дважды.
- **Язык.** Интерфейс только на узбекском, i18n нет.

## 5. План внедрения
**Стек.** Бэкенд и API (/api/view, /api/action, cmd, args) не меняются. Фронт: Vite + Preact (или чистый TS + lit-html), без тяжёлого фреймворка. Нужны роутер с историей и BackButton, слой api.ts с тем же контрактом, общий Sheet-компонент для форм и словарь i18n (uz, позже ru). Сборка кладёт статику в miniapp/, как сейчас: index.html, app.js и style.css отдаются из miniapp.py, поэтому деплой не меняется.

| Фаза | Что | Оценка |
|---|---|---|
| 0 | Каркас: роутер, BackButton, api.ts, sheet-форма, вкладки, роли и права; контрактные тесты на test_api_snapshot | 1–2 дня |
| 1 | 📦 Товары и 🏦 Финансы (банки, расходы, компании, прибыль), фильтр компании | 3–4 дня |
| 2 | 💵 Продажи (клиенты, экспорт, возвраты, магазин) | 3 дня |
| 3 | 🏠 Главная, глобальный поиск (клиентский по загруженным view, позже /api/search), быстрые действия | 2 дня |
| 4 | ⋯ Ещё: единый экран прав, аналитика, Excel; удаление showOperations | 2 дня |
| 5 | QA по чек-листу, все роли на тестовой БД, скрытый параметр ?v2 для параллельного запуска, затем замена | 1–2 дня |
Итого около 12–15 рабочих дней одного разработчика или cloud-агента под контролем.

**Риски:**
- **Excel→DB write-back не трогать.** Фронт не вызывает и не меняет excel/*. set_excel_url остаётся как есть.
- **API не менять.** Новые эндпоинты (search, сводка home) можно только добавлять, не ломая старые.
- **Права.** Скрытие кнопок на фронте не защищает. Проверки на бэке уже есть, их не ослаблять.
- **Идемпотентность.** Сохранить логику requestId (rid), чтобы не было двойных записей.
- **Деплой только с ok владельца.** Правки остаются в IConanEdogawa/doda-tech.

## 6. Чего не хватает (по приоритету)
1. **Глобальный поиск** по номеру заказа, клиенту, карте и сотруднику. Сейчас есть только поиск модели и поиск внутри списка.
2. **Ввод покупки в мини-аппе.** Сейчас это только фото в бот; ручной purchase из бота (SPEC purchase) в мини-аппе отсутствует. Нужно хотя бы загружать фото чека из мини-аппа или давать deep-link.
3. **Сводка денег на главной.** Показаны только склад, ожидаемые грузы и закупки. Нет суммарного долга клиентов, свободного лимита карт, долга перед компаниями и прибыли.
4. **Напоминания о платежах по кредиткам и долгах клиентов.** Дат платежа по картам в коде нет. Нужны просроченные или крупные долги и платёж по карте скоро.
5. **Функции, которые есть только в боте:** arrive (груз прибыл), serial (серийные номера), transfer, accountowner/profile (аккаунты и получатели покупок), /history и /report. В мини-аппе их нет.
6. **Журнал действий и отмена.** Кто что изменил, когда. Отмена сейчас есть только для undo_pick.
7. **Экспорт и отчёт за период** (PDF или xlsx по компании или клиенту). Сейчас есть только чек клиента и ссылка на общий Excel.
8. **Русский язык** (сейчас только узбекский) и тёмная тема без артефактов (applyTelegramTheme есть, проверить).
