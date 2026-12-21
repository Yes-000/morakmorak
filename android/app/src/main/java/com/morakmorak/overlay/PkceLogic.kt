package com.morakmorak.overlay

import java.security.MessageDigest
import java.util.Base64

/**
 * 딥링크 기기 바인딩(PKCE, RFC 7636) 순수 규칙.
 *
 * 소셜 로그인을 시작할 때 이 기기에서만 아는 verifier를 만들고,
 * 그 해시인 code_challenge만 OAuth start URL에 실어 보낸다.
 * 딥링크로 돌아온 code를 교환할 때 code_verifier를 함께 제출하므로,
 * 딥링크 code를 가로챈 다른 기기/앱은 verifier가 없어 교환할 수 없다.
 *
 * 서버 계약: start 쿼리 `code_challenge`(+`code_challenge_method=S256`),
 * exchange 본문 `code_verifier`.
 */
object PkceLogic {

    /** verifier 원본 바이트 수. base64url로 43자가 된다. */
    const val VERIFIER_BYTES: Int = 32

    /** 저장된 verifier 유효 시간. 이 안에 교환이 끝나야 한다. */
    const val VERIFIER_TTL_MS: Long = 10L * 60L * 1000L

    private val unreserved = Regex("[A-Za-z0-9\\-._~]+")

    /** 무작위 바이트(32바이트 이상)로 verifier를 만든다. */
    fun verifierFromBytes(bytes: ByteArray): String {
        require(bytes.size >= VERIFIER_BYTES) { "verifier 바이트가 부족해요" }
        return base64Url(bytes)
    }

    /** code_challenge = BASE64URL(SHA256(verifier)) (S256). */
    fun challengeFor(verifier: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(verifier.toByteArray(Charsets.US_ASCII))
        return base64Url(digest)
    }

    /** RFC 7636 verifier 형식(43~128자, unreserved 문자만)인지. */
    fun isValidVerifier(verifier: String?): Boolean =
        verifier != null &&
            verifier.length in 43..128 &&
            unreserved.matches(verifier)

    /** 저장 시각 기준 verifier가 아직 유효한지. */
    fun isFresh(createdAtMs: Long, nowMs: Long): Boolean =
        createdAtMs > 0L && nowMs - createdAtMs in 0..VERIFIER_TTL_MS

    private fun base64Url(bytes: ByteArray): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
}
