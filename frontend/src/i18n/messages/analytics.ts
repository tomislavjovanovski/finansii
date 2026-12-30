import { defineMessages } from '../define';

export const analytics = defineMessages({
  en: {
    'personal.description':
      'Income, spending and trends of your own accounts (shared and private). Nobody else sees your private accounts.',
    'family.description':
      'The household’s shared accounts together. Private accounts and transfers between accounts are left out.',

    'analytics.control.period': 'Period',
    'analytics.control.account': 'Account',
    'analytics.control.allAccounts': 'All accounts',
    'analytics.control.currency': 'Currency',
    'analytics.control.from': 'From',
    'analytics.control.to': 'To',
    'analytics.control.invalidRange': 'The end date must not be before the start date.',
    'analytics.period.thisMonth': 'This month',
    'analytics.period.lastMonth': 'Last month',
    'analytics.period.last3Months': 'Last 3 months',
    'analytics.period.last6Months': 'Last 6 months',
    'analytics.period.thisYear': 'This year',
    'analytics.period.custom': 'Custom range',

    'analytics.kpi.label': 'Key figures',
    'analytics.kpi.income': 'Income',
    'analytics.kpi.expenses': 'Expenses',
    'analytics.kpi.net': 'Net cash flow',
    'analytics.kpi.netNote': 'Income minus expenses. Not a bank balance.',
    'analytics.kpi.savingsRate': 'Savings rate',
    'analytics.kpi.noIncome': 'No income in this period',
    'analytics.kpi.saved': 'Moved to savings: {amount}',

    'analytics.trend.title': 'Income and expenses',
    'analytics.trend.description.day': 'Per day',
    'analytics.trend.description.month': 'Per month',
    'analytics.trend.aria': 'Bar chart of income and expenses over {count} periods',
    'analytics.trend.period': 'Period',
    'analytics.trend.empty': 'No income or expenses in this period.',

    'analytics.categories.title': 'Where the money went',
    'analytics.categories.description': 'Spending by category, largest first.',
    'analytics.categories.empty': 'No spending in this period.',
    'analytics.uncategorized': 'Uncategorized',
    'analytics.merchants.title': 'Top merchants',
    'analytics.merchants.description': 'Merchants you set up, by total spending.',
    'analytics.merchants.empty':
      'No merchants with spending yet. Create merchants in Categories & Merchants.',

    'analytics.notes.label': 'About these figures',
    'analytics.notes.uncategorized':
      '{count, plural, one {# spending transaction} other {# spending transactions}} ({amount}) still has no category.',
    'analytics.notes.review': 'Review them',
    'analytics.notes.transfers':
      '{count, plural, one {# transfer} other {# transfers}} between your accounts ({amount}) is not counted as income or spending.',
    'analytics.notes.pending':
      '{count, plural, one {# pending transaction is} other {# pending transactions are}} not counted until completed.',
    'analytics.notes.scope.personal': 'Includes your own accounts, shared and private.',
    'analytics.notes.scope.family':
      'Includes shared accounts only. Private accounts are never included.',
    'analytics.notes.formula':
      'Expenses are net of refunds. Amounts in different currencies are never added together.',

    'analytics.kpi.includesConverted': 'Includes {amount} converted from another currency',
    'analytics.notes.convertedIn':
      '{amount} of the income was converted from {other} ({currency}) at about {rate}.',
    'analytics.notes.convertedOut':
      '{amount} was converted into {other} ({currency}). It is not counted as spending.',
    'foreign.cta':
      'Do you receive income from abroad? Declare it once and this page will show how much you converted and spent, without importing a second statement.',
    'foreign.title': 'Income in another currency',
    'foreign.description':
      'How much of what you receive abroad you converted, and how much of it you have spent.',
    'foreign.source': 'Income in {currency}',
    'foreign.received': 'Received',
    'foreign.converted': 'Converted to another currency',
    'foreign.rate': '1 {from} = {rate} {to}',
    'foreign.count': '{count, plural, one {# conversion} other {# conversions}}',
    'foreign.spent': 'Spent in {currency} this period',
    'foreign.equivalent': 'Worth about {amount} at your conversion rate',
    'foreign.remaining': 'Left in {currency} from this period’s flow',
    'foreign.note':
      'The rate comes from your own conversions, not from an exchange-rate service. The “worth about” figure is an estimate: spending is not tied to one specific income.',
    'analytics.empty.personal.title': 'No data for your accounts yet',
    'analytics.empty.personal.description':
      'There are no completed transactions in your accounts for this period. Import a statement or choose another period.',
    'analytics.empty.family.title': 'No data for shared accounts yet',
    'analytics.empty.family.description':
      'There are no completed transactions in shared accounts for this period. Import a statement or choose another period.',
    'analytics.empty.import': 'Go to Import Center',
    'analytics.error.load': 'Could not load the figures.',
  },
  mk: {
    'personal.description':
      'Приходи, трошоци и трендови на Вашите сопствени сметки (заеднички и приватни). Никој друг не ги гледа Вашите приватни сметки.',
    'family.description':
      'Заедничките сметки на домаќинството заедно. Приватните сметки и трансферите меѓу сметки се изоставени.',

    'analytics.control.period': 'Период',
    'analytics.control.account': 'Сметка',
    'analytics.control.allAccounts': 'Сите сметки',
    'analytics.control.currency': 'Валута',
    'analytics.control.from': 'Од',
    'analytics.control.to': 'До',
    'analytics.control.invalidRange': 'Крајниот датум не смее да биде пред почетниот.',
    'analytics.period.thisMonth': 'Овој месец',
    'analytics.period.lastMonth': 'Минатиот месец',
    'analytics.period.last3Months': 'Последни 3 месеци',
    'analytics.period.last6Months': 'Последни 6 месеци',
    'analytics.period.thisYear': 'Оваа година',
    'analytics.period.custom': 'Прилагоден период',

    'analytics.kpi.label': 'Клучни бројки',
    'analytics.kpi.income': 'Приходи',
    'analytics.kpi.expenses': 'Расходи',
    'analytics.kpi.net': 'Нето паричен тек',
    'analytics.kpi.netNote': 'Приходи минус расходи. Не е салдо на сметка.',
    'analytics.kpi.savingsRate': 'Стапка на штедење',
    'analytics.kpi.noIncome': 'Нема приходи во овој период',
    'analytics.kpi.saved': 'Префрлено во штедење: {amount}',

    'analytics.trend.title': 'Приходи и расходи',
    'analytics.trend.description.day': 'По ден',
    'analytics.trend.description.month': 'По месец',
    'analytics.trend.aria': 'Столбест дијаграм на приходи и расходи за {count} периоди',
    'analytics.trend.period': 'Период',
    'analytics.trend.empty': 'Нема приходи или расходи во овој период.',

    'analytics.categories.title': 'Каде отидоа парите',
    'analytics.categories.description': 'Трошење по категории, од најголемото.',
    'analytics.categories.empty': 'Нема трошење во овој период.',
    'analytics.uncategorized': 'Некатегоризирано',
    'analytics.merchants.title': 'Најголеми трговци',
    'analytics.merchants.description': 'Трговците што сте ги поставиле, по вкупно трошење.',
    'analytics.merchants.empty':
      'Сè уште нема трговци со трошење. Креирајте трговци во Категории и трговци.',

    'analytics.notes.label': 'За овие бројки',
    'analytics.notes.uncategorized':
      '{count, plural, one {# трансакција на трошење} other {# трансакции на трошење}} ({amount}) сè уште нема категорија.',
    'analytics.notes.review': 'Прегледајте ги',
    'analytics.notes.transfers':
      '{count, plural, one {# трансфер} other {# трансфери}} меѓу Вашите сметки ({amount}) не се брои како приход или трошок.',
    'analytics.notes.pending':
      '{count, plural, one {# трансакција на чекање не се брои} other {# трансакции на чекање не се бројат}} додека не се завршат.',
    'analytics.notes.scope.personal': 'Ги вклучува Вашите сметки, заедничките и приватните.',
    'analytics.notes.scope.family':
      'Ги вклучува само заедничките сметки. Приватните сметки никогаш не се вклучени.',
    'analytics.notes.formula':
      'Расходите се намалени за повратите. Износите во различни валути никогаш не се собираат.',

    'analytics.kpi.includesConverted': 'Вклучува {amount} претворени од друга валута',
    'analytics.notes.convertedIn':
      '{amount} од приходот е претворено од {other} ({currency}) по курс од околу {rate}.',
    'analytics.notes.convertedOut':
      '{amount} е претворено во {other} ({currency}). Не се брои како трошок.',
    'foreign.cta':
      'Примате ли приход од странство? Внесете го еднаш и оваа страница ќе покаже колку сте претвориле и потрошиле, без да увезувате втор извод.',
    'foreign.title': 'Приход во друга валута',
    'foreign.description':
      'Колку од она што го примате во странство сте претвориле и колку од тоа сте потрошиле.',
    'foreign.source': 'Приход во {currency}',
    'foreign.received': 'Примено',
    'foreign.converted': 'Претворено во друга валута',
    'foreign.rate': '1 {from} = {rate} {to}',
    'foreign.count': '{count, plural, one {# претворање} other {# претворања}}',
    'foreign.spent': 'Потрошено во {currency} во овој период',
    'foreign.equivalent': 'Вредност од околу {amount} по Вашиот курс на претворање',
    'foreign.remaining': 'Останато во {currency} од протокот во овој период',
    'foreign.note':
      'Курсот е од Вашите сопствени претворања, а не од курсна листа. Износот „вредност од околу“ е проценка: трошењето не е врзано за еден конкретен приход.',
    'analytics.empty.personal.title': 'Сè уште нема податоци за Вашите сметки',
    'analytics.empty.personal.description':
      'Нема завршени трансакции во Вашите сметки за овој период. Увезете извод или изберете друг период.',
    'analytics.empty.family.title': 'Сè уште нема податоци за заедничките сметки',
    'analytics.empty.family.description':
      'Нема завршени трансакции во заедничките сметки за овој период. Увезете извод или изберете друг период.',
    'analytics.empty.import': 'Одете во Центар за увоз',
    'analytics.error.load': 'Бројките не можеа да се вчитаат.',
  },
});
