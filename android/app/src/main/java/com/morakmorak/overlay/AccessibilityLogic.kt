package com.morakmorak.overlay

/**
 * 알림·접근성 순수 규칙 (전 플랫폼 공통 기준).
 * - 앱 밖 알림: 채팅·파일·말랑공·커지기를 알리되 본문·파일명은 넣지
 *   않는다(잠금화면 노출 방지). 조용히 모드에서는 알리지 않는다.
 * - 테마: 시스템/라이트/다크. 글자 크기: 보통/크게/아주 크게.
 * - 움직임 줄이기: 앱 설정 또는 기기 애니메이터 배율 0이면 줄인다.
 */
object AccessibilityLogic {

    /** 알림 본문. 알릴 종류가 아니면 null. */
    fun notificationBody(type: String, fromName: String, groupName: String?): String? {
        val name = fromName.trim().ifBlank { "친구" }
        val where = groupName?.trim()?.takeIf { it.isNotEmpty() }
            ?.let { " ($it)" } ?: ""
        return when (type) {
            "chat" -> "$name 님이$where 메시지를 보냈어요."
            "file" -> "$name 님이$where 파일을 보냈어요."
            "ball" -> "$name 님이$where 말랑공을 던졌어요."
            "grow" -> "$name 님이$where 커졌다 작아졌어요."
            else -> null
        }
    }

    /**
     * 앱 밖 알림을 띄울지. 캐릭터가 지금 화면에 보이면 말풍선으로
     * 이미 알 수 있어 중복 알림을 만들지 않는다.
     */
    fun shouldNotifyOutside(
        enabled: Boolean,
        quiet: Boolean,
        actorVisible: Boolean,
        screenOn: Boolean,
    ): Boolean = enabled && !quiet && (!actorVisible || !screenOn)

    /** 테마 모드 정규화: system/light/dark만 허용. */
    fun normalizeThemeMode(raw: String?): String =
        if (raw == "light" || raw == "dark") raw else "system"

    /** 실제 다크 여부: 모드가 system이면 기기 설정을 따른다. */
    fun resolveDark(themeMode: String, systemDark: Boolean): Boolean =
        when (normalizeThemeMode(themeMode)) {
            "dark" -> true
            "light" -> false
            else -> systemDark
        }

    /** 글자 크기 배율 정규화: 1 / 1.125 / 1.25만 허용. */
    fun normalizeTextScale(raw: Float): Float =
        if (raw == 1.125f || raw == 1.25f) raw else 1f

    /**
     * 움직임 줄이기 여부. 앱 설정을 켰거나, 기기 애니메이터 배율이
     * 0(애니메이션 끄기)이면 줄인다.
     */
    fun shouldReduceMotion(prefOn: Boolean, animatorDurationScale: Float): Boolean =
        prefOn || animatorDurationScale == 0f

    /** 화면 꺼짐 폴링 간격: 알림을 위해 느리게라도 계속 확인한다. */
    fun groupPollDelayMs(screenOn: Boolean, baseMs: Long): Long =
        if (screenOn) baseMs else maxOf(baseMs, 60_000L)
}
