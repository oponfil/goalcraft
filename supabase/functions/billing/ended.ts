// The email that Pro has ended and the account is on Free: for Pro given for a time, a month bought
// once, and a subscription cancelled or not paid. Polar writes about the purchase, the receipt and
// the subscription itself; that the agents now start at most 100 times a week, only we can say.
// Sent from noreply@goalcraft.ai through ImprovMX, as the question emails are (mcp/notify.ts).
import nodemailer from 'npm:nodemailer@6.9.16'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.2'

const FROM = 'noreply@goalcraft.ai'
const PRICING = 'https://goalcraft.ai/pricing/'
const DAY = 86400e3

type Words = { subject: string, ended: (date: string) => string, free: string, back: string, button: string, why: string }
const WORDS: Record<string, Words> = {
  en: {
    subject: 'Your Goalcraft Pro has ended',
    ended: date => `Your Goalcraft Pro ended on ${date}. Your account is now on the Free plan.`,
    free: 'On Free, Goalcraft starts your agents up to 100 times a week. If this week\'s runs are used up, your agents won\'t start on their schedule until Monday. Your funnels, agents and data all stay as they are.',
    back: 'With Pro, agents start without a limit.',
    button: 'Get Pro',
    why: 'This is a service email about your plan on goalcraft.ai. Questions: support@goalcraft.ai',
  },
  ru: {
    subject: 'Ваш Goalcraft Pro закончился',
    ended: date => `Ваш Goalcraft Pro закончился ${date}. Теперь у вас бесплатный тариф Free.`,
    free: 'На Free Goalcraft запускает ваших агентов не больше 100 раз в неделю. Если запуски этой недели уже израсходованы, агенты не будут запускаться по расписанию до понедельника. Воронки, агенты и данные остаются на месте.',
    back: 'С Pro агенты запускаются без ограничений.',
    button: 'Подключить Pro',
    why: 'Это служебное письмо о вашем тарифе на goalcraft.ai. Вопросы: support@goalcraft.ai',
  },
  es: {
    subject: 'Tu Goalcraft Pro ha terminado',
    ended: date => `Tu Goalcraft Pro terminó el ${date}. Ahora tu cuenta está en el plan Free.`,
    free: 'En Free, Goalcraft inicia tus agentes hasta 100 veces por semana. Si ya se usaron las de esta semana, tus agentes no se iniciarán según su horario hasta el lunes. Tus embudos, agentes y datos siguen como están.',
    back: 'Con Pro, los agentes se inician sin límite.',
    button: 'Obtener Pro',
    why: 'Este es un correo de servicio sobre tu plan en goalcraft.ai. Preguntas: support@goalcraft.ai',
  },
  vi: {
    subject: 'Gói Goalcraft Pro của bạn đã kết thúc',
    ended: date => `Gói Goalcraft Pro của bạn đã kết thúc vào ${date}. Tài khoản của bạn hiện dùng gói Free.`,
    free: 'Với gói Free, Goalcraft khởi chạy các tác tử của bạn tối đa 100 lần mỗi tuần. Nếu đã dùng hết lượt của tuần này, các tác tử sẽ không chạy theo lịch cho đến thứ Hai. Phễu, tác tử và dữ liệu của bạn vẫn giữ nguyên.',
    back: 'Với Pro, các tác tử chạy không giới hạn.',
    button: 'Nâng cấp Pro',
    why: 'Đây là email dịch vụ về gói của bạn trên goalcraft.ai. Thắc mắc: support@goalcraft.ai',
  },
  ja: {
    subject: 'Goalcraft Pro が終了しました',
    ended: date => `Goalcraft Pro は ${date}に終了しました。現在は Free プランです。`,
    free: 'Free では、Goalcraft がエージェントを起動するのは週 100 回までです。今週の分を使い切っている場合、月曜日までスケジュールでは起動しません。ファネル、エージェント、データはそのまま残ります。',
    back: 'Pro なら、エージェントの起動は無制限です。',
    button: 'Pro にする',
    why: 'これは goalcraft.ai のプランに関するお知らせメールです。お問い合わせ：support@goalcraft.ai',
  },
  zh: {
    subject: '你的 Goalcraft Pro 已到期',
    ended: date => `你的 Goalcraft Pro 已于 ${date}到期，账户现在使用 Free 套餐。`,
    free: '在 Free 套餐下，Goalcraft 每周最多启动你的智能体 100 次。如果本周的次数已用完，智能体在周一之前不会按计划启动。你的漏斗、智能体和数据都保持不变。',
    back: '使用 Pro，智能体的启动次数不受限制。',
    button: '开通 Pro',
    why: '这是一封关于你在 goalcraft.ai 上的套餐的服务邮件。如有疑问：support@goalcraft.ai',
  },
  th: {
    subject: 'Goalcraft Pro ของคุณสิ้นสุดแล้ว',
    ended: date => `Goalcraft Pro ของคุณสิ้นสุดเมื่อ ${date} ตอนนี้บัญชีของคุณใช้แพ็กเกจ Free`,
    free: 'ในแพ็กเกจ Free Goalcraft จะเริ่มเอเจนต์ของคุณได้สูงสุด 100 รอบต่อสัปดาห์ หากใช้ครบของสัปดาห์นี้แล้ว เอเจนต์จะไม่เริ่มตามกำหนดเวลาจนถึงวันจันทร์ กรวย เอเจนต์ และข้อมูลของคุณยังอยู่เหมือนเดิม',
    back: 'เมื่อใช้ Pro เอเจนต์เริ่มได้ไม่จำกัด',
    button: 'สมัคร Pro',
    why: 'นี่คืออีเมลแจ้งเกี่ยวกับแพ็กเกจของคุณบน goalcraft.ai หากมีคำถาม: support@goalcraft.ai',
  },
  pt: {
    subject: 'Seu Goalcraft Pro terminou',
    ended: date => `Seu Goalcraft Pro terminou em ${date}. Sua conta agora está no plano Free.`,
    free: 'No Free, o Goalcraft inicia seus agentes até 100 vezes por semana. Se as desta semana já foram usadas, seus agentes não serão iniciados pela agenda até segunda-feira. Seus funis, agentes e dados continuam como estão.',
    back: 'Com o Pro, os agentes são iniciados sem limite.',
    button: 'Assinar o Pro',
    why: 'Este é um e-mail de serviço sobre o seu plano no goalcraft.ai. Dúvidas: support@goalcraft.ai',
  },
  tr: {
    subject: 'Goalcraft Pro planınız sona erdi',
    ended: date => `Goalcraft Pro planınız sona erdi (${date}). Hesabınız artık Free planında.`,
    free: 'Free planında Goalcraft, ajanlarınızı haftada en fazla 100 kez başlatır. Bu haftanın hakkı dolduysa ajanlarınız pazartesiye kadar programlarına göre başlamaz. Hunileriniz, ajanlarınız ve verileriniz olduğu gibi kalır.',
    back: 'Pro ile ajanlar sınırsız başlatılır.',
    button: 'Pro’ya geç',
    why: 'Bu, goalcraft.ai planınızla ilgili bir hizmet e-postasıdır. Sorularınız için: support@goalcraft.ai',
  },
  ko: {
    subject: 'Goalcraft Pro가 종료되었습니다',
    ended: date => `Goalcraft Pro가 ${date}에 종료되었습니다. 이제 계정은 Free 요금제입니다.`,
    free: 'Free에서는 Goalcraft가 에이전트를 일주일에 최대 100번 실행합니다. 이번 주 횟수를 모두 썼다면 월요일까지 일정에 따른 실행이 멈춥니다. 퍼널, 에이전트, 데이터는 그대로 유지됩니다.',
    back: 'Pro에서는 에이전트 실행에 제한이 없습니다.',
    button: 'Pro 시작하기',
    why: 'goalcraft.ai 요금제에 관한 서비스 이메일입니다. 문의: support@goalcraft.ai',
  },
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// The email's subject, text and HTML in the person's language, the date in their time zone.
export function endedMail(lang: string | undefined, until: string, timeZone?: string | null) {
  const code = lang && WORDS[lang] ? lang : 'en', w = WORDS[code]
  const day = (tz: string) => new Date(until).toLocaleDateString(code, { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).replace(/ г\.$/, '')
  let date: string
  try { date = day(timeZone || 'UTC') } catch { date = day('UTC') }
  return {
    subject: w.subject,
    text: `${w.ended(date)}\n\n${w.free}\n\n${w.back}\n${w.button}: ${PRICING}\n\n—\n${w.why}`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#1B1714;max-width:560px">
<p>${esc(w.ended(date))}</p>
<p>${esc(w.free)}</p>
<p>${esc(w.back)}</p>
<p><a href="${PRICING}" style="display:inline-block;background:#F2C14E;color:#1B1714;font-weight:600;text-decoration:none;padding:10px 20px">${esc(w.button)}</a></p>
<p style="color:#8A8075;font-size:12px;margin-top:28px">${esc(w.why)}</p></div>`,
  }
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null
async function smtp(to: string, mail: ReturnType<typeof endedMail>) {
  const pass = Deno.env.get('SMTP_PASS')
  if (!pass) throw new Error('SMTP_PASS is not set')
  transport ??= nodemailer.createTransport({ host: 'smtp.improvmx.com', port: 465, secure: true, auth: { user: FROM, pass } })
  await transport.sendMail({ from: `Goalcraft <${FROM}>`, to, ...mail })
}

// Everyone whose Pro ended in the last week and who has not been told. Each end is written down
// (pro_ended_emails) before its email goes, so two calls at once never send it twice; an email that
// didn't go is taken off again, and the next call, an hour later, tries once more.
export async function tellEnded(admin: SupabaseClient, send = smtp) {
  const now = Date.now()
  const { data, error } = await admin.from('accounts').select('user_id, pro_until, time_zone').eq('plan', 'pro')
    .lte('pro_until', new Date(now).toISOString()).gt('pro_until', new Date(now - 7 * DAY).toISOString())
  if (error) throw new Error(error.message)
  for (const a of data ?? []) {
    const end = { user_id: a.user_id, pro_until: a.pro_until }
    const { error: taken } = await admin.from('pro_ended_emails').insert(end)
    if (taken) { if (taken.code !== '23505') console.error('pro_ended_emails:', taken.message); continue }
    try {
      const { data: found, error: lost } = await admin.auth.admin.getUserById(a.user_id)
      if (lost) throw lost
      const user = found.user
      if (user?.email) await send(user.email, endedMail(user.user_metadata?.lang, a.pro_until, a.time_zone))
    } catch (e) {
      console.error('Pro ended email failed:', (e as Error)?.message ?? e)
      await admin.from('pro_ended_emails').delete().match(end)
    }
  }
}
