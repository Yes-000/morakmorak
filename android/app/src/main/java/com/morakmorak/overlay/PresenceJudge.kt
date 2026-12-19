package com.morakmorak.overlay

/**
 * 캐릭터 상태 자동 판정(순수 함수). 웹/데스크톱과 같은 규칙을 쓴다.
 *
 * - 화면 켜짐 + 최근 상호작용(awayMinutes 이내) → 활동중(online)
 * - 화면 꺼짐, 또는 awayMinutes 동안 상호작용 없음 → 자리비움(away)
 * - 화면 꺼짐/무상호작용이 1시간 경과 → 오프라인(offline)
 * - awayMinutes=0은 "전환 끔"(웹/데스크톱과 통일): 무상호작용만으로는
 *   자리비움이 되지 않는다. 화면 꺼짐 자리비움과 1시간 오프라인은 그대로다.
 *
 * 상호작용 시각과 화면 꺼진 시각을 따로 받는다. 화면을 끈 지 얼마 안 됐어도
 * 그 전에 이미 오래 무상호작용이었다면 오프라인을 유지하고, 반대로 방금까지
 * 쓰다가 화면을 끄면 즉시 자리비움이 됐다가 1시간 뒤 오프라인이 된다.
 */
object PresenceJudge {
    const val ONLINE = "online"
    const val AWAY = "away"
    const val OFFLINE = "offline"

    /** 자리비움 판정까지의 무상호작용 시간 기본값(분). */
    const val DEFAULT_AWAY_MINUTES = 5

    /** 오프라인 판정까지의 화면 꺼짐/무상호작용 시간. */
    const val OFFLINE_AFTER_MS = 60L * 60 * 1000

    fun judge(
        screenOn: Boolean,
        lastInteractionAt: Long,
        screenOffAt: Long,
        now: Long,
        awayMinutes: Int,
    ): String {
        val idleMs = (now - lastInteractionAt).coerceAtLeast(0L)
        if (!screenOn) {
            // 화면 꺼진 시각을 모르면(0) 마지막 상호작용부터 꺼져 있었다고 본다.
            val offMs = if (screenOffAt > 0L) {
                (now - screenOffAt).coerceAtLeast(0L)
            } else {
                idleMs
            }
            return if (maxOf(offMs, idleMs) >= OFFLINE_AFTER_MS) OFFLINE else AWAY
        }
        // awayMinutes=0(또는 음수)은 전환 끔: 자리비움 단계를 건너뛴다.
        if (awayMinutes <= 0) {
            return if (idleMs >= OFFLINE_AFTER_MS) OFFLINE else ONLINE
        }
        val awayMs = awayMinutes.coerceIn(1, 59) * 60_000L
        return when {
            idleMs >= OFFLINE_AFTER_MS -> OFFLINE
            idleMs >= awayMs -> AWAY
            else -> ONLINE
        }
    }

    /** 상태 라벨. 모든 화면에서 활동중/자리비움/오프라인으로 통일한다. */
    fun label(presence: String): String = when (presence) {
        AWAY -> "자리비움"
        OFFLINE -> "오프라인"
        else -> "활동중"
    }
}
