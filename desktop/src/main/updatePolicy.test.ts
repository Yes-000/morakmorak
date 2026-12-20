import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  canonicalManifestPayload,
  compareVersions,
  decideUpdate,
  isAllowedAsarUrl,
  parseManifest,
  type UpdateManifest,
} from './updatePolicy';
import { buildHelperScript } from './updateHelper';

// 테스트 전용 키. 실제 배포 키와 무관하다.
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const TEST_PUBLIC_PEM = publicKey.export({
  type: 'spki',
  format: 'pem',
}) as string;

function signedManifest(
  overrides: Partial<UpdateManifest> = {},
): UpdateManifest {
  const base: Omit<UpdateManifest, 'signature'> = {
    version: '0.15.0',
    asarUrl: 'https://morakmorak.pages.dev/UnM-app.asar',
    sha256: 'a'.repeat(64),
    size: 700_000,
    electronVersion: '39.8.10',
    notes: '새 버전이에요.',
    ...overrides,
  };
  const signature = cryptoSign(
    null,
    Buffer.from(canonicalManifestPayload(base), 'utf-8'),
    privateKey,
  ).toString('base64');
  return { ...base, signature };
}

describe('compareVersions', () => {
  it('x.y.z를 숫자로 비교한다', () => {
    expect(compareVersions('0.15.0', '0.14.20')).toBeGreaterThan(0);
    expect(compareVersions('0.14.20', '0.14.20')).toBe(0);
    expect(compareVersions('0.14.9', '0.14.20')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
  });

  it('형식이 틀리면 null', () => {
    expect(compareVersions('0.15', '0.14.20')).toBeNull();
    expect(compareVersions('v0.15.0', '0.14.20')).toBeNull();
    expect(compareVersions('0.15.0-beta', '0.14.20')).toBeNull();
  });
});

describe('isAllowedAsarUrl', () => {
  it('허용목록 호스트의 .asar만 받는다', () => {
    expect(
      isAllowedAsarUrl('https://morakmorak.pages.dev/UnM-app.asar'),
    ).toBe(true);
    expect(isAllowedAsarUrl('http://morakmorak.pages.dev/UnM-app.asar')).toBe(false);
    expect(isAllowedAsarUrl('https://evil.example.com/UnM-app.asar')).toBe(false);
    expect(
      isAllowedAsarUrl('https://morakmorak.pages.dev.evil.com/UnM-app.asar'),
    ).toBe(false);
    expect(
      isAllowedAsarUrl('https://user@morakmorak.pages.dev/UnM-app.asar'),
    ).toBe(false);
    expect(
      isAllowedAsarUrl('https://morakmorak.pages.dev:8443/UnM-app.asar'),
    ).toBe(false);
    expect(isAllowedAsarUrl('https://morakmorak.pages.dev/UnM-app.zip')).toBe(false);
    expect(
      isAllowedAsarUrl('https://morakmorak.pages.dev/win/UnM-app.asar'),
    ).toBe(false);
    expect(
      isAllowedAsarUrl('https://morakmorak.pages.dev/UnM-app.asar?x=1'),
    ).toBe(false);
  });
});

describe('parseManifest', () => {
  it('정상 매니페스트를 읽는다', () => {
    expect(parseManifest(signedManifest())).not.toBeNull();
  });

  it('크기 상한·해시 형식·버전 형식을 벗어나면 버린다', () => {
    expect(parseManifest(signedManifest({ size: 21 * 1024 * 1024 }))).toBeNull();
    expect(parseManifest(signedManifest({ size: 0 }))).toBeNull();
    expect(parseManifest(signedManifest({ sha256: 'xyz' }))).toBeNull();
    expect(parseManifest(signedManifest({ version: 'latest' }))).toBeNull();
    expect(parseManifest(null)).toBeNull();
    expect(parseManifest('nope')).toBeNull();
  });
});

describe('decideUpdate', () => {
  it('새 버전 + 같은 Electron이면 asar 교체', () => {
    const d = decideUpdate(
      signedManifest(),
      '0.14.20',
      '39.8.10',
      TEST_PUBLIC_PEM,
    );
    expect(d.kind).toBe('asar');
  });

  it('Electron이 다르면 전체 다운로드 안내', () => {
    const d = decideUpdate(
      signedManifest({ electronVersion: '40.0.0' }),
      '0.14.20',
      '39.8.10',
      TEST_PUBLIC_PEM,
    );
    expect(d.kind).toBe('full-download');
  });

  it('같거나 낮은 버전은 업데이트 없음', () => {
    expect(
      decideUpdate(signedManifest({ version: '0.14.20' }), '0.14.20', '39.8.10', TEST_PUBLIC_PEM).kind,
    ).toBe('none');
    expect(
      decideUpdate(signedManifest({ version: '0.14.19' }), '0.14.20', '39.8.10', TEST_PUBLIC_PEM).kind,
    ).toBe('none');
  });

  it('서명이 없거나 내용이 바뀌면 업데이트 없음', () => {
    const good = signedManifest();
    expect(
      decideUpdate({ ...good, signature: '' }, '0.14.20', '39.8.10', TEST_PUBLIC_PEM).kind,
    ).toBe('none');
    // 서명 뒤 해시를 바꾸면 서명 검증에서 걸린다.
    expect(
      decideUpdate({ ...good, sha256: 'b'.repeat(64) }, '0.14.20', '39.8.10', TEST_PUBLIC_PEM).kind,
    ).toBe('none');
    // 다른 키로 서명한 매니페스트도 걸린다.
    const other = generateKeyPairSync('ed25519');
    const forged = {
      ...good,
      signature: cryptoSign(
        null,
        Buffer.from(canonicalManifestPayload(good), 'utf-8'),
        other.privateKey,
      ).toString('base64'),
    };
    expect(decideUpdate(forged, '0.14.20', '39.8.10', TEST_PUBLIC_PEM).kind).toBe('none');
  });
});

describe('buildHelperScript', () => {
  it('종료 대기·백업·복원·재실행·pending 정리를 담는다', () => {
    const script = buildHelperScript();
    // 실행하지 않고 구문만 검사한다(괄호 누락 같은 사고 방지).
    expect(() => new Script(script)).not.toThrow();
    expect(script).toContain('alive(pid)');
    expect(script).toContain("installedAsar + '.bak'");
    expect(script).toContain('fs.copyFileSync(backup, installedAsar)');
    expect(script).toContain('delete env.ELECTRON_RUN_AS_NODE');
    expect(script).toContain('fs.rmSync(pendingFile');
    // 배치/PowerShell을 거치지 않는다.
    expect(script).not.toContain('powershell');
    expect(script).not.toContain('cmd.exe');
  });
});
