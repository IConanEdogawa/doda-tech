# Следующая работа: исправления после частей 1–7

Проверка 17.12.2026 (main \`404e14c\`, работа владельца \`d0075e3\`). Экраны в основном есть, но **ни одно действие с записью не сохраняется**, и часть экранов показывает неверные данные. Исправлять по порядку A → F, каждую часть отдельным коммитом.

## Общие правила
- Менять только \`miniapp-v2/\`. Не трогать \`miniapp/\`, \`bot/\`, \`excel/\`, бэкенд и API.
- Интерфейс только на узбекском, без JSON, Telegram ID и английских кодов.
- Сборка: \`cd miniapp-v2 && VITE_DODA_DEV=1 npm run build\`. Автотесты не писать, не деплоить.
- Проверять действия только на локальной копии базы.

## A. Все действия падают (самое важное)
Сервер принимает \`args\` **только строками** (\`miniapp/miniapp.py\`, \`action()\`: \`isinstance(value, str)\`). Сейчас код шлёт числа, и сервер отвечает 400 «Ma’lumot noto‘g‘ri.». Проверено: undo_pick, edit_product, expense, pay, companypay, sale_return_safe, customer_v2_pay, customer_v2_create.
- Файлы: \`src/api.ts\`, \`src/pages/GoodsPage.tsx\`, \`OrderPage.tsx\`, \`FinancePage.tsx\`, \`SalesPage.tsx\`, \`CustomerPage.tsx\`, \`MorePage.tsx\`.
- Сделать одну обёртку \`action(cmd, args)\`, которая переводит все аргументы в строки (\`String(v)\`) и создаёт \`requestId\`. Перевести на неё все вызовы \`api("action", ...)\`.
- \`companypay\`: ровно 3 аргумента [kompaniya, summa, sana]. Сейчас отправляется 4 (лишний izoh).
- \`sale_return_safe\`: id = \`sale\` из элемента \`sale_returns\` (поля: sale, batch, customer, model, qty, price, safe, max_return). Сейчас \`null\`. Кнопку показывать только при \`safe === true\` и \`max_return > 0\`.
- \`customer_v2_pay\`: у \`customers\` нет id, есть только name и balance. Если id клиента нельзя получить без изменения API, брать его из \`export_sales\` (\`batches[].customer\` + \`name\`) или отметить в отчёте.
- \`set_excel_url\` вернул 500 «Server xatosi». Проверить на тестовой ссылке OneDrive и описать в отчёте.
- Критерий: каждое действие сохраняется, появляется «✓ Saqlandi», данные обновляются.

## B. Карточка заказа: нет кнопок финансов
Файл: \`src/pages/OrderPage.tsx\`, \`src/goods/api-types.ts\`.
- \`hasFinance\` проверяет \`typeof order.version === "number"\`, а \`version\` — строка. Проверять \`typeof order.order_id === "number"\` и наличие version.
- Для \`finance_*\` передавать \`finance.version\` из \`order_finance\`, а не \`order.version\` (они разные). Для \`edit_product\` — \`order.version\`.
- В локальной копии у всех заказов \`can_edit/can_cancel/can_refund = false\`, поэтому кнопки могут не появиться и после исправления. Указать это в отчёте.
- Критерий: кнопки видны, когда \`order_finance\` разрешает действие.

## C. Деньги клиентов и валюты
Файлы: \`src/pages/SalesPage.tsx\`, \`CustomerPage.tsx\`, \`FinancePage.tsx\`, \`HomePage.tsx\`, \`ReportPage.tsx\`, \`src/format.ts\`.
- \`customers[].balance\` — в **центах USD**. Показывать \`balance / 100\` как \`$1,920.00\` (как \`usd()\` в старом \`miniapp/app.js\`). Сейчас \`$192,000\`.
- «Mijozlarning umumiy qarzi», «Mijozlar qarzi» в Moliya, «Diqqat talab qiladi» на главной и «Mijozlar qarzi» в Hisobot показаны в ₩. Нужен $.
- Критерий: долг клиента одинаковый и в $ во всех местах.

## D. Даты
Файл: \`src/format.ts\` (\`formatDate\`).
- \`new Date(value)\` переводит время в пояс устройства: в Ташкенте 11:23 (Корея) становится 07:23. Показывать время как записано: брать \`YYYY-MM-DD HH:MM\` из строки без пересчёта.
- Даты без времени (\`2026-12-05\` у расходов) показывать как \`2026-12-05\`, без \`05:00\`.

## E. Savdo
Файлы: \`src/pages/SalesPage.tsx\`, \`CustomerPage.tsx\`.
- Экспорт всегда пустой: \`export_sales\` возвращает \`{batches: [...]}\`, а код ждёт массив. Показать партии, внутри строки (\`lines\`). Действия партии: sales_edit_line, export_exchange, export_costs.
- Экран клиента: \`customer_check\` вернул 400 (передаётся \`name\`, нужен id клиента — \`customer\`). Выписку показывать карточками (opening, goods, payments, closing), а не JSON.
- «+ Yangi mijoz / sotuv»: поле «Yuk ma’lumoti» требует JSON вручную. Сделать поля модели, количества и цены; payload собрать как в старом приложении (посмотреть только эту форму в \`miniapp/app.js\`).
- Do‘kon: сейчас только «Qoldiq: 0 dona». Показать \`stock\`, \`sales\`, \`expenses\`, \`company_debts\`, \`credit_customers\`, \`available\` и действия магазина из части 4 прежнего плана.

## F. Moliya, главная, Ko‘proq
- Moliya \`Xarajatlar\`: в списке нет описания, компании и сотрудника (поле \`description\`, не \`note\`). Нет выбора периода, правки расхода, блока «Xodimlar bilan hisob-kitob».
- Moliya \`Banklar\`: нет чипов компаний, + Bank / + Karta, правки карты. У сотрудника нет \`limit_krw\` и карт — не показывать «Limit ₩0».
- Moliya \`Kompaniyalar\`: нет расчёта внутри компании (gross, refund, stock, pending) и «+ Kompaniya». У сотрудника раздел пустой без сообщения — скрыть вкладку или показать «Bu bo‘limga ruxsat yo‘q.».
- У сотрудника итог расходов ₩0, хотя список есть (\`expense_center\` для него 403): считать сумму по списку \`expenses\`.
- Moliya: в сводке нет «Kompaniyalarga qarz» и «Foyda»; нет напоминаний в Moliya.
- Главная: чипы компаний показывают только «Barchasi» (берутся из пустого \`pickup\`) и ничего не фильтруют. Брать компании из \`home.companies\`, фильтр применять.
- Главная: быстрые действия только переходят в раздел, форму не открывают. Нет выбора периода, карточек долга клиентов и лимита карт.
- «+ Yangi xarid» открывает \`https://t.me/\` (telegram.org). Нужна шторка «Chek rasmlarini Telegram chatiga yuboring» и ссылка на чат бота.
- У сотрудника главная показывает список прав. Показать доступные ему карточки сводки.
- Tovarlar: поиск сотрудника по компании не работает (\`searchHaystack\` ищет только \`company_name\`). Добавить \`company\`.
- Ko‘proq → Xodimlar: сырой JSON с Telegram ID и кодами прав. Показать карточки сотрудников с правами на узбекском. Вкладка «Do‘kon menejeri» показывает список сотрудников. Сохранение — ручной ввод; сделать переключатели прав.
- Бизнес видит Xodimlar и Excel, но получает «Faqat administrator». Показывать их только admin.
- Analitika: отправляется \`query\`, API ждёт \`filters\`; ответ выводится как JSON. Показать результаты и историю цен.
- Hisobot: у сотрудника нули без пояснения.

## Не входит
Журнал изменений (нужен эндпоинт бэкенда для \`audit\`), деплой, переключение пользователей на v2.
