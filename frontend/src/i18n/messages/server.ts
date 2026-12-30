/** English text produced by the API / shared schemas -> Macedonian. Unknown text is shown as received. */
export const serverText: Record<string, string> = {
  // Problem titles and central default texts
  'Validation failed': 'Проверката не помина',
  'The request contains invalid data.': 'Барањето содржи неважечки податоци.',
  Unauthenticated: 'Не сте најавени',
  'Authentication is required.': 'Потребна е најава.',
  Forbidden: 'Забрането',
  'You do not have permission to perform this action.':
    'Немате дозвола за извршување на ова дејство.',
  'Not found': 'Не е пронајдено',
  'The requested resource was not found.': 'Бараниот ресурс не е пронајден.',
  Conflict: 'Конфликт',
  'Too many requests': 'Премногу барања',
  'Too many requests. Please try again later.': 'Премногу барања. Обидете се повторно подоцна.',
  'Malformed JSON': 'Неисправен JSON',
  'The request body is not valid JSON.': 'Содржината на барањето не е важечки JSON.',
  'Payload too large': 'Содржината на барањето е преголема',
  'Internal server error': 'Внатрешна грешка на серверот',
  'An unexpected error occurred.': 'Настана неочекувана грешка.',
  'Service not ready': 'Услугата не е подготвена',

  // CSRF, session and household context
  'Request origin is not allowed.': 'Потеклото на барањето не е дозволено.',
  'Missing or invalid CSRF token.': 'CSRF-жетонот недостасува или е неважечки.',
  'Create or select a household first.': 'Прво создајте или изберете домаќинство.',

  // Shared validation (zod)
  'Name is required': 'Името е задолжително',
  'Enter exactly 4 letters or digits': 'Внесете точно 4 букви или цифри',
  'Enter a valid email address': 'Внесете важечка адреса на е-пошта',
  'Password is required': 'Лозинката е задолжителна',
  'Must be a decimal amount such as "1250.50"': 'Мора да биде износ со децимали, на пр. „1250.50“',
  'Must be a date in YYYY-MM-DD format': 'Мора да биде датум во формат YYYY-MM-DD',
  'Must be a valid calendar date': 'Мора да биде важечки календарски датум',
  'Map either a single amount column, or both debit and credit columns':
    'Означете или една колона за износ, или обете колони – задолжување и одобрување',
  'Debit and credit columns must both be mapped':
    'Колоните за задолжување и одобрување мора да се означат заедно',

  // Zod defaults
  'Invalid input': 'Невалиден внес',
  'Invalid UUID': 'Невалиден UUID-идентификатор',
  'Invalid email address': 'Невалидна адреса на е-пошта',
  'Invalid ISO datetime': 'Невалиден датум и време',
  'Invalid ISO date': 'Невалиден датум',
  'Invalid URL': 'Невалидна URL-адреса',

  // Accounts
  'Account not found.': 'Сметката не е пронајдена.',
  'Only owners and admins can create accounts for other members.':
    'Само сопствениците и администраторите можат да создаваат сметки за други членови.',
  'Accounts owned by another member must be shared.':
    'Сметките на друг член мора да бидат споделени.',
  'Member not found in this household.': 'Членот не е пронајден во ова домаќинство.',
  'Unknown bank.': 'Непозната банка.',
  'Only the account owner can change its visibility.':
    'Само сопственикот на сметката може да ја промени нејзината видливост.',
  'An account with this name already exists.': 'Веќе постои сметка со ова име.',

  // Auth
  'Invalid invitation': 'Неважечка покана',
  'The invitation is invalid, expired, or was issued to a different email address.':
    'Поканата е неважечка, истечена или е издадена за друга адреса на е-пошта.',
  'Registration is by invitation only.': 'Регистрацијата е можна само со покана.',
  'An account with this email already exists.': 'Веќе постои корисничка сметка со оваа е-пошта.',
  'Invalid email or password.': 'Неважечка е-пошта или лозинка.',
  'Current password is incorrect.': 'Тековната лозинка е неточна.',
  'Household not found.': 'Домаќинството не е пронајдено.',
  'This password is too common.': 'Оваа лозинка е премногу честа.',
  'Password must not be a single repeated character.':
    'Лозинката не смее да се состои од еден повторуван знак.',
  'Password must not be the same as your email.': 'Лозинката не смее да биде иста како е-поштата.',

  // Members
  'This person is already a member of the household.': 'Ова лице е веќе член на домаќинството.',
  'An open invitation for this email already exists. Revoke it first.':
    'Веќе постои отворена покана за оваа е-пошта. Прво повлечете ја.',
  'You are already a member of this household.': 'Веќе сте член на ова домаќинство.',
  'The household owner cannot leave the household.':
    'Сопственикот на домаќинството не може да го напушти домаќинството.',
  'This member still owns bank accounts. Archive or reassign them first.':
    'Овој член сè уште е сопственик на банкарски сметки. Прво архивирајте ги или доделете ги на друг член.',

  // Categories
  'Category not found.': 'Категоријата не е пронајдена.',
  'Parent category not found.': 'Надредената категорија не е пронајдена.',
  'Categories can only be nested one level deep.':
    'Категориите можат да се вгнездуваат само на едно ниво.',
  'A category cannot be its own parent.': 'Категоријата не може да биде надредена сама на себе.',
  'A category that has sub-categories cannot be moved under another one.':
    'Категорија што има поткатегории не може да се премести под друга категорија.',
  'Delete or move the sub-categories first.': 'Прво избришете ги или преместете ги поткатегориите.',
  'Choose a different category.': 'Изберете друга категорија.',
  'Choose a sub-category (or a category without sub-categories).':
    'Изберете поткатегорија (или категорија без поткатегории).',
  'A category with this name already exists here.': 'Веќе постои категорија со ова име тука.',

  // Merchants
  'Merchant not found.': 'Трговецот не е пронајден.',
  'Names must contain at least 2 letters or digits.':
    'Имињата мора да содржат најмалку 2 букви или цифри.',
  'Another merchant already uses this name or alias.':
    'Друг трговец веќе го користи ова име или алијас.',
  'This is already the merchant name.': 'Ова е веќе името на трговецот.',
  'Alias not found.': 'Алијасот не е пронајден.',

  // Rules
  'Use at least 3 letters or digits so the rule cannot match everything.':
    'Употребете најмалку 3 букви или цифри за правилото да не се совпаѓа со сè.',
  'Rule not found.': 'Правилото не е пронајдено.',

  // Transactions and transfers
  'Transaction not found.': 'Трансакцијата не е пронајдена.',
  'This account is inactive. Reactivate it to add transactions.':
    'Оваа сметка е неактивна. Активирајте ја повторно за да додавате трансакции.',
  'Invalid amount.': 'Неважечки износ.',
  'The amount cannot be zero.': 'Износот не може да биде нула.',
  'Transfers between your own accounts are not categorized.':
    'Трансферите меѓу Вашите сметки не се категоризираат.',
  'Choose a category to create a rule.': 'Изберете категорија за да создадете правило.',
  'Cleared manually': 'Рачно отстрането',
  'Set manually': 'Рачно поставено',
  'This period has too many transactions to analyse at once. Choose a shorter period.':
    'Овој период има премногу трансакции за да се анализира одеднаш. Изберете пократок период.',
  'The period can be at most 5 years': 'Периодот може да биде најмногу 5 години',
  'The end date must not be before the start date': 'Крајниот датум не смее да биде пред почетниот',
  // Built-in rule groups (labels shown in the explanation and the rules list)
  'Bank fees and interest': 'Банкарски провизии и камата',
  'ATM and cash withdrawal': 'Банкомат и подигање готовина',
  'Road tolls': 'Патарини',
  'Fuel stations': 'Бензински пумпи',
  'Taxi and public transport': 'Такси и јавен превоз',
  'Car service': 'Автосервис',
  'Food delivery': 'Достава на храна',
  'Coffee shops': 'Кафулиња',
  'Restaurants and fast food': 'Ресторани и брза храна',
  'Supermarkets and groceries': 'Супермаркети и намирници',
  'Market (generic word)': 'Маркет (општ збор)',
  'Pharmacy and health': 'Аптеки и здравство',
  'Clothing and footwear': 'Облека и обувки',
  'Cinema and entertainment': 'Кино и забава',
  'Streaming and subscriptions': 'Стриминг и претплати',
  'Electronics and online shopping': 'Електроника и онлајн купување',
  'Travel and accommodation': 'Патувања и сместување',
  'Telecom and internet': 'Телеком и интернет',
  'Water utility': 'Водовод',
  'Loan payments': 'Отплата на кредити',
  'Gaming and digital stores': 'Игри и дигитални продавници',
  'Credit card repayment': 'Отплата на кредитна картичка',
  'PayPal purchase (generic)': 'Купување преку PayPal (општо)',
  'Incoming payment (generic)': 'Дојдовна уплата (општо)',
  'Linked manually': 'Рачно поврзано',
  'Transfer not found.': 'Трансферот не е пронајден.',
  'Choose two different transactions.': 'Изберете две различни трансакции.',
  'A transfer links an outflow to an inflow.': 'Трансферот поврзува одлив со прилив.',
  'A transfer must connect two different accounts.':
    'Трансферот мора да поврзува две различни сметки.',
  'One of these transactions is already part of a transfer.':
    'Една од овие трансакции е веќе дел од трансфер.',
  'Only suggested transfers can be confirmed.': 'Може да се потврдат само предложени трансфери.',

  // Imports: service
  'Import not found.': 'Увозот не е пронајден.',
  'Row not found.': 'Редот не е пронајден.',
  'No usable parser is available.': 'Не е достапен употреблив читач на изводи.',
  'Unsupported content type': 'Неподдржан тип на содржина',
  'Send the file as the request body with Content-Type: application/octet-stream.':
    'Испратете ја датотеката како содржина на барањето со Content-Type: application/octet-stream.',
  'This account is inactive. Reactivate it before importing.':
    'Оваа сметка е неактивна. Активирајте ја повторно пред увозот.',
  'This import can no longer be changed.': 'Овој увоз повеќе не може да се менува.',
  'Only rows flagged for review can be resolved.':
    'Може да се решаваат само редови означени за проверка.',
  'Only an import that has not been confirmed can be cancelled.':
    'Може да се откаже само увоз што не е потврден.',
  'This import was cancelled or failed and cannot be confirmed.':
    'Овој увоз е откажан или не успеа и не може да се потврди.',
  'Choose which columns hold the date, description and amount first.':
    'Прво изберете кои колони го содржат датумот, описот и износот.',
  'This exact file was already imported into this account. Confirm to process it again; rows already present are skipped as duplicates.':
    'Оваа иста датотека е веќе увезена во оваа сметка. Потврдете за повторно да се обработи; редовите што веќе постојат се прескокнуваат како дупликати.',

  // Imports: parsers
  'Cannot import this file': 'Датотеката не може да се увезе',
  'Generic CSV / Excel (map the columns yourself)':
    'Општ CSV / Excel (колоните ги означувате сами)',
  'Works with any bank export that has a date, description and amount (or debit/credit) column.':
    'Работи со секој извоз од банка што има колона за датум, опис и износ (или задолжување/одобрување).',
  'NLB Banka (not yet available)': 'НЛБ Банка (сè уште не е достапно)',
  'Awaiting a real sample export. Use the generic parser meanwhile.':
    'Се очекува вистински примерок на извоз. Дотогаш користете го општиот читач.',

  // Imports: row errors
  'The date is missing.': 'Датумот недостасува.',
  'The description is missing.': 'Описот недостасува.',
  'The amount is missing.': 'Износот недостасува.',
  'Neither a debit nor a credit amount is present.':
    'Нема ниту износ на задолжување ниту износ на одобрување.',
  'Both a debit and a credit amount are present.':
    'Присутни се и износ на задолжување и износ на одобрување.',
  'Zero-amount rows are not imported.': 'Редовите со нула износ не се увезуваат.',
  'The balance has too many decimal places.': 'Салдото има премногу децимални места.',

  // Imports: file reading and safety
  'The file is not UTF-8; it was read as Windows-1251. If letters look wrong, re-export the file as UTF-8.':
    'Датотеката не е во UTF-8; прочитана е како Windows-1251. Ако буквите изгледаат погрешно, повторно извезете ја датотеката во UTF-8.',
  'The file is named .csv but contains binary data.':
    'Датотеката се вика .csv, но содржи бинарни податоци.',
  'No transaction rows were found below the header row.':
    'Под заглавниот ред не се пронајдени редови со трансакции.',
  'Only .csv, .xlsx and .xls files can be imported. PDF statements are not supported yet.':
    'Може да се увезуваат само датотеки .csv, .xlsx и .xls. PDF изводите сè уште не се поддржани.',
  'The file is named .xls but is not a valid Excel 97-2003 workbook. Open it in Excel and save it as .xlsx or .csv.':
    'Датотеката се вика .xls, но не е важечка Excel 97-2003 работна книга. Отворете ја во Excel и зачувајте ја како .xlsx или .csv.',
  'The workbook is password-protected.': 'Работната книга е заштитена со лозинка.',
  'The sheet has more than 200 columns.': 'Листот има повеќе од 200 колони.',
  'The uploaded file is empty.': 'Прикачената датотека е празна.',
  'The file is named .xlsx but is not a valid Excel workbook.':
    'Датотеката се вика .xlsx, но не е важечка Excel-работна книга.',
  'The Excel file is corrupt or incomplete.': 'Excel-датотеката е оштетена или нецелосна.',
  'The Excel file is corrupt.': 'Excel-датотеката е оштетена.',
  'ZIP64 workbooks are not supported.': 'Работните книги во ZIP64 не се поддржани.',
  'The workbook contains too many internal files.':
    'Работната книга содржи премногу внатрешни датотеки.',
  'The workbook contains an invalid internal path.':
    'Работната книга содржи неважечка внатрешна патека.',
  'Workbooks with macros are not accepted.': 'Работните книги со макроа не се прифаќаат.',
  'Workbooks with external links are not accepted.':
    'Работните книги со надворешни врски не се прифаќаат.',
  'Workbooks with embedded objects are not accepted.':
    'Работните книги со вградени објекти не се прифаќаат.',
  'The workbook expands to an unreasonable size.':
    'Работната книга по распакување добива неоправдано голема големина.',
  'The workbook has a suspicious compression ratio.':
    'Работната книга има сомнителен сооднос на компресија.',
  'The file is a ZIP archive but not an Excel workbook.':
    'Датотеката е ZIP-архива, но не е Excel-работна книга.',
  'Could not find a header row (a row of column titles). Tell us which row contains the headers.':
    'Не може да се пронајде заглавен ред (ред со наслови на колоните). Означете кој ред ги содржи заглавијата.',
  'The Excel workbook could not be read. It may be corrupt or password-protected.':
    'Excel-работната книга не може да се прочита. Можеби е оштетена или заштитена со лозинка.',
  'The workbook contains no sheets.': 'Работната книга не содржи листови.',
};

const TRANSACTION_TYPE_GENITIVE: Record<string, string> = {
  income: 'приходот',
  expense: 'расходот',
  transfer: 'трансферот',
  refund: 'повратот',
  reversal: 'сторното',
};

const ZOD_TYPES: Record<string, string> = {
  string: 'текст',
  number: 'број',
  int: 'цел број',
  boolean: 'да/не вредност',
  object: 'објект',
  array: 'список',
  undefined: 'недостасува',
  null: 'нема вредност',
  NaN: 'неважечки број',
  bigint: 'цел број',
  date: 'датум',
};

const zodType = (name: string | undefined): string => ZOD_TYPES[name ?? ''] ?? name ?? '';

const zodUnit = (unit: string | undefined): string => (unit === 'characters' ? 'знаци' : 'ставки');

export const serverPatterns: [RegExp, (match: RegExpExecArray) => string][] = [
  // Why a transaction got its category
  [
    /^Built-in rule “(.+)” \(matched “(.+)”\)$/,
    (m) => `Вградено правило „${serverText[m[1] ?? ''] ?? m[1]}“ (совпаднат збор: „${m[2]}“)`,
  ],
  [/^Rule “(.+)”$/, (m) => `Правило „${m[1]}“`],
  [/^Default category of merchant “(.+)”$/, (m) => `Стандардна категорија на трговецот „${m[1]}“`],
  [/^Category “(.+)” supplied by the bank$/, (m) => `Категорија „${m[1]}“ од банката`],
  // Statement checks (imports)
  [
    /^This statement is for a ([A-Z]{3}) account, but the selected account is in ([A-Z]{3})\.$/,
    (m) => `Изводот е за сметка во ${m[1]}, а избраната сметка е во ${m[2]}.`,
  ],
  [
    /^The totals line in the file \(debits ([\d.-]+), credits ([\d.-]+)\) differs from the rows read \(debits ([\d.-]+), credits ([\d.-]+)\)\. Check that the file is complete\.$/,
    (m) =>
      `Линијата со збирови во датотеката (задолжувања ${m[1]}, побарувања ${m[2]}) се разликува од прочитаните редови (задолжувања ${m[3]}, побарувања ${m[4]}). Проверете дали датотеката е комплетна.`,
  ],
  // Shared validation (zod)
  [
    /^Password must be at least (\d+) characters$/,
    (m) => `Лозинката мора да има најмалку ${m[1]} знаци`,
  ],
  [
    /^Password must be at most (\d+) characters$/,
    (m) => `Лозинката смее да има најмногу ${m[1]} знаци`,
  ],
  [
    /^([A-Z]{3}) allows at most (\d+) decimal places(\.?)$/,
    (m) => `Валутата ${m[1]} дозволува најмногу ${m[2]} децимални места${m[3]}`,
  ],
  [/^"(.*)" is not a decimal amount$/s, (m) => `„${m[1]}“ не е износ со децимали`],

  // Zod defaults
  [/^Invalid input: expected int, received number$/, () => 'Вредноста мора да биде цел број.'],
  [
    /^Invalid input: expected (\w+), received (\w+)$/,
    (m) => `Невалиден внес: очекуван е ${zodType(m[1])}, а добиен е ${zodType(m[2])}.`,
  ],
  [/^Invalid input: expected (".*")$/s, (m) => `Невалиден внес: очекувана е вредноста ${m[1]}.`],
  [
    /^Too small: expected (?:string|array) to have >=(\d+) (characters|items)$/,
    (m) => `Мора да има најмалку ${m[1]} ${zodUnit(m[2])}.`,
  ],
  [
    /^Too big: expected (?:string|array) to have <=(\d+) (characters|items)$/,
    (m) => `Смее да има најмногу ${m[1]} ${zodUnit(m[2])}.`,
  ],
  [
    /^Too small: expected (?:string|array) to have exactly (\d+) (characters|items)$/,
    (m) => `Мора да има точно ${m[1]} ${zodUnit(m[2])}.`,
  ],
  [
    /^Too small: expected \w+ to be >=(-?[\d.]+)$/,
    (m) => `Вредноста мора да биде најмалку ${m[1]}.`,
  ],
  [
    /^Too small: expected \w+ to be >(-?[\d.]+)$/,
    (m) => `Вредноста мора да биде поголема од ${m[1]}.`,
  ],
  [/^Too big: expected \w+ to be <=(-?[\d.]+)$/, (m) => `Вредноста смее да биде најмногу ${m[1]}.`],
  [/^Too big: expected \w+ to be <(-?[\d.]+)$/, (m) => `Вредноста мора да биде помала од ${m[1]}.`],
  [
    /^Invalid option: expected one of (.*)$/s,
    (m) => `Невалиден избор. Дозволени вредности: ${(m[1] ?? '').split('|').join(', ')}.`,
  ],
  [/^Unrecognized key: (".*")$/s, (m) => `Непозната својност: ${m[1]}.`],
  [/^Unrecognized keys: (.*)$/s, (m) => `Непознати својности: ${m[1]}.`],
  [
    /^Invalid string: must match pattern (.*)$/s,
    (m) => `Невалиден текст: мора да одговара на шаблонот ${m[1]}.`,
  ],

  // Transactions
  [
    /^A (income|expense|transfer|refund|reversal) cannot have a (negative|positive) amount\.$/,
    (m) =>
      `Износот на ${TRANSACTION_TYPE_GENITIVE[m[1] ?? ''] ?? ''} не може да биде ${
        m[2] === 'negative' ? 'негативен' : 'позитивен'
      }.`,
  ],

  // Categories
  [
    /^This category is used by (\d+) transaction\(s\), (\d+) rule\(s\) and (\d+) merchant\(s\)\. Choose another category to move them to\.$/,
    (m) =>
      `Оваа категорија се користи: трансакции – ${m[1]}, правила – ${m[2]}, трговци – ${m[3]}. Изберете друга категорија во која ќе се преместат.`,
  ],

  // Imports: service
  [/^The file has only (\d+) columns\.$/, (m) => `Датотеката има само ${m[1]} колони.`],
  [
    /^"(.*)" is not available for this kind of match\.$/s,
    (m) => `„${m[1]}“ не е достапно за овој вид совпаѓање.`,
  ],
  [
    /^(\d+) row\(s\) still need a decision \(import, skip or update\)\.$/,
    (m) => `Број на редови што сè уште бараат одлука: ${m[1]} (увоз, прескокнување или ажурирање).`,
  ],
  [
    /^Parser "(.*)" has not been validated against a real sample file$/s,
    (m) => `Читачот „${m[1]}“ не е проверен со вистинска примерок-датотека`,
  ],

  // Imports: row errors
  [
    /^"(.*)" is not a recognised date\. Choose the date format of the file\.$/s,
    (m) => `„${m[1]}“ не е препознаен датум. Изберете го форматот на датумот во датотеката.`,
  ],
  [
    /^"(.*)" is not a recognised booking date\.$/s,
    (m) => `„${m[1]}“ не е препознаен датум на книжење.`,
  ],
  [/^Currency "(.*)" is not supported\.$/s, (m) => `Валутата „${m[1]}“ не е поддржана.`],
  [
    /^The row is in ([A-Z]{3}) but the account is in ([A-Z]{3})\. Currencies are never converted automatically\.$/,
    (m) =>
      `Редот е во ${m[1]}, а сметката е во ${m[2]}. Валутите никогаш не се претвораат автоматски.`,
  ],
  [
    /^"(.*)" could mean two different amounts\. Choose the file's decimal separator\.$/s,
    (m) =>
      `„${m[1]}“ може да значи два различни износа. Изберете го децималниот разделувач на датотеката.`,
  ],
  [/^"(.*)" is not a valid amount\.$/s, (m) => `„${m[1]}“ не е важечки износ.`],
  [/^"(.*)" is not a valid balance\.$/s, (m) => `„${m[1]}“ не е важечко салдо.`],

  // Imports: file reading and safety
  [
    /^The CSV could not be read(?: \(problem near line (\d+)\))?\. Check for unbalanced quotes\.$/,
    (m) =>
      `CSV-датотеката не може да се прочита${
        m[1] ? ` (проблем во близина на редот ${m[1]})` : ''
      }. Проверете дали има неусогласени наводници.`,
  ],
  [
    /^The file has (\d+) rows; the limit is (\d+)\. Split it into smaller date ranges\.$/,
    (m) =>
      `Датотеката има ${m[1]} реда, а границата е ${m[2]}. Поделете ја на помали временски периоди.`,
  ],
  [
    /^The file is larger than the (\d+) MB limit\.$/,
    (m) => `Датотеката е поголема од границата од ${m[1]} MB.`,
  ],
  [/^The file has no row (\d+)\.$/, (m) => `Датотеката нема ред ${m[1]}.`],
  [
    /^The workbook has no sheet named "(.*)"\.$/s,
    (m) => `Работната книга нема лист со име „${m[1]}“.`,
  ],
  [/^Column (\d+)$/, (m) => `Колона ${m[1]}`],
];
