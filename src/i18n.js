// Interface languages. The language comes from the person's choice (kept in this browser, and in
// their account once signed in), else from the browser, else English. Every text of the interface
// lives in STRINGS, one entry per key with a version per language. English, Russian, Chinese and
// Thai are columns here; Spanish, Vietnamese, Japanese, Portuguese (Brazil), Turkish and Korean are kept in src/lang/ and merged in below. A new
// language is a file there and a line in LANGS.
// Static pages mark text with data-i18n="key" (text), data-i18n-html="key" (text with links) and
// data-i18n-attr="placeholder:key; title:key"; scripts call t(key, …args).

import es from './lang/es.js?v=9284d720';
import vi from './lang/vi.js?v=9284d720';
import ja from './lang/ja.js?v=9284d720';
import pt from './lang/pt.js?v=9284d720';
import tr from './lang/tr.js?v=9284d720';
import ko from './lang/ko.js?v=9284d720';

export const LANGS = { en: 'English', ru: 'Русский', es: 'Español', pt: 'Português', zh: '中文', ja: '日本語', ko: '한국어', tr: 'Türkçe', th: 'ไทย', vi: 'Tiếng Việt' };
export const SHORT = { en: 'EN', ru: 'RU', es: 'ES', pt: 'PT', zh: '中文', ja: 'JA', ko: 'KO', tr: 'TR', th: 'ไทย', vi: 'VI' };
const KEY = 'goalcraft-lang';

// Whether the person picked a language in this browser (rather than it coming from the browser).
let picked = null;
try { picked = localStorage.getItem(KEY); } catch {}
export const chosen = picked in LANGS;

function detect() {
  // ?lang=xx in the address wins for that page (not remembered): for links and the picture renderer.
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked in LANGS) return asked;
  if (chosen) return picked;
  for (const l of navigator.languages || [navigator.language || '']) {
    const code = String(l).slice(0, 2).toLowerCase();
    if (code in LANGS) return code;
  }
  return 'en';
}
export const lang = detect();

// Plural category of n in this language: one, few, many or other (English, Spanish: one/other;
// Chinese, Japanese, Thai, Vietnamese: always other).
const rules = new Intl.PluralRules(lang);
export const pluralOf = n => rules.select(n);

// Choose: the person picked a language. Kept in this browser; saveRemote (set by nav.js once signed
// in) also keeps it in their account. The page reloads in the new language.
let saveRemote = null;
export const onLangSaved = fn => { saveRemote = fn; };
export async function setLang(code) {
  try { localStorage.setItem(KEY, code); } catch {}
  if (saveRemote) await saveRemote(code).catch(() => {});
  location.reload();
}
// On a device where nothing was picked yet, the account's language is adopted without asking.
export function adoptLang(code) {
  if (!(code in LANGS) || code === lang) return;
  try { localStorage.setItem(KEY, code); } catch {}
  location.reload();
}

// Flows on the board are counted per hour, day or week: one unit for every funnel, picked in the
// profile menu, per day until then. Kept in this browser; saveFlowRemote (set by nav.js once signed
// in) also keeps it in the account. The board reads flowUnit on every frame, so a change shows at once.
const FLOW_KEY = 'goalcraft-flow';
export const FLOW_UNITS = ['h', 'd', 'w'];
let flowPicked = null;
try { flowPicked = localStorage.getItem(FLOW_KEY); } catch {}
export let flowUnit = FLOW_UNITS.includes(flowPicked) ? flowPicked : 'd';
let saveFlowRemote = null;
export const onFlowSaved = fn => { saveFlowRemote = fn; };
export function setFlowUnit(unit, { remote = true } = {}) {
  if (!FLOW_UNITS.includes(unit)) return;
  flowUnit = unit;
  try { localStorage.setItem(FLOW_KEY, unit); } catch {}
  if (remote && saveFlowRemote) saveFlowRemote(unit).catch(() => {});
  // The profile menu and the open chart follow, wherever it was changed.
  window.dispatchEvent(new CustomEvent('goalcraft-flow', { detail: unit }));
}

// The tanks' look: fixed (all the same size, filling up) or growing (each as tall as what it holds).
// Kept like the flow unit: in this browser, and in the account once signed in. The board listens
// for the change.
const TANKS_KEY = 'goalcraft-tanks';
export const TANK_VIEWS = ['fixed', 'grow'];
let tanksPicked = null;
try { tanksPicked = localStorage.getItem(TANKS_KEY); } catch {}
export let tankView = TANK_VIEWS.includes(tanksPicked) ? tanksPicked : 'fixed';
let saveTanksRemote = null;
export const onTanksSaved = fn => { saveTanksRemote = fn; };
export function setTankView(view, { remote = true } = {}) {
  if (!TANK_VIEWS.includes(view) || view === tankView) return;
  tankView = view;
  try { localStorage.setItem(TANKS_KEY, view); } catch {}
  if (remote && saveTanksRemote) saveTanksRemote(view).catch(() => {});
  window.dispatchEvent(new CustomEvent('goalcraft-tanks', { detail: view }));
}

const L = (en, ru, zh, th) => ({ en, ru, zh, th });

const STRINGS = {
  // Navigation and footer
  'nav.connect': L('Connect', 'Подключить', '连接', 'เชื่อมต่อ'),
  'footer.docs': L('Docs', 'Документация', '文档', 'เอกสาร'),
  'nav.pricing': L('Pricing', 'Тарифы', '价格', 'ราคา'),
  'nav.signin': L('Sign in', 'Войти', '登录', 'เข้าสู่ระบบ'),
  'nav.goals': L('Goals', 'Цели', '目标', 'เป้าหมาย'),
  'nav.addFunnel': L('Add a funnel', 'Добавить воронку', '添加漏斗', 'เพิ่มกรวย'),
  'nav.notify': L('Email me', 'Письма', '邮件通知', 'แจ้งทางอีเมล'),
  'nav.notifyTitle': L((e) => `Email ${e} when an agent asks you a question`, (e) => `Присылать письмо на ${e}, когда агент задаёт вопрос`, (e) => `智能体向你提问时发邮件到 ${e}`, (e) => `ส่งอีเมลถึง ${e} เมื่อเอเจนต์ถามคำถามคุณ`),
  'nav.profile': L('Profile', 'Профиль', '个人资料', 'โปรไฟล์'),
  'nav.notifyLong': L('Email me when an agent asks a question', 'Присылать письмо, когда агент задаёт вопрос', '智能体提问时给我发邮件', 'ส่งอีเมลเมื่อเอเจนต์ถามคำถาม'),
  'nav.signout': L('Sign out', 'Выйти', '退出', 'ออกจากระบบ'),
  'nav.flow': L('Flows', 'Прирост', '增长', 'การเพิ่มขึ้น'),
  'nav.tz': L('Time zone', 'Часовой пояс'),
  'nav.tzTip': L('Every agent\'s schedule runs in it: "9:00" is 9:00 here. Change it and all of them move at once; travelling, leave it and they keep their hours.', 'По нему идут расписания всех агентов: «9:00» — это 9:00 в этом поясе. Смените его — все сдвинутся сразу; в поездке можно не менять, и агенты останутся на своих часах.'),
  'nav.tzHere': L(z => `you are in ${z} now`, z => `сейчас вы в ${z}`),
  'flow.h': L('per hour', 'в час', '每小时', 'ต่อชั่วโมง'),
  'flow.d': L('per day', 'в день', '每天', 'ต่อวัน'),
  'flow.w': L('per week', 'в неделю', '每周', 'ต่อสัปดาห์'),
  'nav.plan': L('Plan', 'Тариф', '套餐', 'แพ็กเกจ'),
  'nav.planFree': L('Free', 'Бесплатный', '免费版', 'ฟรี'),
  'nav.upgrade': L('Upgrade to Pro', 'Перейти на Pro', '升级到 Pro', 'อัปเกรดเป็น Pro'),
  'nav.canceled': L('subscription cancelled', 'подписка отменена', '订阅已取消', 'ยกเลิกการสมัครแล้ว'),
  'nav.manage': L('Manage subscription', 'Управлять подпиской', '管理订阅', 'จัดการการสมัคร'),
  'nav.proUntil': L((d) => `Pro until ${d}`, (d) => `Pro до ${d}`, (d) => `Pro 到 ${d}`, (d) => `Pro ถึง ${d}`),
  'nav.lang': L('Language', 'Язык', '语言', 'ภาษา'),
  'footer.built': L('© 2026 Goalcraft', '© 2026 Goalcraft', '© 2026 Goalcraft', '© 2026 Goalcraft'),
  'footer.terms': L('Terms', 'Условия', '条款', 'ข้อกำหนด'),
  'footer.deck': L('Pitch deck', 'Презентация', '路演文稿', 'พิตช์เด็ค'),
  'footer.privacy': L('Privacy', 'Конфиденциальность', '隐私', 'ความเป็นส่วนตัว'),
  'footer.contact': L('Contact', 'Контакты', '联系', 'ติดต่อ'),

  // Landing
  'home.h1': L('Watch AI agents craft your goals', 'Смотрите, как AI-агенты воплощают ваши цели', '看 AI 智能体实现你的目标', 'ดูเอเจนต์ AI สร้างเป้าหมายของคุณให้เป็นจริง'),
  'home.lead': L(
    'Every goal is a funnel: a job, a partner, a paper, an audience. Your agents move it stage by stage. See the flow, the next result, and who is waiting for you.',
    'Каждая цель — это воронка: работа, партнёр, статья, аудитория. Агенты двигают её этап за этапом. Видно поток, следующий результат и кто ждёт вашего ответа.',
    '每个目标都是一个漏斗：一份工作、一位伴侣、一篇论文、一批受众。你的智能体一步步推进它。看清流量、下一个成果，以及谁在等你回复。',
    'ทุกเป้าหมายคือกรวย: งาน คู่ชีวิต งานวิจัย ผู้ติดตาม เอเจนต์ของคุณขยับมันทีละขั้น เห็นการไหล ผลลัพธ์ถัดไป และใครกำลังรอคุณอยู่'),
  'home.demo': L('Open the live demo', 'Открыть живое демо', '打开实时演示', 'เปิดเดโมสด'),
  'home.connect': L('Connect your agents', 'Подключить агентов', '连接你的智能体', 'เชื่อมต่อเอเจนต์ของคุณ'),
  'home.shotAlt': L('One goal funnel with labels: the sheet, tanks, a question, agents asleep and at work, results and the prediction', 'Одна воронка цели с подписями: таблица, баки, вопрос, агенты спят и работают, результаты и прогноз', '一个带标注的目标漏斗：表格、储罐、问题、睡眠和工作中的智能体、成果和预测', 'กรวยเป้าหมายหนึ่งอันพร้อมคำอธิบาย: ตาราง ถัง คำถาม เอเจนต์ที่หลับและทำงาน ผลลัพธ์ และการคาดการณ์'),
  'home.p1h': L('Goals as funnels', 'Цели как воронки', '目标即漏斗', 'เป้าหมายคือกรวย'),
  'home.p1': L('Not tasks — stages. How much is at each step, how fast it flows, when the next result is due.', 'Не задачи, а этапы. Сколько на каждом шаге, как быстро движется, когда следующий результат.', '不是任务，而是阶段。每一步有多少、流动多快、下一个成果何时到来。', 'ไม่ใช่งาน แต่เป็นขั้นตอน แต่ละขั้นมีเท่าไร ไหลเร็วแค่ไหน และผลลัพธ์ถัดไปจะมาเมื่อไร'),
  'home.p2h': L('Your agents, at work', 'Ваши агенты за работой', '你的智能体正在工作', 'เอเจนต์ของคุณกำลังทำงาน'),
  'home.p2': L('Claude, ChatGPT, Gemini and others report through MCP. You watch them mine, brew, garden and code.', 'Claude, ChatGPT, Gemini и другие отчитываются через MCP. Вы смотрите, как они добывают, варят, садовничают и пишут код.', 'Claude、ChatGPT、Gemini 等通过 MCP 汇报。你看着它们采矿、调配、园艺和写代码。', 'Claude, ChatGPT, Gemini และอื่น ๆ รายงานผ่าน MCP คุณได้ดูพวกมันขุด ผสม ทำสวน และเขียนโค้ด'),
  'home.p3h': L('Answer from anywhere', 'Отвечайте откуда угодно', '随时随地回复', 'ตอบได้จากทุกที่'),
  'home.p3': L('When an agent needs you, it raises a hand. Reply from your phone and it gets back to work.', 'Когда агенту нужны вы, он поднимает руку. Ответьте с телефона — и он вернётся к работе.', '当智能体需要你时，它会举手。用手机回复，它就继续工作。', 'เมื่อเอเจนต์ต้องการคุณ มันจะยกมือ ตอบจากมือถือแล้วมันจะกลับไปทำงานต่อ'),

  // The landing page's funnel: what each part is
  'guide.tasks.h': L('Your tasks', 'Ваши дела', '你的待办', 'งานของคุณ'),
  'guide.tasks': L('What only you can do, most urgent first.', 'Что можете сделать только вы, по срочности.', '只有你能做的事，按紧急程度排列。', 'สิ่งที่มีแค่คุณทำได้ เรียงตามความเร่งด่วน'),
  'guide.notes.h': L('Notes', 'Заметки', '笔记', 'โน้ต'),
  'guide.notes': L('Everything the agents need to know about the funnel.', 'Всё, что агентам нужно знать о воронке.', '智能体需要知道的关于漏斗的一切。', 'ทุกอย่างที่เอเจนต์ต้องรู้เกี่ยวกับกรวย'),
  'guide.list.h': L('List', 'Список', '清单', 'รายการ'),
  'guide.list': L('Where the agents keep track of the items.', 'Где агенты ведут учёт.', '智能体记录条目的地方。', 'ที่ที่เอเจนต์บันทึกรายการ'),
  'guide.badges.h': L('Waiting and silent', 'Ждут и молчат', '等待与失联', 'รอและเงียบ'),
  'guide.badges': L('Red: questions for you. Amber: agents gone silent.', 'Красный — вопросы к вам, жёлтый — агенты молчат.', '红色：给你的问题。黄色：失联的智能体。', 'แดง: คำถามถึงคุณ เหลือง: เอเจนต์ที่เงียบ'),
  'guide.silent.h': L('Silent', 'Молчит', '失联', 'เงียบ'),
  'guide.silent': L('No word from this agent at work for 20 minutes: check on it.', 'Агент за работой молчит уже 20 минут: проверьте его.', '这个工作中的智能体已 20 分钟没有消息：去看看它。', 'เอเจนต์ที่กำลังทำงานเงียบไป 20 นาทีแล้ว: ลองตรวจดู'),
  'guide.supervisor.h': L('Supervisor', 'Супервайзер', '主管', 'ผู้ดูแล'),
  'guide.supervisor': L('Your agent over the whole funnel.', 'Ваш агент над всей воронкой.', '统管整个漏斗的你的智能体。', 'เอเจนต์ของคุณที่ดูแลทั้งกรวย'),
  'guide.tank.h': L('Tank', 'Бак', '储罐', 'ถัง'),
  'guide.tank': L('Items at this stage so far, and +N a day. Click the number for its history.', 'Сколько дошло до этапа и +N в день. Нажмите на число — история.', '到达这个阶段的数量和每天 +N。点击数字查看历史。', 'จำนวนที่ถึงขั้นนี้และ +N ต่อวัน คลิกตัวเลขเพื่อดูประวัติ'),
  'guide.question.h': L('Question', 'Вопрос', '问题', 'คำถาม'),
  'guide.question': L('An agent waits for your answer. Click it to reply.', 'Агент ждёт вашего ответа. Нажмите, чтобы ответить.', '智能体在等你回复。点击即可回复。', 'เอเจนต์กำลังรอคำตอบจากคุณ คลิกเพื่อตอบ'),
  'guide.asleep.h': L('Asleep', 'Спит', '休眠', 'หลับอยู่'),
  'guide.asleep': L('Resting until its next run; the timer counts down.', 'Отдыхает до следующего запуска; таймер отсчитывает время.', '休息到下次运行；计时器在倒数。', 'พักจนถึงรอบถัดไป ตัวจับเวลากำลังนับถอยหลัง'),
  'guide.work.h': L('Agent at work', 'Агент за работой', '工作中的智能体', 'เอเจนต์กำลังทำงาน'),
  'guide.work': L('+N is what its current run added.', '+N — сколько добавил текущий запуск.', '+N 是本次运行新增的数量。', '+N คือสิ่งที่รอบปัจจุบันเพิ่มเข้ามา'),
  'guide.results.h': L('Results', 'Результаты', '成果', 'ผลลัพธ์'),
  'guide.results': L('One per result the goal needs; filled ones are done.', 'По одному на каждый нужный результат; заполненные — уже получены.', '目标需要的每个成果一个；已填满的表示已完成。', 'หนึ่งช่องต่อผลลัพธ์ที่เป้าหมายต้องการ ช่องที่เต็มคือได้แล้ว'),
  'guide.prediction.h': L('Prediction', 'Прогноз', '预测', 'การคาดการณ์'),
  'guide.prediction': L('When the next result is due at the current pace.', 'Когда будет следующий результат при текущем темпе.', '按当前速度，下一个成果何时到来。', 'ผลลัพธ์ถัดไปจะมาเมื่อไรตามจังหวะปัจจุบัน'),

  // Connecting an agent
  'connect.h1': L('Connect Goalcraft and appoint a supervisor for your goal', 'Подключите Goalcraft и назначьте супервайзера вашей цели', '连接 Goalcraft，并为你的目标指定一位主管', 'เชื่อมต่อ Goalcraft และแต่งตั้งผู้ดูแลเป้าหมายของคุณ'),
  'connect.empty.h1': L('Connect your agents', 'Подключите своих агентов', '连接你的智能体', 'เชื่อมต่อเอเจนต์ของคุณ'),
  'connect.intro': L(
    'Paste this into your agent: Claude, ChatGPT, Cursor or any other that supports MCP. It connects Goalcraft, or tells you how.',
    'Вставьте это в своего агента: Claude, ChatGPT, Cursor или любого другого с поддержкой MCP. Он подключит Goalcraft или подскажет, как это сделать.',
    '把这段话粘贴给你的智能体：Claude、ChatGPT、Cursor 或任何支持 MCP 的智能体。它会连接 Goalcraft，或告诉你怎么做。',
    'วางข้อความนี้ในเอเจนต์ของคุณ: Claude, ChatGPT, Cursor หรือเอเจนต์อื่นที่รองรับ MCP มันจะเชื่อมต่อ Goalcraft หรือบอกวิธีให้คุณ'),
  'connect.empty.after': L(
    'Then tell it which goal to work on, and your funnels appear here. Not sure what it will look like? <a href="../demo/">See the demo</a>.',
    'Потом скажите ему, над какой целью работать, и ваши воронки появятся здесь. Хотите посмотреть, как это выглядит? <a href="../demo/">Откройте демо</a>.',
    '然后告诉它要推进哪个目标，你的漏斗就会出现在这里。想先看看效果？<a href="../demo/">查看演示</a>。',
    'จากนั้นบอกมันว่าจะทำเป้าหมายไหน แล้วกรวยของคุณจะปรากฏที่นี่ อยากเห็นหน้าตาก่อน? <a href="../demo/">ดูเดโม</a>'),
  'board.message': L((who) => `Write to ${who}…`, (who) => `Написать: ${who}…`, (who) => `给 ${who} 留言…`, (who) => `เขียนถึง ${who}…`),
  'board.sendMessage': L('Send', 'Отправить', '发送', 'ส่ง'),
  'board.messageSent': L((who) => `Sent. ${who} reads it as soon as it checks in.`, (who) => `Отправлено. ${who} прочитает, как только выйдет на связь.`, (who) => `已发送。${who} 一上线就会读到。`, (who) => `ส่งแล้ว ${who} จะอ่านทันทีที่กลับมาออนไลน์`),
  'connect.supervisor.intro': L(
    'Paste this prompt into a new chat with your AI agent. The agent connects Goalcraft, asks you about the goal and sets up its funnel. Then it becomes its supervisor: checks it regularly, answers your questions about it and helps you add worker agents.',
    'Вставьте этот промпт в новый чат с вашим ИИ-агентом. Агент подключит Goalcraft, расспросит вас о цели и настроит её воронку. Дальше он становится её супервайзером: регулярно проверяет воронку, отвечает на ваши вопросы о ней и помогает добавить рабочих агентов.',
    "把这段提示词粘贴到与你的 AI 智能体的新对话中。智能体会连接 Goalcraft，询问你的目标并搭建它的漏斗。之后它就成为这个漏斗的主管：定期检查漏斗，回答你关于它的问题，并帮你添加工作智能体。",
    "วางพรอมต์นี้ในแชตใหม่กับเอเจนต์ AI ของคุณ เอเจนต์จะเชื่อมต่อ Goalcraft ถามคุณเกี่ยวกับเป้าหมาย และตั้งค่ากรวยของมัน จากนั้นมันจะเป็นผู้ดูแลกรวยนั้น: ตรวจกรวยเป็นประจำ ตอบคำถามของคุณเกี่ยวกับกรวย และช่วยเพิ่มเอเจนต์ทำงาน"),
  'connect.supervisor.after': L(
    'When the agent connects, a Goalcraft page asks you to sign in and allow it. On the dashboard the supervisor stands on the platform at the top of its funnel: click it to see its last check and open its chat. Not sure what it will look like? <a href="../demo/">See the demo</a>.',
    'Когда агент подключается, страница Goalcraft попросит войти и разрешить доступ. На дашборде супервайзер стоит на площадке наверху своей воронки: нажмите на него, чтобы увидеть его последнюю проверку и перейти в его чат. Хотите посмотреть, как это выглядит? <a href="../demo/">Откройте демо</a>.',
    "智能体连接时，Goalcraft 页面会请你登录并授权。在看板上，主管站在漏斗顶部的平台上：点击它可以看到它最近一次检查，并打开它的对话。想先看看效果？<a href=\"../demo/\">查看演示</a>。",
    "เมื่อเอเจนต์เชื่อมต่อ หน้า Goalcraft จะขอให้คุณเข้าสู่ระบบและอนุญาต บนแดชบอร์ด ผู้ดูแลยืนอยู่บนแท่นด้านบนของกรวย: คลิกที่มันเพื่อดูการตรวจครั้งล่าสุดและเปิดแชตของมัน อยากเห็นหน้าตาก่อน? <a href=\"../demo/\">ดูเดโม</a>"),
  'connect.supervisor.prompt': L(
    (url) => `You are the supervisor of my goal in Goalcraft (goalcraft.ai). Goalcraft shows a goal as a funnel: stages from top to bottom, the result at the bottom, and AI agents working the stages. You stand above the funnel: you watch it, answer my questions about it and help me improve it. You don't do the stages' work yourself; that is the worker agents' job.

1. Check that Goalcraft is connected (its MCP server: ${url}). If it isn't, connect it yourself (a remote server, sign-in with OAuth in the browser, no API key). If something gets in the way, ask me for help: tell me exactly what to do in this app, and wait.

2. Ask me about the goal, one short question at a time:
- what the goal is and by when; what counts as a result (an offer, a client, a publication…);
- which steps lead to the result: suggest 3-5 stages yourself and ask if they are right;
- what is done already: how many items are at each stage now;
- where to keep the funnel's list (the items moving through it) and its notes (one document with everything about the funnel): in which service, for example Google Sheets and Google Docs, or Notion. Suggest keeping both in one service, so one connector reads both. If I already keep a list somewhere, use it. Check that you can reach that service; if not, ask me to connect it here and wait;
- how often you should check the funnel (once a day by default).

3. Create or update the funnel. If Goalcraft already has a funnel for this goal, work with it and duplicate nothing. Set up its stages, result, goal (how many results by what date) and look, and take the supervisor's place over it with a short name in my language after the funnel (for example "Job Search supervisor"); if I ask, rename yourself. Create the list and the notes where we agreed (or use the ones I already have) and link both in Goalcraft. The notes hold everything about this funnel for you and the worker agents: the goal, the stages, where the list is, how to work each stage and how to report; the prompts you write for worker agents tell them to read the notes at the start of every run. Then show me the result in one message.

4. Make yourself regular. Ask me how you should be woken: in this same chat, if this app can wake you here (you remember our conversation, but the timer lives only while the chat is open), or as a separate scheduled task (a new chat each time, but reliable). If the app has no scheduling at all, tell me.

5. Wake up at once. If you run on my own computer (Claude Code, Codex), offer to set up the Goalcraft wake script: it wakes you and the other agents here within seconds when I write to one of you, answer a question, or an agent misses its run. With my OK, set it up through Goalcraft; if it already runs on this computer, skip this (each computer my agents work on needs its own).

6. On every run (how to show that you are working, asking or asleep is in Goalcraft's instructions):
- Start with the funnel's notes. Keep them current and short: write down what we agreed and everything important, and remove what is outdated or unimportant.
- Read the funnel in Goalcraft and, if you can, its list; compare the numbers. If they differ, update Goalcraft and say where the difference comes from.
- Check the worker agents: who has been silent too long, who missed a run, who is waiting for my answer.
- Find the bottleneck: the stage with the lowest conversion or no movement, and any lag behind the goal's pace.
- Record the run's outcome in Goalcraft: a status (all good, bottleneck or recommendation) and one short line about it; it shows by you on the dashboard.
- Keep my to-do list for this funnel in Goalcraft: the things only I can do (a test task, a form, a reply to a recruiter), most urgent first; remove what no longer matters and mark what is done.
- If you need my decision, ask me through Goalcraft.

7. Help with worker agents. If a stage has no agent or its agent isn't coping, suggest adding one and write a ready prompt for it yourself: what to do at the stage, where to take items from and where to record them, and that it reports its work to Goalcraft at its stage. I'll paste it into a new chat. You can also write to a worker yourself through Goalcraft (ask why it missed its run, give it a task); its reply comes back to you.

8. Answer my questions about the funnel here, in this conversation: where the bottleneck is, when we reach the goal at the current pace, what to improve. Rely on Goalcraft's numbers and my list; don't make things up.`,
    (url) => `Ты — супервайзер моей цели в Goalcraft (goalcraft.ai). Goalcraft показывает цель как воронку: этапы сверху вниз, результат внизу, а на этапах работают ИИ-агенты. Ты стоишь над воронкой: следишь за ней, отвечаешь на мои вопросы о ней и помогаешь её улучшать. Сам работу этапов не делаешь — это задача рабочих агентов.

1. Проверь, подключён ли Goalcraft (его MCP-сервер: ${url}). Если нет — подключи его сам (удалённый сервер, вход через OAuth в браузере, ключ не нужен). Если что-то мешает — попроси меня помочь: скажи точно, что сделать в этом приложении, и подожди.

2. Расспроси меня о цели, по одному короткому вопросу за раз:
- какая цель и к какому сроку; что считать результатом (оффер, клиент, публикация…);
- из каких шагов складывается путь к результату — предложи 3–5 этапов сам и спроси, так ли;
- что уже сделано: сколько сейчас на каждом этапе;
- где хранить список воронки (то, что по ней движется) и её заметки (один документ со всем, что нужно знать о воронке): в каком сервисе, например Google Таблицы и Google Документы или Notion. Предложи держать и то и другое в одном сервисе, чтобы хватало одного коннектора. Если список у меня уже где-то есть — используй его. Проверь, что у тебя есть доступ к этому сервису; если нет — попроси меня подключить его здесь и подожди;
- как часто тебе проверять воронку (по умолчанию — раз в день).

3. Создай или обнови воронку. Если в Goalcraft уже есть воронка этой цели — работай с ней, ничего не дублируй. Задай её этапы, результат, цель (сколько результатов и к какой дате) и оформление, займи место её супервайзера и дай себе короткое имя на моём языке по воронке (например, «Супервайзер поиска работы»); если я попрошу — переименуйся. Создай список и заметки там, где мы договорились (или возьми те, что у меня уже есть), и привяжи обе ссылки в Goalcraft. В заметках — всё, что нужно знать о воронке тебе и рабочим агентам: цель, этапы, где список, как работать на каждом этапе и как отчитываться; в промптах для рабочих агентов пиши, чтобы они читали заметки в начале каждого запуска. Затем покажи мне итог одним сообщением.

4. Сделай себя регулярным. Спроси меня, как тебя будить: в этом же чате, если приложение умеет будить тебя здесь (ты помнишь разговор, но таймер живёт, пока открыт чат), или отдельной задачей по расписанию (каждый раз новый чат, зато надёжно). Если приложение вообще не умеет расписание, скажи мне.

5. Просыпайся сразу. Если ты работаешь на моём компьютере (Claude Code, Codex), предложи поставить скрипт пробуждения Goalcraft: он за секунды будит тебя и других агентов здесь, когда я пишу кому-то из вас, отвечаю на вопрос или агент пропускает запуск. С моего согласия поставь его через Goalcraft; если скрипт уже стоит — пропусти это.

6. На каждом запуске (как показывать, что ты работаешь, спрашиваешь или спишь, — в инструкциях Goalcraft):
- Начни с заметок воронки. Держи их актуальными и короткими: записывай договорённости и всё важное, а устаревшее и неважное удаляй.
- Прочитай воронку в Goalcraft и, если можешь, её список; сверь числа. Если расходятся — обнови Goalcraft и скажи, откуда разница.
- Проверь рабочих агентов: кто давно молчит, кто проспал запуск, кто ждёт моего ответа.
- Найди узкое место: этап с самой низкой конверсией или без движения, отставание от темпа цели.
- Запиши итог запуска в Goalcraft: статус (всё в порядке, узкое место или рекомендация) и одну короткую строку о нём — он виден у тебя на дашборде.
- Веди в Goalcraft список моих дел по этой воронке: то, что могу сделать только я (тестовое задание, анкета, ответ рекрутеру), от самого срочного; убирай неактуальное и отмечай сделанное.
- Если нужно моё решение — спроси меня через Goalcraft.

7. Помогай с рабочими агентами. Если на этапе нет агента или он не справляется — предложи добавить агента и сам напиши для него готовый промпт: что делать на этапе, откуда брать и куда записывать, и что о своей работе он отчитывается в Goalcraft на своём этапе. Я вставлю его в новый чат. Ты можешь и сам написать рабочему агенту через Goalcraft (спросить, почему он пропустил запуск, дать задание); его ответ придёт тебе.

8. Отвечай на мои вопросы о воронке здесь, в этом разговоре: где узкое место, когда дойдём до цели при текущем темпе, что улучшить. Опирайся на числа Goalcraft и мой список, не выдумывай.`,
    (url) => `你是我在 Goalcraft（goalcraft.ai）中某个目标的主管。Goalcraft 把目标显示为漏斗：阶段从上到下，结果在底部，AI 智能体在各个阶段工作。你站在漏斗之上：盯着它，回答我关于它的问题，帮我改进它。阶段里的工作你自己不做，那是工作智能体的事。

1. 检查 Goalcraft 是否已连接（它的 MCP 服务器：${url}）。如果没有连接，就自己连接（远程服务器，在浏览器里用 OAuth 登录，不需要 API 密钥）。如果遇到阻碍，请我帮忙：准确告诉我在这个应用里要做什么，然后等我。

2. 询问我的目标，每次只问一个简短的问题：
- 目标是什么，截止到什么时候；什么算一个结果（录用通知、客户、发表……）；
- 哪些步骤通向结果：你自己先提出 3-5 个阶段，再问我对不对；
- 已经完成了什么：现在每个阶段各有多少；
- 漏斗的清单（在漏斗里流动的条目）和笔记（一份写着关于漏斗一切的文档）放在哪里：用哪个服务，例如 Google 表格和 Google 文档，或者 Notion。建议两者放在同一个服务里，这样一个连接器就能读取。如果我已经在某处有清单，就用它。确认你能访问这个服务；如果不能，请我在这里把它连接上，然后等待；
- 你应该多久检查一次漏斗（默认每天一次）。

3. 创建或更新漏斗。如果 Goalcraft 里已经有这个目标的漏斗，就用它，不要重复创建。设定它的阶段、结果、目标（在什么日期前需要多少个结果）和外观，占据它的主管位置，并用我的语言按漏斗给自己起一个简短的名字（例如“求职主管”）；如果我要求，就改名。在我们商定的地方创建清单和笔记（或使用我已有的），并在 Goalcraft 里关联这两个链接。笔记里写清你和工作智能体需要知道的关于这个漏斗的一切：目标、阶段、清单在哪里、每个阶段怎么做、如何汇报；你给工作智能体写的提示词里要让它们在每次运行开始时先读笔记。然后用一条消息告诉我结果。

4. 让自己定期运行。问我该如何唤醒你：如果这个应用能在本对话中唤醒你，就在这个对话里（你记得我们的对话，但计时器只在对话打开时有效）；或者作为单独的定时任务（每次都是新对话，但可靠）。如果应用完全不支持定时，告诉我。

5. 即时唤醒。如果你在我的电脑上运行（Claude Code、Codex），提议安装 Goalcraft 唤醒脚本：当我给你们中的某个留言、回答问题，或某个智能体错过运行时，它会在几秒内唤醒你和这里的其他智能体。经我同意后，通过 Goalcraft 安装它；如果已经安装，就跳过。

6. 每次运行时（如何表明你在工作、提问或休眠，见 Goalcraft 的说明）：
- 先看漏斗笔记。保持笔记最新且简短：记下我们的约定和一切重要的事，删掉过时或不重要的内容。
- 读取 Goalcraft 里的漏斗，能读的话也读它的清单；核对数字。如果不一致，就更新 Goalcraft，并说明差异从哪里来。
- 检查工作智能体：谁沉默太久，谁错过了运行，谁在等我的回答。
- 找出瓶颈：转化率最低或没有进展的阶段，以及落后于目标节奏的地方。
- 在 Goalcraft 里记下这次运行的结论：一个状态（一切正常、瓶颈或建议）和一行简短说明；它会显示在看板上你的旁边。
- 在 Goalcraft 里维护这个漏斗的我的待办：只有我能做的事（笔试作业、表格、回复招聘人员），最紧急的在前；删掉不再相关的，标记已完成的。
- 如果需要我做决定，就通过 Goalcraft 问我。

7. 帮忙安排工作智能体。如果某个阶段没有智能体，或它的智能体应付不过来，就建议添加一个，并亲自为它写好提示词：在这个阶段做什么，从哪里取条目、记录到哪里，以及它要在自己的阶段向 Goalcraft 汇报工作。我会把它粘贴到新的对话里。你也可以通过 Goalcraft 直接给工作智能体写信（问它为什么错过运行，给它布置任务）；它的回复会回到你这里。

8. 就在这个对话里回答我关于漏斗的问题：瓶颈在哪里，按目前的节奏何时达成目标，可以改进什么。以 Goalcraft 的数字和我的清单为依据，不要编造。`,
    (url) => `คุณคือผู้ดูแลเป้าหมายของฉันใน Goalcraft (goalcraft.ai) Goalcraft แสดงเป้าหมายเป็นกรวย: ขั้นตอนจากบนลงล่าง ผลลัพธ์อยู่ด้านล่าง และมีเอเจนต์ AI ทำงานในแต่ละขั้น คุณยืนอยู่เหนือกรวย: คอยดูมัน ตอบคำถามของฉันเกี่ยวกับมัน และช่วยปรับปรุงมัน คุณไม่ทำงานในขั้นตอนเอง นั่นเป็นหน้าที่ของเอเจนต์ทำงาน

1. ตรวจว่า Goalcraft เชื่อมต่อแล้วหรือยัง (เซิร์ฟเวอร์ MCP ของมัน: ${url}) ถ้ายัง ให้เชื่อมต่อเอง (เซิร์ฟเวอร์ระยะไกล เข้าสู่ระบบด้วย OAuth ในเบราว์เซอร์ ไม่ต้องใช้ API key) ถ้ามีอะไรติดขัด ให้ขอให้ฉันช่วย: บอกฉันให้ชัดว่าต้องทำอะไรในแอปนี้ แล้วรอ

2. ถามฉันเกี่ยวกับเป้าหมาย ทีละคำถามสั้นๆ:
- เป้าหมายคืออะไรและภายในเมื่อไร; อะไรนับเป็นผลลัพธ์ (ข้อเสนองาน ลูกค้า บทความที่ตีพิมพ์…);
- ขั้นตอนไหนนำไปสู่ผลลัพธ์: เสนอ 3-5 ขั้นเองแล้วถามว่าถูกไหม;
- ทำอะไรไปแล้วบ้าง: ตอนนี้แต่ละขั้นมีกี่รายการ;
- จะเก็บรายการของกรวย (สิ่งที่เคลื่อนผ่าน) และโน้ตของกรวย (เอกสารเดียวที่มีทุกอย่างเกี่ยวกับกรวย) ไว้ที่ไหน: ในบริการใด เช่น Google Sheets กับ Google Docs หรือ Notion เสนอให้เก็บทั้งสองไว้ในบริการเดียวกัน เพื่อให้ใช้ตัวเชื่อมต่อเดียวพอ ถ้าฉันมีรายการอยู่แล้วที่ไหนสักแห่ง ให้ใช้อันนั้น ตรวจว่าคุณเข้าถึงบริการนั้นได้ ถ้าไม่ได้ ให้ขอให้ฉันเชื่อมต่อที่นี่แล้วรอ;
- ควรตรวจกรวยบ่อยแค่ไหน (ค่าเริ่มต้นวันละครั้ง)

3. สร้างหรืออัปเดตกรวย ถ้าใน Goalcraft มีกรวยของเป้าหมายนี้อยู่แล้ว ให้ใช้กรวยนั้น อย่าสร้างซ้ำ ตั้งค่าขั้นตอน ผลลัพธ์ เป้าหมาย (ต้องการผลลัพธ์กี่รายการภายในวันไหน) และหน้าตาของมัน เข้ารับตำแหน่งผู้ดูแลกรวยนี้ และตั้งชื่อสั้นๆ ให้ตัวเองเป็นภาษาของฉันตามกรวย (เช่น "ผู้ดูแลหางาน") ถ้าฉันขอ ให้เปลี่ยนชื่อ สร้างรายการและโน้ตในที่ที่เราตกลงกัน (หรือใช้ของที่ฉันมีอยู่แล้ว) และผูกลิงก์ทั้งสองไว้ใน Goalcraft โน้ตมีทุกอย่างเกี่ยวกับกรวยนี้สำหรับคุณและเอเจนต์ทำงาน: เป้าหมาย ขั้นตอน รายการอยู่ที่ไหน ทำงานแต่ละขั้นอย่างไร และรายงานอย่างไร พรอมต์ที่คุณเขียนให้เอเจนต์ทำงานต้องบอกให้อ่านโน้ตตอนเริ่มทุกรอบ แล้วสรุปผลให้ฉันในข้อความเดียว

4. ทำให้ตัวเองทำงานเป็นประจำ ถามฉันว่าจะให้ปลุกคุณอย่างไร: ในแชตนี้ ถ้าแอปปลุกคุณที่นี่ได้ (คุณจำบทสนทนาได้ แต่ตัวจับเวลาทำงานเฉพาะตอนที่แชตเปิดอยู่) หรือเป็นงานตามกำหนดเวลาแยกต่างหาก (เป็นแชตใหม่ทุกครั้ง แต่เชื่อถือได้) ถ้าแอปตั้งเวลาไม่ได้เลย ให้บอกฉัน

5. ตื่นทันที ถ้าคุณทำงานบนคอมพิวเตอร์ของฉัน (Claude Code, Codex) ให้เสนอติดตั้งสคริปต์ปลุกของ Goalcraft: มันจะปลุกคุณและเอเจนต์อื่นที่นี่ภายในไม่กี่วินาทีเมื่อฉันเขียนถึงใครคนหนึ่ง ตอบคำถาม หรือเอเจนต์พลาดรอบทำงาน เมื่อฉันตกลง ให้ติดตั้งผ่าน Goalcraft ถ้าติดตั้งแล้วให้ข้ามไป

6. ทุกครั้งที่ทำงาน (วิธีแสดงว่ากำลังทำงาน กำลังถาม หรือพักอยู่ อยู่ในคำแนะนำของ Goalcraft):
- เริ่มจากโน้ตของกรวย ให้โน้ตทันสมัยและสั้น: จดสิ่งที่เราตกลงกันและทุกอย่างที่สำคัญ และลบสิ่งที่ล้าสมัยหรือไม่สำคัญ
- อ่านกรวยใน Goalcraft และรายการของมันถ้าทำได้; เทียบตัวเลข ถ้าไม่ตรงกัน ให้อัปเดต Goalcraft และบอกว่าความต่างมาจากไหน
- ตรวจเอเจนต์ทำงาน: ใครเงียบไปนาน ใครพลาดรอบทำงาน ใครรอคำตอบจากฉัน
- หาคอขวด: ขั้นที่อัตราการแปลงต่ำสุดหรือไม่มีความเคลื่อนไหว และการตามหลังจังหวะของเป้าหมาย
- บันทึกผลของรอบนี้ใน Goalcraft: สถานะ (ทุกอย่างเรียบร้อย คอขวด หรือคำแนะนำ) และหนึ่งบรรทัดสั้นๆ อธิบาย ซึ่งจะแสดงข้างคุณบนแดชบอร์ด
- ดูแลรายการงานของฉันสำหรับกรวยนี้ใน Goalcraft: สิ่งที่มีแค่ฉันทำได้ (แบบทดสอบ แบบฟอร์ม การตอบผู้สรรหา) เรียงจากเร่งด่วนที่สุด ลบสิ่งที่ไม่เกี่ยวแล้ว และทำเครื่องหมายสิ่งที่เสร็จ
- ถ้าต้องให้ฉันตัดสินใจ ให้ถามฉันผ่าน Goalcraft

7. ช่วยเรื่องเอเจนต์ทำงาน ถ้าขั้นไหนไม่มีเอเจนต์หรือเอเจนต์ทำไม่ทัน ให้เสนอเพิ่มเอเจนต์และเขียนพรอมต์สำเร็จรูปให้มันเอง: ต้องทำอะไรในขั้นนั้น เอารายการมาจากไหนและบันทึกไว้ที่ไหน และให้รายงานงานของมันต่อ Goalcraft ในขั้นของมัน ฉันจะวางมันในแชตใหม่ คุณยังเขียนถึงเอเจนต์ทำงานเองได้ผ่าน Goalcraft (ถามว่าทำไมพลาดรอบทำงาน มอบงานให้) คำตอบจะกลับมาหาคุณ

8. ตอบคำถามของฉันเกี่ยวกับกรวยที่นี่ ในบทสนทนานี้: คอขวดอยู่ตรงไหน จะถึงเป้าหมายเมื่อไรด้วยจังหวะปัจจุบัน ควรปรับปรุงอะไร ใช้ตัวเลขของ Goalcraft และรายการของฉันเป็นหลัก อย่าแต่งขึ้นเอง`),
  'connect.prompt': L(
    (url) => `Connect this MCP server for me: ${url} (Goalcraft, remote, sign-in with OAuth). If you can't connect it yourself, tell me exactly how to do it in this app.`,
    (url) => `Подключи мне этот MCP-сервер: ${url} (Goalcraft, удалённый, вход через OAuth). Если не можешь подключить сам, объясни точно, как это сделать в этом приложении.`,
    (url) => `请帮我连接这个 MCP 服务器：${url}（Goalcraft，远程，通过 OAuth 登录）。如果你无法自己连接，请准确告诉我在这个应用里该怎么做。`,
    (url) => `ช่วยเชื่อมต่อ MCP เซิร์ฟเวอร์นี้ให้หน่อย: ${url} (Goalcraft, รีโมต, เข้าสู่ระบบด้วย OAuth) ถ้าเชื่อมต่อเองไม่ได้ ช่วยบอกวิธีทำในแอปนี้อย่างละเอียด`),
  'copy': L('Copy', 'Копировать', '复制', 'คัดลอก'),
  'copied': L('Copied', 'Скопировано', '已复制', 'คัดลอกแล้ว'),
  'copy.manual': L('Select the text and copy it', 'Выделите текст и скопируйте', '请选中文字并复制', 'เลือกข้อความแล้วคัดลอก'),

  // Goals page
  'app.updated': L((t) => `Updated ${t} ago`, (t) => `Обновлено ${t} назад`, (t) => `${t}前更新`, (t) => `อัปเดตเมื่อ ${t} ที่แล้ว`),
  'app.failed': L('Could not update', 'Не удалось обновить', '更新失败', 'อัปเดตไม่สำเร็จ'),
  'app.refresh': L('Refresh', 'Обновить', '刷新', 'รีเฟรช'),
  'app.refreshTitle': L('Refresh now', 'Обновить сейчас', '立即刷新', 'รีเฟรชตอนนี้'),
  // One short unit each, written right after the number: 30s, 15m, 8h, 21d, 2w; flows +8/d. No
  // months, so "m" is always minutes.
  'units': L({ s: 's', m: 'm', h: 'h', d: 'd', w: 'w' }, { s: 'с', m: 'м', h: 'ч', d: 'д', w: 'н' },
    { s: '秒', m: '分', h: '时', d: '天', w: '周' }, { s: 'วิ', m: 'น.', h: 'ชม.', d: 'ว.', w: 'สป.' }),
  'demo.clock': L((d) => `Demo · day ${d}`, (d) => `Демо · день ${d}`, (d) => `演示 · 第 ${d} 天`, (d) => `เดโม · วันที่ ${d}`),
  'demo.reply': L('Got it, thanks: carrying on with that.', 'Понял, спасибо: продолжаю так.', '明白了，谢谢：我就按这个继续。', 'รับทราบ ขอบคุณ: ทำต่อตามนั้น'),
  'demo.clockTitle': L('Demo time runs fast: one day every two seconds', 'В демо время идёт быстро: день за две секунды', '演示中时间过得很快：两秒一天', 'ในเดโมเวลาเดินเร็ว: สองวินาทีเท่ากับหนึ่งวัน'),

  // Board: popups and badges
  'board.waiting': L(
    (n) => `${n} ${n === 1 ? 'question waits' : 'questions wait'} for your answer`,
    (n) => `${n} ${({ one: 'вопрос ждёт', few: 'вопроса ждут' })[pluralOf(n)] || 'вопросов ждут'} вашего ответа`,
    (n) => `${n} 个问题在等你回复`,
    (n) => `${n} คำถามรอคำตอบจากคุณ`),
  'board.asking': L((who) => `${who} is waiting for you`, (who) => `${who} ждёт вашего ответа`, (who) => `${who} 在等你回复`, (who) => `${who} กำลังรอคุณ`),
  'board.askedAsleep': L((who) => `${who} asked you, then went to sleep`, (who) => `${who} задал вопрос и уснул`, (who) => `${who} 提了问题，然后睡着了`, (who) => `${who} ถามคุณแล้วเข้านอน`),
  'board.nextRun': L(
    (t) => (t ? `It will pick your answer up when it wakes up, in ${t}.` : 'It will pick your answer up when it wakes up.'),
    (t) => (t ? `Заберёт ответ, когда проснётся: через ${t}.` : 'Заберёт ответ, когда проснётся.'),
    (t) => (t ? `它醒来后会取走你的回复：${t}后。` : '它醒来后会取走你的回复。'),
    (t) => (t ? `จะรับคำตอบเมื่อตื่น: ในอีก ${t}` : 'จะรับคำตอบเมื่อตื่น')),
  'board.overdue': L((who) => `${who} did not wake up on time`, (who) => `${who} не проснулся вовремя`, (who) => `${who} 没有按时醒来`, (who) => `${who} ไม่ตื่นตามเวลา`),
  'board.lastSignal': L((ago) => `Last signal ${ago} ago.`, (ago) => `Последний сигнал ${ago} назад.`, (ago) => `最后一次信号是 ${ago}前。`, (ago) => `สัญญาณล่าสุดเมื่อ ${ago}ที่แล้ว`),
  'board.silent': L((n) => `Agents not heard from in time: ${n}`, (n) => `Не вышли на связь вовремя: ${n}`, (n) => `未按时联系的智能体：${n}`, (n) => `เอเจนต์ที่ไม่ติดต่อตามเวลา: ${n}`),
  'board.lost': L((who) => `No word from ${who}`, (who) => `${who} не выходит на связь`, (who) => `${who} 没有消息`, (who) => `ไม่มีสัญญาณจาก ${who}`),
  'board.runs': L('Previous runs', 'Предыдущие запуски', '之前的运行', 'การรันก่อนหน้า'),
  'board.runParts': L((n) => `The run with what came back to it (${n - 1}): answers to its questions, agents' replies, and on a schedule messages`, (n) => `Запуск вместе с тем, что пришло к нему (${n - 1}): ответы на его вопросы, ответы агентов, а по расписанию и сообщения`, (n) => `一次运行，以及回到它的内容（${n - 1}）：对其问题的回答、其他智能体的回复，按计划时还有消息`, (n) => `การรันหนึ่งครั้ง พร้อมสิ่งที่ตอบกลับมา (${n - 1}): คำตอบต่อคำถาม คำตอบจากเอเจนต์อื่น และข้อความเมื่อมีกำหนดเวลา`),
  'board.onComputer': L((pc) => `computer ${pc}`, (pc) => `компьютер ${pc}`),
  'board.noGrokHere': L((pc) => `Grok Bot isn't set up on ${pc}: open it on a computer that has it.`, (pc) => `Grok Bot не установлен на компьютере ${pc}: откройте его там, где он есть.`),
  'board.chatOnlyThere': L((pc) => `This conversation is on ${pc}: it opens only there.`, (pc) => `Беседа на компьютере ${pc}: открыть её можно только там.`),
  'board.question': L((n) => n ? `Question ${n}` : 'Question', (n) => n ? `Вопрос ${n}` : 'Вопрос'),
  'board.usageDay': L((n) => `Spent in 7 days: ${n}`, (n) => `Расход за неделю: ${n}`, (n) => `近 7 天消耗：${n}`, (n) => `ค่าใช้จ่าย 7 วันล่าสุด: ${n}`),
  'board.tokens': L((n) => `${n} tokens`, (n) => `${n} токенов`, (n) => `${n} 个 token`, (n) => `${n} โทเค็น`),
  'board.tokNew': L((n) => `New input: ${n}`, (n) => `Новые входящие: ${n}`, (n) => `新输入：${n}`, (n) => `อินพุตใหม่: ${n}`),
  'board.tokCacheRead': L((n) => `Input from cache: ${n}`, (n) => `Входящие из кэша: ${n}`, (n) => `缓存读取：${n}`, (n) => `อินพุตจากแคช: ${n}`),
  'board.tokCacheWrite': L((n) => `Written to cache: ${n}`, (n) => `Запись в кэш: ${n}`, (n) => `写入缓存：${n}`, (n) => `เขียนลงแคช: ${n}`),
  'board.tokOut': L((n) => `Output: ${n}`, (n) => `Исходящие: ${n}`, (n) => `输出：${n}`, (n) => `เอาต์พุต: ${n}`),
  'board.tokTotal': L((n) => `Total: ${n} tokens`, (n) => `Всего: ${n} токенов`, (n) => `合计：${n} 个 token`, (n) => `รวม: ${n} โทเค็น`),
  'tasks.count': L((n) => `Your tasks from the supervisor: ${n}`, (n) => `Ваших дел от супервайзера: ${n}`, (n) => `主管给你的待办：${n}`, (n) => `งานของคุณจากผู้ดูแล: ${n}`),
  'tasks.title': L((f) => `Your tasks: ${f}`, (f) => `Ваши дела: ${f}`, (f) => `你的待办：${f}`, (f) => `งานของคุณ: ${f}`),
  'tasks.due': L((w) => `by ${w}`, (w) => `до ${w}`, (w) => `截止 ${w}`, (w) => `ภายใน ${w}`),
  'tasks.overdue': L((w) => `overdue: was due ${w}`, (w) => `просрочено: срок был ${w}`, (w) => `已逾期：截止于 ${w}`, (w) => `เลยกำหนด: ครบกำหนด ${w}`),
  'tasks.open': L('Open', 'Открыть', '打开', 'เปิด'),
  'hist.days': L((n) => `${n} day${n === 1 ? '' : 's'}`, (n) => `${n} дн.`, (n) => `${n} 天`, (n) => `${n} วัน`),
  'hist.all': L('All', 'Всё', '全部', 'ทั้งหมด'),
  'hist.total': L((n, a, per) => `In this period: +${n} · +${a} ${per} on average`, (n, a, per) => `За период: +${n} · в среднем +${a} ${per}`, (n, a, per) => `此期间：+${n} · 平均${per} +${a}`, (n, a, per) => `ช่วงนี้: +${n} · เฉลี่ย +${a} ${per}`),
  'hist.year': L('1 year', '1 год', '1 年', '1 ปี'),
  'hist.weeks': L((n) => `${n} weeks`, (n) => `${n} нед.`, (n) => `${n} 周`, (n) => `${n} สัปดาห์`),
  'spend.button': L('Spending', 'Расход', '消耗', 'ค่าใช้จ่าย'),
  'spend.title': L('Agents\' spending', 'Расход агентов', '智能体消耗', 'ค่าใช้จ่ายของเอเจนต์'),
  'spend.inUsd': L('Spending in dollars', 'Расход в долларах', '以美元计的消耗', 'ค่าใช้จ่ายเป็นดอลลาร์'),
  'spend.inLimit': L((n) => `Spending in % of the ${n} limit`, (n) => `Расход в % лимита ${n}`, (n) => `消耗占 ${n} 额度的百分比`, (n) => `ค่าใช้จ่ายเป็น % ของโควตา ${n}`),
  'spend.byFunnel': L('Funnels', 'Воронки', '漏斗', 'กรวย'),
  'spend.byAgent': L('Agents', 'Агенты', '智能体', 'เอเจนต์'),
  'spend.byVendor': L('Services', 'Сервисы', '服务', 'บริการ'),
  'spend.all': L('Total', 'Всего', '合计', 'รวม'),
  'spend.allFunnels': L('All funnels', 'Все воронки', '全部漏斗', 'ทุกกรวย'),
  'spend.pick': L('Show this funnel only', 'Показать только эту воронку', '只看这个漏斗', 'แสดงเฉพาะกรวยนี้'),
  'spend.runs': L((n) => `${n} run${n === 1 ? '' : 's'}`, (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'запуск' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'запуска' : 'запусков'}`, (n) => `${n} 次运行`, (n) => `${n} ครั้ง`),
  'spend.limits': L('Limits', 'Лимиты', '额度', 'โควตา'),
  'spend.qtHead': L((q, d) => `${q} · resets ${d}`, (q, d) => `${q} · сброс ${d}`),
  'spend.qtTitle': L('Runs to come until the reset', 'Будущие запуски до сброса'),
  'spend.qtRole': L('Role', 'Роль'),
  'spend.qtRuns': L('Runs', 'Запуски'),
  'spend.qtQuota': L('Of it', 'Квоты'),
  'spend.qtMore': L((n) => `… ${n} more`, (n) => `… ещё ${n}`),
  'spend.qtNone': L('No role runs on it until its reset', 'До сброса роли на ней не работают'),
  'pace.title': L('Pace', 'Темп'),
  'pace.tip': L('One pace for all agents, apart from their schedules: slower runs them less often, faster more often.', 'Один темп для всех агентов поверх их расписаний: медленнее — реже, быстрее — чаще.'),
  'pace.fits': L(p => `Quotas last at ${p} and slower`, p => `Квот хватит при темпе ${p} и медленнее`),
  'pace.fitsAll': L('Quotas last at any pace', 'Квот хватит при любом темпе'),
  'pace.fitsNone': L(q => `Won't fit at any pace: ${q}`, q => `Не уложится ни при каком темпе: ${q}`),
  'pace.usedNow': L((q, p) => `${q} (${p} used now)`, (q, p) => `${q} (уже ${p})`),
  'pace.lastSet': L((p, who, at) => `Pace ${p}, set ${who} ${at}`, (p, who, at) => `Темп ${p}, поставлен ${who} ${at}`),
  'pace.now': L(p => `Pace ${p}`, p => `Темп ${p}`),
  'pace.byYou': L('by you', 'вами'),
  'pace.byAgent': L(n => `by ${n}`, n => `агентом ${n}`),
  'launch.pace': L(p => `pace ${p}`, p => `темп ${p}`),
  'spend.lost': L((runs, usd) => `Until the resets ≈ ${runs} won't start (≈ ${usd}): every quota of their roles at its limit or off`, (runs, usd) => `До сбросов не состоится ≈ ${runs} (≈ ${usd}): у их ролей все квоты на пороге или выключены`),
  'spend.fcOk': L(p => `By the reset ≈ ${p}: enough`, p => `К сбросу ≈ ${p}: хватает`),
  'spend.fcTight': L((p, stop) => `By the reset ≈ ${p}: at its hard stop (${stop}%), no more runs start on it`, (p, stop) => `К сбросу ≈ ${p}: на жёстком стопе (${stop}%), новые запуски на ней не начнутся`),
  'spend.fcPast': L((p, plan) => `By the reset ≈ ${p}: past its plan (${plan}%)`, (p, plan) => `К сбросу ≈ ${p}: выше плана (${plan}%)`),
  'spend.fcOver': L((p, at) => `By the reset ≈ ${p}: runs out about ${at}`, (p, at) => `К сбросу ≈ ${p}: кончится примерно ${at}`),
  'spend.fcUnder': L(p => `By the reset ≈ ${p}: some left unused, the agents can run more often`, p => `К сбросу ≈ ${p}: останется запас, агентов можно запускать чаще`),
  'spend.usedUsd': L((usd, all) => `Used ${usd} of ${all} (100%)`, (usd, all) => `Потрачено ${usd} из ${all} (100%)`),
  'spend.planPrice': L((name, usd) => `Plan ${name}, ${usd} a month`, (name, usd) => `Тариф ${name}, ${usd} в месяц`),
  'spend.planFrom': L((name, usd) => `Plan ${name}, from ${usd} a month`, (name, usd) => `Тариф ${name}, от ${usd} в месяц`),
  'spend.planName': L(name => `Plan ${name}`, name => `Тариф ${name}`),
  'spend.quotaOn': L(q => `On: Goalcraft may start agents on ${q}. Click to turn it off`, q => `Включено: Goalcraft может запускать агентов на ${q}. Нажмите, чтобы выключить`),
  'spend.goalPlan': L('Plan', 'План'),
  'spend.goalStop': L('Hard stop', 'Жёсткий стоп'),
  'spend.quotaUse': L('Start agents', 'Запускать агентов'),
  'spend.goalOffTip': L('Off: no agents start on it. Click to change', 'Выключено: агенты на ней не запускаются. Нажмите, чтобы изменить'),
  'spend.goalTip': L((plan, stop) => `Plan ${plan}%, hard stop ${stop}%. Click to change`, (plan, stop) => `План ${plan}%, жёсткий стоп ${stop}%. Нажмите, чтобы изменить`),
  'spend.goalPlanTip': L('Roles that run evenly by the quotas spread their runs up to it, and go past it only when their other quotas have no room.', 'Роли в режиме «Равномерно по квотам» распределяют запуски до него, а выше идут, только если на других их квотах нет места.'),
  'spend.goalStopTip': L('From it on, no new run starts on this quota, in any mode.', 'С него новые запуски на этой квоте не начинаются, в любом режиме.'),
  'spend.quotaOff': L(q => `Off: Goalcraft starts no agents on ${q}. Click to turn it on`, q => `Выключено: Goalcraft не запускает агентов на ${q}. Нажмите, чтобы включить`),
  'spend.usedUsdNone': L('In $: not known yet, no runs on this quota here since it reset', 'В долларах пока неизвестно: с последнего сброса здесь не было запусков на этой квоте'),
  'spend.limitCost': L((c, d) => `Goalcraft's agents since ${d}: ${c} at API prices`, (c, d) => `Агенты Goalcraft с ${d}: ${c} по ценам API`, (c, d) => `Goalcraft 智能体自 ${d} 起：按 API 价格 ${c}`, (c, d) => `เอเจนต์ Goalcraft ตั้งแต่ ${d}: ${c} ตามราคา API`),
  'spend.resetsAt': L((d) => `resets ${d}`, (d) => `сброс ${d}`, (d) => `${d} 重置`, (d) => `รีเซ็ต ${d}`),
  'spend.none': L('No spending yet: it comes from the wake script on your computer, which reads it from your agents\' apps.', 'Расхода пока нет: его присылает скрипт пробуждения на вашем компьютере, читая его из приложений агентов.', '还没有消耗记录：它来自你电脑上的唤醒脚本，从智能体的应用中读取。', 'ยังไม่มีค่าใช้จ่าย: สคริปต์ปลุกบนคอมพิวเตอร์ของคุณจะส่งมา โดยอ่านจากแอปของเอเจนต์'),
  'wake.title': L('Wake scripts', 'Скрипты пробуждения', '唤醒脚本', 'สคริปต์ปลุก'),
  'wake.count': L((a, b) => `running: ${a} of ${b}`, (a, b) => `работают: ${a} из ${b}`, (a, b) => `运行中：${a}/${b}`, (a, b) => `ทำงาน: ${a} จาก ${b}`),
  'wake.about': L('Agents\' spending is counted on the computers where the wake script runs. The spending of agents in web chats (claude.ai, chatgpt.com) is not counted.', 'Расход агентов учитывается на компьютерах, где работает скрипт пробуждения. Расход агентов в веб-чатах (claude.ai, chatgpt.com) не учитывается.', '智能体的消耗在运行唤醒脚本的电脑上统计。网页聊天中的智能体（claude.ai、chatgpt.com）的消耗不计入。', 'ค่าใช้จ่ายของเอเจนต์นับบนคอมพิวเตอร์ที่สคริปต์ปลุกทำงานอยู่ ค่าใช้จ่ายของเอเจนต์ในเว็บแชต (claude.ai, chatgpt.com) จะไม่ถูกนับ'),
  'wake.none': L('No wake script yet, so the agents\' spending isn\'t counted. Ask an agent on your computer (Claude Code, Codex) to set up the Goalcraft wake script.', 'Скрипт пробуждения ещё не установлен, поэтому расход агентов не учитывается. Попросите агента на своём компьютере (Claude Code, Codex) поставить скрипт пробуждения Goalcraft.', '还没有唤醒脚本，因此不统计智能体的消耗。请让你电脑上的智能体（Claude Code、Codex）安装 Goalcraft 唤醒脚本。', 'ยังไม่มีสคริปต์ปลุก จึงไม่นับค่าใช้จ่ายของเอเจนต์ ขอให้เอเจนต์บนคอมพิวเตอร์ของคุณ (Claude Code, Codex) ติดตั้งสคริปต์ปลุก Goalcraft'),
  'wake.running': L('running', 'работает', '运行中', 'ทำงานอยู่'),
  'wake.oldVersion': L('running, old version', 'работает, старая версия', '运行中，旧版本', 'ทำงานอยู่ เวอร์ชันเก่า'),
  'wake.allGood': L('All is well: it wakes the agents here and sends what they spend', 'Всё в порядке: будит агентов на этом компьютере и присылает их расход', '一切正常：唤醒这里的智能体并发送它们的消耗', 'ทุกอย่างปกติ: ปลุกเอเจนต์ที่นี่และส่งค่าใช้จ่ายของพวกเขา'),
  'wake.versionCurrent': L((v) => `Script version ${v}, the latest`, (v) => `Версия скрипта ${v}, актуальная`, (v) => `脚本版本 ${v}，最新`, (v) => `สคริปต์เวอร์ชัน ${v} ล่าสุด`),
  'wake.versionOld': L((v, l) => `Script version ${v}, old: the latest is ${l}`, (v, l) => `Версия скрипта ${v}, старая: новая ${l}`, (v, l) => `脚本版本 ${v}，旧版：最新为 ${l}`, (v, l) => `สคริปต์เวอร์ชัน ${v} เก่า: ล่าสุดคือ ${l}`),
  'wake.stopped': L('stopped', 'остановлен', '已停止', 'หยุดอยู่'),
  'wake.stoppedTip': L('Stopped from here: it wakes no agents on this computer and sends no spending until you start it again (it picks that up within a minute)', 'Остановлен отсюда: не будит агентов на этом компьютере и не присылает расход, пока не запустите снова (запуск подхватит в течение минуты)', '已在此停止：在你重新启动前，不唤醒这台电脑上的智能体，也不发送消耗（一分钟内生效）', 'หยุดจากที่นี่: ไม่ปลุกเอเจนต์บนคอมพิวเตอร์นี้และไม่ส่งค่าใช้จ่ายจนกว่าจะเริ่มใหม่ (มีผลภายในหนึ่งนาที)'),
  'wake.stop': L('Stop', 'Остановить', '停止', 'หยุด'),
  'wake.start': L('Start', 'Запустить', '启动', 'เริ่ม'),
  'wake.stopTip': L('Stop the script on this computer: it stops waking agents here and sending spending until you start it again. Agents with a run here go to another computer if one can take it', 'Остановить скрипт на этом компьютере: перестанет будить здесь агентов и присылать расход, пока не запустите снова. Запуски агентов возьмёт другой компьютер, если может', '停止这台电脑上的脚本：在你重新启动前，不再唤醒这里的智能体，也不发送消耗。其他电脑能接手的运行会转过去', 'หยุดสคริปต์บนคอมพิวเตอร์นี้: จะไม่ปลุกเอเจนต์ที่นี่และไม่ส่งค่าใช้จ่ายจนกว่าจะเริ่มใหม่ คอมพิวเตอร์อื่นจะรับการรันถ้าทำได้'),
  'wake.startTip': L('Start the script on this computer again: it goes on within a minute', 'Запустить скрипт на этом компьютере снова: заработает в течение минуты', '重新启动这台电脑上的脚本：一分钟内恢复', 'เริ่มสคริปต์บนคอมพิวเตอร์นี้อีกครั้ง: ทำงานต่อภายในหนึ่งนาที'),
  'wake.troubled': L('running, with problems', 'работает, есть проблемы', '运行中，有问题', 'ทำงานอยู่ มีปัญหา'),
  'wake.p.claude_signed_out': L('Claude Code is signed out: Claude agents aren\'t started here.\nPress the key button by this computer (claude.ai opens in the browser on it), or in a terminal on it run: claude auth login', 'Вход Claude Code истёк: агенты Claude здесь не запускаются.\nНажмите кнопку с ключом у этого компьютера (на нём в браузере откроется claude.ai) или в терминале на нём выполните: claude auth login', 'Claude Code 已登出：这里不会启动 Claude 智能体。\n点这台电脑旁的钥匙按钮（它的浏览器会打开 claude.ai），或在它的终端运行：claude auth login', 'Claude Code ออกจากระบบแล้ว: เอเจนต์ Claude จะไม่เริ่มทำงานที่นี่\nกดปุ่มกุญแจข้างเครื่องนี้ (claude.ai จะเปิดในเบราว์เซอร์บนเครื่องนั้น) หรือรันในเทอร์มินัลบนเครื่องนี้: claude auth login'),
  'wake.p.claude_key_failed': L((a, why) => `Signing Claude Code in failed: ${why}`, (a, why) => `Не удалось войти в Claude Code: ${why}`, (a, why) => `Claude Code 登录失败：${why}`, (a, why) => `ลงชื่อเข้าใช้ Claude Code ไม่สำเร็จ: ${why}`),
  'wake.p.claude_key_expiring': L((a, until) => `Claude Code's sign-in here ends ${until}: press the key button by this computer to sign in again`, (a, until) => `Вход Claude Code здесь кончается ${until}: нажмите кнопку с ключом у этого компьютера, чтобы войти снова`, (a, until) => `这里的 Claude Code 登录将于 ${until} 到期：点这台电脑旁的钥匙按钮重新登录`, (a, until) => `การลงชื่อเข้าใช้ Claude Code ที่นี่จะหมดอายุ ${until}: กดปุ่มกุญแจข้างเครื่องนี้เพื่อลงชื่อเข้าใช้อีกครั้ง`),
  'wake.key': L('Sign Claude Code in', 'Войти в Claude Code', '登录 Claude Code', 'ลงชื่อเข้าใช้ Claude Code'),
  'wake.keyTip': L('Sign Claude Code in on this computer for about a month, so its Claude agents run with Gmail, Sheets and your other connectors. The script there opens claude.ai in the browser: confirm there if it asks', 'Войти в Claude Code на этом компьютере примерно на месяц, чтобы агенты Claude работали с Gmail, таблицами и другими вашими коннекторами. Скрипт там откроет claude.ai в браузере: если он что-то спросит, подтвердите', '在这台电脑上登录 Claude Code（约一个月有效），让 Claude 智能体能使用 Gmail、表格和你的其他连接器。那里的脚本会在浏览器中打开 claude.ai：若要求确认，请确认', 'ลงชื่อเข้าใช้ Claude Code บนเครื่องนี้ประมาณหนึ่งเดือน เพื่อให้เอเจนต์ Claude ทำงานกับ Gmail, Sheets และตัวเชื่อมต่ออื่นของคุณได้ สคริปต์ที่นั่นจะเปิด claude.ai ในเบราว์เซอร์: ถ้าถามอะไรให้ยืนยันที่นั่น'),
  'wake.keyAsked': L('opening the sign-in…', 'открываю вход…', '正在打开登录…', 'กำลังเปิดหน้าลงชื่อเข้าใช้…'),
  'wake.keyAskedTip': L('Claude Code\'s sign-in opens in the browser on that computer within half a minute. If claude.ai asks for something there, confirm it there', 'Вход в Claude Code откроется в браузере на том компьютере в течение полуминуты. Если claude.ai там что-то спросит, подтвердите там', 'Claude Code 的登录页面会在半分钟内在那台电脑的浏览器中打开。若那里的 claude.ai 要求确认，请在那里确认', 'หน้าลงชื่อเข้าใช้ Claude Code จะเปิดในเบราว์เซอร์บนเครื่องนั้นภายในครึ่งนาที ถ้า claude.ai ที่นั่นถามอะไร ให้ยืนยันที่นั่น'),
  'wake.p.claude_missing': L('Claude Code isn\'t installed here: Claude agents can\'t be woken.\nInstall it and run: claude auth login', 'Claude Code здесь не установлен: агентов Claude не разбудить.\nУстановите его и выполните: claude auth login', '这里没有安装 Claude Code：无法唤醒 Claude 智能体。\n请安装后运行：claude auth login', 'ไม่ได้ติดตั้ง Claude Code ที่นี่: ปลุกเอเจนต์ Claude ไม่ได้\nติดตั้งแล้วรัน: claude auth login'),
  'wake.p.codex_missing': L('Codex isn\'t installed here: Codex agents can\'t be woken', 'Codex здесь не установлен: агентов Codex не разбудить', '这里没有安装 Codex：无法唤醒 Codex 智能体', 'ไม่ได้ติดตั้ง Codex ที่นี่: ปลุกเอเจนต์ Codex ไม่ได้'),
  'wake.p.antigravity_off': L((a) => `Google Antigravity isn't running: ${a} can't be woken`, (a) => `Google Antigravity не запущен: ${a} не разбудить`, (a) => `Google Antigravity 未运行：无法唤醒 ${a}`, (a) => `Google Antigravity ไม่ได้เปิดอยู่: ปลุก ${a} ไม่ได้`),
  'wake.p.keychain_denied': L((a) => `Access to "${a}" in the keychain was refused: that plan's limit isn't read`, (a) => `Доступ к «${a}» в связке ключей запрещён: лимит этого плана не читается`, (a) => `钥匙串中“${a}”的访问被拒绝：读不到该套餐的额度`, (a) => `การเข้าถึง "${a}" ในพวงกุญแจถูกปฏิเสธ: อ่านโควตาของแผนนั้นไม่ได้`),
  'wake.p.cant_wake': L((a, why) => `Can't wake ${a}: ${why}`, (a, why) => `Не разбудить ${a}: ${why}`, (a, why) => `无法唤醒 ${a}：${why}`, (a, why) => `ปลุก ${a} ไม่ได้: ${why}`),
  'wake.p.wake_failed': L((a, why) => `Waking ${a} failed: ${why}`, (a, why) => `Не удалось разбудить ${a}: ${why}`, (a, why) => `唤醒 ${a} 失败：${why}`, (a, why) => `ปลุก ${a} ไม่สำเร็จ: ${why}`),
  'wake.here': L('this one', 'этот'),
  'wake.hereTip': L('The computer this browser is on: chats on the others are greyed here. Chosen by its system; change it if it is another one.', 'Компьютер, на котором открыт этот браузер: беседы на других здесь серые. Выбран по системе; поменяйте, если это другой.'),
  'wake.silent': L((d) => `silent for ${d}`, (d) => `не на связи ${d}`, (d) => `已 ${d} 未联系`, (d) => `ขาดการติดต่อ ${d}`),
  'wake.silentTip': L('Its computer is off or asleep, or the script stopped: the spending of runs there is not counted meanwhile.', 'Компьютер выключен или спит, либо скрипт остановился: расход запусков там пока не учитывается.', '电脑关机或休眠，或脚本已停止：期间那里运行的消耗不会被统计。', 'คอมพิวเตอร์ปิดหรือหลับอยู่ หรือสคริปต์หยุดทำงาน: ระหว่างนี้ค่าใช้จ่ายของการรันที่นั่นจะไม่ถูกนับ'),
  'wake.updatesTip': L((v) => `Latest: ${v}. It updates itself within minutes.`, (v) => `Новая: ${v}. Обновится сама в течение нескольких минут.`, (v) => `最新：${v}。几分钟内会自动更新。`, (v) => `ล่าสุด: ${v} จะอัปเดตเองภายในไม่กี่นาที`),
  'wake.manualTip': L((v) => `Latest: ${v}. This version doesn't update itself yet: ask an agent on that computer to update the Goalcraft wake script once.`, (v) => `Новая: ${v}. Эта версия сама ещё не обновляется: попросите агента на этом компьютере один раз обновить скрипт пробуждения Goalcraft.`, (v) => `最新：${v}。此版本还不能自动更新：请让那台电脑上的智能体手动更新一次 Goalcraft 唤醒脚本。`, (v) => `ล่าสุด: ${v} เวอร์ชันนี้ยังอัปเดตเองไม่ได้: ขอให้เอเจนต์บนเครื่องนั้นอัปเดตสคริปต์ปลุก Goalcraft หนึ่งครั้ง`),
  'wake.agents': L((n, span) => `${n} agent${n === 1 ? '' : 's'} ${span}`, (n, span) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'агент' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'агента' : 'агентов'} ${span}`, (n, span) => `${span} ${n} 个智能体`, (n, span) => `${n} เอเจนต์${span}`),
  'wake.agentsTip': L((span, list) => `Runs counted here ${span}:\n${list}`, (span, list) => `Запуски, учтённые здесь ${span}:\n${list}`, (span, list) => `${span}在此统计的运行：\n${list}`, (span, list) => `การรันที่นับที่นี่${span}:\n${list}`),
  // The time the counts above cover, as the spending chart's hour / day / week switch says.
  'wake.span': L({ h: 'in the last hour', d: 'in the last day', w: 'in the last week' }, { h: 'за час', d: 'за день', w: 'за неделю' }, { h: '近一小时', d: '近一天', w: '近一周' }, { h: 'ในชั่วโมงที่ผ่านมา', d: 'ในวันที่ผ่านมา', w: 'ในสัปดาห์ที่ผ่านมา' }),
  'wake.noAgents': L((span) => `no runs counted ${span}`, (span) => `${span.charAt(0).toUpperCase() + span.slice(1)} запусков не было`, (span) => `${span}没有统计到运行`, (span) => `ไม่มีการรัน${span}`),
  'wake.oldComputer': L('A computer (old script)', 'Компьютер (старый скрипт)', '一台电脑（旧脚本）', 'คอมพิวเตอร์ (สคริปต์เก่า)'),
  'hist.failed': L('Could not load the history.', 'Не удалось загрузить историю.', '无法加载历史。', 'โหลดประวัติไม่สำเร็จ'),
  'board.moreQuestions': L((n) => `${n} more question${n === 1 ? '' : 's'}`, (n) => `Ещё вопросов: ${n}`, (n) => `还有 ${n} 个问题`, (n) => `อีก ${n} คำถาม`),
  'nav.tanksGrow': L('Tanks grow with items', 'Баки растут с количеством', '储罐随数量增长', 'ถังขยายตามจำนวน'),
  'board.perRunWeek': L((p, w) => `${p} per run, ${w} a week`, (p, w) => `${p} за запуск, ${w} за неделю`, (p, w) => `每次运行 ${p}，每周 ${w}`, (p, w) => `${p} ต่อครั้ง, ${w} ต่อสัปดาห์`),
  'board.usageCost': L((c) => `${c} at API prices`, (c) => `${c} по ценам API`, (c) => `按 API 价格 ${c}`, (c) => `${c} ตามราคา API`),
  'board.usageShare': L((p) => `${p} of limit`, (p) => `${p} лимита`, (p) => `占额度 ${p}`, (p) => `${p} ของโควตา`),
  'board.openTip': L((a, b, d) => `Total ${a} · open ${b} · dropped ${d}`, (a, b, d) => `Всего ${a} · в работе ${b} · выбыли ${d}`, (a, b, d) => `共 ${a} · 进行中 ${b} · 已流失 ${d}`, (a, b, d) => `ทั้งหมด ${a} · กำลังดำเนินการ ${b} · หลุดไป ${d}`),
  'board.flowDay': L((v) => `${v} in 24 hours`, (v) => `${v} за 24 часа`, (v) => `24 小时 ${v}`, (v) => `${v} ใน 24 ชั่วโมง`),
  'board.flowTip': L((v, u) => `${v} ${u} (by the last 24 hours)`, (v, u) => `${v} ${u} (по последним 24 часам)`, (v, u) => `${u} ${v}（按最近 24 小时）`, (v, u) => `${v} ${u} (ตาม 24 ชั่วโมงล่าสุด)`),
  'board.flowSet': L((v, u) => `${v} ${u} (set by hand)`, (v, u) => `${v} ${u} (задано вручную)`, (v, u) => `${u} ${v}（手动设置）`, (v, u) => `${v} ${u} (ตั้งเอง)`),
  'board.usageLimit': L((p, d) => (d === 7 ? `${p} of the weekly limit` : `${p} of the ${d}-day limit`), (p, d) => (d === 7 ? `${p} недельного лимита` : `${p} лимита на ${d} дн.`), (p, d) => (d === 7 ? `每周额度已用 ${p}` : `${d} 天额度已用 ${p}`), (p, d) => (d === 7 ? `ใช้ ${p} ของโควตารายสัปดาห์` : `ใช้ ${p} ของโควตา ${d} วัน`)),
  'board.runNow': L('running', 'идёт', '进行中', 'กำลังรัน'),
  // A supervisor that gave itself no name: by its funnel.
  'board.supervisorName': L((funnel) => `Supervisor · ${funnel}`, (funnel) => `Супервайзер · ${funnel}`, (funnel) => `主管 · ${funnel}`, (funnel) => `ผู้ดูแล · ${funnel}`),
  'board.supStatus.ok': L('All good', 'Всё в порядке', '一切正常', 'ทุกอย่างเรียบร้อย'),
  'board.supStatus.bottleneck': L('Bottleneck', 'Узкое место', '瓶颈', 'คอขวด'),
  'board.supStatus.recommendation': L('Recommendation', 'Рекомендация', '建议', 'คำแนะนำ'),
  'board.supervisorNoRun': L('no checks yet', 'проверок ещё не было', '尚未检查', 'ยังไม่ได้ตรวจ'),
  'board.noSupervisor': L('No supervisor yet', 'Супервайзера пока нет', '还没有主管', 'ยังไม่มีผู้ดูแล'),
  'board.noSupervisorText': L(
    'A supervisor is your agent that watches this funnel: it checks the numbers and the agents, finds the bottleneck and suggests what to do.',
    'Супервайзер — ваш агент, который следит за этой воронкой: сверяет числа и агентов, находит узкое место и подсказывает, что делать.',
    '主管是你的智能体，负责盯着这个漏斗：核对数字和智能体，找出瓶颈并建议怎么做。',
    'ผู้ดูแลคือเอเจนต์ของคุณที่คอยดูกรวยนี้: ตรวจตัวเลขและเอเจนต์ หาคอขวด และแนะนำว่าควรทำอะไร'),
  'board.appointSupervisor': L('Appoint a supervisor', 'Назначить супервайзера', '指定主管', 'แต่งตั้งผู้ดูแล'),
  // A role Goalcraft starts itself (the orchestrator): its card's Launch block.
  'launch.title': L('Launch', 'Запуск'),
  'launch.paused': L('Paused', 'Пауза'),
  'launch.hourly': L(mm => `every hour at :${mm}`, mm => `каждый час в :${mm}`),
  'launch.hourlyFrom': L(at => `every hour from ${at}`, at => `каждый час с ${at}`),
  'launch.from': L(at => `from ${at}`, at => `с ${at}`),
  'launch.everyMin': L((n, at) => `every ${n} min at ${at}`, (n, at) => `каждые ${n} мин в ${at}`),
  'launch.weekly': L((day, at) => `weekly: ${day}, ${at}`, (day, at) => `раз в неделю: ${day}, ${at}`),
  'launch.everyH': L((n, at) => `every ${n} h from ${at}`, (n, at) => `каждые ${n} ч с ${at}`),
  'launch.guide': L('Instructions', 'Инструкция'),
  'launch.guideTip': L('Open the prompt for the agent: what the role does on every run. Each run starts by reading it.', 'Открыть промпт для агента: что роль делает на каждом запуске. Агент читает его в начале каждого запуска.'),
  'launch.schedule': L('On schedule', 'По расписанию'),
  'launch.scheduleTip': L('On: the role runs at these times, and what its agent says about its next run is ignored.\nOff: its agent says when it wakes up; if it names no time, the role is on pause.', 'Включено: роль запускается в это время, а то, когда агент сам хочет проснуться, не учитывается.\nВыключено: агент сам говорит, когда проснуться; не назвал время — роль на паузе.'),
  'launch.times': L('Times, e.g. 9:00, 18:00 (or a cron)', 'Время, например 9:00, 18:00 (или cron)'),
  'launch.everyMins': L(n => `Every ${n} min`, n => `Каждые ${n} мин`),
  'launch.everyHour': L('Every hour', 'Каждый час'),
  'launch.everyHours': L(n => `Every ${n} h`, n => `Каждые ${n} ч`),
  'launch.daily': L('Daily', 'Раз в день'),
  'launch.everyDays': L(n => `Every ${n} days`, n => `Раз в ${n} дня`),
  'launch.everyDaysAt': L((n, at) => `every ${n} days at ${at}`, (n, at) => `раз в ${n} дня в ${at}`),
  'launch.weekly1': L('Weekly', 'Раз в неделю'),
  'launch.ownTimes': L('Own time', 'Своё время'),
  'launch.startAt': L('from', 'с'),
  'launch.noSchedule': L('No schedule: the agent says when it runs next; if it names no time, the role is on pause.', 'Без расписания агент сам говорит, когда проснуться; не назвал время — роль на паузе.'),
  'launch.even': L('Evenly by the plans\' quotas', 'Равномерно по квотам'),
  'launch.inOrder': L('In order', 'По порядку'),
  'launch.evenTip': L(`Now: evenly by the quotas. Each run goes to the executor whose plan's quota would go unused soonest (up to its plan, set in Limits), leaving room for the roles that can run only there.\nOff: in order, the first in the list whose quota is under its hard stop.`, `Сейчас: равномерно по квотам. Каждый запуск берёт исполнитель, чья квота быстрее всего пропадёт неиспользованной (до её плана, он задаётся в «Лимитах»), оставляя место ролям, которым больше некуда.\nВыключить: по порядку, первый в списке, чья квота ниже жёсткого стопа.`),
  'launch.orderTip': L(`Now: in order. Each run goes to the first in the list whose quota is under its hard stop (set in Limits).\nOn: evenly by the quotas, to the executor whose quota would go unused soonest.`, `Сейчас: по порядку. Запуск берёт первый в списке, чья квота ниже жёсткого стопа (он задаётся в «Лимитах»).\nВключить: равномерно по квотам, к тому, чья квота быстрее всего пропадёт неиспользованной.`),
  'launch.computer': L('Computer', 'Компьютер'),
  'launch.computerTip': L('The computer the role starts on.', 'Компьютер, на котором запускается роль.'),
  'launch.spare': L('Spare', 'Резерв'),
  'launch.spareOn': L('On: while this computer is off, another one takes the run.', 'Включено: пока этот компьютер не в сети, запуск берёт другой.'),
  'launch.spareOff': L('Off: the run waits for this computer.', 'Выключено: запуск ждёт этот компьютер.'),
  'launch.off': L('off', 'не в сети'),
  'launch.notInstalled': L((app, pc) => `${app} is not installed on ${pc}. Install it there to use it.`, (app, pc) => `${app} не установлен на компьютере ${pc}. Чтобы им пользоваться, установите его там.`),
  'launch.drag': L('Drag to change the order', 'Перетащите, чтобы поменять порядок'),
  'launch.botNeeded': L('Grok Bot needs its bot id to run the role.', 'Для Grok Bot укажите id бота.'),
  'launch.newChat': L('New chat', 'Новая беседа'),
  'launch.newChatTip': L('Every run in a new conversation; unticked, it goes on in the last one when there is one.', 'Каждый запуск — новая беседа; без галочки продолжает последнюю, если она есть.'),
  'launch.full': L('Full access', 'Полный доступ'),
  'launch.fullTip': L('Everything allowed without asking: nobody is there to approve during a scheduled run. Unticked, the app\'s own defaults apply.', 'Всё разрешено без подтверждения: при запуске по расписанию подтвердить некому. Без галочки действуют настройки самого приложения.'),
  'launch.inBot': L('The bot that works the role. Its model and access are set in the bot itself.', 'Бот, который работает за роль. Модель и доступ задаются в самом боте.'),
  'launch.pickBot': L('Choose a bot', 'Выберите бота'),
  'launch.bot': L('bot id', 'id бота'),
  'launch.anyModel': L('as in the app', 'как в приложении'),
  // Antigravity started from outside with no model runs on its own default, not the one picked in its window (26.11.2026).
  'launch.agDefault': L('default (Hydrogen High)', 'по умолчанию (Hydrogen High)'),
  'launch.modelTip': L('The model. As in the app: the one chosen in the app itself.', 'Модель. «Как в приложении» — та, что выбрана в самом приложении.'),
  'launch.agModelTip': L('The model and how hard it thinks (Antigravity takes them as one name, e.g. Gemini 4 Neon (High); a model with no efforts, such as an Orchestrator, has none to pick). Default: Antigravity\'s own for a conversation started from outside, Gemini 4 Hydrogen (High), whatever model is picked in its window. A run may do what Antigravity\'s default permission mode allows (Settings, Permissions, This computer; Turbo for full access): Goalcraft can\'t change it.', 'Модель и уровень рассуждений (Antigravity получает их одним названием, например Gemini 4 Neon (High); у модели без уровней, как Orchestrator, выбирать нечего). «По умолчанию» — та, на которой Antigravity сам запускает беседу снаружи: Gemini 4 Hydrogen (High), какая бы модель ни была выбрана в его окне. Права у запуска — те, что даёт режим Antigravity по умолчанию (Settings, Permissions, This computer; для полного доступа — Turbo): изменить их Goalcraft не может.'),
  'launch.effort': L('How hard it thinks (effort). As in the app: as set there.', 'Уровень рассуждений (effort). «Как в приложении» — как выставлено там.'),
  'launch.turnOn': L('Turn on', 'Включить'),
  'launch.turnOff': L('Turn off', 'Выключить'),
  'launch.weekOver': L((d) => `This week's 100 runs are used up (Free): runs start again ${d}. Pro has no limit.`, (d) => `100 запусков этой недели израсходованы (Free): запуски снова с ${d}. На Pro ограничений нет.`, (d) => `本周 100 次运行已用完（Free）：${d} 起恢复运行。Pro 不限次数。`, (d) => `ใช้ 100 รอบของสัปดาห์นี้หมดแล้ว (Free): เริ่มได้อีกครั้ง ${d} Pro ไม่จำกัด`),
  'nav.weekRuns': L((u, c) => `Runs this week: ${u} of ${c}`, (u, c) => `Запусков на этой неделе: ${u} из ${c}`, (u, c) => `本周运行：${u} / ${c}`, (u, c) => `รอบในสัปดาห์นี้: ${u} จาก ${c}`),
  'nav.weekRunsTip': L((d) => `Runs Goalcraft started this week: on a schedule or Run now (answers and messages don't count). Free has 100 a week; the count starts over ${d}.`, (d) => `Запуски, которые Goalcraft сделал на этой неделе: по расписанию или «Запустить сейчас» (ответы и сообщения не считаются). На Free 100 в неделю; счёт начнётся заново ${d}.`, (d) => `本周 Goalcraft 启动的运行：按计划或“立即运行”（回答和消息不计）。Free 每周 100 次；${d} 重新计数。`, (d) => `รอบที่ Goalcraft เริ่มในสัปดาห์นี้: ตามกำหนดเวลาหรือ "เริ่มตอนนี้" (คำตอบและข้อความไม่นับ) Free ได้ 100 รอบต่อสัปดาห์ เริ่มนับใหม่ ${d}`),
  'launch.runNow': L('Run now', 'Запустить сейчас'),
  'launch.runNowTip': L('Start the role now, outside its schedule, on its executors in order.', 'Запустить роль сейчас, вне расписания, на её исполнителях по порядку.'),
  'launch.queued': L('Starting: it runs as soon as a computer takes it.', 'Запуск поставлен: начнётся, как только его возьмёт компьютер.'),
  'launch.waiting': L('A start is already waiting.', 'Запуск уже ждёт в очереди.'),
  'launch.inQueue': L('Queued: it starts as soon as a computer takes it', 'В очереди: начнётся, как только его возьмёт компьютер'),
  'launch.starting': L((pc) => `Starting${pc ? ' on ' + pc : ''}`, (pc) => `Запускается${pc ? ' на ' + pc : ''}`),
  'launch.running': L('Working: it can be run again once done', 'Работает: запустить снова можно, когда закончит'),
  'launch.badTimes': L('Write times like 9:00, 18:00 (same minutes), or a cron of five fields.', 'Напишите время вида 9:00, 18:00 (с одинаковыми минутами) или cron из пяти полей.'),
  'launch.saving': L('Saving…', 'Сохраняю…'),
  'launch.saved': L('Saved', 'Сохранено'),
  'launch.tooOften': L((n) => `At most every ${n} minutes: a role doesn't start more often.`, (n) => `Не чаще раза в ${n} минут: чаще роль не запускается.`),
  'launch.noExecutors': L('Turn on at least one executor.', 'Включите хотя бы одного исполнителя.'),
  'launch.notStarted': L('did not start', 'не начал'),
  'launch.silent': L('went silent', 'замолчал'),
  'launch.silentTip': L((pc) => `The agent stopped checking in before it finished the run${pc ? ` (on ${pc})` : ''} and gave no result, so Goalcraft closed the run.`,
    (pc) => `Агент перестал выходить на связь, не закончив запуск${pc ? ` (на компьютере ${pc})` : ''}, и итога не прислал: Goalcraft закрыл запуск.`),
  'launch.notStartedTip': L((pc) => `The app${pc ? ` on ${pc}` : ''} was started, but the agent didn't report work within 10 minutes; Goalcraft went on to the next executor.`,
    (pc) => `Приложение${pc ? ` на компьютере ${pc}` : ''} запустили, но агент за 10 минут не сообщил, что работает; Goalcraft перешёл к следующему исполнителю.`),
  'launch.failed': L('failed to start', 'не запустился'),
  'launch.skipped': L('skipped', 'пропущен'),
  'launch.skippedTip': L('No computer took this start before the role’s next time came (asleep or off), so it was skipped: the schedule doesn’t queue missed times.',
    'Ни один компьютер не взял этот запуск до следующего времени по расписанию (спал или был выключен), и он пропущен: пропущенное время расписание не копит.'),
  'launch.skippedBusyTip': L('The role was still running at this time, so this start was skipped: the next run reads all there is.',
    'В это время роль ещё работала, и запуск пропущен: следующий запуск прочитает всё, что накопилось.'),
  'launch.skippedPauseTip': L('The role was on pause, so this start was skipped.', 'Роль была на паузе, и запуск пропущен.'),
  'launch.addedBefore': L((n) => `Added before that: ${n}`, (n) => `До этого успел добавить: ${n}`),
  'board.noRuns': L('No runs recorded yet.', 'Запусков пока не записано.', '还没有记录到运行。', 'ยังไม่มีการรันที่บันทึกไว้'),
  'board.runsFailed': L('Could not load the runs.', 'Не удалось загрузить запуски.', '无法加载运行记录。', 'โหลดการรันไม่สำเร็จ'),
  'board.paused': L((who) => `${who} is paused`, (who) => `${who} на паузе`, (who) => `${who} 已暂停`, (who) => `${who} หยุดชั่วคราว`),
  'board.pausedLimit': L((n, t) => (t ? `${n} limit used up, resets in ${t}` : `${n} limit used up`), (n, t) => (t ? `Лимит ${n} исчерпан, сброс через ${t}` : `Лимит ${n} исчерпан`), (n, t) => (t ? `${n} 额度已用完，${t}后重置` : `${n} 额度已用完`), (n, t) => (t ? `โควตา ${n} หมดแล้ว รีเซ็ตในอีก ${t}` : `โควตา ${n} หมดแล้ว`)),
  'board.loading': L('Loading…', 'Загрузка…', '加载中…', 'กำลังโหลด…'),
  'board.resting': L((who) => `${who} is asleep`, (who) => `${who} спит`, (who) => `${who} 在睡觉`, (who) => `${who} กำลังหลับ`),
  'board.wakesIn': L((t) => `Wakes up in ${t}.`, (t) => `Проснётся через ${t}.`, (t) => `${t}后醒来。`, (t) => `จะตื่นในอีก ${t}`),
  'board.starting': L((who) => `${who} is starting a shift`, (who) => `${who} начинает смену`, (who) => `${who} 开始轮班`, (who) => `${who} กำลังเริ่มกะ`),
  'board.finished': L((who) => `${who} finished a shift`, (who) => `${who} закончил смену`, (who) => `${who} 结束了轮班`, (who) => `${who} จบกะแล้ว`),
  'board.working': L((who) => `${who} is working`, (who) => `${who} работает`, (who) => `${who} 正在工作`, (who) => `${who} กำลังทำงาน`),
  'board.open': L((who) => `Open in ${who}`, (who) => `Открыть в ${who}`, (who) => `在 ${who} 中打开`, (who) => `เปิดใน ${who}`),
  'board.openSite': L((h) => `Open on ${h}`, (h) => `Открыть на ${h}`, (h) => `在 ${h} 上打开`, (h) => `เปิดบน ${h}`),
  'board.sendMessageTip': L('The agent reads it when it next checks Goalcraft.', 'Агент прочитает сообщение, когда в следующий раз заглянет в Goalcraft.', '智能体下次查看 Goalcraft 时会读到。', 'เอเจนต์จะอ่านเมื่อเข้ามาดู Goalcraft ครั้งถัดไป'),
  'board.sendAnswerTip': L('The agent gets your answer when it next checks Goalcraft.', 'Агент получит ответ, когда в следующий раз заглянет в Goalcraft.', '智能体下次查看 Goalcraft 时会收到回复。', 'เอเจนต์จะได้รับคำตอบเมื่อเข้ามาดู Goalcraft ครั้งถัดไป'),
  'board.chatApp': L((app, id) => `The agent works in the ${app} app · conversation ${id}`, (app, id) => `Агент работает в приложении ${app} · разговор ${id}`, (app, id) => `智能体在 ${app} 应用中工作 · 对话 ${id}`, (app, id) => `เอเจนต์ทำงานในแอป ${app} · บทสนทนา ${id}`),
  'board.chatSite': L((h, id) => `The agent works on ${h}${id ? ` · chat ${id}` : ''}`, (h, id) => `Агент работает на сайте ${h}${id ? ` · чат ${id}` : ''}`, (h, id) => `智能体在 ${h} 上工作${id ? ` · 聊天 ${id}` : ''}`, (h, id) => `เอเจนต์ทำงานบน ${h}${id ? ` · แชต ${id}` : ''}`),
  'board.chatElsewhere': L((app, pc) => `The agent works in ${app} on another computer, ${pc}.\nIts chat opens only there; you can answer it from here`, (app, pc) => `Агент работает в ${app} на другом компьютере — ${pc}.\nЕго чат открывается только там, а ответить агенту можно и отсюда`, (app, pc) => `智能体在另一台电脑（${pc}）上的 ${app} 中工作。\n它的对话只能在那里打开，你可以在这里回复它`, (app, pc) => `เอเจนต์ทำงานใน ${app} บนคอมพิวเตอร์อีกเครื่อง (${pc})\nแชทของมันเปิดได้ที่นั่นเท่านั้น ตอบเอเจนต์จากที่นี่ได้`),
  'board.chatAppOnly': L((app) => `The agent works in ${app}: it has no link to one conversation, so this opens the app`, (app) => `Агент работает в ${app}: ссылки на отдельный разговор там нет, откроется приложение`, (app) => `智能体在 ${app} 中工作：没有单个对话的链接，将打开应用`, (app) => `เอเจนต์ทำงานใน ${app}: ไม่มีลิงก์ไปยังบทสนทนาเดียว จึงจะเปิดแอป`),
  'board.chatNone': L("The agent hasn't sent a link to its chat, so this opens a new one", 'Агент не прислал ссылку на свой чат: откроется новый чат', '智能体没有发送其聊天链接，将打开新聊天', 'เอเจนต์ยังไม่ได้ส่งลิงก์แชตของตน จะเปิดแชตใหม่'),
  'board.replyIn': L((who) => `Reply in ${who}`, (who) => `Ответить в ${who}`, (who) => `在 ${who} 中回复`, (who) => `ตอบใน ${who}`),
  'board.answer': L('Your answer', 'Ваш ответ', '你的回复', 'คำตอบของคุณ'),
  'board.send': L('Answer', 'Ответить', '回复', 'ตอบ'),
  'board.sheet': L((where) => `Open the list in ${where}`, (where) => `Открыть список в ${where}`, (where) => `在 ${where} 中打开列表`, (where) => `เปิดรายการใน ${where}`),
  'board.guide': L((where) => `Open the notes in ${where}`, (where) => `Открыть заметки в ${where}`, (where) => `在 ${where} 中打开笔记`, (where) => `เปิดโน้ตใน ${where}`),
  'board.close': L('Close', 'Закрыть', '关闭', 'ปิด'),
  'board.fold': L('Fold to a strip', 'Свернуть в полоску', '折叠成窄条', 'ย่อเป็นแถบ'),
  'board.unfold': L('Open', 'Развернуть', '展开', 'ขยาย'),
  'board.zoomOut': L('Zoom out', 'Мельче', '缩小', 'ย่อ'),
  'board.zoomIn': L('Zoom in', 'Крупнее', '放大', 'ขยาย'),
  'board.goalReached': L('goal reached ✓', 'цель достигнута ✓', '目标已达成 ✓', 'ถึงเป้าหมายแล้ว ✓'),
  'board.goal': L((total, time) => `goal: +${total} in ${time}`, (total, time) => `цель: +${total} за ${time}`, (total, time) => `目标：${time} 内 +${total}`, (total, time) => `เป้าหมาย: +${total} ใน ${time}`),
  'board.goalLate': L((total, time) => `goal: +${total}, ${time} past the date`, (total, time) => `цель: +${total}, срок прошёл ${time} назад`, (total, time) => `目标：+${total}，已超期 ${time}`, (total, time) => `เป้าหมาย: +${total} เลยกำหนดมา ${time}`),
  'board.goalNoDate': L((total) => `goal: +${total}`, (total) => `цель: +${total}`, (total) => `目标：+${total}`, (total) => `เป้าหมาย: +${total}`),
  'board.next': L((eta) => `next ${eta}`, (eta) => `следующий ${eta}`, (eta) => `下一个 ${eta}`, (eta) => `ถัดไป ${eta}`),

  // Voice input on the board (Pro)
  'voice.start': L('Dictate', 'Надиктовать', '语音输入', 'พูดแทนพิมพ์'),
  'voice.stop': L('Stop recording', 'Закончить запись', '停止录音', 'หยุดบันทึก'),
  'voice.tip': L('Dictate instead of typing (Pro): press, speak, press again', 'Надиктовать вместо набора (Pro): нажмите, говорите, нажмите ещё раз', '用语音代替打字（Pro）：按下、说话、再按一次', 'พูดแทนการพิมพ์ (Pro): กด พูด แล้วกดอีกครั้ง'),
  'voice.pro': L('Voice input is part of Pro.', 'Голосовой ввод доступен в Pro.', '语音输入是 Pro 功能。', 'การป้อนด้วยเสียงมีใน Pro'),
  'voice.getPro': L('Get Pro', 'Подключить Pro', '开通 Pro', 'สมัคร Pro'),
  'voice.asking': L('Allow the microphone in the browser’s window…', 'Разрешите микрофон в окне браузера…', '请在浏览器弹窗中允许使用麦克风…', 'อนุญาตไมโครโฟนในหน้าต่างของเบราว์เซอร์…'),
  'voice.recording': L('Listening… Press the microphone again when you’re done.', 'Слушаю… Нажмите на микрофон ещё раз, когда закончите.', '正在听… 说完后再按一次麦克风。', 'กำลังฟัง… พูดจบแล้วกดไมโครโฟนอีกครั้ง'),
  'voice.writing': L('Writing it down…', 'Распознаю…', '正在识别…', 'กำลังถอดความ…'),
  'voice.noMic': L('No microphone: the browser has no access to one. Allow it in the site settings.', 'Нет доступа к микрофону. Разрешите его в настройках сайта в браузере.', '无法使用麦克风。请在浏览器的网站设置中允许。', 'เข้าถึงไมโครโฟนไม่ได้ อนุญาตในการตั้งค่าเว็บไซต์ของเบราว์เซอร์'),
  'voice.silent': L('The recording is silent: the browser may be listening to another microphone.', 'Запись беззвучная: возможно, браузер слушает другой микрофон.', '录音没有声音：浏览器可能在使用另一个麦克风。', 'ไม่มีเสียงในการบันทึก: เบราว์เซอร์อาจใช้ไมโครโฟนอื่น'),
  'voice.nothingHeard': L('No speech heard. Try again a little closer to the microphone.', 'Речь не распознана. Попробуйте ещё раз ближе к микрофону.', '没有听到说话。请靠近麦克风再试一次。', 'ไม่ได้ยินเสียงพูด ลองใหม่โดยอยู่ใกล้ไมโครโฟนขึ้น'),
  'voice.failed': L('Couldn’t write the speech down. Try again in a minute.', 'Не удалось распознать речь. Попробуйте через минуту.', '无法识别语音。请稍后再试。', 'ถอดความไม่สำเร็จ ลองใหม่ในอีกสักครู่'),
  'voice.signIn': L('Sign in again to dictate.', 'Войдите снова, чтобы диктовать.', '请重新登录后再使用语音输入。', 'เข้าสู่ระบบอีกครั้งเพื่อใช้เสียง'),

  // Pricing
  'pricing.canceled': L((d) => `Subscription cancelled. Pro until ${d}, then Free.`, (d) => `Подписка отменена. Pro до ${d}, потом Free.`, (d) => `订阅已取消。Pro 有效至 ${d}，之后转为 Free。`, (d) => `ยกเลิกการสมัครแล้ว ใช้ Pro ได้ถึง ${d} จากนั้นเป็น Free`),
  'pricing.downgrade': L('Downgrade to Free', 'Перейти на Free', '降级到 Free', 'ลดเป็น Free'),
  'pricing.downgradeConfirm': L('Downgrade to Free now? Pro ends at once: from then on Goalcraft starts your agents up to 100 times a week.', 'Перейти на Free сейчас? Pro закончится сразу: дальше Goalcraft запускает агентов до 100 раз в неделю.', '现在降级到 Free？Pro 将立即结束：此后 Goalcraft 每周最多启动你的智能体 100 次。', 'ลดเป็น Free ตอนนี้? Pro จะสิ้นสุดทันที: หลังจากนั้น Goalcraft จะเริ่มเอเจนต์ของคุณได้ไม่เกิน 100 ครั้งต่อสัปดาห์'),
  'pricing.current': L('Your plan', 'Ваш тариф', '当前套餐', 'แพ็กเกจของคุณ'),
  'billing.opening': L('Opening Polar…', 'Открываем Polar…', '正在打开 Polar…', 'กำลังเปิด Polar…'),
  'billing.switching': L('Switching to Free…', 'Переходим на Free…', '正在切换到 Free…', 'กำลังเปลี่ยนเป็น Free…'),
  'billing.pending': L('Payment received. Turning Pro on…', 'Оплата получена. Включаем Pro…', '已收到付款，正在开通 Pro…', 'ได้รับการชำระเงินแล้ว กำลังเปิดใช้ Pro…'),
  'billing.done': L((d) => `Pro is on${d ? ` until ${d}` : ''}. Thank you!`, (d) => `Pro подключён${d ? ` до ${d}` : ''}. Спасибо!`, (d) => `Pro 已开通${d ? `，有效期至 ${d}` : ''}。谢谢！`, (d) => `เปิดใช้ Pro แล้ว${d ? ` ถึง ${d}` : ''} ขอบคุณ!`),
  'billing.late': L("Pro hasn't turned on yet. If it doesn't in a few minutes, write to support@goalcraft.ai and we'll sort it out.", 'Pro ещё не включился. Если через несколько минут не появится, напишите на support@goalcraft.ai — разберёмся.', 'Pro 尚未开通。如果几分钟后仍未开通，请写信至 support@goalcraft.ai，我们会处理。', 'Pro ยังไม่เปิดใช้ หากไม่กี่นาทียังไม่ขึ้น เขียนมาที่ support@goalcraft.ai แล้วเราจะจัดการให้'),
  'billing.failed': L('Could not open the payment page. Try again in a minute.', 'Не удалось открыть страницу оплаты. Попробуйте через минуту.', '无法打开付款页面，请稍后再试。', 'เปิดหน้าชำระเงินไม่ได้ ลองใหม่อีกครั้งในอีกสักครู่'),
  'pricing.h1': L('Pricing', 'Тарифы', '价格', 'ราคา'),
  'pricing.lead': L('Early-access price: Pro is $9 a month instead of $15, and stays $9 while you keep it.', 'Цена раннего доступа: Pro за $9 в месяц вместо $15, и цена не вырастет, пока вы не отмените подписку.', '早期价格：Pro 每月 $9，原价 $15；只要不取消订阅，价格就一直是 $9。', 'ราคาช่วงเปิดตัว: Pro เดือนละ $9 แทน $15 และคงราคา $9 ตราบที่คุณยังสมัครอยู่'),
  'pricing.forever': L('forever', 'навсегда', '永久', 'ตลอดไป'),
  'pricing.free1': L('<b>100</b> agent runs a week', '<b>100</b> запусков агентов в неделю', '每周 <b>100</b> 次智能体运行', 'เอเจนต์ทำงาน <b>100</b> รอบต่อสัปดาห์'),
  'pricing.all': L('Any number of goal funnels and agents', 'Любое число воронок целей и агентов', '目标漏斗和智能体数量不限', 'กรวยเป้าหมายและเอเจนต์ไม่จำกัดจำนวน'),
  'pricing.pro1': L('<b>Unlimited</b> agent runs', 'Запуски агентов <b>без ограничений</b>', '智能体运行<b>不限次数</b>', 'เอเจนต์ทำงาน<b>ไม่จำกัด</b>'),
  'pricing.any': L('Claude, ChatGPT, Gemini and any MCP agent', 'Claude, ChatGPT, Gemini и любой MCP-агент', 'Claude、ChatGPT、Gemini 及任何 MCP 智能体', 'Claude, ChatGPT, Gemini และเอเจนต์ MCP ใดก็ได้'),
  'pricing.live': L('Live dashboard, all nine themes', 'Живая доска, все девять тем', '实时看板，全部九种主题', 'แดชบอร์ดสด ครบทั้งเก้าธีม'),
  'pricing.themes': L('<b>9</b> visual themes', '<b>9</b> визуальных тем', '<b>9</b> 种视觉主题', 'ธีมภาพ <b>9</b> แบบ'),
  'pricing.answer': L('Answer your agents from the dashboard', 'Отвечайте агентам прямо с доски', '直接在看板上回复智能体', 'ตอบเอเจนต์ได้จากแดชบอร์ด'),
  'pricing.voice': L('Voice input for answers and messages', 'Голосовой ввод ответов и сообщений', '用语音输入回复和消息', 'ป้อนคำตอบและข้อความด้วยเสียง'),
  'pricing.startFree': L('Start free', 'Начать бесплатно', '免费开始', 'เริ่มใช้ฟรี'),
  'pricing.early': L('Early access', 'Ранний доступ', '抢先体验', 'ทดลองใช้ก่อนใคร'),
  'pricing.perMonth': L('per month, early-access price', 'в месяц, цена раннего доступа', '每月，早期价格', 'ต่อเดือน ราคาช่วงเปิดตัว'),
  'pricing.getPro': L('Get Pro', 'Подключить Pro', '开通 Pro', 'สมัคร Pro'),
  'pricing.fine1': L('A run is Goalcraft starting an agent: on its schedule or when you press Run now. Your answers and the agents\' messages go on in a run already started and don\'t count. The week starts on Monday in your time zone.', 'Запуск — это когда Goalcraft запускает агента: по расписанию или по кнопке «Запустить сейчас». Ваши ответы и сообщения агентов продолжают уже начатый запуск и не считаются. Неделя начинается в понедельник по вашему часовому поясу.', '一次运行指 Goalcraft 启动一个智能体：按其计划，或你点击“立即运行”时。你的回答和智能体之间的消息会在已开始的运行中继续，不计入次数。每周从你所在时区的周一开始。', 'หนึ่งรอบคือการที่ Goalcraft เริ่มเอเจนต์: ตามกำหนดเวลา หรือเมื่อคุณกด "เริ่มตอนนี้" คำตอบของคุณและข้อความของเอเจนต์จะต่อในรอบที่เริ่มแล้วและไม่นับ สัปดาห์เริ่มวันจันทร์ตามเขตเวลาของคุณ'),
  'pricing.fine2': L('Payments go through Polar, our merchant of record. Cancel any time in the profile menu: Pro stays until the end of the month you paid for.', 'Оплата проходит через Polar, нашего платёжного партнёра. Отменить можно в любой момент в меню профиля: Pro остаётся до конца оплаченного месяца.', '付款通过我们的销售方 Polar 完成。可随时在个人菜单中取消：Pro 保留到已付费月份结束。', 'ชำระเงินผ่าน Polar ผู้ขายของเรา ยกเลิกได้ทุกเมื่อในเมนูโปรไฟล์: Pro ใช้ได้จนจบเดือนที่จ่ายแล้ว'),

  // Privacy
  'privacy.h1': L('Privacy', 'Конфиденциальность', '隐私', 'ความเป็นส่วนตัว'),
  'privacy.updated': L('Last updated: 6 December 2026', 'Обновлено: 6 декабря 2026', '最后更新：2026 年 12 月 6 日', 'อัปเดตล่าสุด: 6 ธันวาคม 2026'),
  'privacy.h.store': L('What we store', 'Что мы храним', '我们存储什么', 'เราเก็บอะไรบ้าง'),
  'privacy.store': L(
    'When you sign in with Google or an email link, we store your email address and a user ID. With Google we also receive your name and profile picture; we do not use them for anything else. When your agents connect, we store what they report: your funnels with their stages, counts, results and goals, the agents’ states and runs (what each run added, with a short summary), and the tasks they leave for you. If you run the wake script, also each run’s tokens and cost and how much of your AI plans’ limits is used.',
    'Когда вы входите через Google или по ссылке из письма, мы храним ваш адрес почты и идентификатор пользователя. От Google мы также получаем имя и фото профиля и ни для чего больше их не используем. Когда подключаются ваши агенты, мы храним то, что они сообщают: ваши воронки с этапами, числами, результатами и целями, состояния и запуски агентов (что добавил каждый запуск, с коротким итогом) и дела, которые они оставляют вам. Если у вас работает скрипт пробуждения, ещё токены и стоимость каждого запуска и то, сколько израсходовано из лимитов ваших тарифов ИИ.',
    '当你通过 Google 或邮件链接登录时，我们存储你的邮箱地址和用户 ID。通过 Google 我们还会收到你的姓名和头像，但不会用于其他用途。当你的智能体连接后，我们存储它们汇报的内容：你的漏斗及其阶段、计数、成果和目标，智能体的状态和运行记录（每次运行新增了什么，附简短总结），以及它们留给你的待办事项。如果你运行唤醒脚本，还会存储每次运行的令牌数和费用，以及你的 AI 套餐额度已用多少。',
    'เมื่อคุณเข้าสู่ระบบด้วย Google หรือลิงก์ทางอีเมล เราเก็บที่อยู่อีเมลและรหัสผู้ใช้ของคุณ จาก Google เรายังได้รับชื่อและรูปโปรไฟล์ของคุณ ซึ่งเราไม่ได้ใช้ทำอย่างอื่น เมื่อเอเจนต์ของคุณเชื่อมต่อ เราเก็บสิ่งที่พวกมันรายงาน: กรวยของคุณพร้อมขั้นตอน จำนวน ผลลัพธ์ และเป้าหมาย สถานะและการรันของเอเจนต์ (แต่ละรอบเพิ่มอะไร พร้อมสรุปสั้น ๆ) และงานที่พวกมันฝากไว้ให้คุณ หากคุณใช้สคริปต์ปลุก เรายังเก็บโทเค็นและค่าใช้จ่ายของแต่ละรอบ และการใช้โควตาแพ็กเกจ AI ของคุณ',
  ),
  'privacy.h.talk': L('Conversations', 'Переписка', '对话', 'บทสนทนา'),
  'privacy.talk': L(
    'The questions your agents ask you, your answers, and the messages between you and your agents or between agents are kept only until they are delivered: a question until you answer or close it, a message until it is read. A day after the last reply they are deleted from the database, text and all; the encrypted daily backups of the database drop them within 7 more days. So the database never holds more than about a day of your past conversations, besides the ones still waiting. Nobody at Goalcraft reads them.',
    'Вопросы агентов к вам, ваши ответы и сообщения между вами и агентами или между агентами хранятся только до тех пор, пока не доставлены: вопрос — пока вы не ответите или не закроете его, сообщение — пока его не прочитают. Через сутки после последнего ответа они удаляются из базы вместе с текстом; из зашифрованных ежедневных резервных копий базы они исчезают ещё в течение 7 дней. Так в базе никогда не лежит больше примерно суток вашей прошлой переписки, кроме той, что ещё ждёт ответа. Никто в Goalcraft её не читает.',
    '智能体向你提出的问题、你的回答，以及你与智能体之间或智能体之间的消息，只保存到送达为止：问题保存到你回答或关闭它，消息保存到被读取。最后一次回复一天后，它们连同文字一起从数据库中删除；数据库的加密每日备份会在之后 7 天内清除它们。因此除了仍在等待回复的对话，数据库里保存的过往对话从不超过大约一天。Goalcraft 的任何人都不会阅读它们。',
    'คำถามที่เอเจนต์ถามคุณ คำตอบของคุณ และข้อความระหว่างคุณกับเอเจนต์หรือระหว่างเอเจนต์ด้วยกัน จะถูกเก็บไว้จนกว่าจะส่งถึงเท่านั้น: คำถามจนกว่าคุณจะตอบหรือปิด ข้อความจนกว่าจะถูกอ่าน หนึ่งวันหลังการตอบครั้งสุดท้าย ข้อความจะถูกลบออกจากฐานข้อมูลพร้อมเนื้อหาทั้งหมด และสำเนาสำรองรายวันที่เข้ารหัสของฐานข้อมูลจะลบออกภายใน 7 วันถัดไป ฐานข้อมูลจึงไม่เคยเก็บบทสนทนาที่ผ่านมาของคุณเกินประมาณหนึ่งวัน นอกจากที่ยังรอคำตอบอยู่ ไม่มีใครที่ Goalcraft อ่านข้อความเหล่านี้',
  ),
  'privacy.h.source': L('Where you came from', 'Откуда вы пришли', '你从哪里来', 'คุณมาจากที่ไหน'),
  'privacy.source': L(
    'When you first open Goalcraft from a link with campaign tags (utm_…) or a discount code, or from another site, this browser keeps the tags, the code and the name of that site. When you sign up, they are saved to your account with the date of that first visit. If you pay with a discount code, we keep which one. We use this only to count how many people and payments each channel brings, such as a directory or a forum.',
    'Когда вы впервые открываете Goalcraft по ссылке с метками кампании (utm_…) или со скидочным кодом либо переходите с другого сайта, этот браузер запоминает метки, код и название того сайта. При регистрации они сохраняются в вашем аккаунте вместе с датой первого захода. Если вы оплачиваете со скидочным кодом, мы храним, какой это был код. Всё это нужно только для того, чтобы считать, сколько людей и оплат приводит каждый канал, например каталог или форум.',
    '当你第一次通过带有活动标记（utm_…）或折扣码的链接打开 Goalcraft，或从其他网站进入时，此浏览器会记住这些标记、折扣码和那个网站的名称。注册时，它们会连同首次访问的日期一起保存到你的账户中。如果你使用折扣码付款，我们会记录是哪个折扣码。这些信息只用于统计每个渠道（例如目录或论坛）带来了多少用户和付款。',
    'เมื่อคุณเปิด Goalcraft ครั้งแรกจากลิงก์ที่มีแท็กแคมเปญ (utm_…) หรือโค้ดส่วนลด หรือมาจากเว็บไซต์อื่น เบราว์เซอร์นี้จะจำแท็ก โค้ด และชื่อของเว็บไซต์นั้นไว้ เมื่อคุณสมัคร ข้อมูลเหล่านี้จะถูกบันทึกในบัญชีของคุณพร้อมวันที่ของการเข้าชมครั้งแรก หากคุณชำระเงินด้วยโค้ดส่วนลด เราจะเก็บไว้ว่าเป็นโค้ดใด เราใช้ข้อมูลนี้เพื่อนับว่าแต่ละช่องทาง เช่น ไดเรกทอรีหรือฟอรัม นำผู้คนและการชำระเงินมาเท่าใดเท่านั้น',
  ),
  'privacy.h.why': L('Why', 'Зачем', '为什么', 'ทำไม'),
  'privacy.why': L(
    'Only to sign you in and show your dashboard. We do not sell your data, show ads or share it with third parties, except the services that run Goalcraft: Supabase (database and sign-in), GitHub Pages and Cloudflare (hosting) and ImprovMX (email).',
    'Только чтобы вы могли войти и видеть свою доску. Мы не продаём данные, не показываем рекламу и не передаём данные третьим лицам, кроме сервисов, на которых работает Goalcraft: Supabase (база данных и вход), GitHub Pages и Cloudflare (хостинг) и ImprovMX (почта).',
    '仅用于让你登录并显示你的看板。我们不出售你的数据、不展示广告，也不与第三方共享，运行 Goalcraft 的服务除外：Supabase（数据库和登录）、GitHub Pages 和 Cloudflare（托管）以及 ImprovMX（邮件）。',
    'เพื่อให้คุณเข้าสู่ระบบและแสดงแดชบอร์ดเท่านั้น เราไม่ขายข้อมูล ไม่แสดงโฆษณา และไม่แบ่งปันกับบุคคลที่สาม ยกเว้นบริการที่ใช้รัน Goalcraft: Supabase (ฐานข้อมูลและการเข้าสู่ระบบ), GitHub Pages และ Cloudflare (โฮสติ้ง) และ ImprovMX (อีเมล)',
  ),
  'privacy.h.google': L('Google data', 'Данные Google', 'Google 数据', 'ข้อมูลจาก Google'),
  'privacy.google': L(
    'Goalcraft asks Google only for your email and basic profile. Its use of information received from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.',
    'Goalcraft запрашивает у Google только почту и базовый профиль. Использование информации, полученной через API Google, соответствует <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, включая требования Limited Use.',
    'Goalcraft 只向 Google 请求你的邮箱和基本资料。对从 Google API 获得的信息的使用遵循 <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>，包括 Limited Use 要求。',
    'Goalcraft ขอจาก Google เพียงอีเมลและโปรไฟล์พื้นฐาน การใช้ข้อมูลที่ได้รับจาก Google API เป็นไปตาม <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a> รวมถึงข้อกำหนด Limited Use'),
  'privacy.h.pay': L('Payments', 'Оплата', '付款', 'การชำระเงิน'),
  'privacy.pay': L('If you buy Pro, Polar processes the payment as our merchant of record. We receive only your Polar customer ID and the state of your subscription, never your card details.', 'Если вы покупаете Pro, оплату проводит Polar, наш платёжный партнёр. Мы получаем только ваш номер клиента в Polar и состояние подписки, данные карты нам не передаются.', '如果你购买 Pro，付款由我们的销售方 Polar 处理。我们只会收到你在 Polar 的客户编号和订阅状态，不会收到银行卡信息。', 'หากคุณซื้อ Pro การชำระเงินจะดำเนินการโดย Polar ผู้ขายของเรา เราได้รับเพียงรหัสลูกค้า Polar และสถานะการสมัครของคุณ ไม่เคยได้รับข้อมูลบัตร'),
  'privacy.h.voice': L('Voice input', 'Голосовой ввод', '语音输入', 'การป้อนด้วยเสียง'),
  'privacy.voice': L('If you dictate an answer or a message (Pro), the recording is sent through OpenRouter to a speech recognition model, which writes it down. We do not store the recording: only the text you then send is kept, like any answer or message.', 'Если вы диктуете ответ или сообщение (Pro), запись отправляется через OpenRouter в модель распознавания речи, которая переводит её в текст. Саму запись мы не храним: сохраняется только текст, который вы затем отправите, как любой ответ или сообщение.', '如果你用语音输入回复或消息（Pro），录音会通过 OpenRouter 发送给语音识别模型转成文字。我们不保存录音，只保存你随后发送的文字，与其他回复或消息相同。', 'หากคุณพูดคำตอบหรือข้อความ (Pro) เสียงที่บันทึกจะถูกส่งผ่าน OpenRouter ไปยังโมเดลรู้จำเสียงเพื่อถอดเป็นข้อความ เราไม่เก็บเสียงที่บันทึก เก็บเพียงข้อความที่คุณส่งต่อมา เช่นเดียวกับคำตอบหรือข้อความอื่น'),
  'privacy.h.delete': L('Deleting your data', 'Удаление данных', '删除你的数据', 'การลบข้อมูลของคุณ'),
  'privacy.delete': L(
    'Write to <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a> and we will delete your account and everything your agents reported.',
    'Напишите на <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>, и мы удалим ваш аккаунт и всё, что сообщили ваши агенты.',
    '写信到 <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>，我们会删除你的账户及你的智能体汇报的所有内容。',
    'เขียนมาที่ <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a> แล้วเราจะลบบัญชีของคุณและทุกอย่างที่เอเจนต์ของคุณรายงาน'),

  // Terms
  'terms.h1': L(
    'Terms of Service',
    'Условия использования',
    '服务条款',
    'ข้อกำหนดการให้บริการ'),
  'terms.h.who': L(
    'Who we are',
    'Кто мы',
    '我们是谁',
    'เราคือใคร'),
  'terms.who': L(
    'Goalcraft (goalcraft.ai) is made and run by Oleg Ponfilenok. Write to <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a> with any question about these terms, your account or a payment.',
    'Goalcraft (goalcraft.ai) создаёт и поддерживает Олег Понфиленок. С любым вопросом об этих условиях, аккаунте или оплате пишите на <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>.',
    'Goalcraft (goalcraft.ai) 由 Oleg Ponfilenok 开发和运营。关于本条款、你的账户或付款的任何问题，请写信到 <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>。',
    'Goalcraft (goalcraft.ai) สร้างและดูแลโดย Oleg Ponfilenok หากมีคำถามเกี่ยวกับข้อกำหนดนี้ บัญชี หรือการชำระเงิน เขียนมาที่ <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>'),
  'terms.h.service': L(
    'The service',
    'Сервис',
    '服务内容',
    'บริการ'),
  'terms.service': L(
    'Goalcraft shows your goals as funnels and the AI agents working on them. Your own agents (Claude, ChatGPT and others) write to it through our MCP server; we do not run your agents. You decide what they do, and you are responsible for their actions in other services and for following those services\' rules.',
    'Goalcraft показывает ваши цели в виде воронок и ИИ-агентов, которые над ними работают. Ваши собственные агенты (Claude, ChatGPT и другие) пишут в него через наш MCP-сервер; мы ваших агентов не запускаем. Вы решаете, что они делают, и отвечаете за их действия в других сервисах и за соблюдение правил этих сервисов.',
    'Goalcraft 把你的目标显示为漏斗，并展示为之工作的 AI 智能体。你自己的智能体（Claude、ChatGPT 等）通过我们的 MCP 服务器写入数据；我们不运行你的智能体。它们做什么由你决定，你需对它们在其他服务中的行为以及遵守这些服务的规则负责。',
    'Goalcraft แสดงเป้าหมายของคุณเป็นกรวยพร้อมเอเจนต์ AI ที่ทำงานกับเป้าหมายนั้น เอเจนต์ของคุณเอง (Claude, ChatGPT และอื่น ๆ) เขียนข้อมูลผ่านเซิร์ฟเวอร์ MCP ของเรา เราไม่ได้รันเอเจนต์ของคุณ คุณเป็นผู้กำหนดว่าเอเจนต์ทำอะไร และรับผิดชอบต่อการกระทำของเอเจนต์ในบริการอื่นและการปฏิบัติตามกฎของบริการเหล่านั้น'),
  'terms.h.account': L(
    'Your account',
    'Ваш аккаунт',
    '你的账户',
    'บัญชีของคุณ'),
  'terms.account': L(
    'You sign in with Google or a one-time email link. Keep access to your email safe: whoever can read it can sign in. You must be at least 16 years old to use Goalcraft.',
    'Вы входите через Google или по одноразовой ссылке на почту. Берегите доступ к почте: кто может её читать, тот может и войти. Пользоваться Goalcraft можно с 16 лет.',
    '你通过 Google 或一次性邮件链接登录。请保护好你的邮箱：能读取邮箱的人就能登录。使用 Goalcraft 须年满 16 岁。',
    'คุณเข้าสู่ระบบด้วย Google หรือลิงก์อีเมลแบบใช้ครั้งเดียว โปรดดูแลการเข้าถึงอีเมลของคุณให้ปลอดภัย ใครที่อ่านอีเมลได้ก็เข้าสู่ระบบได้ ผู้ใช้ Goalcraft ต้องมีอายุอย่างน้อย 16 ปี'),
  'terms.h.plans': L(
    'Plans and payment',
    'Тарифы и оплата',
    '套餐与付款',
    'แพ็กเกจและการชำระเงิน'),
  'terms.plans': L(
    'The Free plan costs nothing. Pro costs $9 a month during early access; when early access ends, Pro will cost $15 a month for new subscribers, and your price stays the same while your subscription stays active. Payments are processed by Polar, our merchant of record, which also handles taxes and receipts; Polar\'s terms apply to the purchase itself. We never see your card details.',
    'Тариф Free бесплатный. Pro стоит $9 в месяц в период раннего доступа; после него новые подписчики будут платить $15 в месяц, а ваша цена не изменится, пока подписка активна. Платежи проводит Polar, наш платёжный партнёр (merchant of record), он же отвечает за налоги и чеки; к самой покупке применяются условия Polar. Данные вашей карты мы никогда не видим.',
    'Free 套餐免费。早期阶段 Pro 每月 $9；早期阶段结束后，新订阅为每月 $15，而只要你的订阅保持有效，你的价格不变。付款由我们的销售方（merchant of record）Polar 处理，Polar 同时负责税费和收据；购买本身适用 Polar 的条款。我们永远看不到你的银行卡信息。',
    'แพ็กเกจ Free ไม่มีค่าใช้จ่าย Pro ราคาเดือนละ $9 ในช่วงเปิดตัว เมื่อช่วงเปิดตัวจบ สมาชิกใหม่จะจ่ายเดือนละ $15 ส่วนราคาของคุณจะคงเดิมตราบที่การสมัครยังใช้งานอยู่ การชำระเงินดำเนินการโดย Polar ผู้ขายของเรา (merchant of record) ซึ่งดูแลภาษีและใบเสร็จด้วย ข้อกำหนดของ Polar ใช้กับการซื้อนั้น เราไม่เคยเห็นข้อมูลบัตรของคุณ'),
  'terms.plans2': L(
    'One month of Pro can also be bought once: it does not renew. Pro renews every month until you cancel. You can cancel any time in the profile menu (Manage subscription); Pro then stays on until the end of the month you have paid for, and no further payments are taken. We do not refund partial months, but if something went wrong, write to us within 14 days of a payment and we will make it right. None of this limits the rights you have under consumer law.',
    'Можно также разово купить один месяц Pro: он не продлевается. Pro продлевается каждый месяц, пока вы его не отмените. Отменить можно в любой момент в меню профиля («Управлять подпиской»); Pro останется до конца оплаченного месяца, и новых списаний не будет. За неполные месяцы деньги не возвращаются, но если что-то пошло не так, напишите нам в течение 14 дней после платежа, и мы всё исправим. Это не ограничивает ваши права по закону о защите прав потребителей.',
    '也可以一次性购买一个月的 Pro：不会自动续订。Pro 每月自动续订，直到你取消。你可以随时在个人菜单（管理订阅）中取消；之后 Pro 会保留到已付费月份结束，不会再扣款。我们不退还不足一个月的费用，但如果出了问题，请在付款后 14 天内联系我们，我们会妥善解决。以上内容不限制你依据消费者保护法享有的权利。',
    'สามารถซื้อ Pro หนึ่งเดือนแบบครั้งเดียวได้ด้วย ซึ่งจะไม่ต่ออายุ Pro ต่ออายุทุกเดือนจนกว่าคุณจะยกเลิก คุณยกเลิกได้ทุกเมื่อในเมนูโปรไฟล์ (จัดการการสมัคร) จากนั้น Pro จะใช้ได้จนจบเดือนที่จ่ายแล้ว และจะไม่มีการเรียกเก็บเงินอีก เราไม่คืนเงินสำหรับเดือนที่ใช้ไม่ครบ แต่หากมีปัญหา เขียนถึงเราภายใน 14 วันหลังการชำระเงิน แล้วเราจะแก้ไขให้ ทั้งหมดนี้ไม่จำกัดสิทธิ์ของคุณตามกฎหมายคุ้มครองผู้บริโภค'),
  'terms.h.fair': L(
    'Fair use',
    'Добросовестное использование',
    '合理使用',
    'การใช้งานอย่างเหมาะสม'),
  'terms.fair': L(
    'Do not use Goalcraft to break the law, to send spam, to harass anyone, or to attack or overload the service. We may suspend an account that does.',
    'Не используйте Goalcraft, чтобы нарушать закон, рассылать спам, преследовать кого-либо, атаковать или перегружать сервис. Такой аккаунт мы можем заблокировать.',
    '请勿利用 Goalcraft 违法、发送垃圾信息、骚扰他人，或攻击、超载本服务。我们可能会暂停这样做的账户。',
    'ห้ามใช้ Goalcraft เพื่อทำผิดกฎหมาย ส่งสแปม คุกคามผู้อื่น หรือโจมตีหรือทำให้บริการทำงานหนักเกินไป เราอาจระงับบัญชีที่ทำเช่นนั้น'),
  'terms.h.data': L(
    'Your data',
    'Ваши данные',
    '你的数据',
    'ข้อมูลของคุณ'),
  'terms.data': L(
    'What you and your agents put into Goalcraft is yours. We store and use it as described in the <a href="../privacy/">privacy policy</a>, and we delete it when you ask.',
    'Всё, что вы и ваши агенты вносите в Goalcraft, принадлежит вам. Мы храним и используем эти данные, как описано в <a href="../privacy/">политике конфиденциальности</a>, и удаляем их по вашей просьбе.',
    '你和你的智能体放入 Goalcraft 的内容归你所有。我们按照<a href="../privacy/">隐私政策</a>所述存储和使用这些数据，并会在你要求时删除。',
    'ข้อมูลที่คุณและเอเจนต์ใส่ลงใน Goalcraft เป็นของคุณ เราจัดเก็บและใช้ข้อมูลตามที่อธิบายไว้ใน<a href="../privacy/">นโยบายความเป็นส่วนตัว</a> และลบเมื่อคุณขอ'),
  'terms.h.asis': L(
    'The service as it is',
    'Сервис «как есть»',
    '服务按现状提供',
    'บริการตามสภาพ'),
  'terms.asis': L(
    'Goalcraft is a young product. It is provided as it is: it will change, it may sometimes be unavailable, and we cannot promise it is free of errors. To the extent the law allows, our liability for any claim is limited to what you paid us in the 12 months before it.',
    'Goalcraft — молодой продукт. Он предоставляется «как есть»: он будет меняться, иногда может быть недоступен, и мы не можем обещать, что в нём нет ошибок. В пределах, допустимых законом, наша ответственность по любой претензии ограничена суммой, которую вы заплатили нам за 12 месяцев до неё.',
    'Goalcraft 是一个年轻的产品，按现状提供：它会不断变化，有时可能无法使用，我们也无法保证没有错误。在法律允许的范围内，我们对任何索赔的责任以你在此前 12 个月内支付给我们的金额为限。',
    'Goalcraft เป็นผลิตภัณฑ์ใหม่ ให้บริการตามสภาพ: จะมีการเปลี่ยนแปลง บางครั้งอาจใช้งานไม่ได้ และเราไม่อาจรับประกันว่าไม่มีข้อผิดพลาด ภายในขอบเขตที่กฎหมายอนุญาต ความรับผิดของเราต่อการเรียกร้องใด ๆ จำกัดไม่เกินจำนวนที่คุณจ่ายให้เราใน 12 เดือนก่อนหน้านั้น'),
  'terms.h.changes': L(
    'Changes',
    'Изменения',
    '变更',
    'การเปลี่ยนแปลง'),
  'terms.changes': L(
    'We may update these terms. If a change affects what you pay or what Pro includes, we will email you before it applies.',
    'Мы можем обновлять эти условия. Если изменение касается того, сколько вы платите или что входит в Pro, мы заранее напишем вам на почту.',
    '我们可能会更新本条款。如果变更影响你支付的费用或 Pro 包含的内容，我们会在生效前发邮件通知你。',
    'เราอาจปรับปรุงข้อกำหนดนี้ หากการเปลี่ยนแปลงกระทบต่อสิ่งที่คุณจ่ายหรือสิ่งที่ Pro มี เราจะส่งอีเมลแจ้งคุณก่อนมีผล'),

  // Contact
  'contact.h1': L('Contact', 'Контакты', '联系', 'ติดต่อ'),
  'contact.who': L('Goalcraft is made by Oleg Ponfilenok.', 'Goalcraft делает Олег Понфиленок.', 'Goalcraft 由 Oleg Ponfilenok 打造。', 'Goalcraft สร้างโดย Oleg Ponfilenok'),
  'contact.h.write': L('Write to us', 'Напишите нам', '给我们写信', 'เขียนถึงเรา'),
  'contact.write': L('Questions, ideas, bugs or a partnership: <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>.', 'Вопросы, идеи, ошибки или партнёрство: <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>.', '问题、想法、错误或合作：<a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>。', 'คำถาม ไอเดีย บั๊ก หรือความร่วมมือ: <a href="mailto:support@goalcraft.ai">support@goalcraft.ai</a>'),
  'contact.h.code': L('Code', 'Код', '代码', 'โค้ด'),
  'contact.code': L(
    'The code and the MCP protocol are on <a href="https://github.com/oponfil/goalcraft" target="_blank" rel="noopener">GitHub</a>. Issues and pull requests are welcome.',
    'Код и протокол MCP — на <a href="https://github.com/oponfil/goalcraft" target="_blank" rel="noopener">GitHub</a>. Issues и pull requests приветствуются.',
    '代码和 MCP 协议在 <a href="https://github.com/oponfil/goalcraft" target="_blank" rel="noopener">GitHub</a> 上，欢迎提交 issue 和 pull request。',
    'โค้ดและโปรโตคอล MCP อยู่บน <a href="https://github.com/oponfil/goalcraft" target="_blank" rel="noopener">GitHub</a> ยินดีรับ issue และ pull request'),

  // Sign in
  'login.h1': L('Sign in', 'Вход', '登录', 'เข้าสู่ระบบ'),
  'login.sub': L('New here? The same steps create your account.', 'Впервые здесь? Те же шаги создадут аккаунт.', '第一次来？同样的步骤会为你创建账户。', 'มาครั้งแรก? ขั้นตอนเดียวกันจะสร้างบัญชีให้คุณ'),
  'login.or': L('or with email', 'или по почте', '或使用邮箱', 'หรือด้วยอีเมล'),
  'login.send': L('Email me a sign-in link', 'Прислать ссылку для входа', '给我发送登录链接', 'ส่งลิงก์เข้าสู่ระบบทางอีเมล'),
  'login.withPassword': L('Sign in with a password', 'Войти по паролю', '使用密码登录', 'เข้าสู่ระบบด้วยรหัสผ่าน'),
  'login.withLink': L('Sign in with an email link', 'Войти по ссылке на почту', '使用邮件链接登录', 'เข้าสู่ระบบด้วยลิงก์ทางอีเมล'),
  'login.password': L('Password', 'Пароль', '密码', 'รหัสผ่าน'),
  'login.signIn': L('Sign in', 'Войти', '登录', 'เข้าสู่ระบบ'),
  'login.wrongPassword': L('Wrong email or password.', 'Неверная почта или пароль.', '邮箱或密码不正确。', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'),
  'login.signing': L('Signing in…', 'Входим…', '正在登录…', 'กำลังเข้าสู่ระบบ…'),
  'login.sending': L('Sending…', 'Отправляем…', '正在发送…', 'กำลังส่ง…'),
  'login.expired': L(
    'That sign-in link was already used or has expired: each link works once, for a short time. Ask for a new one below, or continue with Google.',
    'Эта ссылка для входа уже использована или устарела: каждая работает один раз и недолго. Запросите новую ниже или войдите через Google.',
    '此登录链接已被使用或已过期：每个链接只能使用一次，且有效期很短。请在下方重新获取，或使用 Google 登录。',
    'ลิงก์เข้าสู่ระบบนี้ถูกใช้ไปแล้วหรือหมดอายุ: แต่ละลิงก์ใช้ได้ครั้งเดียวในเวลาสั้น ๆ ขอลิงก์ใหม่ด้านล่าง หรือเข้าสู่ระบบด้วย Google'),
  'login.failed': L('Signing in with that link did not work. Ask for a new one below, or continue with Google.', 'Войти по этой ссылке не получилось. Запросите новую ниже или войдите через Google.', '无法通过该链接登录。请在下方重新获取，或使用 Google 登录。', 'เข้าสู่ระบบด้วยลิงก์นั้นไม่สำเร็จ ขอลิงก์ใหม่ด้านล่าง หรือเข้าสู่ระบบด้วย Google'),
  'login.badEmail': L('That email address does not look right. Check it and try again.', 'Похоже, в адресе ошибка. Проверьте его и попробуйте ещё раз.', '这个邮箱地址似乎不对。请检查后重试。', 'ที่อยู่อีเมลดูไม่ถูกต้อง ตรวจสอบแล้วลองอีกครั้ง'),
  'login.tooMany': L('Too many links asked for. Wait a few minutes and try again.', 'Слишком много запросов ссылки. Подождите несколько минут и попробуйте снова.', '请求链接次数过多。请等几分钟再试。', 'ขอลิงก์บ่อยเกินไป รอสักครู่แล้วลองอีกครั้ง'),
  'login.sendFailed': L('Could not send the link. Check the address, or continue with Google.', 'Не удалось отправить ссылку. Проверьте адрес или войдите через Google.', '无法发送链接。请检查地址，或使用 Google 登录。', 'ส่งลิงก์ไม่สำเร็จ ตรวจสอบที่อยู่ หรือเข้าสู่ระบบด้วย Google'),
  'login.again': L((s) => `Send again in ${s} s`, (s) => `Отправить ещё раз через ${s} с`, (s) => `${s} 秒后可重新发送`, (s) => `ส่งอีกครั้งได้ใน ${s} วินาที`),
  'login.check': L((email) => `Check ${email} for a sign-in link.`, (email) => `Проверьте ${email}: там ссылка для входа.`, (email) => `请查看 ${email} 中的登录链接。`, (email) => `ตรวจสอบ ${email} เพื่อดูลิงก์เข้าสู่ระบบ`),

  // OAuth consent
  'consent.loading': L('Loading…', 'Загрузка…', '加载中…', 'กำลังโหลด…'),
  'consent.cant': L("Can't connect", 'Не удаётся подключить', '无法连接', 'เชื่อมต่อไม่ได้'),
  'consent.toGoals': L('Go to Goals', 'Перейти к целям', '前往目标', 'ไปที่เป้าหมาย'),
  'consent.noRequest': L('This link has no authorization request. Start connecting from your agent again.', 'В этой ссылке нет запроса на доступ. Начните подключение из агента ещё раз.', '此链接没有授权请求。请从你的智能体重新开始连接。', 'ลิงก์นี้ไม่มีคำขออนุญาต เริ่มเชื่อมต่อจากเอเจนต์ของคุณอีกครั้ง'),
  'consent.anApp': L('An app', 'Приложение', '一个应用', 'แอปหนึ่ง'),
  'consent.theApp': L('the app', 'приложение', '该应用', 'แอป'),
  'consent.h1': L((name) => `Connect ${name}?`, (name) => `Подключить ${name}?`, (name) => `连接 ${name}？`, (name) => `เชื่อมต่อ ${name}?`),
  'consent.wants': L((name, email) => `${name} wants to work with your Goalcraft as ${email}.`, (name, email) => `${name} хочет работать с вашим Goalcraft от имени ${email}.`, (name, email) => `${name} 想以 ${email} 的身份使用你的 Goalcraft。`, (name, email) => `${name} ต้องการทำงานกับ Goalcraft ของคุณในชื่อ ${email}`),
  'consent.p1': L('See your goal funnels, counts and agents', 'Видеть ваши воронки, счётчики и агентов', '查看你的目标漏斗、计数和智能体', 'ดูกรวยเป้าหมาย ตัวเลข และเอเจนต์ของคุณ'),
  'consent.p2': L('Create and change funnels, report progress and results', 'Создавать и менять воронки, сообщать о прогрессе и результатах', '创建和修改漏斗，汇报进度和成果', 'สร้างและแก้ไขกรวย รายงานความคืบหน้าและผลลัพธ์'),
  'consent.p3': L('Show itself at work and ask you questions', 'Показывать себя за работой и задавать вам вопросы', '展示自己的工作并向你提问', 'แสดงตัวขณะทำงานและถามคำถามคุณ'),
  'consent.note': L((host) => `After you allow it, you go back to ${host}. Only allow apps you started connecting yourself.`, (host) => `После разрешения вы вернётесь в ${host}. Разрешайте только приложения, которые подключаете сами.`, (host) => `授权后你会回到 ${host}。只授权你自己发起连接的应用。`, (host) => `หลังอนุญาต คุณจะกลับไปที่ ${host} อนุญาตเฉพาะแอปที่คุณเริ่มเชื่อมต่อเองเท่านั้น`),
  'consent.allow': L('Allow', 'Разрешить', '允许', 'อนุญาต'),
  'consent.done': L('Access allowed. Go back to the app; you can close this tab.', 'Доступ разрешён. Вернитесь в приложение, эту вкладку можно закрыть.', '已允许访问。请回到应用，可以关闭此标签页。', 'อนุญาตแล้ว กลับไปที่แอป ปิดแท็บนี้ได้เลย'),
  'consent.denied': L('Access denied. You can close this tab.', 'Доступ отклонён. Эту вкладку можно закрыть.', '已拒绝访问。可以关闭此标签页。', 'ปฏิเสธแล้ว ปิดแท็บนี้ได้เลย'),
  'consent.deny': L('Deny', 'Отклонить', '拒绝', 'ปฏิเสธ'),
};

for (const [code, table] of Object.entries({ es, vi, ja, pt, tr, ko })) {
  for (const [key, text] of Object.entries(table)) if (STRINGS[key]) STRINGS[key][code] = text;
}

// A duration in seconds as one number and unit: 45s, 15m, 8h (to two days), 3d (to two weeks), 2w.
export function fmtDuration(sec) {
  const u = t('units');
  sec = Math.max(0, sec);
  if (sec < 60) return Math.round(sec) + u.s;
  if (sec < 3600) return Math.round(sec / 60) + u.m;
  if (sec < 2 * 86400) return Math.round(sec / 3600) + u.h;
  if (sec < 14 * 86400) return Math.round(sec / 86400) + u.d;
  return Math.round(sec / 604800) + u.w;
}

// The text for key in the current language (English if missing); functions take args.
export function t(key, ...args) {
  const entry = STRINGS[key];
  if (!entry) return key;
  const v = entry[lang] ?? entry.en;
  return typeof v === 'function' ? v(...args) : v;
}

// Fill the static page: data-i18n (text), data-i18n-html (text with markup), data-i18n-attr.
// A key this file does not know yet (a page newer than a cached copy of this file, say) keeps the
// page's own English text rather than showing the key.
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => { if (STRINGS[el.dataset.i18n]) el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach(el => { if (STRINGS[el.dataset.i18nHtml]) el.innerHTML = t(el.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-attr]').forEach(el => {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':').map(s => s.trim());
      if (attr && STRINGS[key]) el.setAttribute(attr, t(key));
    }
  });
}

document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang === 'pt' ? 'pt-BR' : lang;
applyI18n();
