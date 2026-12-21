package com.morakmorak.overlay

/**
 * 오버레이 동작 중 Android에 의존하지 않는 순수 판정 모음.
 * 위치 버튼·드래그/고정·tick 간격처럼 실기기에서 반복 지적된 영역의
 * 핵심 규칙을 단위 테스트로 고정하기 위해 분리했다.
 */
/**
 * 친구 상호작용 종류. 공 던지기(ball)와 커졌다 작아지기(grow)만 있다.
 * (콕 찌르기·크게 인사는 제거됐다. 옛 기록 텍스트 표시는 그대로 둔다.)
 */
enum class InteractionType(val wire: String) {
    BALL("ball"),
    GROW("grow"),
    ;

    companion object {
        fun fromWire(wire: String): InteractionType? =
            entries.firstOrNull { it.wire == wire }
    }
}

/**
 * 상호작용이 어디서 시작됐는지. 공·커지기는 버튼 없이 제스처로만 시작한다.
 * MENU는 옛 outbox 기록을 읽을 때만 남아 있다(새 이벤트는 만들지 않는다).
 */
enum class InteractionOrigin(val wire: String) {
    GESTURE("gesture"),
    MENU("menu"),
    ;

    companion object {
        fun fromWire(wire: String): InteractionOrigin? =
            entries.firstOrNull { it.wire == wire }
    }
}

/**
 * 구조화된 상호작용 이벤트.
 * [to]는 대상 캐릭터 내부 키(주민 이름), [at]은 발생 시각(ms).
 * 주민 상호작용은 [Prefs]의 로컬 outbox에만 적재된다.
 */
data class InteractionEvent(
    val type: InteractionType,
    val to: String,
    val at: Long,
    val origin: InteractionOrigin,
)

object OverlayLogic {

    /** 평소 tick 간격(20fps). */
    const val TICK_MS: Long = 50L

    /** 앱별 숨김 중 tick 간격. 현재 앱 재확인만 하므로 1초면 충분하다. */
    const val HIDDEN_TICK_MS: Long = 1_000L

    /** 아무도 움직이지 않을 때 tick 간격. 상태 전이 감지만 하면 된다. */
    const val STILL_TICK_MS: Long = 250L

    /** 움직임 줄이기 + 정지 상태 tick 간격. */
    const val REDUCED_STILL_TICK_MS: Long = 500L

    /**
     * 다음 tick까지의 간격. null이면 tick을 멈춘다(재예약 안 함).
     * - 화면 꺼짐: 완전히 멈춘다. 화면 켜짐 수신기가 재개시킨다.
     *   포그라운드 서비스가 Doze에서도 20fps로 깨는 배터리 낭비를 막는다.
     * - 앱별 숨김 중: 애니메이션은 멈추고 현재 앱 확인만 1초 간격으로
     *   이어간다(숨김 해제 감지를 놓치지 않기 위해).
     * - 움직임이 있으면 평소 50ms(20fps).
     * - 전원 고정·수면·앉기 등 정지 상태면 250ms로 늦춘다.
     *   자세 전이·상태 판정은 이 간격으로 확인해도 늦지 않다.
     * - 움직임 줄이기까지 켜져 있으면 500ms.
     */
    fun tickDelayMs(
        screenOn: Boolean,
        hiddenByApp: Boolean,
        anyMotion: Boolean = true,
        reduceMotion: Boolean = false,
    ): Long? = when {
        !screenOn -> null
        hiddenByApp -> HIDDEN_TICK_MS
        anyMotion -> TICK_MS
        reduceMotion -> REDUCED_STILL_TICK_MS
        else -> STILL_TICK_MS
    }

    /**
     * 캐릭터 내용이 바뀌어 다시 그려야 하는지.
     * 창 이동만으로는 다시 그릴 필요가 없다(WindowManager가 창을
     * 옮긴다). 자세·걷기 프레임·바라보는 방향이 바뀌거나,
     * 몸짓 애니메이션·커지기·드래그 중일 때만 invalidate한다.
     * 고정·수면·앉기처럼 정지한 캐릭터는 매 tick 다시 그리지 않는다.
     */
    fun needsInvalidate(
        poseChanged: Boolean,
        walkFrameChanged: Boolean,
        facingChanged: Boolean,
        animating: Boolean,
        growing: Boolean,
        dragging: Boolean,
    ): Boolean =
        poseChanged || walkFrameChanged || facingChanged ||
            animating || growing || dragging

    /**
     * 위치 버튼을 눌렀을 때 i번째 캐릭터가 갈 가장자리 자리 비율(0~1).
     * 현재 축 좌표 순으로 정렬한 뒤 이 비율로 배정하면 서로 교차하지
     * 않고 간격을 두고 선다. 한 명이면 가운데.
     */
    fun edgeSlotFraction(index: Int, count: Int): Float = when {
        count <= 1 -> 0.5f
        else -> 0.08f + 0.84f * index.coerceIn(0, count - 1) / (count - 1)
    }

    /**
     * 드래그 판정: 맨해튼 이동 거리가 문턱(dp 환산 px)을 넘으면 드래그,
     * 그 이하는 탭이다. 서비스는 문턱으로 dp(8)을 넘긴다.
     */
    fun isDrag(dx: Float, dy: Float, thresholdPx: Float): Boolean =
        kotlin.math.abs(dx) + kotlin.math.abs(dy) > thresholdPx

    /**
     * 롱프레스 고정 토글 결과: 고정 중이었으면 해제, 아니면 고정.
     * 드래그 중 롱프레스가 걸리면 놓는 순간([pinOnDrop])에 적용한다.
     */
    fun pinAfterLongPress(currentlyPinned: Boolean): Boolean = !currentlyPinned

    /**
     * 드롭 시 고정 여부 결정.
     * - 드래그 중 롱프레스로 pinOnDrop이 켜졌으면 그 자리 고정
     * - 이미 고정된 캐릭터를 끌어서 옮겼으면 새 자리에서 고정 유지
     * - 그 외에는 고정 아님(가장자리/자유 이동으로 복귀)
     */
    fun pinOnDrop(wasDragging: Boolean, pinOnDrop: Boolean, wasPinned: Boolean): Boolean =
        wasDragging && (pinOnDrop || wasPinned)

    /** 창 좌표를 화면 안으로 자른다. */
    fun clampWindowPos(pos: Float, screenSize: Int, windowSize: Int): Float =
        pos.coerceIn(0f, maxOf(0, screenSize - windowSize).toFloat())

    // ---------- PLAN_MAIN_FEEL: 위계 재배열 (기능 추가 없음) ----------

    /**
     * 설정 탭 순서(키 이름). 앱 하단 탭과 같은 홈/그룹/캐릭터/기록/
     * 프로필로 고정한다. 감연 캠페인이 꺼져 있어도 기록 탭은 있고,
     * 그 안에서 대화 기록이 보인다.
     */
    fun settingsTabOrderKeys(messengerOnly: Boolean): List<String> =
        listOf("HOME", "GROUP", "CHARACTER", "RECORD", "PROFILE")

    /** 설정을 열 때 기본으로 뜰 탭 키. 앱 첫 화면과 같은 홈이다. */
    fun defaultSettingsTabKey(messengerOnly: Boolean): String =
        settingsTabOrderKeys(messengerOnly).first()

    /** 주민 자율 말풍선 최소 간격. 요즘의 나를 시끄럽게 하지 않고 주민을 조용히 한다. */
    const val RESIDENT_BUBBLE_INTERVAL_MS: Long = 45_000L

    /** 주민 고유행동 최소 간격(기존 45초에서 하향 조정). */
    const val SIGNATURE_INTERVAL_MS: Long = 90_000L

    /** +1 직후 주민 자율 말풍선·고유행동을 멈추는 시간. 장면의 주인공 순간을 비운다. */
    const val RESIDENT_QUIET_AFTER_PLUS_MS: Long = 4_000L

    /** +1 직후 조용한 구간인지. lastPlusAt이 0(아직 +1 없음)이면 아니다. */
    fun inResidentQuietAfterPlus(nowMs: Long, lastPlusAtMs: Long): Boolean =
        lastPlusAtMs > 0L && nowMs - lastPlusAtMs in 0 until RESIDENT_QUIET_AFTER_PLUS_MS

    /**
     * 주민 자율 말풍선을 지금 띄워도 되는지.
     * 조용히 모드이거나, 직전 말풍선에서 간격이 안 됐거나,
     * +1 직후 조용한 구간이면 띄우지 않는다.
     * 사용자가 직접 일으킨 반응(던지기·채팅 답장)은 이 판정을 쓰지 않는다.
     */
    fun residentBubbleAllowed(
        nowMs: Long,
        lastBubbleAtMs: Long,
        lastPlusAtMs: Long,
        quiet: Boolean,
    ): Boolean {
        if (quiet) return false
        if (inResidentQuietAfterPlus(nowMs, lastPlusAtMs)) return false
        return lastBubbleAtMs <= 0L ||
            nowMs - lastBubbleAtMs >= RESIDENT_BUBBLE_INTERVAL_MS
    }

    /** 주민 고유행동을 지금 해도 되는지(간격 + +1 직후 조용한 구간). */
    fun signatureAllowed(
        nowMs: Long,
        lastSignatureAtMs: Long,
        lastPlusAtMs: Long,
        quiet: Boolean,
    ): Boolean {
        if (quiet) return false
        if (inResidentQuietAfterPlus(nowMs, lastPlusAtMs)) return false
        return nowMs - lastSignatureAtMs >= SIGNATURE_INTERVAL_MS
    }

    /** +1 직후 페이스메이커가 또렷하게 걸어 좁혀지는 구간 길이. */
    const val PACE_EASE_AFTER_PLUS_MS: Long = 1_200L

    /**
     * 페이스메이커 한 tick 이동량(px).
     * 평소에는 남은 거리의 7%(최소 2.4px)로 부드럽게 따라가고,
     * +1 직후 1.2초 동안은 16%로 또렷하게 걸어 거리를 좁힌다.
     * 어느 쪽도 남은 거리와 상한(maxStepPx)을 넘지 않는다(순간이동·과속 없음).
     */
    fun pacemakerStepPx(
        distPx: Float,
        maxStepPx: Float,
        nowMs: Long,
        lastPlusAtMs: Long,
    ): Float {
        if (distPx <= 0f) return 0f
        val easing = lastPlusAtMs > 0L &&
            nowMs - lastPlusAtMs in 0 until PACE_EASE_AFTER_PLUS_MS
        val factor = if (easing) 0.16f else 0.07f
        val cap = if (easing) maxStepPx * 1.5f else maxStepPx
        return minOf(distPx, maxOf(2.4f, distPx * factor).coerceAtMost(cap))
    }

    /** 미니 패널 채팅은 접지 않는다. 입력칸이 패널에 바로 보인다. */
    fun chatCollapsedByDefault(quitPanelVisible: Boolean): Boolean = false

    // ---------- 친구 상호작용 제스처 (전 플랫폼 공통 규칙) ----------

    /** 길게 누르기 판정 시간. 모든 캐릭터의 내 화면 고정/해제에 쓴다. */
    const val LONG_PRESS_MS: Long = 600L

    /**
     * 단일 탭과 더블탭 판정 창.
     * - 내 캐릭터: 단일 탭은 기록/채팅 패널, 빠른 더블탭은 내가 커지기.
     * - 상대 캐릭터: 탭은 말랑공 던지기. 더블탭이어도 상대가 커지지 않고
     *   공 한 번만 던진다.
     */
    const val DOUBLE_TAP_WINDOW_MS: Long = 260L

    enum class TapAction { OPEN_PANEL, GROW_SELF, THROW_BALL }

    /** 탭 한 번이 확정됐을 때의 동작. [secondTap]은 판정 창 안 두 번째 탭인지. */
    fun tapAction(isMe: Boolean, secondTap: Boolean): TapAction = when {
        isMe && secondTap -> TapAction.GROW_SELF
        isMe -> TapAction.OPEN_PANEL
        else -> TapAction.THROW_BALL
    }

    /** 로컬 상호작용 outbox 상한. 넘으면 오래된 것부터 버린다. */
    const val INTERACTION_OUTBOX_MAX: Int = 100

    /** outbox에 이벤트를 쌓고 상한을 적용한 새 목록을 돌려준다. */
    fun appendInteractionOutbox(
        existing: List<InteractionEvent>,
        event: InteractionEvent,
        cap: Int = INTERACTION_OUTBOX_MAX,
    ): List<InteractionEvent> = (existing + event).takeLast(cap.coerceAtLeast(1))
}
