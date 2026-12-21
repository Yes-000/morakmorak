package com.morakmorak.overlay

import java.util.Base64

/**
 * 채팅 재전송 큐 한 건. [clientRequestId]는 멱등키라 같은 건을
 * 몇 번 다시 보내도 서버에 한 번만 기록된다(서버 계약).
 * 그룹마다 한 건씩 쌓인다(표시 그룹 전부로 보내는 기존 동작 유지).
 */
data class PendingChat(
    val groupId: String,
    val body: String,
    val clientRequestId: String,
    val attempts: Int = 0,
    val nextRetryAtMs: Long = 0L,
    val createdAtMs: Long = 0L,
)

/**
 * 채팅 재전송 큐 순수 규칙: 적재(중복·상한), 재시도 간격,
 * 재시도 가능 여부, 저장 문자열 변환.
 *
 * 저장 형식은 줄 단위 탭 구분 + 본문/그룹/id의 base64url이다.
 * org.json에 기대지 않아 단위 테스트에서 그대로 검증할 수 있고,
 * 깨진 줄은 읽을 때 버린다(큐 전체를 잃지 않는다).
 */
object ChatOutboxLogic {

    /** 큐 상한. 넘으면 오래된 것부터 버린다. */
    const val MAX_PENDING: Int = 100

    /** 첫 재시도 간격. 이후 2배씩, 상한 5분. */
    const val RETRY_BASE_MS: Long = 5_000L
    const val RETRY_MAX_MS: Long = 5L * 60L * 1000L

    /** 이보다 오래된 큐는 버린다(뒤늦게 옛말이 도착하지 않게). */
    const val MAX_AGE_MS: Long = 24L * 60L * 60L * 1000L

    /** 큐에 넣은 새 목록. 같은 멱등키가 이미 있으면 그대로 둔다. */
    fun enqueue(
        existing: List<PendingChat>,
        item: PendingChat,
        nowMs: Long,
    ): List<PendingChat> {
        val fresh = prune(existing, nowMs)
        if (fresh.any { it.clientRequestId == item.clientRequestId }) {
            return fresh
        }
        return (fresh + item).takeLast(MAX_PENDING)
    }

    /** 오래된 항목을 버린 목록. */
    fun prune(items: List<PendingChat>, nowMs: Long): List<PendingChat> =
        items.filter { nowMs - it.createdAtMs <= MAX_AGE_MS }
            .takeLast(MAX_PENDING)

    /** 지금 보낼 수 있는 항목(재시도 시각이 지난 것, 오래된 순). */
    fun due(items: List<PendingChat>, nowMs: Long): List<PendingChat> =
        prune(items, nowMs)
            .filter { it.nextRetryAtMs <= nowMs }
            .sortedBy { it.createdAtMs }

    /** 다음 재시도까지 기다릴 시간. 보낼 게 없으면 null. */
    fun nextRetryDelayMs(items: List<PendingChat>, nowMs: Long): Long? {
        val next = prune(items, nowMs).minOfOrNull { it.nextRetryAtMs }
            ?: return null
        return (next - nowMs).coerceAtLeast(0L)
    }

    /** [attempts]번 실패한 뒤 다음 시도까지의 간격(지수 백오프). */
    fun retryDelayMs(attempts: Int): Long {
        val shift = (attempts - 1).coerceIn(0, 6)
        return minOf(RETRY_MAX_MS, RETRY_BASE_MS shl shift)
    }

    /** 실패한 항목을 다음 재시도 시각으로 미룬 사본. */
    fun rescheduled(item: PendingChat, nowMs: Long): PendingChat {
        val attempts = item.attempts + 1
        return item.copy(
            attempts = attempts,
            nextRetryAtMs = nowMs + retryDelayMs(attempts),
        )
    }

    /**
     * 다시 보내도 되는 실패인지.
     * - 네트워크 오류(status 0)·408·429·5xx: 재시도
     * - 그 외 4xx(권한 없음·차단·잘못된 입력 등): 다시 보내도
     *   같은 결과라 버린다. 특히 401은 다른 계정으로 로그인한 뒤
     *   옛 채팅이 나가지 않게 버린다.
     */
    fun isRetryable(status: Int): Boolean =
        status == 0 || status == 408 || status == 429 || status >= 500

    fun encode(items: List<PendingChat>): String =
        items.joinToString("\n") { item ->
            listOf(
                b64(item.groupId),
                b64(item.clientRequestId),
                item.attempts.toString(),
                item.nextRetryAtMs.toString(),
                item.createdAtMs.toString(),
                b64(item.body),
            ).joinToString("\t")
        }

    fun decode(raw: String?): List<PendingChat> {
        if (raw.isNullOrBlank()) return emptyList()
        return raw.split("\n").mapNotNull { line ->
            val parts = line.split("\t")
            if (parts.size != 6) return@mapNotNull null
            val groupId = unb64(parts[0]) ?: return@mapNotNull null
            val requestId = unb64(parts[1]) ?: return@mapNotNull null
            val body = unb64(parts[5]) ?: return@mapNotNull null
            if (groupId.isBlank() || requestId.isBlank() || body.isBlank()) {
                return@mapNotNull null
            }
            PendingChat(
                groupId = groupId,
                body = body,
                clientRequestId = requestId,
                attempts = parts[2].toIntOrNull()?.coerceAtLeast(0) ?: 0,
                nextRetryAtMs = parts[3].toLongOrNull() ?: 0L,
                createdAtMs = parts[4].toLongOrNull() ?: 0L,
            )
        }.takeLast(MAX_PENDING)
    }

    private fun b64(text: String): String =
        Base64.getUrlEncoder().withoutPadding()
            .encodeToString(text.toByteArray(Charsets.UTF_8))

    private fun unb64(text: String): String? = runCatching {
        String(Base64.getUrlDecoder().decode(text), Charsets.UTF_8)
    }.getOrNull()
}
