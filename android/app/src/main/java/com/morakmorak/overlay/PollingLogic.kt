package com.morakmorak.overlay

/**
 * 그룹 이벤트 적응형 폴링 간격(순수 규칙). 웹 polling.ts와 같은 기준이다.
 *
 * - 최근 변화(이벤트 수신)나 내 활동이 있으면 15초를 유지하고,
 *   조용해지면 30초 → 60초로 단계적으로 넓힌다(무료 티어 요청 절감).
 * - 화면 꺼짐/특정 앱에서 숨김 중에는 앱 밖 알림을 켠 경우에만
 *   60초로 계속 받고, 알림이 꺼져 있으면 멈춘다(null). 화면이 다시
 *   켜지거나 숨김이 풀리면 호출 쪽이 즉시 1회 폴링으로 재개한다.
 * - 연속 실패하면 지수 백오프한다(상한 120초). 기본 간격보다
 *   짧아지지는 않는다.
 * - 동시 접속 클라이언트가 같은 순간에 몰리지 않게 ±10% 흔든다.
 *
 * presence heartbeat를 겸하므로 상한(120초)은 서버 online 판정 창
 * (15분)보다 훨씬 짧다. 숨김으로 멈추면 자리비움으로 보이는 것이
 * 의도된 동작이다(웹과 동일).
 */
object PollingLogic {

    /** 활성 구간 간격(기존 15초 그대로). */
    const val ACTIVE_MS: Long = 15_000L

    /** 숨김(화면 꺼짐/앱별 숨김) 중 알림용 간격. */
    const val HIDDEN_MS: Long = 60_000L

    /** 연속 실패 백오프 상한. */
    const val ERROR_BACKOFF_MAX_MS: Long = 120_000L

    /** 지터 비율(±10%). */
    const val JITTER_RATIO: Double = 0.1

    /** 마지막 신호 후 [idleMs]가 지났을 때의 기본 간격(단계 확대). */
    fun intervalForIdle(idleMs: Long): Long = when {
        idleMs < 60_000L -> ACTIVE_MS
        idleMs < 180_000L -> 30_000L
        else -> 60_000L
    }

    /**
     * 다음 폴링까지의 지연(ms). null이면 예약하지 않는다(숨김 중단).
     *
     * @param idleMs 마지막 신호(변화 수신/내 활동) 후 지난 시간
     * @param screenOn 화면 켜짐 여부
     * @param hiddenByApp 특정 앱에서 캐릭터를 숨기는 중인지
     * @param notifyOutside 앱 밖 알림 켜짐 여부(숨김 중 계속 받을지)
     * @param errorStreak 연속 실패 횟수(성공하면 0)
     * @param random01 0..1 난수. 0.5면 지터 없음(테스트용)
     */
    fun nextDelayMs(
        idleMs: Long,
        screenOn: Boolean,
        hiddenByApp: Boolean,
        notifyOutside: Boolean,
        errorStreak: Int,
        random01: Double,
    ): Long? {
        val hidden = !screenOn || hiddenByApp
        if (hidden) {
            if (!notifyOutside) return null
            return jitter(HIDDEN_MS, random01)
        }
        var delay = intervalForIdle(idleMs.coerceAtLeast(0L))
        if (errorStreak > 0) {
            // 15초 * 2^streak, 상한 120초. streak가 커도 넘치지 않게 자른다.
            val shift = errorStreak.coerceAtMost(3)
            val backoff = minOf(ERROR_BACKOFF_MAX_MS, ACTIVE_MS shl shift)
            delay = maxOf(delay, backoff)
        }
        return jitter(delay, random01)
    }

    private fun jitter(ms: Long, random01: Double): Long {
        val r = random01.coerceIn(0.0, 1.0)
        val factor = 1.0 + (r * 2.0 - 1.0) * JITTER_RATIO
        return maxOf(0L, Math.round(ms * factor))
    }
}
