package com.morakmorak.overlay

import java.net.URI

/**
 * 인앱 업데이트 다운로드 검증(순수 함수, Android 비의존).
 *
 * version.json이 가리키는 apkUrl을 그대로 믿지 않는다:
 * - HTTPS만, 호스트는 허용목록(morakmorak.pages.dev)만
 * - 사용자정보(userinfo)·비표준 포트 금지, 경로는 .apk로 끝나야 함
 * - 리다이렉트도 매 단계 같은 검증을 통과해야 하고 횟수 상한이 있음
 * - 다운로드 크기 상한([MAX_APK_BYTES])을 넘으면 중단
 *
 * 서명 검증은 안드로이드 설치 단계가 한다(기존 설치와 서명이 다르면
 * 설치 거부). 이 정책은 그 앞단에서 엉뚱한 출처·거대 파일·리다이렉트
 * 체인을 끊는 역할이다.
 */
object UpdatePolicy {

    /** 업데이트 APK를 받을 수 있는 유일한 호스트. */
    val ALLOWED_HOSTS: Set<String> = setOf("morakmorak.pages.dev")

    /** APK 크기 상한. 현재 APK는 1MB 미만이라 20MB면 충분한 여유다. */
    const val MAX_APK_BYTES: Long = 20L * 1024 * 1024

    /** 따라갈 리다이렉트 최대 횟수. */
    const val MAX_REDIRECTS: Int = 3

    /** 직접배포 빌드만 선언하는 자체 업데이트 설치 권한. */
    const val INSTALL_PACKAGES_PERMISSION: String =
        "android.permission.REQUEST_INSTALL_PACKAGES"

    /** Google Play 설치본의 설치자 패키지명. */
    const val PLAY_INSTALLER_PACKAGE: String = "com.android.vending"

    /**
     * 스토어 빌드인지 판정한다(순수 함수).
     *
     * 스토어 AAB(build-aab.sh)는 매니페스트에서
     * REQUEST_INSTALL_PACKAGES를 제거하므로, 선언 권한 목록에 그 권한이
     * 없으면 스토어 빌드다. Play에서 설치된 경우도 스토어 빌드로 본다
     * (권한이 남아 있어도 자체 업데이트로 우회하면 안 된다).
     * 권한 목록을 읽지 못한 경우(null)는 기존 직접배포 동작을 깨지
     * 않도록 스토어 빌드가 아닌 것으로 본다 — 직접배포 매니페스트에는
     * 권한이 선언돼 있어 정상 기기에서는 목록이 항상 읽힌다.
     */
    fun isStoreBuild(
        requestedPermissions: Collection<String>?,
        installerPackage: String?,
    ): Boolean {
        if (installerPackage == PLAY_INSTALLER_PACKAGE) return true
        return requestedPermissions != null &&
            INSTALL_PACKAGES_PERMISSION !in requestedPermissions
    }

    enum class UpdateDecision { NONE, RECOMMENDED, FORCED }

    /**
     * 설치 경로별로 지금 받을 수 있는 최신 versionCode.
     * 직접배포는 version.json의 versionCode, Play 빌드는 심사 승인·게시된
     * storeVersionCode만 본다. 심사 중인 버전을 미리 알리면 Play에
     * 업데이트가 없어 혼란만 주므로 store 값이 없으면 0(알림 없음)이다.
     */
    fun availableVersionCode(
        directVersionCode: Int,
        storeVersionCode: Int,
        storeBuild: Boolean,
    ): Int = if (storeBuild) storeVersionCode else directVersionCode

    fun hasNewerVersion(currentVersionCode: Int, availableVersionCode: Int): Boolean =
        currentVersionCode > 0 && availableVersionCode > currentVersionCode

    /** 자동 안내 다이얼로그는 같은 버전을 하루에 한 번만 띄운다. 배너는 계속 보인다. */
    fun shouldShowUpdateDialog(
        versionCode: Int,
        lastShownVersionCode: Int,
        lastShownAtMs: Long,
        nowMs: Long,
    ): Boolean = versionCode > 0 && (
        versionCode != lastShownVersionCode ||
            nowMs - lastShownAtMs >= UPDATE_DIALOG_INTERVAL_MS
        )

    const val UPDATE_DIALOG_INTERVAL_MS: Long = 24L * 60 * 60 * 1000

    /**
     * /app-config 최소 버전 판정(OPERATIONS_D.md 2장).
     * - current < minVersionCode(>0)면 FORCED: 닫을 수 없는 안내로
     *   스토어/자체 업데이트로 보낸다. 로컬 기록은 지우지 않는다.
     * - latest를 모르면(latestKnown=false) 권장 안내를 띄우지 않는다.
     * - 버전을 못 읽으면(current<=0) 강제하지 않는다(오탐으로 잠그지 않음).
     */
    fun decideUpdate(
        currentVersionCode: Int,
        minVersionCode: Int,
        latestVersionCode: Int,
        latestKnown: Boolean,
    ): UpdateDecision {
        if (currentVersionCode <= 0) return UpdateDecision.NONE
        if (minVersionCode > 0 && currentVersionCode < minVersionCode) {
            return UpdateDecision.FORCED
        }
        if (latestKnown && latestVersionCode > currentVersionCode) {
            return UpdateDecision.RECOMMENDED
        }
        return UpdateDecision.NONE
    }

    fun isAllowedApkUrl(url: String): Boolean {
        val uri = runCatching { URI(url.trim()) }.getOrNull() ?: return false
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        if (host !in ALLOWED_HOSTS) return false
        if (uri.userInfo != null) return false
        if (uri.port != -1 && uri.port != 443) return false
        val path = uri.path ?: return false
        return path.endsWith(".apk", ignoreCase = true)
    }

    /**
     * 리다이렉트 목적지 검증. 상대 경로 Location은 현재 URL 기준으로
     * 풀어서 같은 허용목록 검증을 적용한다. 허용되지 않으면 null.
     */
    fun resolveRedirect(currentUrl: String, location: String?): String? {
        if (location.isNullOrBlank()) return null
        val resolved = runCatching {
            URI(currentUrl).resolve(location.trim()).toString()
        }.getOrNull() ?: return null
        return resolved.takeIf { isAllowedApkUrl(it) }
    }

    /** Content-Length가 상한을 넘는지. 모르면(-1) 스트리밍 중 검사로 넘긴다. */
    fun exceedsSizeLimit(contentLength: Long): Boolean =
        contentLength > MAX_APK_BYTES

    /** 지금까지 받은 바이트가 상한을 넘었는지(스트리밍 중 검사). */
    fun downloadedTooMuch(downloadedBytes: Long): Boolean =
        downloadedBytes > MAX_APK_BYTES
}
