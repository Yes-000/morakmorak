// 운영 알림 발송(선택 기능). 환경변수가 없으면 아무것도 하지 않는다.
// - 웹훅: UNM_ALERT_WEBHOOK_URL 로 JSON POST. Slack 등 일반 웹훅은
//   {text}, Discord 웹훅(discord.com/api/webhooks)은 {content} 형태를
//   자동으로 골라 보낸다(Discord는 {text}를 거부한다).
//   본문에는 사용량 수치와 점검 결과만 들어간다.
// - 메일: BREVO_API_KEY + UNM_ALERT_EMAIL_TO + UNM_ALERT_EMAIL_FROM 이
//   모두 있을 때 Brevo 발송 API로 보낸다.
// 비밀값은 환경변수로만 받고 출력·기록하지 않는다.

export function alertConfigured(env = process.env) {
  return Boolean(
    env.UNM_ALERT_WEBHOOK_URL ||
      (env.BREVO_API_KEY && env.UNM_ALERT_EMAIL_TO && env.UNM_ALERT_EMAIL_FROM),
  );
}

export function webhookPayload(url, subject, body) {
  const text = `${subject}\n${body}`;
  let host = '';
  try { host = new URL(url).hostname; } catch { /* 잘못된 URL은 발송 단계에서 실패로 드러난다 */ }
  if (host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com')) {
    return { content: text.slice(0, 2000) }; // Discord content 상한
  }
  return { text };
}

export async function sendAlert(subject, body, env = process.env, fetchImpl = fetch) {
  const sent = [];
  if (env.UNM_ALERT_WEBHOOK_URL) {
    try {
      const res = await fetchImpl(env.UNM_ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(webhookPayload(env.UNM_ALERT_WEBHOOK_URL, subject, body)),
        signal: AbortSignal.timeout(10_000),
      });
      sent.push({ channel: 'webhook', ok: res.ok });
    } catch {
      sent.push({ channel: 'webhook', ok: false });
    }
  }
  if (env.BREVO_API_KEY && env.UNM_ALERT_EMAIL_TO && env.UNM_ALERT_EMAIL_FROM) {
    try {
      const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': env.BREVO_API_KEY },
        body: JSON.stringify({
          sender: { email: env.UNM_ALERT_EMAIL_FROM },
          to: [{ email: env.UNM_ALERT_EMAIL_TO }],
          subject,
          textContent: body,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      sent.push({ channel: 'email', ok: res.ok });
    } catch {
      sent.push({ channel: 'email', ok: false });
    }
  }
  return sent;
}
