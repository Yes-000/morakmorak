package com.morakmorak.overlay

/**
 * 계정 표시 순수 규칙. 서버 계약: user.authProvider는
 * 'kakao'|'google'|'email'|null 중 하나다.
 */
object AccountLogic {

    /**
     * 가입 필수 동의 문서 버전(terms.html·privacy.html 시행일).
     * 서버 lib/config.js와 같아야 하며, 선택 동의(통계/공유)와 분리한다.
     */
    const val TERMS_VERSION = "2026-12-21"
    const val PRIVACY_VERSION = "2026-12-21"
    const val TERMS_URL = "https://morakmorak.pages.dev/terms.html"
    const val PRIVACY_URL = "https://morakmorak.pages.dev/privacy.html"

    /** 신규 가입(이메일/소셜)은 약관·처리방침 필수 동의를 모두 체크해야 한다. */
    fun canSignup(termsAgreed: Boolean, privacyAgreed: Boolean): Boolean =
        termsAgreed && privacyAgreed

    /** 서버 authProvider 정규화: 아는 값만 남기고 나머지는 null. */
    fun normalizeAuthProvider(raw: String?): String? =
        when (raw?.trim()?.lowercase()) {
            "kakao", "google", "email" -> raw.trim().lowercase()
            else -> null
        }

    /** 로그인 방식 문구. 모르는 값이면 null이라 지어내지 않는다. */
    fun loginProviderLabel(authProvider: String?): String? =
        when (normalizeAuthProvider(authProvider)) {
            "kakao" -> "카카오로 로그인"
            "google" -> "Google로 로그인"
            "email" -> "이메일로 로그인"
            else -> null
        }

    /**
     * 계정 삭제 때 비밀번호 재확인이 필요한지. 이메일 계정만 필요하고
     * 소셜 계정은 확인 문구로 삭제한다. 방식을 모르는 예전 세션은
     * 이메일이 있으면 비밀번호를 받는다.
     */
    fun needsPasswordForDelete(authProvider: String?, email: String?): Boolean =
        normalizeAuthProvider(authProvider) == "email" ||
            (normalizeAuthProvider(authProvider) == null && email != null)

    /** 계정 한 줄: "이름 님 · 카카오로 로그인". 방식 모르면 로그인 중으로만. */
    fun accountLine(name: String, authProvider: String?): String {
        val label = loginProviderLabel(authProvider)
        return if (label != null) "$name 님 · $label" else "$name 님 로그인 중"
    }
}
