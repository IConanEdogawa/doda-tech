# DODA TECH mini-app v2: инструкция по редизайну интерфейса

Для кого: агент, который пишет код, и владелец, который проверяет кликами.
Основа: \`main\` после PR #5 и #6 (каркас v2 в \`miniapp-v2/\`), старое приложение \`miniapp/app.js\`, план \`miniapp-redesign-plan.md\`.
Статус: код по этой инструкции меняется только после одобрения владельцем макетов (шаг A).

> **Следующий шаг для исполнителя: [NEXT_STEP.md](NEXT_STEP.md)** (B1: оболочка «как приложение» + главная-дашборд).
>
> Исходный план (инвентаризация функций, проблемы навигации, глюки в коде): [miniapp-v2-plan.md](miniapp-v2-plan.md)

## Статус (17.12.2026, после изменений владельца в ветке `miniapp-v2-owner-changes`)

Обозначения: ✅ сделано · 🟡 частично · ⬜ не начато.

Что изменил владелец (другой ИИ): `@telegram-apps/telegram-ui` убран, вместо него свои компоненты (`components/ui.tsx`: Button, Field, Spinner, Placeholder, Gate) и свой CSS; строки стали карточками с иконкой-буквой и стрелкой; `ProofCard` на главной показывает сводку (Jami xarid, Buyurtmalar, Ombor, Olinmagan, Kompaniyalar); новая нижняя панель, шторка формы, экран входа и экран «Ruxsat yo‘q». **Раскладка осталась прежней:** вкладки — это по-прежнему списки функций-заглушек с подписью «Keyingi qadam».

| Шаг | Статус | Что есть / чего нет |
|---|---|---|
| A. Макеты | ⬜ | Макетов-картинок нет. Владелец вместо них прислал свою переработку стиля |
| B. Новый каркас | 🟡 | ✅ свой дизайн вместо telegram-ui, панель вкладок с иконками, светлая/тёмная тема, шторка, «‹ Orqaga». ⬜ вкладки всё ещё списки-заглушки; остались «Keyingi qadam», «Bu ro‘yxat keyingi qadamda ekranlarga aylanadi», «Eski funksiyalar», роль и ID в шапке; `ProofCard` с подписью «API» на месте |
| 2. Tovarlar | ⬜ | Только заглушки |
| 3. Moliya | ⬜ | Только заглушки |
| 4. Savdo | ⬜ | Только заглушки |
| 5. Bosh sahifa | 🟡 | Есть сводка из API (Jami xarid, Buyurtmalar, Ombor, Olinmagan, Kompaniyalar). ⬜ поиск, фильтр компании, быстрые действия, «+ Yangi xarid» без закрытия приложения |
| 6. Ko‘proq и права | 🟡 | Роли и права учитываются при показе вкладок и пунктов (`access.ts`). ✅ экран «Ruxsat yo‘q» с копированием ID. ⬜ экраны Analitika, Xodimlar, Excel, Profil |
| 7. QA владельца | ⬜ | — |

**Следующий шаг:** [NEXT_STEP.md](NEXT_STEP.md).

Замечания по текущей сборке:
- Тёмная тема в локальном dev сбрасывается после перезагрузки страницы (при переключении вкладок сохраняется). Уточнено 17.12.2026.
- Сводка на главной не кликабельна и не содержит выбора периода, долга клиентов и лимита карт.

## 1. В чём проблема

Владелец посмотрел каркас и сказал: «похоже на документацию, а не на понятный интерфейс». Это верно.

- Каждая вкладка — это список \`telegram-ui\` \`Section\` → \`Cell\`: строки с заголовком секции, подзаголовком «Keyingi qadam» и подсказкой внизу. Так выглядят настройки iPhone.
- Каждая будущая функция показана как строка списка. Ни цифр, ни карточек, ни кнопок действий.
- Вверху висит \`ProofCard\` с тестовыми данными, в шапке — роль и Telegram ID. Это отладочная информация, сотруднику она не нужна.
- Экран функции показывает описание («Bu ekran keyingi qadamda ulanadi», «Eski funksiyalar: …»). Это текст для разработчика, а не интерфейс.

Вывод: \`telegram-ui\` оставляем для форм, шторок и темы, но экраны строим из карточек, цифр и кнопок, а не из списков-настроек.

## 2. Принципы дизайна

1. **Как приложение, а не как справка.** На экране — данные и действия. Поясняющий текст только там, где без него ошибутся (например, «Refund — faqat bankda haqiqatan qaytgan pul»).
2. **Цифры крупно.** Сводки на главной и в разделах — карточки с большим числом и короткой подписью. Нажатие на карточку открывает соответствующий список.
3. **Быстрые действия кнопками.** Частые действия — сетка крупных кнопок с иконкой, а не строки.
4. **Карточки вместо строк.** Заказ, груз, банк, клиент, расход — это карточка: название, сумма, статус-чип, 1–2 кнопки. Меню «⋯» не используем: действия видны сразу.
5. **Нижняя панель из 5 вкладок с иконками:** Bosh sahifa, Tovarlar, Savdo, Moliya, Ko‘proq. Активная вкладка подсвечена.
6. **Не больше 2 нажатий** до частых действий (расход, «Olindi», платёж клиента, оплата карты).
7. **Telegram BackButton** на всех вложенных экранах и в шторках. **MainButton** — «Saqlash» в формах.
8. **Цвета из темы Telegram** (\`--tg-theme-*\`): светлая и тёмная без артефактов. Свой акцент — один.
9. **Единые состояния** для всех списков (тексты на узбекском):
   - загрузка: скелетон карточек;
   - пусто: \`Hozircha ma’lumot yo‘q.\` + кнопка действия, если она уместна;
   - ошибка: \`Xatolik yuz berdi\` + \`Qayta urinish\`;
   - сохранено: всплывающее \`✓ Saqlandi\` (тост), а не строка вверху страницы.
10. **Формы** открываются нижней шторкой (\`FormSheet\`). Суммы и количество — \`inputmode="decimal"\`, даты — \`type="date"\`.
11. **Мобильный экран в первую очередь:** ширина 360–430 px, зоны нажатия не меньше 44 px, без горизонтальной прокрутки.
12. **Никаких технических надписей** в интерфейсе: ID, названия cmd, «keyingi qadam», имена старых экранов. Telegram ID показываем только на экране «Ruxsat yo‘q».

## 3. Экраны по вкладкам

Общее для всех вкладок: вверху чип фильтра компании (\`Barchasi · <kompaniya> …\`). Фильтр сохраняется при переходе между вкладками. Поиск внутри списка — там, где список длинный.

### 3.1 Bosh sahifa
Сверху вниз:
1. **Строка поиска** (\`Qidiruv: buyurtma, model, mijoz, karta…\`). Ищет по номеру заказа, модели, клиенту, последним 4 цифрам карты, сотруднику. На первом этапе поиск клиентский, по уже загруженным данным.
2. **Фильтр компании** чипами.
3. **Карточки-сводки** (2 колонки), каждая ведёт в свой список:
   - \`Omborda\` → Tovarlar → Ombor;
   - \`Olinmagan\` → Tovarlar → Olinmagan;
   - \`Mijozlar qarzi $\` → Savdo → Mijozlar;
   - \`Kartalar bo‘sh limiti ₩\` → Moliya → Banklar;
   - \`Davr xaridlari ₩\` с выбором периода: Bugun / Shu oy / O‘tgan oy / свой диапазон.
4. **Быстрые действия** (сетка 2–3 в ряд): \`+ Xarajat\`, \`✓ Yuk olindi\`, \`+ Sotuv\`, \`+ Mijoz to‘lovi\`, \`Karta to‘lovi / to‘ldirish\`, \`+ Yangi xarid\`.
   - \`+ Yangi xarid\` больше **не закрывает приложение**. Открывается шторка с подсказкой \`Chek rasmlarini Telegram chatiga yuboring\` и кнопкой перехода в чат бота.

### 3.2 Tovarlar
Вверху сегменты: \`Olinmagan | Ombor | Xaridlar | Tarix\`.
- **Olinmagan:** карточки грузов (модель, параметры, количество, компания, номер заказа). Кнопка \`Olindi\` на карточке → шторка подтверждения количества.
- **Ombor:** группы по моделям (\`dona\`, \`guruh\`, сумма ₩, если есть право на цены). Нажатие раскрывает конфигурации.
- **Xaridlar:** все заказы всех компаний + поиск (\`Model, kompaniya yoki buyurtma raqami\`) + фильтр компании. Карточка заказа: номер, модель, количество, сумма, статус (\`Bekor qilingan\`, \`Refund\`).
  - **Карточка заказа (детально):** финансы заказа (\`/api/order_finance\`) и видимые кнопки:
    - \`Model va parametrlarni tahrirlash\` (edit_product);
    - \`Xarid narxi / sonini tuzatish\` (finance_edit_order);
    - \`Butun buyurtmani bekor qilish\` (finance_cancel_order);
    - \`Tasdiqlangan karta refundi\` (finance_refund_order).
  - Раньше эти действия прятались на 5–6 нажатий вглубь. Теперь: Tovarlar → Xaridlar → заказ, то есть 2 нажатия.
- **Tarix:** последние получения, с отменой \`Olinmagan yuklarga qaytarish\` (undo_pick).

### 3.3 Savdo
Сегменты: \`Mijozlar | Eksport | Qaytarish | Do‘kon\`.
- **Mijozlar:** общая сумма \`Mijozlarning umumiy qarzi\`, поиск клиента, \`+ Yangi mijoz / sotuv\`. Карточка клиента: долг или предоплата.
  - **Экран клиента:** долг, \`+ Yangi yuk berish\`, \`+ To‘lov kiritish\`, \`Rasm chek / hisob-kitob\` (PNG и отправка в бот), история платежей с \`To‘lovni tuzatish\`, список грузов и сохранённых чеков.
- **Eksport:** партии продаж. В партии: \`Sotuvni tuzatish\`, \`Wonga almashtirish\`, \`Haqiqiy cargo va xarajat\`, итог прибыли/убытка.
- **Qaytarish:** возврат проданного товара на склад (\`Omborga qaytarish\`, sale_return_safe).
- **Do‘kon:** остаток магазина, продажи, расходы, долги клиентов магазина, расчёт с компаниями по себестоимости.
  - Действия: \`+ Ombordan do‘konga berish\`, \`+ Do‘kon xarajati\`, \`Naqd sotuv\`, \`Qarzga sotuv\`, \`Haqiqiy KRW tushumi\`, \`Do‘kon tannarx to‘lovi\`, \`Do‘kon qarzini to‘lash\`.
  - Права менеджера магазина переезжают в Ko‘proq → Xodimlar.

### 3.4 Moliya
Сегменты: \`Banklar | Xarajatlar | Kompaniyalar | Foyda\`.
- **Banklar:** все банки и карты всех компаний (фильтр компании). Раньше банки были спрятаны на 3 нажатия.
  - Карточка банка: тип (кредит/дебет), лимит, использовано, свободный лимит или баланс, список карт.
  - Кнопки: \`To‘lov kiritish\` (pay), \`Pul tashlash\` (deposit), \`Tahrirlash\`.
  - \`+ Bank\`, \`+ Karta\`.
- **Xarajatlar:** выбор периода, \`Tanlangan davrdagi jami xarajat\`, \`+ Yangi xarajat\`, блок \`Xodimlar bilan hisob-kitob\` (\`Pul qaytarish\`, объединение сотрудников), возвращённые деньги, история с \`Tahrirlash\`.
- **Kompaniyalar:** карточки компаний (закупки за месяц, склад, неполученные). Внутри компании — \`Kompaniya bilan hisob-kitob\` (закупки, рефанды, платежи, остаток) и \`+ Kompaniyaga to‘lov\`, открытые сразу, а не в свёрнутом блоке. \`+ Kompaniya\` — только для admin.
- **Foyda:** прибыль/убыток за период, включая результат завершённых экспортных продаж.

### 3.5 Ko‘proq
Короткое меню из 3–4 карточек:
- \`Analitika\`: поиск модели и параметров, история и график цен, Excel-цены без даты, подсказка про поиск по фото через бота.
- \`Xodimlar va ruxsatlar\` (только admin): **один экран с вкладками** \`Xodimlar\` (операционные права и компании), \`Analitika\`, \`Do‘kon manageri\`. Раньше права были разбросаны по трём местам.
- \`Excel\` (только admin): открыть файл и OneDrive, \`Havolani sozlash\` (set_excel_url). Логику Excel→DB не трогаем.
- \`Profil\`: имя, роль, кнопка обновить данные.

### 3.6 Чек-лист: старая функция → новое место
| Старая функция (экран / cmd) | Новое место | v2 |
|---|---|---|
| home: период закупок, stat-tiles «Omborda», «Olinmagan» | Bosh sahifa: карточки и выбор периода | 🟡 |
| Плитки home: Kompaniyalar, Yuklar, Ombor, Mijozlar, Mahsulot qidirish, Foyda / zarar, Do‘kon, Boshqaruv | Вкладки и сегменты; Boshqaruv → Ko‘proq | ⬜ |
| «Yangi xarid» (tg.close) | Bosh sahifa → \`+ Yangi xarid\`: шторка и переход в бота | ⬜ |
| company_center, + Kompaniya | Moliya → Kompaniyalar | ⬜ |
| companypay, расчёт с компанией | Moliya → Kompaniyalar → компания | ⬜ |
| banks: bank, card, edit_bank, edit_card, pay, deposit | Moliya → Banklar; pay/deposit также в быстрых действиях | ⬜ |
| orders, поиск по заказам, «Barcha xaridlar» | Tovarlar → Xaridlar + глобальный поиск | ⬜ |
| /api/order_finance, edit_product, finance_edit_order, finance_cancel_order, finance_refund_order | Tovarlar → Xaridlar → карточка заказа | ⬜ |
| pickup, pick | Tovarlar → Olinmagan + \`✓ Yuk olindi\` на главной | ⬜ |
| stock | Tovarlar → Ombor | ⬜ |
| pickup_history, undo_pick | Tovarlar → Tarix | ⬜ |
| expenses: expense, staff_expense, edit_expense, reimburse, merge_employee | Moliya → Xarajatlar; \`+ Xarajat\` на главной | ⬜ |
| customers: customer_v2_create, customer_v2_pay, sales_edit_payment, customer_check(_send) | Savdo → Mijozlar → клиент | ⬜ |
| sales: sales_edit_line, export_exchange, export_costs | Savdo → Eksport | ⬜ |
| sale_returns, sale_return_safe | Savdo → Qaytarish | ⬜ |
| shop: shop_transfer, shop_expense, shop_sell, shop_credit_sell, shop_exchange, shop_company_pay, shop_credit_pay | Savdo → Do‘kon | ⬜ |
| shop_manager | Ko‘proq → Xodimlar → Do‘kon manageri | ⬜ |
| operations_staff | Ko‘proq → Xodimlar → Xodimlar | ⬜ |
| analytics_staff (staffPanel) | Ko‘proq → Xodimlar → Analitika | ⬜ |
| analytics: поиск, график, Excel-цены, поиск по фото | Ko‘proq → Analitika | ⬜ |
| profit | Moliya → Foyda | ⬜ |
| excel, set_excel_url | Ko‘proq → Excel | ⬜ |
| Отдельные экраны роли operations (showOperations) | Те же экраны, отфильтрованные по правам | 🟡 |
| refresh ↻ | ↻ в шапке (по желанию pull-to-refresh) | ⬜ |
| denied: «Ruxsat yo‘q. Telegram ID …» | Экран «Ruxsat yo‘q» с кнопкой \`ID nusxalash\` | ✅ |

### 3.7 Новые функции (не в этом редизайне, только после решения владельца)
Глобальный поиск на сервере, ввод покупки прямо в мини-аппе, напоминания о платежах по картам и долгах клиентов, журнал действий, отчёты за период. Часть из них требует новых API, а бэкенд сейчас не меняем. В дизайне можно оставить место под них, но не реализовывать.

## 4. Компоненты

| Компонент | Назначение |
|---|---|
| \`PageHeader\` | Название экрана, ↻, без роли и ID |
| \`CompanyFilter\` | Горизонтальные чипы компаний, общий для вкладок |
| \`SegmentedTabs\` | Переключатель разделов внутри вкладки |
| \`SearchBar\` | Поле поиска с иконкой и очисткой |
| \`SummaryCard\` | Крупное число, подпись, переход в список |
| \`ActionButton\` | Кнопка быстрого действия: иконка + короткая подпись |
| \`OrderCard\` | Заказ или груз: модель, количество, сумма, \`StatusChip\`, кнопки |
| \`BankCard\` | Банк: лимиты или баланс, карты, кнопки оплаты |
| \`CustomerCard\` | Клиент: долг или предоплата |
| \`ExpenseCard\` | Расход: сумма, кто платил, дата |
| \`StatusChip\` | \`Olinmagan\`, \`Omborda\`, \`Bekor qilingan\`, \`Refund\`, \`Qarz\` |
| \`AmountText\` | Суммы: ₩ с разделителями тысяч, $ для USD; цвет долга |
| \`MenuCard\` | Пункт в Ko‘proq: иконка, название, стрелка |
| \`BottomSheet\` | Уже есть \`FormSheet\`: переиспользовать для всех форм |
| \`Toast\` | \`✓ Saqlandi\` и ошибки сохранения |
| \`EmptyState\`, \`LoadingState\` (скелетон), \`ErrorState\` | Уже есть в \`States.tsx\`: доработать |

\`telegram-ui\` используем внутри форм, шторок, полей ввода и для темы. Экраны-списки из \`Section\`/\`Cell\` заменяем карточками.

## 5. Роли

| Роль | Что видит |
|---|---|
| admin | Всё, включая \`+ Kompaniya\`, Xodimlar va ruxsatlar, Excel |
| business | Всё, кроме Xodimlar va ruxsatlar, Excel и действий только для admin |
| operations (сотрудник) | Те же экраны, но только разделы и кнопки по своим правам (pickup, pick, stock, orders, prices, product_edit, order_finance, expenses, expense_add, expense_edit, expense_reimburse, banks, bank_edit, bank_pay, analytics, sales_read, sales_manage, shop_read, shop_manage, profit_read). Отдельной копии экранов нет |
| manager (магазин) | Только Savdo → Do‘kon |
| analytics | Только Ko‘proq → Analitika |
| denied | «Ruxsat yo‘q» + Telegram ID |

Вкладка, в которой роли нечего показать, скрыта из нижней панели. Скрытие на фронте — только для удобства, проверки прав на бэкенде не трогаем.

## 6. Порядок работы

**Шаг A. Макеты (до любого кода).**
Нарисовать картинками 3 экрана в мобильном размере: Bosh sahifa, Tovarlar → Xaridlar (список и карточка заказа), Moliya → Banklar. Данные на макетах вымышленные. Владелец одобряет или просит правки. Без одобрения код не менять.

**Шаг B. Новый каркас по макету.**
Убрать \`ProofCard\` и списки-заглушки, сделать шапку без роли и ID, нижнюю панель с иконками, базовые компоненты из раздела 4.
*Проверка владельцем:* ни одна вкладка не выглядит как список настроек; нет текста «Keyingi qadam», «Eski funksiyalar», ID; вкладки переключаются; тёмная тема нормальная.

**Шаг 2. Tovarlar.** Olinmagan, Ombor, Xaridlar, карточка заказа с действиями, Tarix.
*Проверка:* найти заказ поиском; открыть заказ и увидеть все 4 действия без «⋯»; отметить груз \`Olindi\` и отменить в Tarix. Правка, отмена и рефанд — не больше 2 нажатий от вкладки.

**Шаг 3. Moliya.** Banklar, Xarajatlar, Kompaniyalar, Foyda.
*Проверка:* все банки видны сразу; \`+ Xarajat\` — не больше 2 нажатий с главной; платёж компании виден без раскрытия блока.

**Шаг 4. Savdo.** Mijozlar, карточка клиента, Eksport, Qaytarish, Do‘kon.
*Проверка:* платёж клиента и чек из карточки клиента; правка строки, обмен и карго в партии; действия магазина.

**Шаг 5. Bosh sahifa.** Поиск, фильтр компании, карточки-сводки, быстрые действия, \`+ Yangi xarid\` без закрытия приложения.
*Проверка:* с главной за 1 нажатие открывается любая сводка и любое быстрое действие; поиск находит заказ, клиента и карту.

**Шаг 6. Ko‘proq и права.** Analitika, единый экран прав, Excel, Profil. Удалить отдельную копию экранов для operations.
*Проверка:* войти под каждой ролью (admin, business, operations с разными правами, manager, analytics) и сверить с таблицей раздела 5.

**Шаг 7. QA владельца.** v2 и старое приложение работают рядом (\`/v2/\` и \`/\`). Владелец сверяет данные и функции по чек-листу 3.6, затем решает о переключении.

После каждого шага: сборка, локальный запуск, сообщение владельцу, что и где нажимать. PR не сливать без владельца.

## 7. Правила

- Интерфейс **только на узбекском**. Русский в UI не нужен.
- **Автотесты не нужны.** Проверяет владелец кликами.
- **Без деплоя.** Изменения только в \`IConanEdogawa/doda-tech\`, на сервер не выкладывать.
- **Excel→DB write-back не трогать.** \`excel/\` не менять.
- **Бэкенд и API не менять** (\`/api/view\`, \`/api/action\`, cmd, args). Старое приложение продолжает работать.
- Сохранять \`requestId\` (rid) при сохранении, чтобы не было двойных записей.
- Не выводить и не коммитить секреты и реальные данные клиентов. В макетах и скриншотах — только вымышленные данные.
- Ничего не удалять без подтверждения владельца. Без force-push.
