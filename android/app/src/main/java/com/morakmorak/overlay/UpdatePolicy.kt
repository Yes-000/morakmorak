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
