// 운영 알림 발송(선택 기능). 환경변수가 없으면 아무것도 하지 않는다.
// - 웹훅: UNM_ALERT_WEBHOOK_URL 로 {text} JSON POST (Slack/Discord 호환 형태는
//   수신 쪽에서 맞춘다. 본문에는 사용량 수치와 점검 결과만 들어간다)
// - 메일: BREVO_API_KEY + UNM_ALERT_EMAIL_TO + UNM_ALERT_EMAIL_FROM 이
//   모두 있을 때 Brevo 발송 API로 보낸다.
// 비밀값은 환경변수로만 받고 출력·기록하지 않는다.

export function alertConfigured(env = process.env) {
  return Boolean(
    env.UNM_ALERT_WEBHOOK_URL ||
      (env.BREVO_API_KEY && env.UNM_ALERT_EMAIL_TO && env.UNM_ALERT_EMAIL_FROM),
  );
}

export async function sendAlert(subject, body, env = process.env, fetchImpl = fetch) {
  const sent = [];
  if (env.UNM_ALERT_WEBHOOK_URL) {
    try {
      const res = await fetchImpl(env.UNM_ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: `${subject}\n${body}` }),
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
