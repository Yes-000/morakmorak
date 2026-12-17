// 효과음은 WebAudio로 직접 만든다(파일 없음). 설정에서 끄거나 볼륨을 줄일 수 있다.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, at: number, dur: number, volume: number, type: OscillatorType) {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const start = ac.currentTime + at;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume * 0.16, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

export type SoundKind = 'send' | 'receive' | 'poke' | 'throw' | 'hit' | 'greet';

export function playSound(kind: SoundKind, enabled: boolean, volume: number): void {
  if (!enabled || volume <= 0) return;
  const v = Math.min(1, Math.max(0, volume));
  switch (kind) {
    case 'send':
      tone(660, 0, 0.12, v, 'sine');
      tone(880, 0.05, 0.14, v, 'sine');
      break;
    case 'receive':
      tone(880, 0, 0.14, v, 'sine');
      tone(1174, 0.07, 0.18, v, 'sine');
      break;
    case 'poke':
      tone(520, 0, 0.09, v, 'triangle');
      tone(520, 0.11, 0.09, v, 'triangle');
      break;
    case 'throw':
      tone(400, 0, 0.16, v * 0.7, 'sine');
      break;
    case 'hit':
      tone(240, 0, 0.14, v, 'triangle');
      tone(180, 0.04, 0.16, v * 0.8, 'triangle');
      break;
    case 'greet':
      tone(784, 0, 0.12, v, 'sine');
      tone(988, 0.09, 0.12, v, 'sine');
      tone(1318, 0.18, 0.2, v, 'sine');
      break;
  }
}
