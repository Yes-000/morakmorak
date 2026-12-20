package com.morakmorak.overlay

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * 크림+라벤더 공용 테마. 색이 비슷해 구분이 안 가던 문제를
 * 명도차 + 테두리 + 그림자(elevation)로 푼다:
 * - 선택 칩·탭: 진한 라벤더 채움 + 흰 글씨 + 굵게 + 그림자
 * - 비선택 칩·탭: 옅은 크림 채움 + 테두리 + 진한 글씨 (투명도로 흐리지 않음)
 * - 카드: 배경보다 밝은 채움 + 테두리 + 그림자
 * - 버튼 위계: 핵심(진한 채움+그림자) > 보조(흰 채움+테두리) > 위험(붉은 테두리)
 */
internal object UiTheme {
    // 배경·카드
    const val BG: Int = 0xFFF3EDE3.toInt() // 페이지 크림(카드보다 한 단계 어둡게)
    const val PANEL: Int = 0xFFFFFCF7.toInt()
    const val CARD: Int = 0xFFFFFCF7.toInt()
    const val CARD_LAVENDER: Int = 0xFFE3D9F0.toInt() // 강조 카드(기존보다 진하게)
    const val CARD_CREAM: Int = 0xFFF1E7D8.toInt()
    const val CARD_BORDER: Int = 0xFFD9C9B4.toInt()
    const val CARD_LAVENDER_BORDER: Int = 0xFFB7A6D4.toInt()

    // 칩·탭
    const val SELECTED: Int = 0xFF5B4A6E.toInt() // 선택: 진한 라벤더
    const val SELECTED_BORDER: Int = 0xFF42334F.toInt()
    const val SELECTED_TINT: Int = 0xFFD8CBEA.toInt() // 셀 선택 배경(진한 옅은 라벤더)
    const val UNSELECTED: Int = 0xFFF1EAE0.toInt()
    const val UNSELECTED_BORDER: Int = 0xFFCDBFA9.toInt()

    // 버튼
    const val PRIMARY: Int = 0xFF5B4A6E.toInt()
    const val PRIMARY_BORDER: Int = 0xFF42334F.toInt()
    const val SOFT: Int = 0xFFE9E0F4.toInt()
    const val SOFT_BORDER: Int = 0xFFB7A6D4.toInt()
    const val SECONDARY: Int = 0xFFFFFCF7.toInt()
    const val SECONDARY_BORDER: Int = 0xFFC4B49C.toInt()
    const val DANGER_BG: Int = 0xFFF8E7E3.toInt()
    const val DANGER_BORDER: Int = 0xFFD29A90.toInt()
    const val DANGER_TEXT: Int = 0xFFB3261E.toInt()

    // 글자·입력
    const val TEXT: Int = 0xFF2E2A24.toInt()
    const val MUTED: Int = 0xFF665C4F.toInt()
    const val ACCENT: Int = 0xFF5B4A6E.toInt()
    const val ON_SELECTED: Int = 0xFFFFFCF7.toInt()
    const val INPUT_BG: Int = 0xFFFFFCF7.toInt()
    const val INPUT_BORDER: Int = 0xFFC4B49C.toInt()

    /**
     * 버튼·카드 elevation 그림자가 중간 컨테이너 경계에서 끊기지
     * 않게 한다. 경계는 스크롤 뷰포트 하나만 지킨다:
     * - ScrollView/HorizontalScrollView: clip 유지. 뷰포트 밖(헤더·
     *   탭바·패널 밖)으로는 내용이 절대 그려지지 않는다.
     * - 그 안의 일반 컨테이너: clip 해제. 그림자가 이웃 마진·패딩
     *   공간으로 자연스럽게 번진다.
     * 이전에는 안쪽 컨테이너까지 전부 clip이라 박스 그림자가
     * 경계에서 뚝 끊겨 보였다. 반대로 스크롤 자체의 clip까지
     * 풀면 내용이 헤더 위로 새므로 스크롤만은 반드시 유지한다.
     */
    fun View.allowShadowOverflow() {
        if (this is ViewGroup) {
            fixShadowClip()
            for (i in 0 until childCount) getChildAt(i).allowShadowOverflow()
        }
    }

    /** 이 뷰 하나의 clip만 그림자 규칙에 맞춘다(재귀는 호출 쪽). */
    fun View.fixShadowClip() {
        if (this is ViewGroup) {
            val isScroll = this is ScrollView || this is HorizontalScrollView
            clipChildren = isScroll
            clipToPadding = isScroll
        }
    }

    fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
    fun Context.dpf(v: Float): Float = v * resources.displayMetrics.density

    /** 둥근 배경 + 테두리. strokeDp 0이면 테두리 없음. */
    fun Context.roundBg(
        fill: Int,
        stroke: Int,
        radiusDp: Int,
        strokeDp: Int = 1,
    ): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(radiusDp).toFloat()
        setColor(fill)
        if (strokeDp > 0) setStroke(dp(strokeDp), stroke)
    }

    fun Context.pillBg(fill: Int, stroke: Int, strokeDp: Int = 1): GradientDrawable =
        roundBg(fill, stroke, 999, strokeDp)

    /** 카드 배경: 채움에 맞는 테두리를 자동으로 고른다. */
    fun Context.cardBg(fill: Int = CARD, radiusDp: Int = 20): GradientDrawable {
        val stroke = when (fill) {
            CARD_LAVENDER, SOFT -> CARD_LAVENDER_BORDER
            else -> CARD_BORDER
        }
        return roundBg(fill, stroke, radiusDp, 1)
    }

    /** 카드에 배경+그림자를 함께 준다. */
    fun View.asCard(fill: Int = CARD, radiusDp: Int = 20, elevationDp: Float = 3f) {
        background = with(UiTheme) { context.cardBg(fill, radiusDp) }
        elevation = with(UiTheme) { context.dpf(elevationDp) }
    }

    /**
     * 선택 칩 한 개를 칠한다. 선택은 진하게+그림자, 비선택은
     * 크림+테두리로 또렷이 가른다(투명도 흐리기 금지).
     */
    fun Button.paintChip(selected: Boolean, radiusDp: Int = 999) {
        background = with(UiTheme) {
            if (selected) {
                context.roundBg(SELECTED, SELECTED_BORDER, radiusDp, 1)
            } else {
                context.roundBg(UNSELECTED, UNSELECTED_BORDER, radiusDp, 1)
            }
        }
        setTextColor(if (selected) ON_SELECTED else TEXT)
        setTypeface(
            typeface,
            if (selected) android.graphics.Typeface.BOLD
            else android.graphics.Typeface.NORMAL,
        )
        elevation = with(UiTheme) { context.dpf(if (selected) 3f else 1f) }
        alpha = 1f
    }

    /** 핵심/보조/위험 버튼 배경+그림자. 크기·패딩은 호출 쪽 규칙을 따른다. */
    fun Button.paintAction(primary: Boolean = false, danger: Boolean = false) {
        background = with(UiTheme) {
            when {
                primary -> context.pillBg(PRIMARY, PRIMARY_BORDER)
                danger -> context.pillBg(DANGER_BG, DANGER_BORDER)
                else -> context.pillBg(SECONDARY, SECONDARY_BORDER)
            }
        }
        setTextColor(
            when {
                primary -> ON_SELECTED
                danger -> DANGER_TEXT
                else -> ACCENT
            },
        )
        if (primary) setTypeface(typeface, android.graphics.Typeface.BOLD)
        elevation = with(UiTheme) { context.dpf(if (primary) 3f else 1.5f) }
    }

    /** 그룹 멤버 한 줄: 픽셀 캐릭터 + 닉네임(나/방장 표시) + 상태. */
    fun Context.memberRow(
        member: GroupMember,
        myId: String,
        showOwner: Boolean = true,
    ): LinearLayout {
        val isMe = member.id == myId
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = android.view.Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(8), dp(6))
            // 내 줄은 진한 라벤더 틴트+테두리로 한눈에 구분한다.
            background = if (isMe) {
                roundBg(SELECTED_TINT, CARD_LAVENDER_BORDER, 14, 1)
            } else {
                roundBg(PANEL, CARD_BORDER, 14, 1)
            }
            elevation = dpf(1f)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(4), 0, dp(4)) }
            contentDescription =
                "${member.name}${if (isMe) " (나)" else ""} " +
                    GroupLogic.presenceLabel(member.presence)
        }
        val mini = CharacterView(this).apply {
            bare = true
            pixel = 2
            variant = member.characterVariant
            bodyColor = member.characterColor
            customArt = member.customCharacter?.art
            pose = when (member.presence) {
                PresenceJudge.AWAY -> Pose.DOZE
                PresenceJudge.OFFLINE -> Pose.SLEEP
                else -> Pose.IDLE
            }
        }
        // 캐릭터 칸 너비를 고정해 닉네임 시작 위치를 맞춘다.
        val cellW = maxOf(mini.spriteWidth(), dp(36))
        val cell = LinearLayout(this).apply {
            gravity = android.view.Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                cellW, LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }
        cell.addView(
            mini,
            LinearLayout.LayoutParams(mini.spriteWidth(), mini.spriteHeight()),
        )
        row.addView(cell)
        val nameCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, 0, 0)
            layoutParams = LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
            )
        }
        nameCol.addView(TextView(this).apply {
            val ownerMark =
                if (showOwner && member.role == "owner") " (방장)" else ""
            val meMark = if (isMe) " (나)" else ""
            text = "${member.name}$ownerMark$meMark"
            textSize = 14f
            setTypeface(
                typeface,
                if (isMe) android.graphics.Typeface.BOLD
                else android.graphics.Typeface.NORMAL,
            )
            setTextColor(TEXT)
            setSingleLine(false)
            ellipsize = null
        })
        nameCol.addView(TextView(this).apply {
            text = GroupLogic.presenceLabel(member.presence)
            textSize = 12f
            setTextColor(MUTED)
            setSingleLine(false)
            ellipsize = null
        })
        row.addView(nameCol)
        return row
    }
}
