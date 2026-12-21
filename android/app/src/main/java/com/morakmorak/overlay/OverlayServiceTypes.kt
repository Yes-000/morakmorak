package com.morakmorak.overlay

import android.view.View
import android.view.WindowManager

/**
 * OverlayService에서 분리한 상태 없는 내부 타입 모음.
 * 원래 파일 전용(private)이라 internal로만 넓혔다(동작 변경 없음).
 */

/** 생성 응답 전 임시 그룹 id 접두사. 캐시·서버에는 저장하지 않는다.
 *  OverlayService·MainActivity 낙관적 그룹 업데이트가 함께 쓴다. */
internal const val PENDING_GROUP_PREFIX = "__pending_group__"

internal class Actor(
    val name: String,
    val view: CharacterView,
    val params: WindowManager.LayoutParams,
    /** 가장자리를 따라가는 위치(가로 가장자리면 x, 세로면 y). */
    var pos: Float,
    var dir: Float,
    val speed: Float,
    var activity: String,
    var stateUntil: Long,
    /** 그 자리에 고정됨(길게 눌러 내 화면에서만 고정/해제). 움직이지 않는다. */
    var pinned: Boolean = false,
    /** 드래그로 가장자리에서 떨어진 곳에 놓여 그 근처를 맴도는 중. */
    var freeMode: Boolean = false,
    var anchorX: Float = 0f,
    var anchorY: Float = 0f,
    var targetX: Float = 0f,
    var targetY: Float = 0f,
    var freePauseUntil: Long = 0L,
    var dragging: Boolean = false,
    /** 창 왼쪽 위 좌표의 실수값. params.x/y(정수)는 여기서 반올림해 동기화한다.
     *  정수 좌표만 쓰면 작은 분리 이동이 잘려 떨림이 생긴다. */
    var fx: Float = 0f,
    var fy: Float = 0f,
    /** 자유 이동 속도(px/tick). 감쇠를 걸어 부드럽게 방향을 바꾼다. */
    var velX: Float = 0f,
    var velY: Float = 0f,
    /** 방향 전환 쿨다운: 이 시각 전에는 다시 방향을 바꾸지 않는다(왔다갔다 방지). */
    var turnCooldownUntil: Long = 0L,
    /** 겹치지 않는 자리로 부드럽게 밀려나는 중(드롭·고정 직후). */
    var settling: Boolean = false,
    var settleX: Float = 0f,
    var settleY: Float = 0f,
    /** 밀려나기가 끝난 뒤 취할 자세. */
    var settlePose: Pose = Pose.IDLE,
    /** 위치 버튼으로 가장자리까지 걸어가는 중(settle의 걷기 버전). */
    var relocating: Boolean = false,
    /** 자유 이동이 장애물에 막혀 제자리인 채로 있는 시작 시각. */
    var freeBlockedSince: Long = 0L,
    /** 커졌다 작아지기로 일시 확대 중. 이동·크기 반영을 잠시 멈춘다. */
    var growing: Boolean = false,
    /** 캐릭터 본체만 받는 투명 터치 창. 시각 창(말풍선·이름표 포함)은
     *  FLAG_NOT_TOUCHABLE이라 그 영역 터치는 아래 앱으로 통과한다. */
    var touchView: View? = null,
    var touchParams: WindowManager.LayoutParams? = null,
)

internal data class Def(
    val name: String, val variant: String, val pose: Pose,
    val emoji: String = "", val statusMsg: String = "",
)

// 앱 하단 탭과 같은 구조·순서: 홈/그룹/캐릭터/기록/프로필.
internal enum class SettingsTab { HOME, GROUP, CHARACTER, RECORD, PROFILE }

internal enum class SoundKind { SEND, RECEIVE, THROW, HIT }

internal data class PaceTarget(
    val tx: Float,
    val ty: Float,
    val pose: Pose,
    /** 목표가 내 반대편이라 내 옆을 돌아가야 하는지. */
    val detour: Boolean,
)
