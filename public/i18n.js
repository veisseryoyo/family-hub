'use strict';
// Translations. To add a language: copy the "en" block, translate the values, and add its code to LANGS.
const I18N = {
  en: {
    _name: 'English', _short: 'EN', _locale: 'en-US', _dir: 'ltr',
    ourFamily: 'Our family',
    tabHome: 'Home', tabCal: 'Calendar', tabTasks: 'Tasks', tabShop: 'Shopping', tabHA: 'Smart home', tabSettings: 'Settings',
    navLabel: 'Navigation', switchUser: 'Switch user', language: 'Language',
    greetNight: 'Good night', greetMorning: 'Good morning', greetNoon: 'Good afternoon', greetEve: 'Good evening',
    whoAreYou: 'Who are you?', pickName: 'Pick your name to continue.', noMembers: 'No family members yet. Add yourself to get started.',
    addAndEnter: 'Add and enter', name: 'Name', add: 'Add', cancel: 'Cancel', ok: 'OK', delete: 'Delete', remove: 'Remove', save: 'Save', saved: 'Saved', mark: 'Mark done',
    dinnerBtn: 'Come eat, dinner is ready!', dinnerSub: 'One tap and everyone gets notified',
    dinnerAsk: 'Call everyone to eat?', dinnerAskText: 'Every family member will get a "dinner is ready" alert.', dinnerSend: 'Send to everyone',
    dinnerSent: (p, l) => `Sent! ${p} notifications, ${l} open devices`,
    dinnerTitle: 'Come eat! 🍽️', dinnerBody: 'Dinner is ready', dinnerOverlay: 'Come eat!', onMyWay: 'On my way!',
    notifOn: 'Get "dinner is ready" even when the app is closed', enable: 'Enable',
    notifNeedsHttps: 'Background notifications need HTTPS. For now the alert only shows while the app is open.',
    notifEnabled: 'Notifications enabled', notifFailed: 'Could not enable notifications',
    statToday: 'Events today', statTasks: 'Open tasks', statShop: 'To buy',
    upcoming: 'Coming up', openTasks: 'Open tasks',
    noUpcoming: 'No upcoming events', calFree: 'The calendar is clear', addFirst: 'Add the first one above',
    today: 'Today', tomorrow: 'Tomorrow', allDay: 'All day',
    newEvent: 'New event', whatsHappening: "What's happening?", deleteEvent: 'Delete this event?',
    allDone: 'All done', nothingOpen: 'Nothing open right now',
    newTask: 'New task', noTasks: 'No tasks', addTaskHint: 'Add a task for the family', everyone: 'Everyone',
    whatToBuy: 'What do we need to buy?', listEmpty: 'The list is empty', writeMissing: "Write down what's missing at home", clearBought: 'Clear bought items',
    ha: 'Smart home', loading: 'Loading...', noEntities: 'No entities', setEntities: 'Set HA_ENTITIES',
    haOn: 'On', haOff: 'Off', haUnavailable: 'Unavailable', haRun: 'Run', haToggle: 'Toggle',
    createAdmin: 'Create admin', createAdminText: 'Whoever picks the first code becomes the admin: only they can change the look, remove members and change the code.',
    adminPin: 'Admin code (6+ characters)', create: 'Create', adminArea: 'Admin area', adminOnly: 'Settings are only available to the family admin.',
    adminCode: 'Admin code', signIn: 'Sign in',
    secGeneral: 'General', secLook: 'Look', secFamily: 'Family', secSecurity: 'Security',
    theme: 'Theme', background: 'Background', accent: 'Accent color',
    thLight: 'Light', thDark: 'Dark', thSunset: 'Sunset', thOcean: 'Ocean', thForest: 'Forest',
    bgNone: 'None', bgSunset: 'Sunset', bgViolet: 'Violet', bgMint: 'Mint', bgDeep: 'Deep sea', bgSand: 'Sand',
    removeAsk: n => `Remove ${n}?`, removeText: 'Their events and tasks stay.',
    newPin: 'New code', changePin: 'Change code', pinChanged: 'Code changed', exitAdmin: 'Leave admin mode',
    errGeneric: 'Something went wrong', errAdmin: 'Admin permission required', errName: 'Name is missing', errNameTaken: 'That name already exists',
    errEvent: 'Invalid event details', errTask: 'Task name is missing', errItem: 'Item is missing', errAdminExists: 'An admin already exists',
    errPinShort: 'Code is too short (at least 6 characters)', errTries: 'Too many attempts, try again in a minute', errPinWrong: 'Wrong code',
    errTheme: 'Unknown theme', errColor: 'Invalid color', errBg: 'Invalid background', errSub: 'Invalid subscription', errSent: 'Just sent',
    errHaOff: 'Home Assistant is not set up', errHaEntity: 'Entity not allowed', errHaDown: 'Home Assistant did not respond',
    errNotFound: 'Not found', errTooMany: 'Too many requests, slow down', errLimit: 'Limit reached', errTooBig: 'Request too large',
  },
  he: {
    _name: 'עברית', _short: 'עב', _locale: 'he-IL', _dir: 'rtl',
    ourFamily: 'המשפחה שלנו',
    tabHome: 'בית', tabCal: 'יומן', tabTasks: 'משימות', tabShop: 'קניות', tabHA: 'בית חכם', tabSettings: 'הגדרות',
    navLabel: 'ניווט', switchUser: 'החלפת משתמש', language: 'שפה',
    greetNight: 'לילה טוב', greetMorning: 'בוקר טוב', greetNoon: 'צהריים טובים', greetEve: 'ערב טוב',
    whoAreYou: 'מי אתם?', pickName: 'בחרו את השם שלכם כדי להמשיך.', noMembers: 'עוד אין בני משפחה. הוסיפו את עצמכם כדי להתחיל.',
    addAndEnter: 'הוסף והיכנס', name: 'שם', add: 'הוסף', cancel: 'ביטול', ok: 'אישור', delete: 'מחק', remove: 'הסר', save: 'שמור', saved: 'נשמר', mark: 'סמן',
    dinnerBtn: 'בואו לאכול, האוכל מוכן!', dinnerSub: 'לחיצה אחת ושולחים לכל המשפחה',
    dinnerAsk: 'לקרוא לכולם לאכול?', dinnerAskText: 'כל בני המשפחה יקבלו התראה "האוכל מוכן".', dinnerSend: 'שלח לכולם',
    dinnerSent: (p, l) => `נשלח! ${p} התראות, ${l} מכשירים פתוחים`,
    dinnerTitle: 'בואו לאכול! 🍽️', dinnerBody: 'האוכל מוכן', dinnerOverlay: 'בואו לאכול!', onMyWay: 'בדרך!',
    notifOn: 'קבלו "האוכל מוכן" גם כשהאפליקציה סגורה', enable: 'הפעלה',
    notifNeedsHttps: 'התראות ברקע דורשות HTTPS. כרגע ההתראה תופיע רק כשהאפליקציה פתוחה.',
    notifEnabled: 'התראות הופעלו', notifFailed: 'לא הצלחנו להפעיל התראות',
    statToday: 'אירועים היום', statTasks: 'משימות פתוחות', statShop: 'לקנות',
    upcoming: 'הקרוב ביומן', openTasks: 'משימות פתוחות',
    noUpcoming: 'אין אירועים קרובים', calFree: 'היומן פנוי', addFirst: 'הוסיפו את הראשון למעלה',
    today: 'היום', tomorrow: 'מחר', allDay: 'כל היום',
    newEvent: 'אירוע חדש', whatsHappening: 'מה קורה?', deleteEvent: 'למחוק את האירוע?',
    allDone: 'הכל בוצע', nothingOpen: 'אין כלום פתוח כרגע',
    newTask: 'משימה חדשה', noTasks: 'אין משימות', addTaskHint: 'הוסיפו משימה למשפחה', everyone: 'לכולם',
    whatToBuy: 'מה צריך לקנות?', listEmpty: 'הרשימה ריקה', writeMissing: 'כתבו מה חסר בבית', clearBought: 'נקה פריטים שנקנו',
    ha: 'בית חכם', loading: 'טוען...', noEntities: 'אין ישויות', setEntities: 'הגדירו HA_ENTITIES',
    haOn: 'דלוק', haOff: 'כבוי', haUnavailable: 'לא זמין', haRun: 'הפעל', haToggle: 'החלף',
    createAdmin: 'יצירת מנהל', createAdminText: 'מי שבוחר את הקוד הראשון הופך למנהל: רק הוא משנה עיצוב, מסיר בני משפחה ומחליף קוד.',
    adminPin: 'קוד מנהל (6 תווים ומעלה)', create: 'צור', adminArea: 'אזור מנהל', adminOnly: 'ההגדרות זמינות רק למנהל המשפחה.',
    adminCode: 'קוד מנהל', signIn: 'כניסה',
    secGeneral: 'כללי', secLook: 'מראה', secFamily: 'משפחה', secSecurity: 'אבטחה',
    theme: 'ערכת נושא', background: 'רקע', accent: 'צבע ראשי',
    thLight: 'בהיר', thDark: 'כהה', thSunset: 'שקיעה', thOcean: 'ים', thForest: 'יער',
    bgNone: 'ללא', bgSunset: 'שקיעה', bgViolet: 'סגלגל', bgMint: 'מנטה', bgDeep: 'ים עמוק', bgSand: 'חול',
    removeAsk: n => `להסיר את ${n}?`, removeText: 'האירועים והמשימות יישארו.',
    newPin: 'קוד חדש', changePin: 'החלף קוד', pinChanged: 'הקוד הוחלף', exitAdmin: 'יציאה ממצב מנהל',
    errGeneric: 'משהו השתבש', errAdmin: 'נדרשת הרשאת מנהל', errName: 'חסר שם', errNameTaken: 'השם כבר קיים',
    errEvent: 'פרטי אירוע לא תקינים', errTask: 'חסר שם משימה', errItem: 'חסר פריט', errAdminExists: 'כבר יש מנהל',
    errPinShort: 'קוד קצר מדי (לפחות 6 תווים)', errTries: 'יותר מדי ניסיונות, נסו עוד דקה', errPinWrong: 'קוד שגוי',
    errTheme: 'ערכת נושא לא קיימת', errColor: 'צבע לא תקין', errBg: 'רקע לא תקין', errSub: 'מנוי לא תקין', errSent: 'כבר שלחו הרגע',
    errHaOff: 'Home Assistant לא מוגדר', errHaEntity: 'ישות לא מורשית', errHaDown: 'Home Assistant לא הגיב',
    errNotFound: 'לא נמצא', errTooMany: 'יותר מדי בקשות, האטו', errLimit: 'הגעתם למגבלה', errTooBig: 'הבקשה גדולה מדי',
  },
};
const LANGS = Object.keys(I18N);
function pickLang() {
  const q = new URLSearchParams(location.search).get('lang');
  if (q && I18N[q]) { localStorage.lang = q; }
  if (I18N[localStorage.lang]) return localStorage.lang;
  const nav = (navigator.languages || [navigator.language || 'en']).map(l => l.slice(0, 2).toLowerCase());
  return nav.find(l => I18N[l]) || 'en';
}
let LANG = pickLang();
function t(key, ...a) {
  const v = I18N[LANG][key] ?? I18N.en[key] ?? key;
  return typeof v === 'function' ? v(...a) : v;
}
function setLang(l) {
  if (!I18N[l]) return;
  LANG = l; localStorage.lang = l;
  document.documentElement.lang = l; document.documentElement.dir = I18N[l]._dir;
}
setLang(LANG);
