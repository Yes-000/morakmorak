// 데스크톱 자동 업데이트 정책(순수 로직, Electron 비의존).
//
// 방식: Windows ZIP(138MB, 대부분 Electron 런타임)을 다시 받지 않고
// 앱 코드만 든 app.asar(1MB 미만)만 내려받아 교체한다. 매니페스트와
// asar는 기존 무료 배포처(morakmorak.pages.dev, Cloudflare Pages)에
// 올린다. Pages 파일 한도 25MB 안에 들어간다.
//
// 신뢰 모델: Android 인앱 업데이트(허용목록 호스트 + SHA-256)와 같되,
// 데스크톱은 OS 서명 검증이 뒤에 없어서 Ed25519 서명을 추가로 요구한다.
// 서명 없는/틀린 매니페스트는 업데이트가 없는 것으로 본다. 공개키는
// 아래에 박혀 있고, 개인키는 배포하는 사람만 보관한다
// (scripts/make-desktop-update.mjs 참고). 개인키를 잃으면 asar
// 업데이트를 더 만들 수 없어 전체 ZIP 재배포로 새 공개키를 심어야 한다.
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';

export const UPDATE_MANIFEST_URL =
  'https://morakmorak.pages.dev/desktop-version.json';
export const DOWNLOAD_PAGE_URL = 'https://morakmorak.pages.dev/download';

/** 업데이트 파일을 받을 수 있는 유일한 호스트(Android UpdatePolicy와 동일). */
export const ALLOWED_UPDATE_HOST = 'morakmorak.pages.dev';

/** asar 크기 상한. 현재 1MB 미만이라 20MB면 충분한 여유다(Pages 한도 25MB). */
export const MAX_ASAR_BYTES = 20 * 1024 * 1024;

/** 매니페스트 자체 크기 상한. */
export const MAX_MANIFEST_BYTES = 64 * 1024;

/**
 * 업데이트 서명 공개키(Ed25519, SPKI PEM).
 * 개인키는 레포 밖에 보관한다: ~/.config/unm/update-signing-key.pem
 */
export const UPDATE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAKXFbvGU/LvTErLiH8qnv+tDCFAo0ewuers7Y04D/L9A=
-----END PUBLIC KEY-----
`;

export interface UpdateManifest {
  /** 새 앱 버전 (x.y.z). package.json version과 같다. */
  version: string;
  /** app.asar 다운로드 주소. 허용목록 호스트의 .asar 경로만. */
  asarUrl: string;
  /** asar 파일 SHA-256 (소문자 hex 64자). */
  sha256: string;
  /** asar 파일 바이트 수. */
  size: number;
  /**
   * 이 asar가 요구하는 Electron 런타임 버전(process.versions.electron).
   * 지금 셸과 다르면 asar 교체로는 안 되고 전체 ZIP을 받아야 한다.
   */
  electronVersion: string;
  /** 사용자에게 보여줄 업데이트 안내. */
  notes: string;
  /** canonicalManifestPayload에 대한 Ed25519 서명(base64). */
  signature: string;
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

/** x.y.z 비교. a>b면 양수, 같으면 0, a<b면 음수. 형식이 틀리면 null. */
export function compareVersions(a: string, b: string): number | null {
  if (!VERSION_RE.test(a) || !VERSION_RE.test(b)) return null;
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * asar 주소 검증(Android UpdatePolicy.isAllowedApkUrl과 같은 규칙):
 * HTTPS + 허용목록 호스트 + userinfo·비표준 포트 금지 + .asar 경로.
 */
export function isAllowedAsarUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname.toLowerCase() !== ALLOWED_UPDATE_HOST) return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  // 쿼리·해시는 허용하지 않는다(캐시 우회는 매니페스트 쪽에서만 한다).
  if (parsed.search || parsed.hash) return false;
  return /^\/[A-Za-z0-9._-]+\.asar$/.test(parsed.pathname);
}

/**
 * 서명 대상 문자열. 필드 순서·구분자가 규격이다.
 * scripts/make-desktop-update.mjs가 같은 문자열에 서명한다.
 */
export function canonicalManifestPayload(
  m: Omit<UpdateManifest, 'signature'>,
): string {
  return [
    'unm-desktop-update-v1',
    m.version,
    m.asarUrl,
    m.sha256,
    String(m.size),
    m.electronVersion,
    m.notes,
  ].join('\n');
}

export function verifyManifestSignature(
  manifest: UpdateManifest,
  publicKeyPem: string = UPDATE_PUBLIC_KEY_PEM,
): boolean {
  try {
    const key = createPublicKey(publicKeyPem);
    return cryptoVerify(
      null,
      Buffer.from(canonicalManifestPayload(manifest), 'utf-8'),
      key,
      Buffer.from(manifest.signature, 'base64'),
    );
  } catch {
    return false;
  }
}

/** 알 수 없는 JSON을 매니페스트로 검증한다. 하나라도 어긋나면 null. */
export function parseManifest(raw: unknown): UpdateManifest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const version = r.version;
  const asarUrl = r.asarUrl;
  const sha256 = typeof r.sha256 === 'string' ? r.sha256.toLowerCase() : '';
  const size = r.size;
  const electronVersion = r.electronVersion;
  const notes = typeof r.notes === 'string' ? r.notes : '';
  const signature = r.signature;
  if (typeof version !== 'string' || !VERSION_RE.test(version)) return null;
  if (typeof asarUrl !== 'string' || !isAllowedAsarUrl(asarUrl)) return null;
  if (!SHA256_RE.test(sha256)) return null;
  if (
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > MAX_ASAR_BYTES
  ) {
    return null;
  }
  if (typeof electronVersion !== 'string' || !VERSION_RE.test(electronVersion)) {
    return null;
  }
  if (notes.length > 500) return null;
  if (typeof signature !== 'string' || signature.length === 0) return null;
  return { version, asarUrl, sha256, size, electronVersion, notes, signature };
}

export type UpdateDecision =
  /** 새 버전 없음(같거나 낮음, 또는 매니페스트가 유효하지 않음). */
  | { kind: 'none' }
  /** asar 교체만으로 업데이트 가능. */
  | { kind: 'asar'; manifest: UpdateManifest }
  /** Electron 런타임이 달라 전체 ZIP을 받아야 함. */
  | { kind: 'full-download'; manifest: UpdateManifest };

/**
 * 매니페스트가 지금 앱보다 새 버전인지, asar 교체로 되는지 판정한다.
 * 서명 검증까지 통과해야 업데이트로 친다.
 */
export function decideUpdate(
  raw: unknown,
  currentVersion: string,
  currentElectronVersion: string,
  publicKeyPem: string = UPDATE_PUBLIC_KEY_PEM,
): UpdateDecision {
  const manifest = parseManifest(raw);
  if (!manifest) return { kind: 'none' };
  const cmp = compareVersions(manifest.version, currentVersion);
  if (cmp === null || cmp <= 0) return { kind: 'none' };
  if (!verifyManifestSignature(manifest, publicKeyPem)) return { kind: 'none' };
  if (manifest.electronVersion !== currentElectronVersion) {
    return { kind: 'full-download', manifest };
  }
  return { kind: 'asar', manifest };
}
